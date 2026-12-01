import path from 'node:path';
import {
  branchName,
  issueBranchPrefix,
  isPrototype,
  prototypeBranchPrefix,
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

const ownBranchPrefix = (issue: number, labels: readonly string[]): string =>
  isPrototype(labels) ? prototypeBranchPrefix(issue) : issueBranchPrefix(issue);

// The exact branch wins; otherwise any branch with the issue's prefix counts,
// so a relaunch resumes the checkout even after the issue was renamed.
function issueEntryFromPorcelain(
  porcelain: string,
  issue: number,
  labels: readonly string[],
  title: string,
): WorktreeEntry | undefined {
  const checkouts = checkedOutBranches(porcelain);
  const exact = branchName(issue, labels, title);
  const prefix = ownBranchPrefix(issue, labels);
  return (
    checkouts.find((entry) => entry.branch === exact) ??
    checkouts.find((entry) => entry.branch?.startsWith(prefix) === true)
  );
}

export function issueWorktreeFromPorcelain(
  porcelain: string,
  issue: number,
  labels: readonly string[] = [],
  title = '',
): string | null {
  return issueEntryFromPorcelain(porcelain, issue, labels, title)?.path ?? null;
}

// Both the worktree path and its actual branch, so a relaunch after a
// rename keeps reporting the branch that is really checked out.
export function issueWorktreeAndBranchFromPorcelain(
  porcelain: string,
  issue: number,
  labels: readonly string[] = [],
  title = '',
): { path: string; branch: string } | null {
  const entry = issueEntryFromPorcelain(porcelain, issue, labels, title);
  if (entry === undefined || entry.branch === null) return null;
  return { path: entry.path, branch: entry.branch };
}

// The issue's checkout on any `yaawn/<issue>-*` or `prototype/yaawn-<issue>-*`
// branch — found without the issue's labels or title, so a script that knows
// only the number still finds it. A slugged branch wins; otherwise the
// slugless `yaawn/<issue>` that `branchName` builds for a title without a slug
// counts too — by name alone indistinguishable from an old-style branch.
export function anyIssueWorktreeFromPorcelain(
  porcelain: string,
  issue: number,
): string | null {
  const checkouts = checkedOutBranches(porcelain);
  const prefixes = [issueBranchPrefix(issue), prototypeBranchPrefix(issue)];
  const emptySlugBranch = branchName(issue);
  const checkout =
    checkouts.find((entry) =>
      prefixes.some((prefix) => entry.branch?.startsWith(prefix) === true),
    ) ?? checkouts.find((entry) => entry.branch === emptySlugBranch);
  return checkout?.path ?? null;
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
