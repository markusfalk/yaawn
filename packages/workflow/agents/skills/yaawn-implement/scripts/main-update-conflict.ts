import type { ChildProcess } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import type { AgentName } from '../../../lib/yaawn-agents.js';
import { errorMessage } from '../../../lib/yaawn-errors.js';
import type { Issue } from '../../../lib/yaawn-issues.js';
import { filesInOneLine } from '../../../lib/yaawn-main-merge.js';
import { plansDir } from '../../../lib/yaawn-paths.js';
import { isProcessAlive, killProcessGroup } from '../../../lib/yaawn-processes.js';
import { issuePattern, withoutControlCharacters } from '../../../lib/yaawn-step-push.js';
import {
  ChangesNotPutBack,
  type ConflictResolver,
  type WorktreeUpdateOptions,
} from '../../../lib/yaawn-worktree-update.js';
import { readLaneTimeouts } from './agent.js';
import { putBack, readSavedFile } from './guarded-repair.js';
import { laneMetricsPath } from './metrics.js';
import {
  type RepairSnapshot,
  checkRepair,
  restoreRepairSnapshot,
  takeRepairSnapshot,
} from './repair-guard.js';
import { removeRepairDiff, repairDiffPath } from './session-files.js';
import { outsideCauseLine } from './session-retry.js';
import {
  type SessionHandle,
  type SessionSpec,
  mainUpdateConflictSession,
} from './session-specs.js';
import { runSessionAttempt } from './sessions.js';
import { type UnguardedChanges, UnguardedFiles } from './unguarded-files.js';

// The resolver a main update outside a lane (design, document, the
// launcher) settles a clash with: one headless conflict session on the fix
// stage's agent, in the issue's worktree, under the repair guard. It may
// edit only the clashing files; any other change, a failed session, or a
// session the guard undid puts the worktree back to before the session and
// throws, so the update is undone (fails closed); a changed ignored file
// with no kept copy is named as not put back, and the update then reports
// the worktree as not restored. The session runs once: a
// usage limit or an outage fails it, never reruns it. The run, never the
// session, commits the merge. A stopped update starts no session and fails
// the one it runs, so the update undoes the merge.

export type MainUpdateConflict = Required<
  Pick<WorktreeUpdateOptions, 'resolve' | 'isRunFile'>
>;

// The guard files a clean session's diff under this repair number of the
// fix stage. Real fix repairs count from 1, so it never names one of
// theirs; the diff is removed at once, since no repair review reads it.
const guardStage = 'fix';
const guardRepair = 0;
const reasonLength = 200;
// A stopped session's group gets SIGKILL once this passed after its SIGTERM,
// well inside the launcher's wait for the update (parallel.ts).
const sessionStopWaitMs = 5000;
const groupProbeMs = 100;
const stoppedReason = 'the run was stopped';

const neverStopped = new AbortController().signal;

const noFile = (): boolean => false;

const oneLine = (text: string): string =>
  withoutControlCharacters(text).trim().slice(0, reasonLength);

// The session's own files: its transcript and its usage report (Vibe
// writes a folder there).
const ownFilesOf =
  ({ transcriptPath, usagePath }: SessionSpec) =>
  (file: string): boolean =>
    file === transcriptPath || file === usagePath || file.startsWith(`${usagePath}/`);

// Read like a lane's: an invalid timeout setting falls back to its default.
function standaloneHandle(issue: number, agent: AgentName): SessionHandle {
  return {
    laneAgent: agent,
    laneIssue: issue,
    usage: new Map(),
    current: null,
    inFlight: null,
    timeouts: readLaneTimeouts().timeouts,
    stop: new AbortController(),
    outOfIssue: new Map(),
    yaawnDefects: new Map(),
    installedChanges: new Map(),
    blockers: new Map(),
  };
}

function sessionFailure(code: number | null, handle: SessionHandle): string | null {
  if (handle.outsideCause)
    return `the conflict session stopped: ${outsideCauseLine(handle.outsideCause, 'the conflict session')}`;
  if (code === null) return 'the conflict session did not complete';
  return code === 0 ? null : `the conflict session exited with code ${code}`;
}

// Why the session failed; <leftChanged> when changes stay in the worktree.
interface SessionFailure {
  reason: string;
  leftChanged: boolean;
}

const failureBy = (reason: string): SessionFailure => ({ reason, leftChanged: false });

const thrownFailure = (error: unknown): SessionFailure => ({
  reason: errorMessage(error),
  leftChanged: error instanceof ChangesNotPutBack,
});

const errorOf = ({ reason, leftChanged }: SessionFailure): Error =>
  leftChanged ? new ChangesNotPutBack(oneLine(reason)) : new Error(oneLine(reason));

// A put-back that throws keeps the originals aside, not in the worktree.
function putBackChanges(unguarded: UnguardedFiles): UnguardedChanges {
  try {
    return unguarded.putBackChanged();
  } catch (error) {
    throw new ChangesNotPutBack(errorMessage(error));
  }
}

// Ignored files changed without a kept copy: the worktree is not as it was.
function notPutBack(files: string[]): string | null {
  return files.length === 0
    ? null
    : `ignored files the conflict session changed were not put back: ${filesInOneLine(files)}`;
}

const joinedReasons = (reasons: (string | null)[]): string | null =>
  reasons.filter((reason) => reason !== null).join('; ') || null;

function otherFilesChanged(changed: string[], files: string[]): string | null {
  const others = changed.filter((file) => !files.includes(file));
  return others.length === 0
    ? null
    : `the conflict session changed other files: ${filesInOneLine(others)}`;
}

