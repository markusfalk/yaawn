import { realpathSync } from 'node:fs';
import path from 'node:path';
import {
  type OutcomeKind,
  type OutcomeMetric,
  appendIssueOutcome,
  metricsDir,
} from './metrics.js';
import {
  exitCodeOf,
  gitErrorReason,
  gitPushUnattended,
  gitUnattended,
} from '../../../lib/yaawn-git.js';
import { issuePattern, stepPattern } from '../../../lib/yaawn-step-push.js';
import { mainCopy } from '../../../lib/yaawn-worktrees.js';

// Commits the pending .yaawn/metrics changes of the copy a workflow step ran
// in, at the step's end, and pushes its branch to the upstream. The commit
// holds metrics-folder files only, never lands on the main copy, and never
// fails the step: any problem yields one redacted warning line, printed here
// for a step's metrics and returned to the caller for an outcome or a
// recovery, so the caller can fold it into its own single warning.

// `failure` is null when the metrics are pushed or the copy is skipped
// quietly; otherwise it holds the redacted reason.
export interface MetricsPush {
  pushed: boolean;
  failure: string | null;
}

const outcomeNames: Record<OutcomeKind, string> = {
  pr: 'pull request outcome',
  deploy: 'deploy outcome',
  'value-class': 'value class outcome',
  issue: 'issue outcome',
};

function stepCommitMessage(step: string, issue?: number): string[] {
  if (issue === undefined) return [`chore(yaawn): record ${step} usage`];
  return [`chore(yaawn): record ${step} usage for #${issue}`, `refs #${issue}`];
}

// The kind is looked up, never interpolated: an outcome whose append failed
// validation must not shape the commit message.
function outcomeCommitMessage(kind: string, issue: number): string[] {
  const name = Object.hasOwn(outcomeNames, kind) ? outcomeNames[kind as OutcomeKind] : 'outcome';
  return [`chore(yaawn): record ${name} for #${issue}`, `refs #${issue}`];
}

function pendingMetricsCommitMessage(issue: number): string[] {
  return [`chore(yaawn): record pending metrics for #${issue}`, `refs #${issue}`];
}

const realPath = (dir: string): string => realpathSync(path.resolve(dir));

const onUpstream: MetricsPush = { pushed: true, failure: null };
const skippedQuietly: MetricsPush = { pushed: false, failure: null };

const failed = (action: 'commit' | 'push', reason: string): MetricsPush => ({
  pushed: false,
  failure: `auto-${action} skipped (${reason})`,
});

function warnOnFailure({ pushed, failure }: MetricsPush): boolean {
  if (failure !== null) console.error(`metrics-commit: ${failure}`);
  return pushed;
}

const invalidIssue = (issue: number | undefined): boolean =>
  issue !== undefined && !issuePattern.test(String(issue));

function invalidInput(step: string, issue: number | undefined): string | null {
  if (!stepPattern.test(step)) return 'invalid step';
  if (invalidIssue(issue)) return 'invalid issue';
  return null;
}

// A folder inside another repository must never commit to that repository.
function isWorktreeRoot(worktree: string): boolean {
  const toplevel = gitUnattended(['-C', worktree, 'rev-parse', '--show-toplevel']).trim();
  return realPath(toplevel) === worktree;
}

function hasStagedMetrics(worktree: string): boolean {
  try {
    gitUnattended(['-C', worktree, 'diff', '--cached', '--quiet', '--', metricsDir]);
    return false;
  } catch (error) {
    if (exitCodeOf(error) === 1) return true;
    throw error;
  }
}

function commitPendingMetrics(worktree: string, message: readonly string[]): void {
  // An explicit untracked mode keeps a new metrics log visible when the
  // repository sets status.showUntrackedFiles=no.
  const status = gitUnattended([
    '-C',
    worktree,
    'status',
    '--porcelain',
    '--untracked-files=normal',
    '--',
    metricsDir,
  ]);
  if (status.trim() === '') return;
  gitUnattended(['-C', worktree, 'add', '--', metricsDir]);
  if (!hasStagedMetrics(worktree)) return;
  const messageArgs = message.flatMap((part) => ['-m', part]);
  gitUnattended(['-C', worktree, 'commit', '-q', ...messageArgs, '--', metricsDir]);
}

