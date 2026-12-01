import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import {
  type GitRunner,
  exitCodeOf,
  gitErrorReason,
  gitFetchUnattended,
  gitLsRemoteUnattended,
  gitPushUnattended,
  gitRebaseWithTodo,
  gitUnattended,
} from './yaawn-git.js';
import { fallbackDefaultBranches } from './yaawn-porcelain.js';
import { gitConfigValue, upstreamRemote } from './yaawn-start-point.js';
import { issueBranchPrefix, prototypeBranchPrefix } from './yaawn-worktree-names.js';
import { mainCopy } from './yaawn-worktrees.js';

// Commits every change of an issue worktree at the end of a green workflow
// step and pushes the issue's branch, so the step's work reaches the remote
// without a git command from the developer. Never fails the step: the
// outcome is one line, printed here and returned to the caller. A failure
// never loses work: uncommitted changes stay in the worktree, and a commit
// whose push failed stays local and is named in the line.

export const stepPattern = /^[a-z]+$/;
export const issuePattern = /^[1-9][0-9]{0,8}$/;

const branchNamePattern = /^\w[\w./-]*$/;
const upstreamRefPattern = /^refs\/heads\/\w[\w./-]*$/;
const notAnAncestor = 1;
const notASymbolicRef = 1;
const refMissing = 1;
const stagedChangesFound = 1;
const secretsNamedInLine = 5;

export interface StepPushRequest {
  worktree: string;
  step: string;
  issue: number;
  mainCopyOf?: () => string;
  run?: GitRunner;
  // Called once the guards pass, before anything is staged, with the line a
  // successful push reports, minus the commit id the commit has yet to get —
  // so a file it writes into the worktree is part of the pushed commit.
  beforeCommit?: (pushedLine: string) => void;
}

export interface StepPush {
  result: 'pushed' | 'nothing' | 'failed';
  line: string;
}

type StepPushOptions = Required<Omit<StepPushRequest, 'beforeCommit'>> &
  Pick<StepPushRequest, 'beforeCommit'>;

// Each failure carries the cause the one "not pushed" line names.
export class StepPushFailure extends Error {}

const rebaseAborted = 'rebase onto the remote branch failed, rebase aborted';
const rebaseNotAborted = 'rebase onto the remote branch failed and could not be aborted';

const commitMessage = (step: string, issue: number): string[] => [
  `chore(yaawn): ${step} step for #${issue}`,
  `Refs #${issue}`,
];

function invalidInput(step: string, issue: number): string | null {
  if (!stepPattern.test(step)) return 'invalid step';
  if (!issuePattern.test(String(issue))) return 'invalid issue';
  return null;
}

// The branch a checkout is on, or null when its HEAD is detached.
function checkedOutBranch(folder: string, run: GitRunner): string | null {
  try {
    return run(['-C', folder, 'symbolic-ref', '--quiet', '--short', 'HEAD']).trim();
  } catch (error) {
    if (exitCodeOf(error) === notASymbolicRef) return null;
    throw error;
  }
}

function currentBranch(worktree: string, run: GitRunner): string {
  const branch = checkedOutBranch(worktree, run);
  if (branch === null) throw new StepPushFailure('HEAD is detached');
  if (!branchNamePattern.test(branch)) throw new StepPushFailure('unexpected branch name');
  return branch;
}

// Real paths, so a symlinked or relative spelling never slips past.
export function ensureIssueWorktreeRoot(worktree: string, mainCopyPath: string, run: GitRunner): void {
  const folder = realpathSync(worktree);
  if (folder === realpathSync(mainCopyPath)) throw new StepPushFailure('refusing the main copy');
  const root = run(['-C', worktree, 'rev-parse', '--show-toplevel']).trim();
  if (realpathSync(root) !== folder) throw new StepPushFailure('not the root of an issue worktree');
}

// What git leaves behind while an operation waits to be continued or aborted;
// a commit now would conclude it unreviewed.
const pendingOperations = [
  { operation: 'rebase', markers: ['rebase-merge', 'rebase-apply'] },
  { operation: 'merge', markers: ['MERGE_HEAD'] },
  { operation: 'cherry-pick', markers: ['CHERRY_PICK_HEAD'] },
];

function gitPathExists(worktree: string, name: string, run: GitRunner): boolean {
  const gitPath = run(['-C', worktree, 'rev-parse', '--git-path', name]).trim();
  return existsSync(path.resolve(worktree, gitPath));
}

