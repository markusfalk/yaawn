import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { gitErrorReason, gitUnattended } from '../../../lib/yaawn-git.js';
import {
  type MainMergeConflict,
  type MainMergeLane,
  type MergeAbort,
  type ResolutionProblem,
  abortMerge,
  commitResolvedMerge,
  fetchMain,
  isBehindMain,
  mergeMain,
} from '../../../lib/yaawn-main-merge.js';
import {
  ensureNoOperationInProgress,
  withoutControlCharacters,
} from '../../../lib/yaawn-step-push.js';
import {
  type MetricsPush,
  pushMetricsChanges,
} from '../../yaawn-implement/scripts/metrics-commit.js';

// Brings the issue's branch up to date with the remote default branch, so
// /yaawn-verify verifies — and opens the pull request for — the code the
// merge into main will hold. It is the overnight run's main merge: the same
// fetch, the same run-made merge commit, the same guards (the issue's own
// worktree and branch, a clean tracked tree), and the same check of a
// resolved conflict. Pre-flight keeps a conflicting merge for the verify
// session to resolve — the overnight lane never runs again after verify —
// while finish aborts it.

// What happens to a merge that stops with conflicts: kept in progress for
// the session to resolve, or aborted at once.
export type ConflictHandling = 'keep' | 'abort';

// `main` names the remote default branch as `<remote>/<branch>`. A conflict's
// merge waits in the worktree for its resolution, or was aborted.
export type MainUpdate =
  | { kind: 'up-to-date' }
  | { kind: 'merged'; main: string; push: MetricsPush }
  | {
      kind: 'conflict';
      main: string;
      files: string[];
      merge: 'waiting' | MergeAbort;
    }
  | { kind: 'not-checked'; reason: string }
  | { kind: 'not-merged'; main: string; reason: string; inProgress: boolean };

export type MainResolution =
  | { kind: 'resolved'; main: string; files: string[]; push: MetricsPush }
  | { kind: 'none' }
  | ResolutionProblem
  | { kind: 'failed'; reason: string };

export type MainAbort = MergeAbort | { kind: 'none' };

interface SavedConflict extends MainMergeConflict {
  issue: number;
}

const remoteRefPrefix = 'refs/remotes/';
const remoteRefPattern = /^refs\/remotes\/[\w.][\w./-]*$/;
const commitPattern = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
const conflictFileName = 'yaawn-main-conflict.json';
const maxConflictBytes = 10 * 1024 * 1024;

const runnerOf = (lane: MainMergeLane) => lane.run ?? gitUnattended;

const oneLine = (text: string): string =>
  withoutControlCharacters(text).trim();

const shortRef = (ref: string): string => ref.slice(remoteRefPrefix.length);

// The message mergeMain gives its merge commit; a saved conflict naming any
// other is never committed.
const mergeMessageOf = (ref: string, issue: number): string =>
  `chore(yaawn): merge ${shortRef(ref)} for #${issue}`;

// Pushes the branch to its own upstream — never `-u`, never another branch,
// never a rebase that would replay main's commits. It commits nothing but
// pending metrics, so no file the developer left untracked is published.
const pushToUpstream = (lane: MainMergeLane): MetricsPush =>
  pushMetricsChanges(lane.worktree, 'verify', lane.issue, lane.mainCopyOf);

// --- the conflict kept for resolution

// In the worktree's own git folder: git status never shows it, no commit
// takes it, and it goes with the worktree.
const conflictPath = (lane: MainMergeLane): string =>
  path.resolve(
    lane.worktree,
    runnerOf(lane)([
      '-C',
      lane.worktree,
      'rev-parse',
      '--git-path',
      conflictFileName,
    ]).trim(),
  );

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

function isSnapshot(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const { head, index, untracked } = value as Record<string, unknown>;
  return (
    typeof head === 'string' &&
    commitPattern.test(head) &&
    isStringArray(index) &&
    isStringArray(untracked)
  );
}

function isSavedConflict(value: unknown, issue: number): value is SavedConflict {
  if (typeof value !== 'object' || value === null) return false;
  const saved = value as Record<string, unknown>;
  const { ref, files } = saved;
  return (
    saved.kind === 'conflict' &&
    saved.issue === issue &&
    typeof ref === 'string' &&
    remoteRefPattern.test(ref) &&
    !ref.includes('..') &&
    saved.message === mergeMessageOf(ref, issue) &&
    isStringArray(files) &&
    files.length > 0 &&
    isSnapshot(saved.snapshot)
  );
}

// Null when the record is missing, a symlink, too large, or malformed.
function readSavedConflict(file: string, issue: number): SavedConflict | null {
  try {
    if (!lstatSync(file).isFile()) return null;
    const descriptor = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      if (fstatSync(descriptor).size > maxConflictBytes) return null;
      const saved: unknown = JSON.parse(readFileSync(descriptor, 'utf-8'));
      return isSavedConflict(saved, issue) ? saved : null;
    } finally {
      closeSync(descriptor);
    }
  } catch {
    return null;
  }
}

