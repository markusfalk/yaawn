import { type ChildProcess, spawn } from 'node:child_process';
import { constants, createWriteStream, openSync } from 'node:fs';
import type { Readable, Writable } from 'node:stream';
import { finished } from 'node:stream/promises';
import { setTimeout as delay } from 'node:timers/promises';
import type { AgentName } from '../../../lib/yaawn-agents.js';
import { errorMessage } from '../../../lib/yaawn-errors.js';
import {
  drainOutput,
  isProcessAlive,
  killProcessGroup,
} from '../../../lib/yaawn-processes.js';
import { durationText } from '../../../lib/yaawn-verification.js';
import { agentCli } from './agent.js';
import { interruptedConversation } from './antigravity-resume.js';
import { exitCodeTerminated, keepTail } from './lane-output.js';
import { watchClaudePeak } from './peak.js';
import { buildPrompt } from './prompts.js';
import {
  type ClassifiedCause,
  type OutsideCause,
  type SessionOutput,
  classifySession,
  isOutsideCause,
  outageWaitMs,
  outsideCauseLine,
  sessionEvidenceLimits,
  usageLimitWaitMs,
} from './session-retry.js';
import type { SessionTiming } from './metrics.js';
import type { ReviewTurn } from './session-files.js';
import type { SessionHandle, SessionSpec } from './session-specs.js';
import {
  clearUsageReport,
  readPeakContext,
  recordUsage,
  writeLaneFile,
  writeLaneProgress,
} from './session-usage.js';
import {
  type Stage,
  type StepStage,
  findingMarker,
  fixMarker,
  reviewTurnMarker,
  stageMarker,
  stepMarker,
  unblockMarker,
  waitMarker,
} from './stages.js';
import { type Blocker, unblockLineNote } from './unblock.js';
import { watchResultEvent } from './usage.js';

// Session lifecycle: start an agent session, wait for it, and stop it when
// the lane shuts down.

const transcriptFlags =
  constants.O_WRONLY |
  constants.O_CREAT |
  constants.O_TRUNC |
  constants.O_NOFOLLOW;

// O_NOFOLLOW: a session runs with all tools allowed and could leave a
// symlink at the transcript path — never follow it when writing.
// Resolves once the transcript file is closed, so a caller that reads it
// after the session never sees it half-written; never rejects. Closing
// <stream> ends the transcript, and drainOutput always closes it.
function writeTranscript(
  stream: Readable | null,
  transcriptPath: string,
  tail: string[],
): Promise<void> {
  if (!stream) return Promise.resolve();
  let descriptor: number;
  try {
    descriptor = openSync(transcriptPath, transcriptFlags);
  } catch (error) {
    tail.push(`could not write the session transcript: ${errorMessage(error)}`);
    return Promise.resolve();
  }
  const transcript = createWriteStream(transcriptPath, { fd: descriptor });
  transcript.on('error', (error) => {
    tail.push(`could not write the session transcript: ${error.message}`);
  });
  stream.on('data', (chunk: Buffer) => {
    if (transcript.writable) transcript.write(chunk);
  });
  stream.on('close', () => {
    if (transcript.writable) transcript.end();
  });
  return finished(transcript).catch(() => undefined);
}

// A session that exits before reading its prompt closes the pipe: the
// error lands in the tail instead of crashing the lane.
function writePrompt(
  stream: Writable | null,
  prompt: string,
  tail: string[],
): void {
  if (!stream) return;
  stream.on('error', (error) => {
    tail.push(`could not pass the prompt to the session: ${error.message}`);
  });
  stream.end(prompt);
}

// Read before writeTranscript truncates the earlier session's transcript:
// a rerun after a wait and a relaunched run use the same path.
function resumedConversation(spec: SessionSpec, tail: string[]): string | undefined {
  if (spec.agent !== 'antigravity') return undefined;
  const id = interruptedConversation(spec.transcriptPath);
  if (id === null) return undefined;
  tail.push(`${spec.label} resumes the interrupted agy conversation ${id}`);
  return id;
}

