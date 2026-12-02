import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
} from 'node:fs';
import path from 'node:path';
import {
  type GitRunner,
  exitCodeOf,
  gitErrorReason,
  gitFetchUnattended,
  gitLsRemoteUnattended,
  gitUnattended,
} from './yaawn-git.js';
import { compareStrings } from './yaawn-sort.js';
import { upstreamRemote } from './yaawn-start-point.js';
import {
  StepPushFailure,
  ensureIssueWorktreeRoot,
  ensureNoSecretStaged,
  hasStagedChanges,
  issueBranchOf,
  issuePattern,
  safeIssueBranch,
  stageAll,
  withoutControlCharacters,
} from './yaawn-step-push.js';
import { mainCopy } from './yaawn-worktrees.js';

export interface MainMergeLane {
  worktree: string;
  issue: number;
  mainCopyOf?: () => string;
  run?: GitRunner;
  fetch?: (worktree: string, fetchArgs: string[]) => string;
  wait?: (ms: number) => void;
}

// A failed fetch still names the ref it was fetching when the remote and
// the branch were known.
export type MainFetch =
  | { kind: 'fetched'; ref: string }
  | { kind: 'skip'; reason: string; ref?: string };

export type LaneWorkCommit =
  | { kind: 'committed' }
  | { kind: 'nothing' }
  | { kind: 'failed'; reason: string };

export interface ConflictSnapshot {
  head: string;
  index: string[];
  untracked: string[];
}

export interface MainMergeConflict {
  kind: 'conflict';
  ref: string;
  files: string[];
  message: string;
  snapshot: ConflictSnapshot;
}

export type MainMerge =
  | { kind: 'up-to-date' }
  | { kind: 'merged' }
  | MainMergeConflict
  | { kind: 'failed'; reason: string };

export type ResolutionProblem =
  | { kind: 'markers-remain'; files: string[] }
  | { kind: 'other-files-changed'; files: string[] }
  | { kind: 'unreadable'; files: string[] };

export type ResolutionCheck = { kind: 'resolved' } | ResolutionProblem;

export type ResolvedMergeCommit =
  | { kind: 'committed' }
  | ResolutionProblem
  | { kind: 'failed'; reason: string };

export type MergeAbort =
  { kind: 'aborted' } | { kind: 'failed'; reason: string };

export type LeftoverMergeAbort = { kind: 'none' } | MergeAbort;

type MarkerScan = 'clean' | 'markers' | 'unreadable';

type AdvertisedHead = { kind: 'advertised'; name: string } | { kind: 'unknown' };

class MainMergeFailure extends Error {}

const branchNamePattern = /^\w[\w./-]*$/;
const remoteRefPattern = /^refs\/remotes\/[\w.][\w./-]*$/;
const refLockPattern = /cannot lock ref|unable to create '[^']*\.lock'/i;
const markerSizePattern = /^[1-9]\d{0,2}$/;
const defaultMarkerSize = 7;
const advertisedHeadPrefix = 'ref: refs/heads/';
const advertisedHeadSuffix = '\tHEAD';
export const remoteRefPrefix = 'refs/remotes/';
const notAnAncestor = 1;
const refMissing = 1;
const fetchAttempts = 3;
const fetchRetryDelayMs = 250;
const reasonLength = 200;
const filesNamedInLine = 5;
const maxScannedBytes = 10 * 1024 * 1024;

// The step lands in a commit message, so it is a plain lowercase name.
const laneStepPattern = /^[a-z][a-z-]{0,30}$/;
const defaultLaneStep = 'implement';

const laneWorkMessage = (step: string, issue: number): string =>
  `chore(yaawn): ${step} work before merging main for #${issue}`;

const mergeMessage = (ref: string, issue: number): string =>
  `chore(yaawn): merge ${ref.slice(remoteRefPrefix.length)} for #${issue}`;

const noRunFiles = (): boolean => false;

const sleep = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

const runnerOf = (lane: MainMergeLane): GitRunner => lane.run ?? gitUnattended;

const mainCopyPathOf = (lane: MainMergeLane): string =>
  (lane.mainCopyOf ?? mainCopy)();

const oneLine = (text: string): string =>
  withoutControlCharacters(text).trim().slice(0, reasonLength);

const reasonOf = (error: unknown): string =>
  oneLine(
    error instanceof StepPushFailure || error instanceof MainMergeFailure
      ? error.message
      : gitErrorReason(error),
  );

const failed = (error: unknown): { kind: 'failed'; reason: string } => ({
  kind: 'failed',
  reason: reasonOf(error),
});

