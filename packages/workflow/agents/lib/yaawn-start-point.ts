import {
  type GitRunner,
  exitCodeOf,
  git,
  gitErrorReason,
  gitUnattended,
} from './yaawn-git.js';

// Where a new lane worktree starts: a local branch, the remote branch, or
// the main copy's HEAD.

// How a lane's branch is created when its worktree does not exist yet.
export type StartPoint =
  | { kind: 'reuse' }
  | { kind: 'track'; remote: string; upstream: string }
  | { kind: 'head' }
  | { kind: 'fail'; reason: string };

// `lookup` is the `git ls-remote --exit-code` result; null when no remote
// was asked.
export interface StartPointFacts {
  branch: string;
  localBranchExists: boolean;
  remote: string | null;
  lookup: { exitCode: number; reason: string } | null;
}

const lsRemoteNoMatch = 2;
const showRefMissing = 1;
const configKeyMissing = 1;
const remoteNamePattern = /^[\w.][\w./-]*$/;
const branchNamePattern = /^\w[\w./-]*$/;

// Branch names reach refspecs, so only the names yaawn creates pass.
function assertBranchName(branch: string): void {
  if (!branchNamePattern.test(branch) || branch.includes('..')) {
    throw new Error(`refusing the unexpected branch name ${JSON.stringify(branch)}`);
  }
}

// Fails closed: an unreachable remote never silently starts the branch over.
export function decideStartPoint(facts: StartPointFacts): StartPoint {
  const { branch, localBranchExists, remote, lookup } = facts;
  if (localBranchExists) return { kind: 'reuse' };
  if (remote === null) return { kind: 'head' };
  if (lookup === null) {
    return { kind: 'fail', reason: `${branch} was not looked up on ${remote}` };
  }
  if (lookup.exitCode === 0) {
    return { kind: 'track', remote, upstream: `${remote}/${branch}` };
  }
  if (lookup.exitCode === lsRemoteNoMatch) return { kind: 'head' };
  const detail = lookup.reason ? `: ${lookup.reason}` : '';
  return {
    kind: 'fail',
    reason: `could not reach ${remote} to look up ${branch} — remote unreachable${detail}`,
  };
}

export function worktreeAddArgs(
  worktree: string,
  branch: string,
  start: Exclude<StartPoint, { kind: 'fail' }>,
): string[] {
  switch (start.kind) {
    case 'reuse':
      return ['worktree', 'add', worktree, branch];
    case 'track':
      return ['worktree', 'add', '--track', '-b', branch, worktree, start.upstream];
    case 'head':
      return ['worktree', 'add', '-b', branch, worktree, 'HEAD'];
  }
}

function localBranchExists(branch: string, run: GitRunner): boolean {
  try {
    run(['show-ref', '--verify', '--quiet', `refs/heads/${branch}`]);
    return true;
  } catch (error) {
    if (exitCodeOf(error) === showRefMissing) return false;
    throw error;
  }
}

export function gitConfigValue(key: string, run: GitRunner): string | null {
  try {
    return run(['config', '--get', key]).trim() || null;
  } catch (error) {
    if (exitCodeOf(error) === configKeyMissing) return null;
    throw error;
  }
}

function currentBranchName(run: GitRunner): string | null {
  try {
    return run(['symbolic-ref', '--quiet', '--short', 'HEAD']).trim() || null;
  } catch {
    return null;
  }
}

// The remote of the main copy's upstream. Without one (detached HEAD, no
// upstream, or a local `.` upstream) there is nothing to look up, so the
// lane starts from HEAD as before.
export function upstreamRemote(run: GitRunner = git): string | null {
  const current = currentBranchName(run);
  if (current === null) return null;
  const remote = gitConfigValue(`branch.${current}.remote`, run);
  if (remote === null || remote === '.') return null;
  if (!remoteNamePattern.test(remote)) {
    throw new Error(`refusing the unexpected remote name ${JSON.stringify(remote)}`);
  }
  return remote;
}

function lookUpRemoteBranch(
  remote: string,
  branch: string,
  run: GitRunner,
): { exitCode: number; reason: string } {
  try {
    run(['ls-remote', '--exit-code', remote, `refs/heads/${branch}`]);
    return { exitCode: 0, reason: '' };
  } catch (error) {
    return { exitCode: exitCodeOf(error) ?? -1, reason: gitErrorReason(error) };
  }
}

export function readStartPointFacts(
  branch: string,
  run: GitRunner = gitUnattended,
): StartPointFacts {
  assertBranchName(branch);
  if (localBranchExists(branch, run)) {
    return { branch, localBranchExists: true, remote: null, lookup: null };
  }
  const remote = upstreamRemote(run);
  return {
    branch,
    localBranchExists: false,
    remote,
    lookup: remote === null ? null : lookUpRemoteBranch(remote, branch, run),
  };
}

// Never throws: a git failure becomes a failed start point.
export function resolveStartPoint(
  branch: string,
  run: GitRunner = gitUnattended,
): StartPoint {
  try {
    return decideStartPoint(readStartPointFacts(branch, run));
  } catch (error) {
    return {
      kind: 'fail',
      reason: `could not decide where ${branch} starts: ${gitErrorReason(error)}`,
    };
  }
}

// Creates or updates the remote-tracking ref the lane's branch will track.
export function fetchRemoteBranch(
  remote: string,
  branch: string,
  run: GitRunner = gitUnattended,
): void {
  assertBranchName(branch);
  if (!remoteNamePattern.test(remote)) {
    throw new Error(`refusing the unexpected remote name ${JSON.stringify(remote)}`);
  }
  try {
    run([
      'fetch',
      '--quiet',
      remote,
      `+refs/heads/${branch}:refs/remotes/${remote}/${branch}`,
    ]);
  } catch (error) {
    throw new Error(`could not fetch ${branch} from ${remote}: ${gitErrorReason(error)}`);
  }
}