// The session inherits the lane's working directory — the issue's worktree.
function startSession(
  spec: SessionSpec,
  tail: string[],
  output: { errorLines: string[]; outputLines: string[] },
): { session: ChildProcess; transcriptWritten: Promise<void> } {
  // Before writeTranscript truncates the transcript it reads.
  const resumeConversation = resumedConversation(spec, tail);
  const command = agentCli(spec.agent, {
    kind: spec.kind,
    prompt: buildPrompt(spec),
    usagePath: spec.usagePath,
    workingDirectory: process.cwd(),
    resumeConversation,
  });
  const session = spawn(command.binary, command.args, {
    stdio: [command.stdin === null ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    detached: true,
    env: { ...process.env, ...command.env },
  });
  if (command.stdin !== null) writePrompt(session.stdin, command.stdin, tail);
  const transcriptWritten = writeTranscript(session.stdout, spec.transcriptPath, tail);
  keepTail(session.stdout, tail);
  keepTail(session.stderr, tail);
  keepTail(session.stderr, output.errorLines, sessionEvidenceLimits);
  keepTail(session.stdout, output.outputLines);
  return { session, transcriptWritten };
}

// The session's wall-clock start, and when read its end and the time between,
// from one clock. Wall-clock, so it covers the whole session as the developer
// waited for it; the run result shows start and end in the machine's local
// time. A clock that jumps back reads 0, never a negative duration.
export function startSessionClock(): () => SessionTiming {
  const start = new Date();
  return () => {
    const end = new Date();
    return {
      durationMs: Math.max(0, end.getTime() - start.getTime()),
      startedAt: start.toISOString(),
      endedAt: end.toISOString(),
    };
  };
}

// A stated reset can lie beyond what a Date can show: never throw over it.
function resetTime(resetAt: number): string {
  const at = new Date(resetAt);
  return Number.isNaN(at.getTime()) ? 'an unreadable time' : at.toISOString();
}

// Injected by tests, so a wait never really waits. A wait resolves early,
// never rejects, once <signal> aborts.
export interface RetryClock {
  readonly now: () => number;
  readonly wait: (ms: number, signal: AbortSignal) => Promise<void>;
}

// setTimeout fires at once above 2^31-1 ms: a long wait runs in pieces.
const maxTimerMs = 24 * 60 * 60_000;

async function waitUnlessAborted(ms: number, signal: AbortSignal): Promise<void> {
  const endsAt = Date.now() + ms;
  for (let left = ms; left > 0 && !signal.aborted; left = endsAt - Date.now()) {
    await delay(Math.min(left, maxTimerMs), undefined, { signal }).catch(
      () => undefined,
    );
  }
}

const realClock: RetryClock = { now: () => Date.now(), wait: waitUnlessAborted };

export type WaitableCause = Extract<ClassifiedCause, { kind: 'usage-limit' | 'outage' }>;

// Waits out a usage limit or an outage before the same session (or gh call)
// runs again. A usage limit is waited out however long it lasts; an outage
// that outlasts its waits becomes the lane's outside cause. One waiter per
// session (or gh call), so its counts start fresh.
export class CauseWaiter {
  private usageProbes = 0;
  private outageWaits = 0;

  constructor(
    private readonly handle: SessionHandle,
    private readonly tail: string[],
    private readonly clock: RetryClock = realClock,
  ) {}

  // true: run it again; false: the lane stops or the outage lasted too long.
  async waitOut(
    cause: WaitableCause,
    tool: AgentName | 'gh',
    label: string,
  ): Promise<boolean> {
    const ms = this.nextWaitMs(cause);
    if (ms === null) {
      const lasting: OutsideCause = { kind: 'lasting-outage', tool };
      this.handle.outsideCause = lasting;
      this.tail.push(outsideCauseLine(lasting));
      return false;
    }
    if (!this.handle.stop.signal.aborted) {
      await this.clock.wait(ms, this.handle.stop.signal);
    }
    if (!this.handle.stop.signal.aborted) return true;
    this.tail.push(`${label} stopped while waiting: the lane is stopping`);
    return false;
  }

  private nextWaitMs(cause: WaitableCause): number | null {
    if (cause.kind === 'outage') {
      const ms = outageWaitMs(this.outageWaits);
      this.outageWaits += 1;
      return ms;
    }
    const wait = usageLimitWaitMs(cause.resetAt, this.usageProbes, this.clock.now());
    if (!wait.stated) this.usageProbes += 1;
    return wait.ms;
  }
}

// The metrics label pattern allows one " retry <n>" suffix (n ≤ 999): a
// rerun of a repair session bumps the repair's number instead of adding one.
const retrySuffix = / retry (\d{1,3})$/;
export function retryLabel(label: string, rerun: number): string {
  const match = retrySuffix.exec(label);
  const base = match ? label.slice(0, match.index) : label;
  const earlier = match ? Number(match[1]) : 0;
  return `${base} retry ${Math.min(earlier + rerun, 999)}`;
}

// Every failed session goes through the cause classifier. One that hit a
// usage limit or an outage waits (see CauseWaiter) and runs again; the rerun
// is no repair session. An outside cause (an expired login, a full disk, an
// outage that lasted too long) stops every later session of the lane,
// because no session can remove it. A session that ran past the session
// timeout is a failed attempt, never rerun here. Each attempt is its own
// session in the metrics log ("<label> retry <n>"). The failure lines go to
// the tail only, which never reaches the lane's result: the result names
// the reason through the target's recorded blocker and its To-unblock line.
export async function runSession(
  spec: SessionSpec,
  tail: string[],
  handle: SessionHandle,
  clock: RetryClock = realClock,
): Promise<number | null> {
  if (handle.outsideCause) {
    tail.push(`${spec.label} skipped: ${outsideCauseLine(handle.outsideCause)}`);
    return 1;
  }
  const retry: SessionRetry = {
    tail,
    handle,
    clock,
    waiter: new CauseWaiter(handle, tail, clock),
  };
  for (let rerun = 0; ; rerun += 1) {
    if (handle.stop.signal.aborted) {
      tail.push(`${spec.label} skipped: the lane is stopping`);
      return null;
    }
    const verdict = await attemptVerdict(spec, rerun, retry);
    if (verdict !== 'rerun') return verdict.code;
  }
}

interface SessionRetry {
  readonly tail: string[];
  readonly handle: SessionHandle;
  readonly clock: RetryClock;
  readonly waiter: CauseWaiter;
}

// What runSession does after one attempt: return its exit code, or run the
// session again once a usage limit or an outage was waited out.
type AttemptVerdict = { readonly code: number | null } | 'rerun';

async function attemptVerdict(
  spec: SessionSpec,
  rerun: number,
  { tail, handle, clock, waiter }: SessionRetry,
): Promise<AttemptVerdict> {
  const attempt =
    rerun === 0 ? spec : { ...spec, label: retryLabel(spec.label, rerun) };
  const output = await runSessionOnce(attempt, tail, handle, clock);
  if (output.timedOut) return { code: null };
  const cause = classifySession(spec.agent, output, { now: clock.now() });
  if (cause === null) return { code: output.code };
  if (isOutsideCause(cause)) {
    handle.outsideCause = cause;
    tail.push(outsideCauseLine(cause));
    return { code: output.code };
  }
  tail.push(waitLine(attempt.label, spec.agent, cause));
  announceWait(handle, attempt.label, spec.agent, cause);
  const runAgain = await waiter.waitOut(cause, spec.agent, spec.label);
  if (runAgain) return 'rerun';
  return { code: handle.outsideCause ? output.code : null };
}

// One attempt, never waited out or rerun: a usage limit or an outage fails
// it like any other failure, so no second session builds on what a failed
// one left behind. An outside cause is still recorded on the handle.
export async function runSessionAttempt(
  spec: SessionSpec,
  tail: string[],
  handle: SessionHandle,
  clock: RetryClock = realClock,
): Promise<number | null> {
  if (handle.stop.signal.aborted) {
    tail.push(`${spec.label} skipped: the lane is stopping`);
    return null;
  }
  const output = await runSessionOnce(spec, tail, handle, clock);
  if (output.timedOut) return null;
  const cause = classifySession(spec.agent, output, { now: clock.now() });
  if (cause !== null && isOutsideCause(cause)) {
    handle.outsideCause = cause;
    tail.push(outsideCauseLine(cause));
  }
  return output.code;
}

function waitLine(label: string, agent: AgentName, cause: WaitableCause): string {
  if (cause.kind === 'outage') {
    return `${label} hit a ${agent} outage — waiting, then running it again`;
  }
  const until = cause.resetAt === null ? '' : ` until ${resetTime(cause.resetAt)}`;
  return `${label} hit ${agent}'s usage limit — waiting${until}, then running it again`;
}

interface SessionRun extends SessionOutput {
  readonly timedOut: boolean;
}

const sessionKillGraceMs = 10_000;
const groupProbeMs = 250;

// A session that runs past the session timeout gets SIGTERM on its process
// group, then SIGKILL once the grace period ends — also when its leader
// exits first, since a member that ignores SIGTERM would keep changing the
// worktree. The group is probed during the grace period, so a group that is
// gone settles early and gets no SIGKILL. The deadline runs in pieces (see
// waitUnlessAborted), so a timeout above 2^31-1 ms never fires at once.
class SessionTimeout {
  private readonly deadline = new AbortController();
  private stopping: Promise<void> | null = null;

  constructor(
    private readonly session: ChildProcess,
    private readonly label: string,
    private readonly tail: string[],
    private readonly handle: SessionHandle,
    private readonly clock: RetryClock,
  ) {}

  start(): void {
    const timeoutMs = this.handle.timeouts.sessionMs;
    void waitUnlessAborted(timeoutMs, this.deadline.signal).then(() => {
      if (!this.deadline.signal.aborted) this.expire(timeoutMs);
    });
  }

  get fired(): boolean {
    return this.stopping !== null;
  }

  disarm(): void {
    this.deadline.abort();
  }

  // Resolves once a timed-out group is gone or got SIGKILL; at once for a
  // session that did not time out.
  stopped(): Promise<void> {
    return this.stopping ?? Promise.resolve();
  }

  // Stored before the first signal, so an exit that signal causes already
  // sees the session as timed out.
  private expire(timeoutMs: number): void {
    this.tail.push(
      `${this.label} ran past the session timeout of ${durationText(timeoutMs)} and was stopped`,
    );
    this.stopping = Promise.resolve().then(() => this.killGroup());
  }

  private async killGroup(): Promise<void> {
    const stop = this.handle.stop.signal;
    this.signal('SIGTERM');
    const endsAt = this.clock.now() + sessionKillGraceMs;
    while (this.groupAlive() && this.clock.now() < endsAt && !stop.aborted) {
      await this.clock.wait(groupProbeMs, stop);
    }
    if (this.groupAlive()) this.signal('SIGKILL');
  }

  private groupAlive(): boolean {
    const pid = this.session.pid;
    return pid !== undefined && pid > 1 && isProcessAlive(-pid);
  }

  private signal(name: NodeJS.Signals): void {
    try {
      killProcessGroup(this.session, name);
    } catch (error) {
      this.tail.push(`could not stop the timed-out session: ${errorMessage(error)}`);
    }
  }
}

// The agents that print their usage to stdout as a stream-json "result" event.
const resultEventAgents: readonly AgentName[] = ['claude', 'antigravity'];

function runSessionOnce(
  spec: SessionSpec,
  tail: string[],
  handle: SessionHandle,
  clock: RetryClock,
): Promise<SessionRun> {
  return new Promise((resolve) => {
    clearUsageReport(spec, tail);
    const sessionClock = startSessionClock();
    const output = { errorLines: [] as string[], outputLines: [] as string[] };
    const { session, transcriptWritten } = startSession(spec, tail, output);
    const resultEvent = watchResultEvent(
      resultEventAgents.includes(spec.agent) ? session.stdout : null,
    );
    const claudePeak = watchClaudePeak(
      spec.agent === 'claude' ? session.stdout : null,
    );
    const timeout = new SessionTimeout(session, spec.label, tail, handle, clock);
    timeout.start();
    handle.current = session;
    handle.inFlight = { spec, claudePeak, sessionClock };
    let settled = false;
    const settle = (code: number | null): void => {
      if (settled) return;
      settled = true;
      timeout.disarm();
      handle.current = null;
      handle.inFlight = null;
      const timedOut = timeout.fired;
      resolve({
        code: timedOut ? null : code,
        ...output,
        resultEvent: resultEvent(),
        timedOut,
      });
    };
    session.on('error', (error) => {
      tail.push(`failed to start: ${error.message}`);
      settle(null);
    });
    session.on('exit', (code) => {
      const timing = sessionClock();
      timeout.disarm();
      void stopLeftovers(session, timeout, tail)
        .then(() => drainOutput(session))
        .then(() => transcriptWritten)
        .then(() => {
          const outcome = { resultEvent: resultEvent(), claudePeak, timing };
          recordUsage(spec, outcome, tail, handle);
          writeLaneProgress(handle, tail);
          settle(code);
        });
    });
  });
}

// A timed-out group is waited for until its SIGKILL escalation ran, so the
// stage never resumes while a member still runs in the worktree.
function stopLeftovers(
  session: ChildProcess,
  timeout: SessionTimeout,
  tail: string[],
): Promise<void> {
  if (timeout.fired) return timeout.stopped();
  killLeftovers(session, tail);
  return Promise.resolve();
}

// The session runs in its own process group; whatever it left running
// (dev servers, watchers) would otherwise keep the lane open.
function killLeftovers(session: ChildProcess, tail: string[]): void {
  try {
    killProcessGroup(session, 'SIGTERM');
  } catch (error) {
    tail.push(`could not stop leftover processes: ${errorMessage(error)}`);
  }
}

function stopCurrentSession(handle: SessionHandle): void {
  if (!handle.current) return;
  try {
    killProcessGroup(handle.current, 'SIGTERM');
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
      const { spec, claudePeak, sessionClock } = inFlight;
      const sessions = handle.usage.get(spec.target.number) ?? [];
      handle.usage.set(spec.target.number, sessions);
      const { durationMs, startedAt, endedAt } = sessionClock();
      sessions.push({
        session: spec.label,
        usage: null,
        peakContext: readPeakContext(spec, claudePeak, tail, durationMs),
        durationMs,
        startedAt,
        endedAt,
      });
      handle.inFlight = null;
    }
    writeLaneFile(handle, 'stopped');
  } catch (error) {
    tail.push(
      `could not write the lane metrics file: ${errorMessage(error)}`,
    );
  }
  tail.forEach((line) => console.error(line));
}

