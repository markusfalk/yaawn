import { errorMessage } from '../../../lib/yaawn-errors.js';
import type { Issue } from '../../../lib/yaawn-issues.js';
import {
  type MainMergeConflict,
  type MainMergeLane,
  type ResolvedMergeCommit,
  abortLeftoverMerge,
  abortMerge,
  commitLaneWork,
  commitResolvedMerge,
  fetchMain,
  filesInOneLine,
  isBehindMain,
  mergeMain,
} from '../../../lib/yaawn-main-merge.js';
import { plansDir, progressPath } from '../../../lib/yaawn-paths.js';
import { reviewBase } from './review-diff.js';
import { withoutControlCharacters } from '../../../lib/yaawn-step-push.js';
import { filesToChange } from './groups.js';
import { putBack, readSavedFile } from './guarded-repair.js';
import {
  InstalledPayloadWatch,
  recordInstalledChecks,
} from './installed-changes.js';
import {
  type RepairSnapshot,
  checkRepair,
  restoreRepairSnapshot,
  takeRepairSnapshot,
} from './repair-guard.js';
import type { MainSyncOutcome } from './repair-loop.js';
import {
  type ConflictStage,
  reviewReportPath,
  reviewStatePath,
} from './session-files.js';
import {
  type SessionHandle,
  type SessionSpec,
  conflictSession,
} from './session-specs.js';
import { recordExitCode, runSession } from './sessions.js';
import { recordBlocker } from './unblock.js';

// Brings the remote default branch into the issue branch after a failed try
// of the implement, fix, or verify stage, before a repair session: a fetch
// that shows the branch behind commits the lane's work and merges with a
// run-made merge commit, so the stage reruns on a branch that holds main's
// fixes. A merge that stops with conflicts gets one conflict session, under
// the repair guard, that may edit only the conflicted files; the run then
// checks and commits the merge, or undoes the session's changes, aborts the
// merge, and fails the stage naming the files (fails closed). No remote or a failed fetch skips the check that
// time. The lane is the working directory, the issue's own worktree.

// The base the review and summary diff against: where the lane's branch
// split from the freshly fetched default branch. A failed fetch keeps the
// default branch as last fetched: an older main only adds to the diff,
// while HEAD would leave the lane's committed work out. Without a remote,
// or a ref ever fetched, it is HEAD; it never fails the stage.
export function reviewBaseOf(handle: SessionHandle): string {
  const fetched = fetchMain({
    worktree: process.cwd(),
    issue: handle.laneIssue,
  });
  return reviewBase(fetched.ref ?? null);
}

export type MainSyncEnd = 'skipped' | 'merged' | 'resolved' | 'failed';

// Why a lane's merge ran, as its conflict session reads it (#164).
export const laneConflictReason =
  "A stage of the issue failed, and its branch was behind the project's default branch. The run merged the remote default branch into the issue branch.";

// A stage file's content before the session; null when it did not exist.
interface SavedStageFile {
  file: string;
  content: string | null;
}

// Taken before a conflict session: the guard's snapshot and the installed
// yaawn file watch, which also sees ignored installed files.
interface ConflictSnapshots {
  snapshot: RepairSnapshot;
  watch: InstalledPayloadWatch;
}

// What the run itself writes while a conflict session runs (transcripts,
// usage, the lane metrics, the guard's diff) — never the session's change.
const runFileDirs = [`${plansDir}/`, '.yaawn/metrics/'];

// Why the run could not commit the merge, as part of one tail line.
function resolutionProblem(commit: ResolvedMergeCommit): string | null {
  switch (commit.kind) {
    case 'committed':
      return null;
    case 'markers-remain':
      return `conflict markers remain in ${filesInOneLine(commit.files)}`;
    case 'other-files-changed':
      return `the conflict session changed other files: ${filesInOneLine(commit.files)}`;
    case 'unreadable':
      return `the run could not read ${filesInOneLine(commit.files)}`;
    case 'failed':
      return `the merge commit failed: ${commit.reason}`;
  }
}