// The pathspec on every git command keeps the human's other changes, staged
// or not, out of the commit. Returns the worktree root once committed, or
// why the copy is skipped: the main copy quietly, anything else with its
// failure.
function committedWorktree(
  worktree: string,
  message: readonly string[],
  mainCopyOf: () => string,
): string | MetricsPush {
  try {
    const target = realPath(worktree);
    if (target === realPath(mainCopyOf())) return skippedQuietly;
    if (!isWorktreeRoot(target)) return failed('commit', 'not a worktree root');
    commitPendingMetrics(target, message);
    return target;
  } catch (error) {
    return failed('commit', gitErrorReason(error));
  }
}

interface Upstream {
  remote: string;
  ref: string;
}

function currentBranchRef(worktree: string): string {
  try {
    return gitUnattended(['-C', worktree, 'symbolic-ref', '--quiet', 'HEAD']).trim();
  } catch (error) {
    if (exitCodeOf(error) === 1) throw new Error('detached HEAD');
    throw error;
  }
}

function upstreamOf(worktree: string): Upstream {
  const [remote = '', ref = ''] = gitUnattended([
    '-C',
    worktree,
    'for-each-ref',
    '--format=%(upstream:remotename)%00%(upstream:remoteref)',
    currentBranchRef(worktree),
  ])
    .trim()
    .split('\0');
  if (remote === '' || ref === '') throw new Error('no upstream branch');
  return { remote, ref };
}

// One unattended push of the current branch to its own upstream on every
// attempt: the local tracking ref may be stale, so only the remote's answer
// counts as pushed. Never `push -u`, never another branch. A rejected,
// failed, or timed-out push returns its redacted reason.
function pushedToUpstream(worktree: string): MetricsPush {
  try {
    const upstream = upstreamOf(worktree);
    gitPushUnattended(worktree, ['--quiet', '--', upstream.remote, `HEAD:${upstream.ref}`]);
    return onUpstream;
  } catch (error) {
    return failed('push', gitErrorReason(error));
  }
}

function commitAndPush(
  worktree: string,
  message: readonly string[],
  mainCopyOf: () => string,
): MetricsPush {
  const target = committedWorktree(worktree, message, mainCopyOf);
  return typeof target === 'string' ? pushedToUpstream(target) : target;
}

// Commits and pushes like commitMetricsChanges, but leaves the one warning
// for a failure to the caller.
export function pushMetricsChanges(
  worktree: string,
  step: string,
  issue?: number,
  mainCopyOf: () => string = mainCopy,
): MetricsPush {
  const invalid = invalidInput(step, issue);
  if (invalid) return failed('commit', invalid);
  return commitAndPush(worktree, stepCommitMessage(step, issue), mainCopyOf);
}

// Returns true once the metrics changes are committed and the branch is on
// its upstream; false when the copy was skipped or a warning was printed.
export function commitMetricsChanges(
  worktree: string,
  step: string,
  issue?: number,
  mainCopyOf: () => string = mainCopy,
): boolean {
  return warnOnFailure(pushMetricsChanges(worktree, step, issue, mainCopyOf));
}

export interface RecordedOutcome extends MetricsPush {
  logPath: string;
}

function commitOutcome(
  worktree: string,
  issue: number,
  kind: string,
  mainCopyOf: () => string,
): MetricsPush {
  if (invalidIssue(issue)) return failed('commit', 'invalid issue');
  return commitAndPush(worktree, outcomeCommitMessage(kind, issue), mainCopyOf);
}

// The one seam every outcome writer records through: appends the outcome to
// the issue's metrics log, then commits and pushes it, and leaves the one
// warning for a failure to the caller. The commit and push run even when the
// append throws, so a line an earlier run left behind is still pushed; the
// append's error is rethrown afterwards and stands for the whole recording.
export function recordIssueOutcome(
  worktree: string,
  issue: number,
  outcome: OutcomeMetric,
  mainCopyOf: () => string = mainCopy,
): RecordedOutcome {
  let logPath: string;
  try {
    logPath = appendIssueOutcome(worktree, issue, outcome);
  } catch (error) {
    commitOutcome(worktree, issue, outcome.kind, mainCopyOf);
    throw error;
  }
  return { logPath, ...commitOutcome(worktree, issue, outcome.kind, mainCopyOf) };
}