export function ensureNoOperationInProgress(worktree: string, run: GitRunner): void {
  const pending = pendingOperations.find(({ markers }) =>
    markers.some((marker) => gitPathExists(worktree, marker, run)),
  );
  if (pending) throw new StepPushFailure(`a ${pending.operation} is in progress`);
}

// The main copy's own branch is the default branch, besides the usual names.
function defaultBranchesOf(mainCopyPath: string, run: GitRunner): string[] {
  const mainBranch = checkedOutBranch(mainCopyPath, run);
  return [...(mainBranch ? [mainBranch] : []), ...fallbackDefaultBranches];
}

// The issue's own branch: `yaawn/<n>`, `yaawn/<n>-<slug>`, or
// `prototype/yaawn-<n>-<slug>` — the trailing dash pins the number.
function isIssueBranch(branch: string, issue: number): boolean {
  if (branch === `yaawn/${issue}`) return true;
  return [issueBranchPrefix(issue), prototypeBranchPrefix(issue)].some(
    (prefix) => branch.startsWith(prefix) && branch.length > prefix.length,
  );
}

function ensureIssueBranch(branch: string, issue: number, defaultBranches: string[]): void {
  if (defaultBranches.includes(branch)) {
    throw new StepPushFailure(`refusing the default branch ${branch}`);
  }
  if (!isIssueBranch(branch, issue)) {
    throw new StepPushFailure(`branch ${branch} is not the branch of issue #${issue}`);
  }
}

export function issueBranchOf(worktree: string, issue: number, mainCopyPath: string, run: GitRunner): string {
  const branch = currentBranch(worktree, run);
  ensureIssueBranch(branch, issue, defaultBranchesOf(mainCopyPath, run));
  return branch;
}

// Every guard runs before the first git write, and each fails closed.
export function safeIssueBranch(worktree: string, issue: number, mainCopyPath: string, run: GitRunner): string {
  ensureIssueWorktreeRoot(worktree, mainCopyPath, run);
  ensureNoOperationInProgress(worktree, run);
  return issueBranchOf(worktree, issue, mainCopyPath, run);
}

// The remote comes from the main copy, never from the issue worktree.
function pushRemote(mainCopyPath: string, run: GitRunner): string {
  const remote = upstreamRemote((args) => run(['-C', mainCopyPath, ...args]));
  if (remote === null) throw new StepPushFailure('no remote to push to');
  return remote;
}

// Where the branch goes: its own upstream when it has one, else the main
// copy's remote, setting the upstream on this first push.
interface PushTarget {
  remote: string;
  ref: string;
  // The remote branch as this clone last fetched it.
  trackingRef: string;
  pushArgs: string[];
  // An upstream that was set must still exist on the remote.
  mustExist: boolean;
}

const trackingRefOf = (remote: string, branch: string): string => `refs/remotes/${remote}/${branch}`;

function existingUpstream(worktree: string, branch: string, run: GitRunner): PushTarget | null {
  const inWorktree: GitRunner = (args) => run(['-C', worktree, ...args]);
  const remote = upstreamRemote(inWorktree);
  if (remote === null) return null;
  const ref = gitConfigValue(`branch.${branch}.merge`, inWorktree);
  if (ref === null) return null;
  if (!upstreamRefPattern.test(ref) || ref.includes('..')) {
    throw new StepPushFailure('unexpected upstream branch name');
  }
  // An upstream on another branch, say the default branch, would receive the push.
  if (ref !== `refs/heads/${branch}`) throw new StepPushFailure("upstream is not the issue branch's own");
  return {
    remote,
    ref,
    trackingRef: trackingRefOf(remote, branch),
    pushArgs: ['--quiet', '--', remote, `HEAD:${ref}`],
    mustExist: true,
  };
}

function pushTarget(worktree: string, branch: string, mainCopyPath: string, run: GitRunner): PushTarget {
  const upstream = existingUpstream(worktree, branch, run);
  if (upstream !== null) return upstream;
  const remote = pushRemote(mainCopyPath, run);
  return {
    remote,
    ref: `refs/heads/${branch}`,
    trackingRef: trackingRefOf(remote, branch),
    pushArgs: ['--quiet', '-u', '--', remote, branch],
    mustExist: false,
  };
}

function isAncestorOfHead(worktree: string, commit: string, run: GitRunner): boolean {
  try {
    run(['-C', worktree, 'merge-base', '--is-ancestor', commit, 'HEAD']);
    return true;
  } catch (error) {
    if (exitCodeOf(error) === notAnAncestor) return false;
    throw error;
  }
}

