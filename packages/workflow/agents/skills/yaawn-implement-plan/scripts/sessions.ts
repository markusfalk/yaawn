import { type ChildProcess, spawn } from "node:child_process";
import { constants, createWriteStream, openSync } from "node:fs";
import type { Readable } from "node:stream";
import { errorMessage } from "../../../lib/yaawn-errors.js";
import { drainOutput, killProcessGroup } from "../../../lib/yaawn-processes.js";
import { agentCli } from "./agent.js";
import { exitCodeTerminated, keepTail } from "./lane-output.js";
import { laneMetricsPath } from "./metrics.js";
import { watchClaudePeak } from "./peak.js";
import { buildPrompt } from "./prompts.js";
import {
  type SessionHandle,
  type SessionSpec,
  sessionName,
} from "./session-specs.js";
import {
  clearUsageReport,
  readPeakContext,
  recordUsage,
  writeLaneFile,
  writeLaneProgress,
} from "./session-usage.js";
import { type Stage, stageMarker } from "./stages.js";
import { watchResultEvent } from "./usage.js";

// Session lifecycle: start an agent session, wait for it, and stop it when
// the lane shuts down.

const transcriptFlags =
  constants.O_WRONLY |
  constants.O_CREAT |
  constants.O_TRUNC |
  constants.O_NOFOLLOW;

// O_NOFOLLOW: a session runs with all tools allowed and could leave a
// symlink at the transcript path — never follow it when writing.
function writeTranscript(
  stream: Readable | null,
  transcriptPath: string,
  tail: string[],
): void {
  if (!stream) return;
  let descriptor: number;
  try {
    descriptor = openSync(transcriptPath, transcriptFlags);
  } catch (error) {
    tail.push(`could not write ${transcriptPath}: ${errorMessage(error)}`);
    return;
  }
  const transcript = createWriteStream(transcriptPath, { fd: descriptor });
  transcript.on("error", (error) => {
    tail.push(`could not write ${transcriptPath}: ${error.message}`);
  });
  stream.on("data", (chunk: Buffer) => {
    if (transcript.writable) transcript.write(chunk);
  });
  stream.on("close", () => {
    if (transcript.writable) transcript.end();
  });
}

function startSession(spec: SessionSpec, tail: string[]): ChildProcess {
  const command = agentCli(spec.agent, {
    kind: spec.kind,
    prompt: buildPrompt(spec),
    name: `${sessionName(spec.target)}${spec.nameSuffix}`,
    transcriptPath: spec.transcriptPath,
    usagePath: spec.usagePath,
    sessionId: spec.sessionId,
  });
  const session = spawn(command.binary, command.args, {
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  if (command.transcriptFromStdout) {
    writeTranscript(session.stdout, spec.transcriptPath, tail);
  }
  keepTail(session.stdout, tail);
  keepTail(session.stderr, tail);
  return session;
}

// Wall-clock, so it covers the whole session as the developer waited for it.
// A clock that jumps back reads 0, never a negative duration.
export function startStopwatch(): () => number {
  const startedAt = Date.now();
  return () => Math.max(0, Date.now() - startedAt);
}

export function runSession(
  spec: SessionSpec,
  tail: string[],
  handle: SessionHandle,
): Promise<number | null> {
  return new Promise((resolve) => {
    clearUsageReport(spec, tail);
    const elapsed = startStopwatch();
    const session = startSession(spec, tail);
    const resultEvent = watchResultEvent(
      spec.agent === "claude" ? session.stdout : null,
    );
    const claudePeak = watchClaudePeak(
      spec.agent === "claude" ? session.stdout : null,
    );
    handle.current = session;
    handle.inFlight = { spec, claudePeak, elapsed };
    let settled = false;
    const settle = (code: number | null): void => {
      if (settled) return;
      settled = true;
      handle.current = null;
      handle.inFlight = null;
      resolve(code);
    };
    session.on("error", (error) => {
      tail.push(`failed to start: ${error.message}`);
      settle(null);
    });
    session.on("exit", (code) => {
      const durationMs = elapsed();
      killLeftovers(session, tail);
      void drainOutput(session).then(() => {
        recordUsage(spec, resultEvent(), claudePeak, durationMs, tail, handle);
        writeLaneProgress(handle, tail);
        settle(code);
      });
    });
  });
}

// The session runs in its own process group; whatever it left running
// (dev servers, watchers) would otherwise keep the lane open.
function killLeftovers(session: ChildProcess, tail: string[]): void {
  try {
    killProcessGroup(session, "SIGTERM");
  } catch (error) {
    tail.push(`could not stop leftover processes: ${errorMessage(error)}`);
  }
}

function stopCurrentSession(handle: SessionHandle): void {
  if (!handle.current) return;
  try {
    killProcessGroup(handle.current, "SIGTERM");
  } catch (error) {
    console.error(`could not stop the session: ${errorMessage(error)}`);
  }
}

// The killed session gets no usage report, but its peak so far is still
// readable. Synchronous and never throws, so it cannot block the exit.
function recordStoppedLane(handle: SessionHandle): void {
  const tail: string[] = [];
  try {
    const inFlight = handle.inFlight;
    if (inFlight) {
      const { spec, claudePeak, elapsed } = inFlight;
      const sessions = handle.usage.get(spec.target.number) ?? [];
      handle.usage.set(spec.target.number, sessions);
      sessions.push({
        session: spec.label,
        usage: null,
        peakContext: readPeakContext(spec, claudePeak, tail),
        durationMs: elapsed(),
      });
      handle.inFlight = null;
    }
    writeLaneFile(handle, "stopped");
  } catch (error) {
    tail.push(
      `could not write ${laneMetricsPath(handle.laneIssue)}: ${errorMessage(error)}`,
    );
  }
  tail.forEach((line) => console.error(line));
}

const shutdownSignals: NodeJS.Signals[] = ["SIGTERM", "SIGINT", "SIGHUP"];

// The parent holds the write end of stdin: when it closes, the parent is
// gone and the lane must not keep sessions running unattended. The stop
// path writes no result — the parent owns the run result.
// Returns a cleanup that releases stdin so a finished lane exits promptly.
export function stopSessionOnShutdown(handle: SessionHandle): () => void {
  let stopping = false;
  const stop = (): void => {
    if (stopping) return;
    stopping = true;
    stopCurrentSession(handle);
    recordStoppedLane(handle);
    process.exit(exitCodeTerminated);
  };
  shutdownSignals.forEach((signal) => process.on(signal, stop));
  process.stdin.on("end", stop);
  process.stdin.on("close", stop);
  process.stdin.resume();
  return () => {
    shutdownSignals.forEach((signal) => process.off(signal, stop));
    process.stdin.off("end", stop);
    process.stdin.off("close", stop);
    process.stdin.destroy();
  };
}

export function announceStage(handle: SessionHandle, stage: Stage): void {
  console.log(stageMarker(handle.laneIssue, stage));
}

export function recordExitCode(
  code: number | null,
  label: string,
  tail: string[],
): void {
  if (code === 0) return;
  tail.push(
    code === null
      ? `${label} was killed by a signal`
      : `${label} exited with code ${code}`,
  );
}