// "" once the session's changes are undone; else why not.
function undoSession(snapshot: RepairSnapshot): string {
  try {
    restoreRepairSnapshot(snapshot);
    return '';
  } catch (error) {
    return `; its changes could not be undone: ${errorMessage(error)}`;
  }
}

const groupAlive = ({ pid }: ChildProcess): boolean =>
  pid !== undefined && pid > 1 && isProcessAlive(-pid);

function signalGroup(session: ChildProcess, signal: NodeJS.Signals): void {
  try {
    killProcessGroup(session, signal);
  } catch (error) {
    console.error(`could not stop the conflict session: ${errorMessage(error)}`);
  }
}

// SIGTERM to the session's whole group, SIGKILL to whatever of it still
// runs once sessionStopWaitMs passed; resolves once the group got both.
async function stopSessionGroup(session: ChildProcess): Promise<void> {
  signalGroup(session, 'SIGTERM');
  const endsAt = Date.now() + sessionStopWaitMs;
  while (groupAlive(session) && Date.now() < endsAt) {
    await delay(groupProbeMs);
  }
  if (groupAlive(session)) signalGroup(session, 'SIGKILL');
}

// A stopped run stops its detached session too and waits until its whole
// group is gone, so no agent keeps editing the worktree while the update
// undoes the merge. One attempt only: a second session must never build on
// what a failed first one left behind.
async function runWatched(
  spec: SessionSpec,
  handle: SessionHandle,
  stop: AbortSignal,
): Promise<number | null> {
  let stopped: Promise<void> = Promise.resolve();
  const onStop = (): void => {
    handle.stop.abort();
    if (handle.current) stopped = stopSessionGroup(handle.current);
  };
  if (stop.aborted) handle.stop.abort();
  stop.addEventListener('abort', onStop, { once: true });
  try {
    const code = await runSessionAttempt(spec, [], handle);
    await stopped;
    return code;
  } finally {
    stop.removeEventListener('abort', onStop);
  }
}

class MainUpdateConflictSession {
  private ownFile: (file: string) => boolean = noFile;

  constructor(
    private readonly worktree: string,
    private readonly target: Issue,
    private readonly stop: AbortSignal,
  ) {}

  // Set before the session starts, so its files are kept also when the
  // update is undone.
  readonly isRunFile = (file: string): boolean => this.ownFile(file);

  // The repair guard and the session work on the working directory: the
  // worktree's root while the session runs, the caller's again after.
  readonly resolve: ConflictResolver = async (files, reportPath) => {
    const previous = process.cwd();
    process.chdir(this.worktree);
    try {
      const failure = await this.failureOf(files, reportPath).catch(thrownFailure);
      if (failure !== null) throw errorOf(failure);
    } finally {
      process.chdir(previous);
    }
  };

  // Null once the session settled the clash; else why not, a change not
  // put back named first. The files neither the repair guard nor the merge
  // check sees are put back also when the session or its guard throws.
  private async failureOf(files: string[], reportPath: string): Promise<SessionFailure | null> {
    if (!issuePattern.test(String(this.target.number))) return failureBy('invalid issue');
    if (this.stop.aborted) return failureBy(stoppedReason);
    const spec = mainUpdateConflictSession(this.target, files, reportPath);
    const ownFile = ownFilesOf(spec);
    if (files.some(ownFile))
      return failureBy("a clashing file is the conflict session's own file");
    this.ownFile = ownFile;
    mkdirSync(plansDir, { recursive: true });
    const unguarded = UnguardedFiles.keep(ownFile);
    const problem = await this.withLaneMetricsKept(() => this.runGuarded(spec, files)).catch(
      errorMessage,
    );
    const changes = putBackChanges(unguarded);
    const reason = joinedReasons([
      notPutBack(changes.notPutBack),
      problem ?? otherFilesChanged(changes.putBack, files),
    ]);
    return reason === null
      ? null
      : { reason, leftChanged: changes.notPutBack.length > 0 };
  }

  // runSessionAttempt records the session in the lane metrics file; this
  // session is no lane's, so the file is put back as it was.
  private async withLaneMetricsKept<T>(work: () => Promise<T>): Promise<T> {
    const metrics = laneMetricsPath(this.target.number);
    const saved = readSavedFile(metrics);
    try {
      return await work();
    } finally {
      putBack(metrics, saved);
    }
  }

  // Null once the session settled the files without breaking a rule.
  private async runGuarded(spec: SessionSpec, files: string[]): Promise<string | null> {
    const { number } = this.target;
    const snapshot = takeRepairSnapshot();
    const handle = standaloneHandle(number, spec.agent);
    const code = await runWatched(spec, handle, this.stop);
    const guard = checkRepair(snapshot, {
      issue: number,
      stage: guardStage,
      repair: guardRepair,
      allowedFiles: files,
    });
    removeRepairDiff(repairDiffPath(number, guardStage, guardRepair));
    if (guard.undone)
      return `the conflict session was undone: it ${guard.violations.join('; ')}`;
    const problem =
      (this.stop.aborted ? stoppedReason : null) ??
      sessionFailure(code, handle) ??
      otherFilesChanged(guard.changed, files);
    return problem === null ? null : `${problem}${undoSession(snapshot)}`;
  }
}

// <stop> aborts once the update is to stop: no session starts after it, and
// the running one is stopped and fails.
export function mainUpdateConflict(
  worktree: string,
  target: Issue,
  stop: AbortSignal = neverStopped,
): MainUpdateConflict {
  const session = new MainUpdateConflictSession(worktree, target, stop);
  return { resolve: session.resolve, isRunFile: session.isRunFile };
}