// The remote branch as it is now, or null when it cannot be fetched.
function fetchedRemoteBranch(worktree: string, target: PushTarget, run: GitRunner): string | null {
  try {
    gitFetchUnattended(worktree, ['--quiet', '--no-tags', '--', target.remote, target.ref]);
  } catch {
    return null;
  }
  return run(['-C', worktree, 'rev-parse', '--verify', '--quiet', 'FETCH_HEAD^{commit}']).trim();
}

// A branch deleted on the remote (say, after its pull request was merged) is
// never recreated by the push. The listing, not git's locale-dependent
// message, decides.
function ensureRemoteBranchExists(worktree: string, target: PushTarget): void {
  const listed = gitLsRemoteUnattended(worktree, ['--quiet', '--', target.remote, target.ref]);
  const refs = listed.split('\n').map((line) => line.split('\t')[1]);
  if (!refs.includes(target.ref)) throw new StepPushFailure('branch no longer exists on the remote');
}

function abortRebase(worktree: string, run: GitRunner): void {
  try {
    run(['-C', worktree, 'rebase', '--abort']);
  } catch {
    throw new StepPushFailure(rebaseNotAborted);
  }
}

interface ReplayedCommit {
  id: string;
  parents: string[];
}

// The commits the rebase replays, parents first: on HEAD, but neither on the
// remote branch nor on a default branch.
function commitsToReplay(worktree: string, onto: string, mainRefs: string[], run: GitRunner): ReplayedCommit[] {
  const listed = run(['-C', worktree, 'rev-list', '--topo-order', '--reverse', '--parents', 'HEAD', '--not', onto, ...mainRefs]);
  return listed
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [id, ...parents] = line.split(' ');
      return { id, parents };
    });
}

// git's own --rebase-merges todo takes every merge parent outside the
// replayed commits for `onto`, so main's side of a main merge would be copied
// onto the remote branch under new ids. This todo keeps such a parent as it
// is and moves only each first-parent line that starts outside onto `onto`.
function rebaseTodo(commits: ReplayedCommit[]): string {
  const labels = new Map(commits.map(({ id }, index) => [id, `yaawn-${index}`]));
  const parentRef = (parent: string): string => labels.get(parent) ?? parent;
  const steps = commits.flatMap(({ id, parents: [first = '', ...merged] }) => [
    `reset ${labels.get(first) ?? 'onto'}`,
    merged.length === 0 ? `pick ${id}` : `merge -C ${id} ${merged.map(parentRef).join(' ')}`,
    `label ${labels.get(id)}`,
  ]);
  return ['label onto', ...steps, ''].join('\n');
}

// A rebase that stops (a conflict, or a hook) is aborted, so HEAD is back on
// the local commit and no rebase is left in progress. Merges are kept and
// main's commits are left out, so a main merge is not flattened and main's
// commits keep their ids.
function rebaseOrAbort(worktree: string, onto: string, mainRefs: string[], run: GitRunner): void {
  const todo = rebaseTodo(commitsToReplay(worktree, onto, mainRefs, run));
  try {
    gitRebaseWithTodo(worktree, ['--rebase-merges', '--empty=drop', '--quiet', onto], todo);
  } catch {
    abortRebase(worktree, run);
    throw new StepPushFailure(rebaseAborted);
  }
}

// Rebases onto the remote branch when it moved ahead of HEAD; false when it
// did not, so the rejection had another cause. Ancestry, not git's
// locale-dependent message, decides.
function rebasedOntoRemote(worktree: string, target: PushTarget, mainRefs: string[], run: GitRunner): boolean {
  const remoteHead = fetchedRemoteBranch(worktree, target, run);
  if (remoteHead === null || isAncestorOfHead(worktree, remoteHead, run)) return false;
  rebaseOrAbort(worktree, remoteHead, mainRefs, run);
  return true;
}

// Pushes; on a rejection because the remote moved ahead, rebases and pushes
// exactly once more.
function pushWithOneRetry(worktree: string, target: PushTarget, mainRefs: string[], run: GitRunner): void {
  try {
    gitPushUnattended(worktree, target.pushArgs);
  } catch (rejection) {
    if (!rebasedOntoRemote(worktree, target, mainRefs, run)) throw rejection;
    gitPushUnattended(worktree, target.pushArgs);
  }
}

