import { existsSync } from 'node:fs';
import { gitErrorReason } from './yaawn-git.js';
import { entriesFromPorcelain, mainCopyFromPorcelain } from './yaawn-porcelain.js';
import {
  type FoundBranch,
  type IssueNumberResolution,
  type IssueWorktreeResolution,
  defaultBranches,
  listPorcelain,
  resolveIssueWorktree,
  resolveIssueWorktreeByNumber,
  samePath,
} from './yaawn-worktrees.js';

// Checks that an issue's worktree is where a session may run.

// `path` is the worktree to verify in; null only when the check fails.
// `open`: the issue's branch has no worktree yet — the caller opens `branch`
// at `path`, from `remote` when it exists there only, before it verifies
// there.
export type WorktreeCheck =
  | { status: 'ok' | 'warn' | 'fail'; path: string | null; message: string }
  | ({ status: 'open'; message: string } & FoundBranch);

export type WorktreeCheckStatus = WorktreeCheck['status'];

// What decides where to verify: the resolver's answer for the issue, and
// the main copy for an issue without a branch.
export interface WorktreeLayout {
  issue: number;
  resolution: IssueWorktreeResolution | IssueNumberResolution;
  mainCopy: string;
  // False when the main copy is not a registered worktree, or is stale.
  mainCopyUsable: boolean;
}

const failedCheck = (message: string): WorktreeCheck => ({
  status: 'fail',
  path: null,
  message,
});

function checkMainCopy({ issue, mainCopy, mainCopyUsable }: WorktreeLayout): WorktreeCheck {
  if (!mainCopyUsable) {
    return failedCheck(
      `#${issue} has no git worktree of its own, and the main copy ${mainCopy} is missing`,
    );
  }
  return {
    status: 'warn',
    path: mainCopy,
    message: `#${issue} has no git worktree of its own — verifying the main copy`,
  };
}

// Resolves where to verify, wherever the session runs. Only an issue
// without any branch falls back to the main copy.
export function classifyWorktree(layout: WorktreeLayout): WorktreeCheck {
  const { issue, resolution } = layout;
  switch (resolution.kind) {
    case 'checkout':
      return resolution.locked
        ? failedCheck(
            `#${issue}'s worktree ${resolution.path} is locked — unlock it with \`git worktree unlock\` first`,
          )
        : {
            status: 'ok',
            path: resolution.path,
            message: `verifying in the issue's worktree ${resolution.path}`,
          };
    case 'open':
      return {
        status: 'open',
        path: resolution.path,
        branch: resolution.branch,
        remote: resolution.remote,
        message: `verifying in the issue's worktree ${resolution.path}, opened from its branch ${resolution.branch}`,
      };
    case 'ambiguous':
    case 'fail':
      return failedCheck(`${resolution.reason}; ${resolution.fix}`);
    case 'none':
      return checkMainCopy(layout);
  }
}

// The issue's title and labels narrow the lookup to its own prefix; a
// caller that knows only the number searches both prefixes.
export interface IssueIdentityHint {
  labels: readonly string[];
  title: string;
}

function layoutFromGit(issue: number, identity?: IssueIdentityHint): WorktreeLayout {
  const resolution =
    identity === undefined
      ? resolveIssueWorktreeByNumber(issue)
      : resolveIssueWorktree(issue, identity);
  const porcelain = listPorcelain();
  const mainCopy = mainCopyFromPorcelain(porcelain, defaultBranches());
  const entry = entriesFromPorcelain(porcelain).find((candidate) =>
    samePath(candidate.path, mainCopy),
  );
  return {
    issue,
    resolution,
    mainCopy,
    mainCopyUsable: entry !== undefined && !entry.prunable && existsSync(entry.path),
  };
}

// Never throws: a git failure becomes a failed check. Without a title, the
// issue's branch is looked up by number alone.
export function checkWorktree(
  issue: number,
  labels?: readonly string[],
  title?: string,
): WorktreeCheck {
  try {
    const identity =
      title === undefined ? undefined : { labels: labels ?? [], title };
    return classifyWorktree(layoutFromGit(issue, identity));
  } catch (error) {
    return failedCheck(`could not resolve the worktree: ${gitErrorReason(error)}`);
  }
}
