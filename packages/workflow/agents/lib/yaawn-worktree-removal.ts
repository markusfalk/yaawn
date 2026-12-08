import path from 'node:path';
import { type GitRunner, git, gitErrorReason } from './yaawn-git.js';
import { commits } from './yaawn-main-copy-sync.js';
import { entriesFromPorcelain } from './yaawn-porcelain.js';
import { type WorktreeCheck, checkWorktree } from './yaawn-worktree-check.js';
import {
  assertIssueNumber,
  branchName,
  issueBranchPrefix,
  prototypeBranchPrefix,
} from './yaawn-worktree-names.js';
import { currentToplevel, mainCopy, normalized, samePath } from './yaawn-worktrees.js';

// Removes an issue's worktree and branch once nothing would be lost.

// What would be lost if the worktree and its branch were removed.
export interface WorktreeState {
  untracked: readonly string[];
  uncommitted: readonly string[];
  hasUpstream: boolean;
  unpushed: number;
}

// `branch` and `state` are null when the check resolved no worktree of the
// issue's own; `branch` is also null when that worktree has no branch checked out.
export interface RemovalFacts {
  issue: number;
  check: WorktreeCheck;
  mainCopy: string;
  toplevel: string;
  branch: string | null;
  state: WorktreeState | null;
}

export interface RemovableWorktree {
  path: string;
  branch: string;
  mainCopy: string;
}

export type RemovalEligibility =
  | { kind: 'removable'; worktree: RemovableWorktree }
  | { kind: 'stays'; reason: string };

export type WorktreeRemoval =
  | { kind: 'removed'; worktree: string; branch: string }
  | { kind: 'worktree-kept'; worktree: string; branch: string; reason: string }
  | { kind: 'branch-kept'; worktree: string; branch: string; reason: string };

const stays = (reason: string): RemovalEligibility => ({ kind: 'stays', reason });

// The old-style slugless `yaawn/<issue>` still counts, so an old worktree
// removes cleanly.
const isIssueBranch = (issue: number, branch: string): boolean =>
  branch === branchName(issue) ||
  branch.startsWith(issueBranchPrefix(issue)) ||
  branch.startsWith(prototypeBranchPrefix(issue));

const isInside = (child: string, parent: string): boolean => {
  const relative = path.relative(normalized(parent), normalized(child));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
};

function stateReason(
  worktree: string,
  branch: string,
  state: WorktreeState,
): string | null {
  const { untracked, uncommitted, hasUpstream, unpushed } = state;
  if (untracked.length > 0) {
    return `worktree ${worktree} stays — untracked files would be lost: ${untracked.join(', ')}`;
  }
  if (uncommitted.length > 0) {
    return `worktree ${worktree} stays — it has uncommitted changes: ${uncommitted.join(', ')}`;
  }
  if (!hasUpstream) {
    return `worktree ${worktree} stays — branch ${branch} has no upstream, so its commits exist only here`;
  }
  if (unpushed > 0) {
    return `worktree ${worktree} stays — branch ${branch} has ${commits(unpushed)} not pushed yet`;
  }
  return null;
}

// Fails closed: anything that is not the issue's own, clean, fully pushed
// worktree stays.
export function classifyRemoval(facts: RemovalFacts): RemovalEligibility {
  const { issue, check, mainCopy, toplevel, branch, state } = facts;
  if (check.status === 'fail' || check.path === null) return stays(check.message);
  if (check.status === 'warn') {
    return stays(`#${issue} has no worktree of its own — the main copy ${check.path} stays`);
  }
  if (check.status === 'open') {
    return stays(`#${issue}'s branch ${check.branch} has no worktree — nothing to remove`);
  }
  if (branch === null) {
    return stays(`#${issue}'s worktree ${check.path} has no branch checked out — it stays`);
  }
  if (!isIssueBranch(issue, branch)) {
    return stays(
      `#${issue}'s worktree ${check.path} is on branch ${branch}, which is not #${issue}'s — it stays`,
    );
  }
  if (isInside(toplevel, check.path)) {
    return stays(
      `this session runs inside #${issue}'s worktree ${check.path} — run from the main copy ${mainCopy} to be offered its removal`,
    );
  }
  if (state === null) {
    return stays(`could not inspect #${issue}'s worktree ${check.path}`);
  }
  const reason = stateReason(check.path, branch, state);
  return reason === null
    ? { kind: 'removable', worktree: { path: check.path, branch, mainCopy } }
    : stays(reason);
}