const nulSeparated = (listed: string): string[] =>
  listed.split('\0').filter(Boolean);

const isBranchName = (name: string): boolean =>
  branchNamePattern.test(name) && !name.includes('..');

const validBranch = (name: string | null): string | null =>
  name !== null && isBranchName(name) ? name : null;

function ensureValidIssue(issue: number): void {
  if (!issuePattern.test(String(issue)))
    throw new MainMergeFailure('invalid issue');
}

export const isLaneStep = (step: string): boolean => laneStepPattern.test(step);

function ensureValidStep(step: string): void {
  if (!isLaneStep(step)) throw new MainMergeFailure('invalid step');
}

function ensureRemoteRef(ref: string): void {
  if (!remoteRefPattern.test(ref) || ref.includes('..'))
    throw new MainMergeFailure('unexpected remote ref');
}

function checkedOutBranch(folder: string, run: GitRunner): string | null {
  try {
    return run([
      '-C',
      folder,
      'symbolic-ref',
      '--quiet',
      '--short',
      'HEAD',
    ]).trim();
  } catch {
    return null;
  }
}

function remoteHeadBranch(
  worktree: string,
  remote: string,
  run: GitRunner,
): string | null {
  try {
    const name = run([
      '-C',
      worktree,
      'symbolic-ref',
      '--quiet',
      '--short',
      `refs/remotes/${remote}/HEAD`,
    ]).trim();
    return name.startsWith(`${remote}/`) ? name.slice(remote.length + 1) : null;
  } catch {
    return null;
  }
}

function advertisedHead(worktree: string, remote: string): AdvertisedHead {
  try {
    const listed = gitLsRemoteUnattended(worktree, [
      '--symref',
      '--',
      remote,
      'HEAD',
    ]);
    const symref = listed
      .split('\n')
      .find(
        (line) =>
          line.startsWith(advertisedHeadPrefix) &&
          line.endsWith(advertisedHeadSuffix),
      );
    return symref
      ? {
          kind: 'advertised',
          name: symref.slice(
            advertisedHeadPrefix.length,
            -advertisedHeadSuffix.length,
          ),
        }
      : { kind: 'unknown' };
  } catch {
    return { kind: 'unknown' };
  }
}

// The remote's advertised HEAD wins over the cached refs/remotes/<remote>/HEAD,
// which git never updates when the remote changes its default branch; the
// cached answers serve only when the remote does not tell.
function defaultBranchOf(
  lane: MainMergeLane,
  remote: string,
  mainCopyPath: string,
): string | null {
  const advertised = advertisedHead(lane.worktree, remote);
  if (advertised.kind === 'advertised') return validBranch(advertised.name);
  const run = runnerOf(lane);
  return (
    validBranch(remoteHeadBranch(lane.worktree, remote, run)) ??
    validBranch(checkedOutBranch(mainCopyPath, run))
  );
}

function isRefLockError(error: unknown): boolean {
  const stderr =
    typeof error === 'object' && error !== null && 'stderr' in error
      ? String(error.stderr)
      : '';
  const message = error instanceof Error ? error.message : String(error);
  return refLockPattern.test(`${stderr}\n${message}`);
}

function fetchWithRetry(
  lane: MainMergeLane,
  remote: string,
  branch: string,
): MainFetch {
  const ref = `${remoteRefPrefix}${remote}/${branch}`;
  ensureRemoteRef(ref);
  const fetch = lane.fetch ?? gitFetchUnattended;
  const wait = lane.wait ?? sleep;
  const fetchArgs = [
    '--quiet',
    '--no-tags',
    '--no-write-fetch-head',
    '--',
    remote,
    `+refs/heads/${branch}:${ref}`,
  ];
  for (let attempt = 1; ; attempt++) {
    try {
      fetch(lane.worktree, fetchArgs);
      return { kind: 'fetched', ref };
    } catch (error) {
      if (attempt >= fetchAttempts || !isRefLockError(error)) {
        return { kind: 'skip', reason: `fetch failed: ${reasonOf(error)}`, ref };
      }
      wait(fetchRetryDelayMs * attempt);
    }
  }
}

export function fetchMain(lane: MainMergeLane): MainFetch {
  try {
    const mainCopyPath = mainCopyPathOf(lane);
    const run = runnerOf(lane);
    const remote = upstreamRemote((args) => run(['-C', mainCopyPath, ...args]));
    if (remote === null) return { kind: 'skip', reason: 'no remote' };
    const branch = defaultBranchOf(lane, remote, mainCopyPath);
    if (branch === null) return { kind: 'skip', reason: 'no default branch' };
    return fetchWithRetry(lane, remote, branch);
  } catch (error) {
    return { kind: 'skip', reason: reasonOf(error) };
  }
}