export class BehindMainCheck {
  // Counts this stage's conflict sessions and names each one.
  private conflicts = 0;
  private readonly stage: ConflictStage;
  private readonly target: Issue;
  private readonly tail: string[];
  private readonly handle: SessionHandle;
  // The files the stage's outcome is read from: a conflict session must
  // never change them, though they live among the run's files.
  private readonly stageFiles: string[];

  constructor(
    stage: ConflictStage,
    target: Issue,
    tail: string[],
    handle: SessionHandle,
  ) {
    this.stage = stage;
    this.target = target;
    this.tail = tail;
    this.handle = handle;
    this.stageFiles = [
      progressPath(target.number),
      reviewReportPath(target.number),
      reviewStatePath(target.number),
    ];
  }

  // The repair loop's syncMain: a failure stops the stage with <stop>.
  async sync<StopReason>(
    conflictSession: number | null,
    stop: StopReason,
  ): Promise<MainSyncOutcome<StopReason>> {
    const end = await this.bringInMain(conflictSession, true);
    return end === 'failed' ? { end: 'stopped', reason: stop } : { end };
  }

  // Brings main in before the stage's first try, so the stage — and the
  // record the verify stage leaves — runs on the code the pull request will
  // hold. A conflict gets its conflict session, numbered <conflictSession>,
  // as in sync; one it leaves unresolved is aborted and named but fails
  // nothing: /yaawn-verify's pre-flight merges main again and resolves it.
  // Only a merge that could not be aborted fails the stage.
  async bringInFirst(conflictSession: number): Promise<MainSyncEnd> {
    return this.bringInMain(conflictSession, false);
  }

  private readonly isRunFile = (file: string): boolean =>
    runFileDirs.some((dir) => file.startsWith(dir)) &&
    !this.stageFiles.includes(file);

  private lane(): MainMergeLane {
    return { worktree: process.cwd(), issue: this.handle.laneIssue };
  }

  // <required>: a conflict no session resolves fails the stage.
  private async bringInMain(
    conflictSession: number | null,
    required: boolean,
  ): Promise<MainSyncEnd> {
    const lane = this.lane();
    const fetched = fetchMain(lane);
    if (fetched.kind === 'skip') {
      if (fetched.reason !== 'no remote')
        this.note(`main not checked: ${fetched.reason}`);
      return 'skipped';
    }
    if (!this.isBehind(lane, fetched.ref)) return 'skipped';
    const work = commitLaneWork(lane);
    if (work.kind === 'failed') {
      this.note(`main not merged: committing the lane's work failed: ${work.reason}`);
      return 'skipped';
    }
    const merge = mergeMain(lane, fetched.ref);
    if (merge.kind === 'up-to-date') return 'skipped';
    if (merge.kind === 'merged') {
      this.note('merged main into the branch; the stage runs again');
      return 'merged';
    }
    if (merge.kind === 'failed') return this.mergeFailed(lane, merge.reason);
    return this.resolve(lane, merge, conflictSession, required);
  }

  private isBehind(lane: MainMergeLane, ref: string): boolean {
    try {
      return isBehindMain(lane, ref);
    } catch (error) {
      this.note(`main not checked: ${this.oneLine(errorMessage(error))}`);
      return false;
    }
  }

  // mergeMain aborts a merge that failed without conflicts itself; one still
  // in progress must not stay under the next repair session.
  private mergeFailed(lane: MainMergeLane, reason: string): MainSyncEnd {
    const leftover = abortLeftoverMerge(lane);
    if (leftover.kind !== 'failed') {
      this.note(`main not merged: ${reason}`);
      return 'skipped';
    }
    this.tail.push(
      `${this.stage} failed: merging main failed: ${reason}; the merge could not be aborted: ${leftover.reason}`,
    );
    return 'failed';
  }

  // One conflict session, numbered <session> among the stage's repair
  // sessions; without one left, the merge is aborted at once.
  private async resolve(
    lane: MainMergeLane,
    conflict: MainMergeConflict,
    session: number | null,
    required: boolean,
  ): Promise<MainSyncEnd> {
    const files = filesInOneLine(conflict.files);
    if (session === null)
      return this.abandon(lane, conflict, 'no repair session left to resolve them', required);
    this.conflicts += 1;
    const spec = conflictSession(
      this.target,
      this.stage,
      this.conflicts,
      conflict.files,
      laneConflictReason,
    );
    let problem: string | null;
    try {
      problem = await this.runConflictSession(spec, session, lane, conflict);
    } catch (error) {
      problem = this.oneLine(errorMessage(error));
    }
    if (problem !== null) return this.abandon(lane, conflict, problem, required);
    this.note(`${spec.label} resolved the conflicts with main in ${files}; the run committed the merge`);
    return 'resolved';
  }