const shutdownSignals: NodeJS.Signals[] = ['SIGTERM', 'SIGINT', 'SIGHUP'];

// The parent holds the write end of stdin: when it closes, the parent is
// gone and the lane must not keep sessions running unattended. The stop
// path writes no result — the parent owns the run result.
// Returns a cleanup that releases stdin so a finished lane exits promptly.
export function stopSessionOnShutdown(handle: SessionHandle): () => void {
  let stopping = false;
  const stop = (): void => {
    if (stopping) return;
    stopping = true;
    handle.stop.abort();
    stopCurrentSession(handle);
    recordStoppedLane(handle);
    process.exit(exitCodeTerminated);
  };
  shutdownSignals.forEach((signal) => process.on(signal, stop));
  process.stdin.on('end', stop);
  process.stdin.on('close', stop);
  process.stdin.resume();
  return () => {
    shutdownSignals.forEach((signal) => process.off(signal, stop));
    process.stdin.off('end', stop);
    process.stdin.off('close', stop);
    process.stdin.destroy();
  };
}

export function announceStage(handle: SessionHandle, stage: Stage): void {
  console.log(stageMarker(handle.laneIssue, stage));
}

// Printed after the stage marker, before each turn's review and fix, so the
// launcher can name the perspective and the cycle on the lane's progress line.
export function announceReviewTurn(
  handle: SessionHandle,
  { perspective, cycle }: ReviewTurn,
  cycles: number,
): void {
  console.log(reviewTurnMarker(handle.laneIssue, perspective.id, cycle, cycles));
}