function isAncestor(
  worktree: string,
  commit: string,
  descendant: string,
  run: GitRunner,
): boolean {
  try {
    run(['-C', worktree, 'merge-base', '--is-ancestor', commit, descendant]);
    return true;
  } catch (error) {
    if (exitCodeOf(error) === notAnAncestor) return false;
    throw error;
  }
}

const isAncestorOfHead = (
  worktree: string,
  commit: string,
  run: GitRunner,
): boolean => isAncestor(worktree, commit, 'HEAD', run);

export function isBehindMain(lane: MainMergeLane, ref: string): boolean {
  ensureRemoteRef(ref);
  return !isAncestorOfHead(lane.worktree, ref, runnerOf(lane));
}

// A branch without own commits is an ancestor of main and can fast-forward.
export function hasOwnCommits(lane: MainMergeLane, ref: string): boolean {
  ensureRemoteRef(ref);
  return !isAncestor(lane.worktree, 'HEAD', ref, runnerOf(lane));
}

function commitWithMessage(
  worktree: string,
  message: string,
  run: GitRunner,
): void {
  try {
    run(['-C', worktree, 'commit', '-q', '-m', message]);
  } catch (error) {
    throw new MainMergeFailure(`commit failed: ${gitErrorReason(error)}`);
  }
}

export function commitLaneWork(
  lane: MainMergeLane,
  step: string = defaultLaneStep,
): LaneWorkCommit {
  try {
    ensureValidIssue(lane.issue);
    ensureValidStep(step);
    const run = runnerOf(lane);
    safeIssueBranch(lane.worktree, lane.issue, mainCopyPathOf(lane), run);
    stageAll(lane.worktree, run);
    ensureNoSecretStaged(lane.worktree, run);
    if (!hasStagedChanges(lane.worktree, run)) return { kind: 'nothing' };
    commitWithMessage(lane.worktree, laneWorkMessage(step, lane.issue), run);
    return { kind: 'committed' };
  } catch (error) {
    return failed(error);
  }
}

function ensureCleanTrackedTree(worktree: string, run: GitRunner): void {
  const changes = run([
    '-C',
    worktree,
    'status',
    '--porcelain',
    '-z',
    '--untracked-files=no',
  ]);
  if (changes !== '')
    throw new MainMergeFailure('uncommitted changes in the worktree');
}

const headOf = (worktree: string, run: GitRunner): string =>
  run(['-C', worktree, 'rev-parse', 'HEAD']).trim();

function mergeInProgress(worktree: string, run: GitRunner): boolean {
  try {
    run(['-C', worktree, 'rev-parse', '-q', '--verify', 'MERGE_HEAD']);
    return true;
  } catch (error) {
    if (exitCodeOf(error) === refMissing) return false;
    throw error;
  }
}

const conflictedFiles = (worktree: string, run: GitRunner): string[] =>
  nulSeparated(
    run(['-C', worktree, 'diff', '--name-only', '--diff-filter=U', '-z']),
  );

const pathOfIndexEntry = (entry: string): string =>
  entry.slice(entry.indexOf('\t') + 1);

const indexEntriesExcept = (
  worktree: string,
  files: string[],
  run: GitRunner,
): string[] =>
  nulSeparated(run(['-C', worktree, 'ls-files', '-s', '-z'])).filter(
    (entry) => !files.includes(pathOfIndexEntry(entry)),
  );

const untrackedFiles = (worktree: string, run: GitRunner): string[] =>
  nulSeparated(
    run(['-C', worktree, 'ls-files', '--others', '--exclude-standard', '-z']),
  );

const snapshotOf = (
  worktree: string,
  head: string,
  files: string[],
  run: GitRunner,
): ConflictSnapshot => ({
  head,
  index: indexEntriesExcept(worktree, files, run),
  untracked: untrackedFiles(worktree, run),
});

function abortIn(worktree: string, run: GitRunner): MergeAbort {
  try {
    run(['-C', worktree, 'merge', '--abort']);
    return { kind: 'aborted' };
  } catch (error) {
    return failed(error);
  }
}

function mergeFailure(
  worktree: string,
  error: unknown,
  run: GitRunner,
): MainMergeFailure {
  const reason = `merge failed: ${gitErrorReason(error)}`;
  if (!mergeInProgress(worktree, run)) return new MainMergeFailure(reason);
  const aborted = abortIn(worktree, run).kind === 'aborted';
  return new MainMergeFailure(
    aborted ? `${reason}, merge aborted` : `${reason}, merge not aborted`,
  );
}