const outputLines = (output: string, separator: string | RegExp = '\n'): string[] =>
  output.split(separator).filter((line) => line.trim() !== '');

function upstreamIsSet(worktree: string, run: GitRunner): boolean {
  try {
    run(['-C', worktree, 'rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']);
    return true;
  } catch {
    return false;
  }
}

// Throws when git cannot inspect the worktree. Git-ignored files are not
// listed, so they never block a removal.
export function readWorktreeState(
  worktree: string,
  run: GitRunner = git,
): WorktreeState {
  const untracked = outputLines(
    run(['-C', worktree, 'ls-files', '--others', '--exclude-standard', '-z']),
    '\0',
  );
  const uncommitted = outputLines(
    run(['-C', worktree, 'status', '--porcelain', '--untracked-files=no']),
  ).map((line) => line.slice(3));
  const hasUpstream = upstreamIsSet(worktree, run);
  const unpushed = hasUpstream
    ? Number(run(['-C', worktree, 'rev-list', '--count', '@{u}..HEAD']).trim())
    : 0;
  if (!Number.isSafeInteger(unpushed)) {
    throw new Error(`could not count the unpushed commits in ${worktree}`);
  }
  return { untracked, uncommitted, hasUpstream, unpushed };
}

// The branch git really has checked out in the worktree — never a name
// computed from the issue, which may differ after a rename or for an
// old-style worktree. Null when the worktree is detached or not listed.
export function checkedOutBranch(worktree: string, run: GitRunner = git): string | null {
  const entry = entriesFromPorcelain(run(['worktree', 'list', '--porcelain'])).find(
    (candidate) => !candidate.bare && samePath(candidate.path, worktree),
  );
  return entry?.branch ?? null;
}

export function readRemovalFacts(issue: number, run: GitRunner = git): RemovalFacts {
  assertIssueNumber(issue);
  const check = checkWorktree(issue);
  const own = check.status === 'ok' ? check.path : null;
  return {
    issue,
    check,
    mainCopy: mainCopy(),
    toplevel: currentToplevel(),
    branch: own === null ? null : checkedOutBranch(own, run),
    state: own === null ? null : readWorktreeState(own, run),
  };
}

// Never throws for a valid issue: a git failure keeps the worktree.
export function checkRemoval(issue: number, run: GitRunner = git): RemovalEligibility {
  assertIssueNumber(issue);
  try {
    return classifyRemoval(readRemovalFacts(issue, run));
  } catch (error) {
    return stays(`could not inspect #${issue}'s worktree: ${gitErrorReason(error)}`);
  }
}

// Runs from the main copy and never forces: git refuses to remove a dirty
// worktree (`remove` without `--force`) or an unmerged branch (`-d`, not `-D`).
// Deletes the branch the worktree has checked out, and only when it is the
// issue's own.
export function removeIssueWorktree(
  issue: number,
  target: RemovableWorktree,
  run: GitRunner = git,
): WorktreeRemoval {
  assertIssueNumber(issue);
  const { path: worktree, branch, mainCopy } = target;
  const kept = (reason: string): WorktreeRemoval => ({
    kind: 'worktree-kept',
    worktree,
    branch,
    reason,
  });
  if (!isIssueBranch(issue, branch)) {
    return kept(`branch ${branch} is not #${issue}'s`);
  }
  if (!path.isAbsolute(worktree) || !path.isAbsolute(mainCopy)) {
    return kept('the worktree and the main copy must be absolute paths');
  }
  if (isInside(mainCopy, worktree)) {
    return kept(`${worktree} holds the main copy ${mainCopy}`);
  }
  try {
    run(['-C', mainCopy, 'worktree', 'remove', worktree]);
  } catch (error) {
    return kept(gitErrorReason(error));
  }
  try {
    run(['-C', mainCopy, 'branch', '-d', branch]);
  } catch (error) {
    return { kind: 'branch-kept', worktree, branch, reason: gitErrorReason(error) };
  }
  return { kind: 'removed', worktree, branch };
}
