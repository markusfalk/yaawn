import path from 'node:path';
import {
  type IssueBranchQuery,
  assertBranchName,
  isPrototype,
  matchesIssueBranch,
  prototypeDir,
  worktreeName,
} from './yaawn-worktree-names.js';

// Reads `git worktree list --porcelain` output: the registered worktrees,
// the project root, the main copy and each issue's worktree.

export interface WorktreeEntry {
  path: string;
  branch: string | null;
  bare: boolean;
  locked: boolean;
  prunable: boolean;
}

const worktreePrefix = 'worktree ';
const branchPrefix = 'branch refs/heads/';
const fallbackMainCopyName = 'main';
export const fallbackDefaultBranches = ['main', 'master'];

function entryFromBlock(lines: string[]): WorktreeEntry | null {
  const pathLine = lines.find((line) => line.startsWith(worktreePrefix));
  if (pathLine === undefined) return null;
  const branchLine = lines.find((line) => line.startsWith(branchPrefix));
  return {
    path: pathLine.slice(worktreePrefix.length),
    branch:
      branchLine === undefined ? null : branchLine.slice(branchPrefix.length),
    bare: lines.includes('bare'),
    locked: lines.some((line) => line === 'locked' || line.startsWith('locked ')),
    prunable: lines.some((line) => line === 'prunable' || line.startsWith('prunable ')),
  };
}

export function entriesFromPorcelain(porcelain: string): WorktreeEntry[] {
  return porcelain
    .split(/\n\s*\n/)
    .map((block) => entryFromBlock(block.split('\n')))
    .filter((entry): entry is WorktreeEntry => entry !== null);
}

export function worktreesFromPorcelain(porcelain: string): string[] {
  return entriesFromPorcelain(porcelain).map((entry) => entry.path);
}

// git lists the bare repository first, whichever worktree it runs in.
export function isBareLayout(porcelain: string): boolean {
  return entriesFromPorcelain(porcelain)[0]?.bare === true;
}

// git names the bare repository after the project root; a `.git` suffix is
// stripped defensively.
export function projectRootFromPorcelain(porcelain: string): string {
  const [first] = worktreesFromPorcelain(porcelain);
  if (!first) throw new Error('git worktree list returned no worktree');
  return path.basename(first) === '.git' ? path.dirname(first) : first;
}

// The main working copy is the registered worktree on the default branch.
export function mainCopyFromPorcelain(
  porcelain: string,
  defaultBranches: string[] = fallbackDefaultBranches,
): string {
  const checkouts = entriesFromPorcelain(porcelain).filter(
    (entry) => !entry.bare,
  );
  const onDefault = defaultBranches
    .map((branch) => checkouts.find((entry) => entry.branch === branch))
    .find((entry) => entry !== undefined);
  return (
    onDefault?.path ??
    path.join(projectRootFromPorcelain(porcelain), fallbackMainCopyName)
  );
}

// The checkout at the main copy's place in the bare-repo layout:
// `<project>/main`, or `<project>/<default branch>` for a project set up
// under its default branch's name. Found by location only, so an issue
// worktree that checked out the default branch is never taken for it.
export function designatedMainCopyFromPorcelain(
  porcelain: string,
  defaultBranch: string,
): string | null {
  const projectRoot = projectRootFromPorcelain(porcelain);
  const checkouts = entriesFromPorcelain(porcelain)
    .filter((entry) => !entry.bare && !entry.prunable)
    .map((entry) => entry.path);
  return (
    [fallbackMainCopyName, defaultBranch]
      .map((name) => path.join(projectRoot, name))
      .find((candidate) => checkouts.includes(candidate)) ?? null
  );
}

export function branchWorktreeFromPorcelain(
  porcelain: string,
  branch: string,
): string | null {
  const checkout = entriesFromPorcelain(porcelain).find(
    (entry) => !entry.bare && entry.branch === branch,
  );
  return checkout?.path ?? null;
}

const checkedOutBranches = (porcelain: string): WorktreeEntry[] =>
  entriesFromPorcelain(porcelain).filter(
    (entry) => !entry.bare && entry.branch !== null,
  );

export interface IssueCheckout {
  path: string;
  branch: string;
  locked: boolean;
  prunable: boolean;
}

// Every checkout of one of the issue's branches, in porcelain order. No
// branch wins by name: the caller decides what one, none, or several mean.
export function issueCheckoutsFromPorcelain(
  porcelain: string,
  query: IssueBranchQuery,
): IssueCheckout[] {
  return checkedOutBranches(porcelain).flatMap(({ path: checkout, branch, locked, prunable }) =>
    branch !== null && matchesIssueBranch(query, branch)
      ? [{ path: checkout, branch, locked, prunable }]
      : [],
  );
}

export function worktreePathFor(
  projectRoot: string,
  issue: number,
  title: string,
  labels: readonly string[] = [],
): string {
  const name = worktreeName(issue, title, labels);
  return isPrototype(labels)
    ? path.join(projectRoot, prototypeDir, name)
    : path.join(projectRoot, name);
}

const issueFolderPattern = /^yaawn-\d+(-[a-z0-9-]+)?$/;

// The folder a found branch opens in, named after the branch itself, not the
// current title: `yaawn/<n>-<slug>` beside the main copy as
// `yaawn-<n>-<slug>`, `prototype/yaawn-<n>-<slug>` under `prototype/`. Only
// the issue branch shapes pass, so a ref name can never add `/` or `..`.
export function worktreePathForBranch(projectRoot: string, branch: string): string {
  assertBranchName(branch);
  const prototypePrefix = `${prototypeDir}/`;
  const folder = branch.startsWith(prototypePrefix)
    ? branch.slice(prototypePrefix.length)
    : branch.replace(/^yaawn\//, 'yaawn-');
  if (!issueFolderPattern.test(folder)) {
    throw new Error(`refusing a worktree folder for the branch ${JSON.stringify(branch)}`);
  }
  return branch.startsWith(prototypePrefix)
    ? path.join(projectRoot, prototypeDir, folder)
    : path.join(projectRoot, folder);
}