function mergeOrConflict(
  worktree: string,
  ref: string,
  message: string,
  run: GitRunner,
): MainMerge {
  const head = headOf(worktree, run);
  try {
    run([
      '-C',
      worktree,
      'merge',
      '--no-ff',
      '--no-edit',
      '--no-autostash',
      '-q',
      '-m',
      message,
      ref,
    ]);
    return { kind: 'merged' };
  } catch (error) {
    const files = conflictedFiles(worktree, run);
    if (files.length > 0 && mergeInProgress(worktree, run)) {
      return {
        kind: 'conflict',
        ref,
        files,
        message,
        snapshot: snapshotOf(worktree, head, files, run),
      };
    }
    throw mergeFailure(worktree, error, run);
  }
}

function fastForward(worktree: string, ref: string, run: GitRunner): MainMerge {
  try {
    run(['-C', worktree, 'merge', '--ff-only', '--no-autostash', '-q', ref]);
    return { kind: 'merged' };
  } catch (error) {
    throw new MainMergeFailure(`fast-forward failed: ${gitErrorReason(error)}`);
  }
}

// Every guard runs before the merge, the first git write.
function guardedMerge(
  lane: MainMergeLane,
  ref: string,
  merge: (run: GitRunner) => MainMerge,
): MainMerge {
  try {
    ensureValidIssue(lane.issue);
    ensureRemoteRef(ref);
    const run = runnerOf(lane);
    safeIssueBranch(lane.worktree, lane.issue, mainCopyPathOf(lane), run);
    ensureCleanTrackedTree(lane.worktree, run);
    if (isAncestorOfHead(lane.worktree, ref, run))
      return { kind: 'up-to-date' };
    return merge(run);
  } catch (error) {
    return failed(error);
  }
}

export const mergeMain = (lane: MainMergeLane, ref: string): MainMerge =>
  guardedMerge(lane, ref, (run) =>
    mergeOrConflict(lane.worktree, ref, mergeMessage(ref, lane.issue), run),
  );

export const fastForwardMain = (lane: MainMergeLane, ref: string): MainMerge =>
  guardedMerge(lane, ref, (run) => fastForward(lane.worktree, ref, run));

const isRelativeInside = (file: string): boolean =>
  file !== '' &&
  !file.includes('\0') &&
  !path.isAbsolute(file) &&
  !file.split(/[\\/]/).includes('..');

const isInside = (root: string, folder: string): boolean =>
  folder === root || folder.startsWith(`${root}${path.sep}`);

function readWithoutFollowing(file: string): string | null {
  const descriptor = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stats = fstatSync(descriptor);
    if (!stats.isFile() || stats.size > maxScannedBytes) return null;
    return readFileSync(descriptor, 'utf-8');
  } finally {
    closeSync(descriptor);
  }
}

const isMissing = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  error.code === 'ENOENT';

// The size git writes markers with, from the file's conflict-marker-size
// attribute; an unset or malformed value means git's default.
function markerSizeOf(root: string, file: string, run: GitRunner): number {
  const [, , value] = nulSeparated(
    run(['-C', root, 'check-attr', '-z', 'conflict-marker-size', '--', file]),
  );
  return value !== undefined && markerSizePattern.test(value)
    ? Number(value)
    : defaultMarkerSize;
}

// Longer markers count too: git lengthens them for conflicts nested in a
// recursive merge base. `|||||||` is the diff3/zdiff3 base marker.
const conflictMarkerPatternOf = (size: number): RegExp =>
  new RegExp(
    `^(?:<{${size},}|\\|{${size},}|={${size},}|>{${size},})(?:[ \\t]|\\r?$)`,
    'm',
  );

function scanForMarkers(root: string, file: string, run: GitRunner): MarkerScan {
  if (!isRelativeInside(file)) return 'unreadable';
  const full = path.join(root, file);
  try {
    if (!lstatSync(full).isFile()) return 'unreadable';
    if (!isInside(root, realpathSync(path.dirname(full)))) return 'unreadable';
    const content = readWithoutFollowing(full);
    if (content === null) return 'unreadable';
    const markers = conflictMarkerPatternOf(markerSizeOf(root, file, run));
    return markers.test(content) ? 'markers' : 'clean';
  } catch (error) {
    return isMissing(error) ? 'clean' : 'unreadable';
  }
}

const symmetricDifference = (before: string[], after: string[]): string[] => [
  ...before.filter((entry) => !after.includes(entry)),
  ...after.filter((entry) => !before.includes(entry)),
];