function pushCommits(worktree: string, target: PushTarget, mainRefs: string[], run: GitRunner): void {
  if (target.mustExist) ensureRemoteBranchExists(worktree, target);
  pushWithOneRetry(worktree, target, mainRefs, run);
}

// A stray secret file never reaches an unreviewed push. Templates such as
// `.env.example` hold no secret and pass.
const isEnvFile = (name: string): boolean =>
  /^\.env(\..+)?$/i.test(name) && !/\.(example|sample)$/i.test(name);

const isKeyFile = (name: string): boolean =>
  /\.(pem|key|p12|pfx)$/i.test(name) || /^id_(rsa|ed25519)/i.test(name);

export function isSecretPath(file: string): boolean {
  const name = path.posix.basename(file);
  return isEnvFile(name) || isKeyFile(name);
}

// Staged paths that would add or change a file; deleting one is never a leak.
function stagedPaths(worktree: string, run: GitRunner): string[] {
  const listed = run(['-C', worktree, 'diff', '--cached', '--name-only', '--diff-filter=d', '-z']);
  return listed.split('\0').filter(Boolean);
}

const namedSecrets = (secrets: string[]): string => {
  const named = secrets.slice(0, secretsNamedInLine).join(', ');
  const more = secrets.length - secretsNamedInLine;
  return more > 0 ? `${named}, and ${more} more` : named;
};

function unstageAll(worktree: string, run: GitRunner): string {
  try {
    run(['-C', worktree, 'reset', '--quiet']);
    return 'nothing staged';
  } catch {
    return 'unstaging failed';
  }
}

// Unstages everything when a staged path looks like a secret, so nothing is
// committed and the human decides.
export function ensureNoSecretStaged(worktree: string, run: GitRunner): void {
  const secrets = stagedPaths(worktree, run).filter(isSecretPath);
  if (secrets.length === 0) return;
  const unstaged = unstageAll(worktree, run);
  throw new StepPushFailure(`refusing to commit possible secrets: ${namedSecrets(secrets)} (${unstaged})`);
}

export const stageAll = (worktree: string, run: GitRunner): void => {
  run(['-C', worktree, 'add', '-A']);
};

// Hooks run (no --no-verify); a failing one leaves the changes uncommitted.
function commitStaged(worktree: string, step: string, issue: number, run: GitRunner): void {
  const messageArgs = commitMessage(step, issue).flatMap((part) => ['-m', part]);
  try {
    run(['-C', worktree, 'commit', '-q', ...messageArgs]);
  } catch (error) {
    throw new StepPushFailure(`commit failed: ${gitErrorReason(error)}`);
  }
}

export function hasStagedChanges(worktree: string, run: GitRunner): boolean {
  try {
    run(['-C', worktree, 'diff', '--cached', '--quiet']);
    return false;
  } catch (error) {
    if (exitCodeOf(error) === stagedChangesFound) return true;
    throw error;
  }
}

function refExists(worktree: string, ref: string, run: GitRunner): boolean {
  try {
    run(['-C', worktree, 'show-ref', '--verify', '--quiet', ref]);
    return true;
  } catch (error) {
    if (exitCodeOf(error) === refMissing) return false;
    throw error;
  }
}

// The target remote's default branches as this clone last fetched them.
function fetchedDefaultBranches(worktree: string, target: PushTarget, mainCopyPath: string, run: GitRunner): string[] {
  return [...new Set(defaultBranchesOf(mainCopyPath, run))]
    .map((name) => trackingRefOf(target.remote, name))
    .filter((ref) => refExists(worktree, ref, run));
}

// What the target already holds: the branch's own remote-tracking ref, or,
// before the branch reaches the remote, the remote's default branches. Never
// any other remote branch, which the issue branch would not hold.
function pushedBases(worktree: string, target: PushTarget, mainCopyPath: string, run: GitRunner): string[] {
  if (refExists(worktree, target.trackingRef, run)) return [target.trackingRef];
  return fetchedDefaultBranches(worktree, target, mainCopyPath, run);
}

// Commits on HEAD the bases do not hold yet: an agent's mid-step commit, or a
// commit an earlier failed push kept locally. Without bases the whole history
// counts, so the push runs and the remote, not this guess, decides what is new.
function hasWaitingCommits(worktree: string, bases: string[], run: GitRunner): boolean {
  const waiting = run(['-C', worktree, 'rev-list', '--count', 'HEAD', '--not', ...bases]);
  return waiting.trim() !== '0';
}

const nothingToPush: StepPush = { result: 'nothing', line: 'step-push: nothing to push' };