  // Null once the run committed the merge; else why it could not, with the
  // session's changes undone first: aborting the merge alone keeps unstaged
  // edits to files outside the merge and every file the session added.
  private async runConflictSession(
    spec: SessionSpec,
    session: number,
    lane: MainMergeLane,
    conflict: MainMergeConflict,
  ): Promise<string | null> {
    const saved: SavedStageFile[] = this.stageFiles.map((file) => ({
      file,
      content: readSavedFile(file),
    }));
    const snapshot = takeRepairSnapshot();
    const watch = InstalledPayloadWatch.start(`${this.stage} conflict`);
    let problem: string | null;
    try {
      problem = await this.resolveInSession(spec, session, lane, conflict, {
        snapshot,
        watch,
      });
    } catch (error) {
      problem = this.oneLine(errorMessage(error));
    }
    return problem === null
      ? null
      : `${problem}${this.undoSession(snapshot, saved)}`;
  }

  private async resolveInSession(
    spec: SessionSpec,
    session: number,
    lane: MainMergeLane,
    conflict: MainMergeConflict,
    { snapshot, watch }: ConflictSnapshots,
  ): Promise<string | null> {
    const code = await runSession(spec, this.tail, this.handle);
    recordExitCode(code, `${spec.label} session`, this.tail);
    const guard = checkRepair(snapshot, {
      issue: this.target.number,
      stage: this.stage,
      repair: session,
      allowedFiles: filesToChange(this.target).files,
    });
    if (guard.undone)
      return `the conflict session was undone: it ${guard.violations.join('; ')}`;
    if (code === null) return 'the conflict session did not complete';
    // Read while MERGE_HEAD still names main's side; kept only once the
    // merge is committed, since an undone session leaves nothing changed.
    const installed = watch.finishConflict('MERGE_HEAD');
    const problem = resolutionProblem(
      commitResolvedMerge(lane, conflict, this.isRunFile),
    );
    if (problem === null)
      recordInstalledChecks(this.handle, this.target, installed);
    return problem;
  }

  // Puts the worktree, the real index (unmerged entries included), and the
  // stage files back to before the session, so the merge abort that follows
  // leaves none of its changes. Only files the session added are removed.
  // "" once undone; else why not, as part of one tail line.
  private undoSession(snapshot: RepairSnapshot, saved: SavedStageFile[]): string {
    try {
      restoreRepairSnapshot(snapshot);
      saved.forEach(({ file, content }) => putBack(file, content));
      return '';
    } catch (error) {
      return `; the session's changes could not be undone: ${this.oneLine(errorMessage(error))}`;
    }
  }

  private abandon(
    lane: MainMergeLane,
    conflict: MainMergeConflict,
    why: string,
    required: boolean,
  ): MainSyncEnd {
    const aborted = abortMerge(lane);
    const merge =
      aborted.kind === 'aborted'
        ? 'the merge was aborted'
        : `the merge could not be aborted: ${aborted.reason}`;
    if (!required && aborted.kind === 'aborted') {
      this.note(
        `main not merged: conflicts in ${filesInOneLine(conflict.files)} — ${why}; ${merge}; /yaawn-verify resolves them`,
      );
      return 'skipped';
    }
    this.tail.push(
      `${this.stage} failed: merging main conflicts in ${filesInOneLine(conflict.files)} — ${why}; ${merge}`,
    );
    recordBlocker(this.handle, this.target.number, {
      kind: 'conflict',
      files: conflict.files,
      ref: conflict.ref,
      aborted: aborted.kind === 'aborted',
    });
    return 'failed';
  }

  private note(line: string): void {
    this.tail.push(`${this.stage}: ${line}`);
  }

  private oneLine(text: string): string {
    return withoutControlCharacters(text).trim();
  }
}