const changedAgainstIndex = (worktree: string, run: GitRunner): string[] =>
  nulSeparated(run(['-C', worktree, 'diff', '--name-only', '-z']));

function otherChangedFiles(
  worktree: string,
  conflict: MainMergeConflict,
  isRunFile: (file: string) => boolean,
  run: GitRunner,
): string[] {
  const { snapshot, files } = conflict;
  const indexChanges = symmetricDifference(
    snapshot.index,
    indexEntriesExcept(worktree, files, run),
  ).map(pathOfIndexEntry);
  const newFiles = untrackedFiles(worktree, run).filter(
    (file) => !snapshot.untracked.includes(file),
  );
  const changed = [
    ...indexChanges,
    ...changedAgainstIndex(worktree, run),
    ...newFiles,
  ];
  return [...new Set(changed)]
    .filter((file) => !files.includes(file) && !isRunFile(file))
    .sort(compareStrings);
}

const filesScannedAs = (
  scans: { file: string; scan: MarkerScan }[],
  wanted: MarkerScan,
): string[] =>
  scans.filter(({ scan }) => scan === wanted).map(({ file }) => file);

export function checkResolution(
  lane: MainMergeLane,
  conflict: MainMergeConflict,
  isRunFile: (file: string) => boolean = noRunFiles,
): ResolutionCheck {
  const root = realpathSync(lane.worktree);
  const run = runnerOf(lane);
  const scans = conflict.files.map((file) => ({
    file,
    scan: scanForMarkers(root, file, run),
  }));
  const unreadable = filesScannedAs(scans, 'unreadable');
  if (unreadable.length > 0) return { kind: 'unreadable', files: unreadable };
  const markers = filesScannedAs(scans, 'markers');
  if (markers.length > 0) return { kind: 'markers-remain', files: markers };
  const others = otherChangedFiles(lane.worktree, conflict, isRunFile, run);
  if (others.length > 0) return { kind: 'other-files-changed', files: others };
  return { kind: 'resolved' };
}

function ensureSameMerge(
  worktree: string,
  conflict: MainMergeConflict,
  run: GitRunner,
): void {
  if (
    !mergeInProgress(worktree, run) ||
    headOf(worktree, run) !== conflict.snapshot.head
  ) {
    throw new MainMergeFailure('the merge is no longer in progress');
  }
}

function stageResolvedFiles(
  worktree: string,
  files: string[],
  run: GitRunner,
): void {
  run(['--literal-pathspecs', '-C', worktree, 'add', '-A', '--', ...files]);
  if (conflictedFiles(worktree, run).length > 0)
    throw new MainMergeFailure('conflicted files remain unmerged');
}

export function commitResolvedMerge(
  lane: MainMergeLane,
  conflict: MainMergeConflict,
  isRunFile: (file: string) => boolean = noRunFiles,
): ResolvedMergeCommit {
  try {
    ensureValidIssue(lane.issue);
    const run = runnerOf(lane);
    const mainCopyPath = mainCopyPathOf(lane);
    ensureIssueWorktreeRoot(lane.worktree, mainCopyPath, run);
    issueBranchOf(lane.worktree, lane.issue, mainCopyPath, run);
    ensureSameMerge(lane.worktree, conflict, run);
    const check = checkResolution(lane, conflict, isRunFile);
    if (check.kind !== 'resolved') return check;
    stageResolvedFiles(lane.worktree, conflict.files, run);
    commitWithMessage(lane.worktree, conflict.message, run);
    return { kind: 'committed' };
  } catch (error) {
    return failed(error);
  }
}

export function abortMerge(lane: MainMergeLane): MergeAbort {
  try {
    const run = runnerOf(lane);
    ensureIssueWorktreeRoot(lane.worktree, mainCopyPathOf(lane), run);
    return abortIn(lane.worktree, run);
  } catch (error) {
    return failed(error);
  }
}

// The read-only check comes first, so a run outside an issue worktree with
// no merge in progress finds nothing to do; an abort is guarded.
export function abortLeftoverMerge(lane: MainMergeLane): LeftoverMergeAbort {
  try {
    const run = runnerOf(lane);
    if (!mergeInProgress(lane.worktree, run)) return { kind: 'none' };
    ensureIssueWorktreeRoot(lane.worktree, mainCopyPathOf(lane), run);
    return abortIn(lane.worktree, run);
  } catch (error) {
    return failed(error);
  }
}

export function filesInOneLine(files: string[]): string {
  const named = files.slice(0, filesNamedInLine).map(oneLine).join(', ');
  const more = files.length - filesNamedInLine;
  return more > 0 ? `${named}, and ${more} more` : named;
}
