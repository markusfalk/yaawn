import { execFileSync } from "node:child_process";
import path from "node:path";

// Shared by yaawn-implement-plan (creates one git worktree per issue) and
// yaawn-verify-executed-plan (checks it verifies in the issue's worktree).

export type WorktreeCheckStatus = "ok" | "warn" | "fail";

export interface WorktreeCheck {
  status: WorktreeCheckStatus;
  message: string;
}

export interface WorktreeLayout {
  issue: number;
  mainRoot: string;
  registered: Iterable<string>;
  currentToplevel: string;
}

const worktreePrefix = "worktree ";

export const branchName = (issue: number): string => `yaawn/${issue}`;

export function git(args: string[]): string {
  return execFileSync("git", args, {
    encoding: "utf-8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

export function worktreesFromPorcelain(porcelain: string): string[] {
  return porcelain
    .split("\n")
    .filter((line) => line.startsWith(worktreePrefix))
    .map((line) => line.slice(worktreePrefix.length));
}

// git lists the main worktree first, whichever worktree it runs in.
export function mainRootFromPorcelain(porcelain: string): string {
  const [mainRoot] = worktreesFromPorcelain(porcelain);
  if (!mainRoot) throw new Error("git worktree list returned no main worktree");
  return mainRoot;
}

export function worktreePathFor(mainRoot: string, issue: number): string {
  return path.join(
    path.dirname(mainRoot),
    `${path.basename(mainRoot)}-yaawn-${issue}`,
  );
}

const listPorcelain = (): string => git(["worktree", "list", "--porcelain"]);

export function worktreePath(issue: number): string {
  return worktreePathFor(mainRootFromPorcelain(listPorcelain()), issue);
}

export function registeredWorktrees(): Set<string> {
  return new Set(worktreesFromPorcelain(listPorcelain()));
}

const normalized = (worktree: string): string => path.resolve(worktree);

const samePath = (left: string, right: string): boolean =>
  normalized(left) === normalized(right);

export function runsInOwnWorktree(issue: number): boolean {
  return samePath(
    worktreePath(issue),
    git(["rev-parse", "--show-toplevel"]).trim(),
  );
}

function checkOwnWorktree(own: string, currentToplevel: string): WorktreeCheck {
  return samePath(own, currentToplevel)
    ? { status: "ok", message: `verifying in the issue's worktree ${own}` }
    : {
        status: "fail",
        message: `run verification in the issue's worktree ${own}, not in ${currentToplevel}`,
      };
}

function checkMainCopy(
  issue: number,
  mainRoot: string,
  currentToplevel: string,
): WorktreeCheck {
  return samePath(mainRoot, currentToplevel)
    ? {
        status: "warn",
        message: `#${issue} has no git worktree of its own — verifying the main copy`,
      }
    : {
        status: "fail",
        message: `#${issue} has no git worktree of its own — run verification in the main copy ${mainRoot}, not in ${currentToplevel}`,
      };
}

export function classifyWorktree(layout: WorktreeLayout): WorktreeCheck {
  const { issue, mainRoot, registered, currentToplevel } = layout;
  const own = worktreePathFor(mainRoot, issue);
  const hasOwnWorktree = [...registered].some((worktree) =>
    samePath(worktree, own),
  );
  return hasOwnWorktree
    ? checkOwnWorktree(own, currentToplevel)
    : checkMainCopy(issue, mainRoot, currentToplevel);
}

export function checkWorktree(issue: number): WorktreeCheck {
  const porcelain = listPorcelain();
  return classifyWorktree({
    issue,
    mainRoot: mainRootFromPorcelain(porcelain),
    registered: worktreesFromPorcelain(porcelain),
    currentToplevel: git(["rev-parse", "--show-toplevel"]).trim(),
  });
}