const touchesMetricsOnly = (paths: readonly string[]): boolean =>
  paths.length > 0 && paths.every((file) => file.startsWith(`${metricsDir}/`));

function hasUpstream(worktree: string): boolean {
  const upstream = gitUnattended([
    '-C',
    worktree,
    'for-each-ref',
    '--format=%(upstream)',
    currentBranchRef(worktree),
  ]);
  return upstream.trim() !== '';
}

function hasUnpushedMerge(worktree: string): boolean {
  const merges = gitUnattended(['-C', worktree, 'rev-list', '--count', '--min-parents=2', '@{u}..HEAD']);
  return merges.trim() !== '0';
}

// One entry per unpushed commit: the paths it touches. A path git quotes
// never matches the metrics prefix.
function unpushedCommitPaths(worktree: string): string[][] {
  const log = gitUnattended([
    '-C',
    worktree,
    'log',
    '--no-show-signature',
    '--format=%x00',
    '--name-only',
    '--no-renames',
    '@{u}..HEAD',
  ]);
  return log
    .split('\0')
    .slice(1)
    .map((names) => names.split('\n').filter((name) => name !== ''));
}

const keptLocally = failed(
  'push',
  'unpushed commits outside the metrics folder; metrics kept locally',
);

// Why the unpushed commits stay local, or null when they may be pushed.
// Fails closed: a merge, an empty commit, or any path outside the metrics
// folder among them keeps them all local. A missing upstream, or nothing
// to push, is skipped quietly: a step that did not end green never sets one,
// and finish's pushed-state check reports it.
function heldBack(worktree: string): MetricsPush | null {
  if (!hasUpstream(worktree)) return skippedQuietly;
  const commits = unpushedCommitPaths(worktree);
  if (commits.length === 0) return skippedQuietly;
  if (hasUnpushedMerge(worktree) || !commits.every(touchesMetricsOnly)) return keptLocally;
  return null;
}

// Pushes the branch only when every unpushed commit touches the metrics
// folder alone, so no other commit is ever published with the metrics.
function pushedMetricsCommits(worktree: string): MetricsPush {
  try {
    const reason = heldBack(worktree);
    if (reason !== null) return reason;
  } catch (error) {
    return failed('push', gitErrorReason(error));
  }
  return pushedToUpstream(worktree);
}

// Recovers the metrics an earlier failed run left uncommitted or unpushed:
// commits the pending metrics changes, then pushes the branch only when
// every unpushed commit touches the metrics folder alone — the human's own
// changes and commits are never committed or published. Leaves the one
// warning for a failure to the caller.
export function recoverPendingMetrics(
  worktree: string,
  issue: number,
  mainCopyOf: () => string = mainCopy,
): MetricsPush {
  if (invalidIssue(issue)) return failed('commit', 'invalid issue');
  const target = committedWorktree(worktree, pendingMetricsCommitMessage(issue), mainCopyOf);
  if (typeof target !== 'string') return target;
  const result = pushedMetricsCommits(target);
  return result === keptLocally ? skippedQuietly : result;
}

// The metrics commit of a step or lane that did not end green: commits the
// pending metrics changes like commitMetricsChanges, but pushes only through
// the metrics-only guard, so a commit the step's agent made locally is never
// published. Warns once when the guard keeps the metrics local.
export function commitFailedStepMetrics(
  worktree: string,
  step: string,
  issue?: number,
  mainCopyOf: () => string = mainCopy,
): boolean {
  const invalid = invalidInput(step, issue);
  if (invalid) return warnOnFailure(failed('commit', invalid));
  const target = committedWorktree(worktree, stepCommitMessage(step, issue), mainCopyOf);
  return warnOnFailure(typeof target === 'string' ? pushedMetricsCommits(target) : target);
}