// Printed as each step of a stage starts, so the launcher can list the step as
// a bullet under the lane's stage line.
export function announceStep(
  handle: SessionHandle,
  stage: StepStage,
  step: number,
  text: string,
): void {
  console.log(stepMarker(handle.laneIssue, stage, step, text));
}

// Printed right before the fix stage's marker, so the launcher can nest the
// fix line with the turn's finding and blocking counts under its review line.
export function announceFix(handle: SessionHandle, findings: number, blocking: number): void {
  console.log(fixMarker(handle.laneIssue, findings, blocking));
}

// Printed after the fix turn's marker, one per finding, so the launcher can
// list the finding and its fix as a bullet under the fix line.
export function announceFinding(handle: SessionHandle, finding: number, text: string): void {
  console.log(findingMarker(handle.laneIssue, finding, text));
}

// Printed once, for the blocker that stopped the lane, before the lane prints
// its final result, so the launcher's failed line names the run's own cause
// and hint — never a To-unblock line an agent-written summary holds.
export function announceUnblock(handle: SessionHandle, blocker: Blocker): void {
  console.log(unblockMarker(handle.laneIssue, unblockLineNote(blocker)));
}

// Printed when a session (or gh call) hits a usage limit or an outage and the
// run waits it out, so the launcher's progress line shows the pause and, for a
// stated reset, when the session resumes.
export function announceWait(
  handle: SessionHandle,
  label: string,
  tool: AgentName | 'gh',
  cause: WaitableCause,
): void {
  console.log(
    waitMarker(handle.laneIssue, {
      tool,
      kind: cause.kind,
      resetAt: cause.kind === 'usage-limit' ? cause.resetAt : null,
      label,
    }),
  );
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