const shortSha = (worktree: string, revision: string, run: GitRunner): string =>
  run(['-C', worktree, 'rev-parse', '--short', '--verify', revision]).trim();

const shortHead = (worktree: string, run: GitRunner): string => shortSha(worktree, 'HEAD', run);

// The branch, not HEAD, names the commit kept: the rebased one when only the
// retry failed, else the local one. A rebase that could not be aborted leaves
// HEAD detached but moves the branch only once it completes.
function keptCommit(worktree: string, branch: string, beforePush: string, run: GitRunner): string {
  try {
    return shortSha(worktree, `refs/heads/${branch}`, run);
  } catch {
    return beforePush;
  }
}

const causeOf = (error: unknown): string =>
  error instanceof StepPushFailure ? error.message : gitErrorReason(error);

const pushFailureCause = (error: unknown): string =>
  error instanceof StepPushFailure ? error.message : `push failed: ${gitErrorReason(error)}`;

// git's text never breaks the one line apart or forges a second one.
export const withoutControlCharacters = (text: string): string => text.replace(/\p{Cc}+/gu, ' ');

// gitErrorReason already redacts credentials of remote URLs.
const failedLine = (worktree: string, error: unknown): StepPush => ({
  result: 'failed',
  line: `step-push: not pushed — ${withoutControlCharacters(causeOf(error))}; changes kept in ${worktree}`,
});

function pushOrKeepLocally(
  worktree: string,
  branch: string,
  target: PushTarget,
  mainCopyPath: string,
  run: GitRunner,
): void {
  const beforePush = shortHead(worktree, run);
  try {
    pushCommits(worktree, target, fetchedDefaultBranches(worktree, target, mainCopyPath, run), run);
  } catch (error) {
    const kept = keptCommit(worktree, branch, beforePush, run);
    throw new StepPushFailure(`${pushFailureCause(error)} (commit ${kept} kept locally)`);
  }
}

const pushedLine = (step: string, issue: number, branch: string): string =>
  `step-push: pushed ${step} for #${issue} to ${branch}`;

function pushStep({ worktree, step, issue, mainCopyOf, run, beforeCommit }: StepPushOptions): StepPush {
  const mainCopyPath = mainCopyOf();
  const branch = safeIssueBranch(worktree, issue, mainCopyPath, run);
  const target = pushTarget(worktree, branch, mainCopyPath, run);
  beforeCommit?.(pushedLine(step, issue, branch));
  stageAll(worktree, run);
  ensureNoSecretStaged(worktree, run);
  if (hasStagedChanges(worktree, run)) commitStaged(worktree, step, issue, run);
  else if (!hasWaitingCommits(worktree, pushedBases(worktree, target, mainCopyPath, run), run)) return nothingToPush;
  pushOrKeepLocally(worktree, branch, target, mainCopyPath, run);
  return {
    result: 'pushed',
    line: `${pushedLine(step, issue, branch)} (${shortHead(worktree, run)})`,
  };
}

function printed(outcome: StepPush): StepPush {
  if (outcome.result === 'failed') console.error(outcome.line);
  else console.log(outcome.line);
  return outcome;
}

// Refuses the main copy, a folder below a worktree's root, a rebase, merge,
// or cherry-pick in progress, a detached HEAD, the default branch, any
// branch that is not the issue's own, and an upstream on another branch,
// before any git write. Commits nothing
// when a staged path looks like a secret.
// Commits all changes of the issue worktree with a conventional message
// that references the issue, and pushes the branch: to its upstream, or with
// a new upstream on the first push. A clean tree makes no commit: waiting
// local commits are pushed, and with none the result is `nothing`. A push rejected because the remote branch
// moved ahead is rebased and retried once; a conflicting rebase is aborted.
// All git calls use argument arrays; any failure yields one redacted line
// that names its cause and the short SHA of a commit kept locally. An
// optional beforeCommit hook gets the pushed line without its commit id
// after the guards; a hook that throws fails the step like a git error.
export function commitAndPushStep({
  worktree,
  step,
  issue,
  mainCopyOf = mainCopy,
  run = gitUnattended,
  beforeCommit,
}: StepPushRequest): StepPush {
  const invalid = invalidInput(step, issue);
  if (invalid) return printed(failedLine(worktree, new StepPushFailure(invalid)));
  try {
    return printed(pushStep({ worktree, step, issue, mainCopyOf, run, beforeCommit }));
  } catch (error) {
    return printed(failedLine(worktree, error));
  }
}
