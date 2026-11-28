import { type ChildProcess, execFile } from "node:child_process";
import { realpathSync } from "node:fs";
import path from "node:path";
import type { Readable } from "node:stream";
import { finished } from "node:stream/promises";
import { setTimeout as delay } from "node:timers/promises";
import { agentOfBinary } from "./yaawn-agents.js";

const outputDrainTimeoutMs = 5000;

function processStreams(child: ChildProcess): Readable[] {
  return [child.stdout, child.stderr].filter(
    (stream): stream is Readable => stream !== null,
  );
}

function ignoreAbort(error: unknown): void {
  if (error instanceof Error && error.name === "AbortError") return;
  throw error;
}

// 'exit' can fire before the last output lines are read. Wait for the pipes
// to close, but not forever: a background process the child left running may
// hold them open, which would also keep this orchestrator from exiting.
// The losing timeout is aborted so no timer outlives the drain.
export async function drainOutput(
  child: ChildProcess,
  timeoutMs = outputDrainTimeoutMs,
): Promise<void> {
  const streams = processStreams(child);
  const timeout = new AbortController();
  const allClosed = Promise.all(
    streams.map((stream) => finished(stream).catch(() => undefined)),
  );
  const timedOut = delay(timeoutMs, undefined, { signal: timeout.signal })
    .catch(ignoreAbort);
  try {
    await Promise.race([allClosed, timedOut]);
  } finally {
    timeout.abort();
  }
  streams.forEach((stream) => stream.destroy());
}

// -pid reaches the child's whole process group; spawn the child detached.
export function killProcessGroup(
  child: ChildProcess,
  signal: NodeJS.Signals,
): void {
  if (child.pid === undefined) return;
  try {
    process.kill(-child.pid, signal);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
}

function signalIgnoringGone(target: number, signal: NodeJS.Signals): boolean {
  try {
    process.kill(target, signal);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
    return false;
  }
}

// Signals a process group by its leader's pid. A pid that leads no group
// (e.g. the native codex binary its npm wrapper started) gets the signal
// itself. Never pid 0 or 1: -0 and -1 would reach the caller's own group or
// every process the user may signal.
export function killProcessGroupByPid(
  pid: number,
  signal: NodeJS.Signals,
): void {
  if (!Number.isSafeInteger(pid) || pid <= 1) {
    throw new Error(`refusing to signal invalid pid ${pid}`);
  }
  if (!signalIgnoringGone(-pid, signal)) signalIgnoringGone(pid, signal);
}

// Signal 0 only checks: ESRCH means gone, EPERM means alive but not ours.
export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

// --- leftover agent sessions

export interface LeftoverSession {
  pid: number;
  agent: string;
  cwd: string | null;
  worktree: string | null;
}

export interface CommandResult {
  exitCode: number;
  stdout: string;
}

// Resolves with the exit code when the command ran; rejects only when it
// could not run at all (e.g. ENOENT). Always an argument array, never a shell.
export type CommandRunner = (
  command: string,
  args: string[],
) => Promise<CommandResult>;

interface AgentProcess {
  pid: number;
  agent: string;
}

const maxCommandOutputBytes = 16 * 1024 * 1024;
const processLinePattern = /^\s*(\d+)\s+(.+)$/;
// Codex's release binaries are named after their target, e.g.
// codex-aarch64-apple-darwin; Linux cuts comm to 15 characters.
const codexReleaseBinaryPattern = /^codex-(?:aarch64|x86_64)-/;

export const runCommand: CommandRunner = (command, args) =>
  new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { encoding: "utf-8", maxBuffer: maxCommandOutputBytes },
      (error, stdout) => {
        const exitCode = (error as { code?: unknown } | null)?.code;
        if (error && typeof exitCode !== "number") reject(error);
        else resolve({ exitCode: error ? (exitCode as number) : 0, stdout });
      },
    );
  });

function agentProcessFrom(
  line: string,
  agentNames: readonly string[],
): AgentProcess | null {
  const match = processLinePattern.exec(line);
  if (!match) return null;
  const pid = Number(match[1]);
  // macOS reports comm as the full executable path.
  const agent = path.basename(match[2].trim());
  if (!Number.isSafeInteger(pid) || pid <= 1 || pid === process.pid) return null;
  const name = agentNameOf(agent);
  return name !== undefined && agentNames.includes(name)
    ? { pid, agent: name }
    : null;
}

// The registry name of the agent a binary belongs to, with Codex's release
// binaries counted as codex.
function agentNameOf(binary: string): string | undefined {
  return codexReleaseBinaryPattern.test(binary) ? "codex" : agentOfBinary(binary);
}

async function agentProcesses(
  agentNames: readonly string[],
  run: CommandRunner,
): Promise<AgentProcess[]> {
  const { exitCode, stdout } = await run("ps", ["-eo", "pid=,comm="]);
  if (exitCode !== 0) throw new Error(`ps exited with code ${exitCode}`);
  return stdout
    .split("\n")
    .map((line) => agentProcessFrom(line, agentNames))
    .filter((found): found is AgentProcess => found !== null);
}

// A non-zero lsof exit means this one process is unreadable (it vanished or
// belongs to someone else): null, so the caller fails closed and reports it.
// lsof that cannot run at all rejects, so the whole check fails.
async function workingDirectory(
  pid: number,
  run: CommandRunner,
): Promise<string | null> {
  const { exitCode, stdout } = await run("lsof", [
    "-a",
    "-d",
    "cwd",
    "-p",
    String(pid),
    "-Fn",
  ]);
  if (exitCode !== 0) return null;
  const nameLine = stdout.split("\n").find((line) => line.startsWith("n/"));
  return nameLine ? nameLine.slice(1) : null;
}

function canonicalPath(target: string): string {
  try {
    return realpathSync(target);
  } catch {
    return path.resolve(target);
  }
}

function containingWorktree(cwd: string, worktrees: string[]): string | null {
  const resolved = path.resolve(cwd);
  return (
    worktrees.find(
      (worktree) =>
        resolved === worktree || resolved.startsWith(worktree + path.sep),
    ) ?? null
  );
}

async function leftoverSession(
  found: AgentProcess,
  worktrees: string[],
  run: CommandRunner,
): Promise<LeftoverSession | null> {
  const cwd = await workingDirectory(found.pid, run);
  if (cwd === null) return { ...found, cwd: null, worktree: null };
  const worktree = containingWorktree(cwd, worktrees);
  return worktree === null ? null : { ...found, cwd, worktree };
}

// Agent sessions still running inside one of the worktrees. Stateless: a
// process-name and working-directory scan. Throws when the scan cannot run.
export async function findLeftoverAgentSessions(
  worktrees: string[],
  agentNames: readonly string[],
  run: CommandRunner = runCommand,
): Promise<LeftoverSession[]> {
  const canonicalWorktrees = worktrees.map(canonicalPath);
  const candidates = await agentProcesses(agentNames, run);
  const sessions = await Promise.all(
    candidates.map((found) => leftoverSession(found, canonicalWorktrees, run)),
  );
  return sessions.filter((session): session is LeftoverSession => session !== null);
}
