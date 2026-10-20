import { execFileSync } from "node:child_process";
import path from "node:path";

// Shared by yaawn-implement-plan (creates one git worktree per issue) and
// yaawn-verify-executed-plan (checks it verifies in the issue's worktree).
//
// Layout: the project root holds a bare `.git` repository, the main working
// copy is a normal checkout at `<project>/main`, and every issue worktree is
// a sibling of it at `<project>/yaawn-<issue>-<slug>`.

export type WorktreeCheckStatus = "ok" | "warn" | "fail";

export interface WorktreeCheck {
  status: WorktreeCheckStatus;
  message: string;
}

export interface WorktreeLayout {
  issue: number;
  mainCopy: string;
  registered: Iterable<string>;
  currentToplevel: string;
  // Resolved by branch (yaawn/<issue>), not by the title slug — the slug in
  // the directory name is for humans only.
  ownWorktree?: string | null;
}

export interface WorktreeEntry {
  path: string;
  branch: string | null;
  bare: boolean;
}

const worktreePrefix = "worktree ";
const branchPrefix = "branch refs/heads/";
const maxSlugLength = 40;
const fallbackMainCopyName = "main";
const fallbackDefaultBranches = ["main", "master"];

export const branchName = (issue: number): string => `yaawn/${issue}`;

export function git(args: string[]): string {
  return execFileSync("git", args, {
    encoding: "utf-8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

// --- names

function assertIssueNumber(issue: number): void {
  if (!Number.isSafeInteger(issue) || issue <= 0) {
    throw new Error(`issue must be a positive integer, got ${issue}`);
  }
}

// Only [a-z0-9-] survives, so the title can never add `..`, `/`, or
// whitespace to a path.
export function titleSlug(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxSlugLength)
    .replace(/-+$/, "");
}

export function worktreeName(issue: number, title: string): string {
  assertIssueNumber(issue);
  const slug = titleSlug(title);
  return slug ? `yaawn-${issue}-${slug}` : `yaawn-${issue}`;
}

// --- porcelain

function entryFromBlock(lines: string[]): WorktreeEntry | null {
  const pathLine = lines.find((line) => line.startsWith(worktreePrefix));
  if (pathLine === undefined) return null;
  const branchLine = lines.find((line) => line.startsWith(branchPrefix));
  return {
    path: pathLine.slice(worktreePrefix.length),
    branch:
      branchLine === undefined ? null : branchLine.slice(branchPrefix.length),
    bare: lines.includes("bare"),
  };
}

export function entriesFromPorcelain(porcelain: string): WorktreeEntry[] {
  return porcelain
    .split(/\n\s*\n/)
    .map((block) => entryFromBlock(block.split("\n")))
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
  if (!first) throw new Error("git worktree list returned no worktree");
  return path.basename(first) === ".git" ? path.dirname(first) : first;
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

export function branchWorktreeFromPorcelain(
  porcelain: string,
  branch: string,
): string | null {
  const checkout = entriesFromPorcelain(porcelain).find(
    (entry) => !entry.bare && entry.branch === branch,
  );
  return checkout?.path ?? null;
}

export function worktreePathFor(
  projectRoot: string,
  issue: number,
  title: string,
): string {
  return path.join(projectRoot, worktreeName(issue, title));
}

// --- git

const listPorcelain = (): string => git(["worktree", "list", "--porcelain"]);

const currentToplevel = (): string =>
  git(["rev-parse", "--show-toplevel"]).trim();

// The bare repository's HEAD names the default branch it was cloned with.
function bareHeadBranch(): string | null {
  try {
    const commonDir = git([
      "rev-parse",
      "--path-format=absolute",
      "--git-common-dir",
    ]).trim();
    const head = git([
      "--git-dir",
      commonDir,
      "symbolic-ref",
      "--quiet",
      "--short",
      "HEAD",
    ]).trim();
    return head || null;
  } catch {
    return null;
  }
}

function defaultBranches(): string[] {
  const head = bareHeadBranch();
  return [...new Set([...(head ? [head] : []), ...fallbackDefaultBranches])];
}

export function usesBareLayout(): boolean {
  return isBareLayout(listPorcelain());
}

export function worktreePath(issue: number, title: string): string {
  return worktreePathFor(
    projectRootFromPorcelain(listPorcelain()),
    issue,
    title,
  );
}

// The branch's existing checkout wins over the title-derived path, so a
// relaunch resumes the earlier worktree even after the issue was renamed.
export function laneWorktreePath(issue: number, title: string): string {
  const porcelain = listPorcelain();
  return (
    branchWorktreeFromPorcelain(porcelain, branchName(issue)) ??
    worktreePathFor(projectRootFromPorcelain(porcelain), issue, title)
  );
}

export function registeredWorktrees(): Set<string> {
  return new Set(worktreesFromPorcelain(listPorcelain()));
}

const normalized = (worktree: string): string => path.resolve(worktree);

const samePath = (left: string, right: string): boolean =>
  normalized(left) === normalized(right);

export function runsInOwnWorktree(issue: number, title: string): boolean {
  return samePath(worktreePath(issue, title), currentToplevel());
}

// --- classification

function checkOwnWorktree(own: string, toplevel: string): WorktreeCheck {
  return samePath(own, toplevel)
    ? { status: "ok", message: `verifying in the issue's worktree ${own}` }
    : {
        status: "fail",
        message: `run verification in the issue's worktree ${own}, not in ${toplevel}`,
      };
}

function checkMainCopy(
  issue: number,
  mainCopy: string,
  toplevel: string,
): WorktreeCheck {
  return samePath(mainCopy, toplevel)
    ? {
        status: "warn",
        message: `#${issue} has no git worktree of its own — verifying the main copy`,
      }
    : {
        status: "fail",
        message: `#${issue} has no git worktree of its own — run verification in the main copy ${mainCopy}, not in ${toplevel}`,
      };
}

export function classifyWorktree(layout: WorktreeLayout): WorktreeCheck {
  const { issue, mainCopy, registered, ownWorktree, currentToplevel } = layout;
  const own =
    ownWorktree != null &&
    [...registered].some((worktree) => samePath(worktree, ownWorktree))
      ? ownWorktree
      : null;
  return own !== null
    ? checkOwnWorktree(own, currentToplevel)
    : checkMainCopy(issue, mainCopy, currentToplevel);
}

export function checkWorktree(issue: number): WorktreeCheck {
  const porcelain = listPorcelain();
  return classifyWorktree({
    issue,
    mainCopy: mainCopyFromPorcelain(porcelain, defaultBranches()),
    registered: worktreesFromPorcelain(porcelain),
    currentToplevel: currentToplevel(),
    ownWorktree: branchWorktreeFromPorcelain(porcelain, branchName(issue)),
  });
}
