import { existsSync } from "node:fs";
import { gitErrorReason } from "./yaawn-git.js";
import {
  type WorktreeEntry,
  entriesFromPorcelain,
  issueWorktreeFromPorcelain,
  mainCopyFromPorcelain,
} from "./yaawn-porcelain.js";
import {
  defaultBranches,
  listPorcelain,
  samePath,
} from "./yaawn-worktrees.js";

// Checks that an issue's worktree is where a session may run.

export type WorktreeCheckStatus = "ok" | "warn" | "fail";

// `path` is the worktree to verify in; null only when the check fails.
export interface WorktreeCheck {
  status: WorktreeCheckStatus;
  path: string | null;
  message: string;
}

export interface WorktreeLayout {
  issue: number;
  mainCopy: string;
  registered: Iterable<string>;
  // Resolved by branch (yaawn/<issue>-*, or prototype/yaawn-<issue>-*), not
  // by the title-derived path.
  ownWorktree?: string | null;
  locked?: Iterable<string>;
  // Registered, but git marks them prunable or their directory is gone.
  stale?: Iterable<string>;
}

const includesPath = (paths: Iterable<string> = [], target: string): boolean =>
  [...paths].some((candidate) => samePath(candidate, target));

const failedCheck = (message: string): WorktreeCheck => ({
  status: "fail",
  path: null,
  message,
});

function checkOwnWorktree(layout: WorktreeLayout, own: string): WorktreeCheck {
  const { issue, locked, stale } = layout;
  if (includesPath(stale, own)) {
    return failedCheck(
      `#${issue}'s worktree ${own} is stale — its directory is missing; restore it or run \`git worktree prune\``,
    );
  }
  if (includesPath(locked, own)) {
    return failedCheck(
      `#${issue}'s worktree ${own} is locked — unlock it with \`git worktree unlock\` first`,
    );
  }
  return { status: "ok", path: own, message: `verifying in the issue's worktree ${own}` };
}

function checkMainCopy(layout: WorktreeLayout): WorktreeCheck {
  const { issue, mainCopy, registered, stale } = layout;
  if (!includesPath(registered, mainCopy) || includesPath(stale, mainCopy)) {
    return failedCheck(
      `#${issue} has no git worktree of its own, and the main copy ${mainCopy} is missing`,
    );
  }
  return {
    status: "warn",
    path: mainCopy,
    message: `#${issue} has no git worktree of its own — verifying the main copy`,
  };
}

// Resolves where to verify, wherever the session runs.
export function classifyWorktree(layout: WorktreeLayout): WorktreeCheck {
  const { registered, ownWorktree } = layout;
  return ownWorktree != null && includesPath(registered, ownWorktree)
    ? checkOwnWorktree(layout, ownWorktree)
    : checkMainCopy(layout);
}

function staleWorktrees(entries: WorktreeEntry[]): string[] {
  return entries
    .filter((entry) => entry.prunable || !existsSync(entry.path))
    .map((entry) => entry.path);
}

function layoutFromGit(
  issue: number,
  labels: readonly string[],
  title: string,
): WorktreeLayout {
  const porcelain = listPorcelain();
  const entries = entriesFromPorcelain(porcelain);
  return {
    issue,
    mainCopy: mainCopyFromPorcelain(porcelain, defaultBranches()),
    registered: entries.map((entry) => entry.path),
    ownWorktree: issueWorktreeFromPorcelain(porcelain, issue, labels, title),
    locked: entries.filter((entry) => entry.locked).map((entry) => entry.path),
    stale: staleWorktrees(entries),
  };
}

// Never throws: a git failure becomes a failed check.
export function checkWorktree(
  issue: number,
  labels: readonly string[] = [],
  title = "",
): WorktreeCheck {
  try {
    return classifyWorktree(layoutFromGit(issue, labels, title));
  } catch (error) {
    return failedCheck(`could not resolve the worktree: ${gitErrorReason(error)}`);
  }
}