// The saved merge is still the one in progress, on the HEAD it started from.
function mergeWaits(lane: MainMergeLane, conflict: MainMergeConflict): boolean {
  const run = runnerOf(lane);
  try {
    run(['-C', lane.worktree, 'rev-parse', '-q', '--verify', 'MERGE_HEAD']);
    return (
      run(['-C', lane.worktree, 'rev-parse', 'HEAD']).trim() ===
      conflict.snapshot.head
    );
  } catch {
    return false;
  }
}

function forgetConflict(lane: MainMergeLane): void {
  try {
    rmSync(conflictPath(lane), { force: true });
  } catch {
    // Nothing to forget: a record that cannot be found is never trusted.
  }
}

// Removed first, then "wx": a symlink planted at the path is never followed.
function savedForResolution(
  lane: MainMergeLane,
  conflict: MainMergeConflict,
): boolean {
  try {
    const file = conflictPath(lane);
    rmSync(file, { force: true });
    writeFileSync(file, `${JSON.stringify({ ...conflict, issue: lane.issue })}\n`, {
      flag: 'wx',
    });
    return true;
  } catch {
    return false;
  }
}

// The conflict pre-flight kept, while its merge still waits; a stale or
// unreadable record is dropped.
function pendingConflict(lane: MainMergeLane): MainMergeConflict | null {
  try {
    const saved = readSavedConflict(conflictPath(lane), lane.issue);
    if (saved !== null && mergeWaits(lane, saved)) return saved;
  } catch {
    // An unreadable git folder leaves nothing pending.
  }
  forgetConflict(lane);
  return null;
}

function abortConflict(lane: MainMergeLane): MergeAbort {
  const aborted = abortMerge(lane);
  if (aborted.kind === 'aborted') forgetConflict(lane);
  return aborted;
}

function settleConflict(
  lane: MainMergeLane,
  conflict: MainMergeConflict,
  onConflict: ConflictHandling,
): MainUpdate {
  const main = shortRef(conflict.ref);
  const { files } = conflict;
  if (onConflict === 'keep' && savedForResolution(lane, conflict))
    return { kind: 'conflict', main, files, merge: 'waiting' };
  return { kind: 'conflict', main, files, merge: abortConflict(lane) };
}

// --- bringing main in

function behindMain(lane: MainMergeLane, ref: string): boolean | string {
  try {
    return isBehindMain(lane, ref);
  } catch (error) {
    return oneLine(gitErrorReason(error));
  }
}

// A merge, rebase, or cherry-pick in the worktree: one mergeMain refused to
// start beside, or its own merge it could not abort. Never aborted here — it
// may hold the developer's own work.
function operationInProgress(lane: MainMergeLane): boolean {
  try {
    ensureNoOperationInProgress(lane.worktree, runnerOf(lane));
    return false;
  } catch {
    return true;
  }
}

// Fetches the remote default branch and, when the branch is behind it, merges
// it with a run-made merge commit and pushes the branch. A merge that stops
// with conflicts is kept for resolution or aborted, as `onConflict` says; a
// conflict kept earlier and still waiting is reported again, not merged anew.
export function updateFromMain(
  lane: MainMergeLane,
  onConflict: ConflictHandling,
): MainUpdate {
  const pending = pendingConflict(lane);
  if (pending !== null) return settleConflict(lane, pending, onConflict);
  const fetched = fetchMain(lane);
  if (fetched.kind === 'skip')
    return { kind: 'not-checked', reason: fetched.reason };
  const behind = behindMain(lane, fetched.ref);
  if (typeof behind === 'string') return { kind: 'not-checked', reason: behind };
  if (!behind) return { kind: 'up-to-date' };
  const main = shortRef(fetched.ref);
  const merge = mergeMain(lane, fetched.ref);
  switch (merge.kind) {
    case 'up-to-date':
      return { kind: 'up-to-date' };
    case 'merged':
      return { kind: 'merged', main, push: pushToUpstream(lane) };
    case 'conflict':
      return settleConflict(lane, merge, onConflict);
    case 'failed':
      return {
        kind: 'not-merged',
        main,
        reason: merge.reason,
        inProgress: operationInProgress(lane),
      };
  }
}

// Commits the kept merge once its conflicts are resolved — through the same
// check as the overnight run's conflict session: no conflict marker left in
// the conflicted files, no other file changed — and pushes the branch. A
// refused resolution leaves the merge waiting.
export function resolveMainConflict(lane: MainMergeLane): MainResolution {
  const conflict = pendingConflict(lane);
  if (conflict === null) return { kind: 'none' };
  const commit = commitResolvedMerge(lane, conflict);
  if (commit.kind !== 'committed') return commit;
  forgetConflict(lane);
  return {
    kind: 'resolved',
    main: shortRef(conflict.ref),
    files: conflict.files,
    push: pushToUpstream(lane),
  };
}

// Aborts the kept merge — never a merge this module did not keep.
export function abortMainConflict(lane: MainMergeLane): MainAbort {
  return pendingConflict(lane) === null ? { kind: 'none' } : abortConflict(lane);
}
