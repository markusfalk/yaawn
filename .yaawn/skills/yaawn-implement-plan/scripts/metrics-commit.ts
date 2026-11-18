import { realpathSync } from "node:fs";
import path from "node:path";
import { metricsDir } from "./metrics.js";
import {
  exitCodeOf,
  gitErrorReason,
  gitUnattended,
} from "../../../lib/yaawn-git.js";
import { mainCopy } from "../../../lib/yaawn-worktrees.js";

// Commits the pending .yaawn/metrics changes of the copy a workflow step ran
// in, at the step's end. The commit holds metrics-folder files only, never
// lands on the main copy, and never fails the step: any problem prints one
// redacted warning line and returns.

const stepPattern = /^[a-z]+$/;
const issuePattern = /^[1-9][0-9]{0,8}$/;

function metricsCommitMessage(step: string, issue?: number): string[] {
  if (issue === undefined) return [`chore(yaawn): record ${step} usage`];
  return [`chore(yaawn): record ${step} usage for #${issue}`, `refs #${issue}`];
}

const realPath = (dir: string): string => realpathSync(path.resolve(dir));

const warn = (reason: string): void =>
  console.error(`metrics-commit: auto-commit skipped (${reason})`);

function invalidInput(step: string, issue: number | undefined): string | null {
  if (!stepPattern.test(step)) return "invalid step";
  if (issue !== undefined && !issuePattern.test(String(issue))) return "invalid issue";
  return null;
}

// A folder inside another repository must never commit to that repository.
function isWorktreeRoot(worktree: string): boolean {
  const toplevel = gitUnattended(["-C", worktree, "rev-parse", "--show-toplevel"]).trim();
  return realPath(toplevel) === worktree;
}

function hasStagedMetrics(worktree: string): boolean {
  try {
    gitUnattended(["-C", worktree, "diff", "--cached", "--quiet", "--", metricsDir]);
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
    "-C",
    worktree,
    "status",
    "--porcelain",
    "--untracked-files=normal",
    "--",
    metricsDir,
  ]);
  if (status.trim() === "") return;
  gitUnattended(["-C", worktree, "add", "--", metricsDir]);
  if (!hasStagedMetrics(worktree)) return;
  const messageArgs = message.flatMap((part) => ["-m", part]);
  gitUnattended(["-C", worktree, "commit", "-q", ...messageArgs, "--", metricsDir]);
}

// The pathspec on every git command keeps the human's other changes, staged
// or not, out of the commit. The main copy is skipped quietly.
export function commitMetricsChanges(
  worktree: string,
  step: string,
  issue?: number,
  mainCopyOf: () => string = mainCopy,
): void {
  try {
    const invalid = invalidInput(step, issue);
    if (invalid) return warn(invalid);
    const target = realPath(worktree);
    if (target === realPath(mainCopyOf())) return;
    if (!isWorktreeRoot(target)) return warn("not a worktree root");
    commitPendingMetrics(target, metricsCommitMessage(step, issue));
  } catch (error) {
    warn(gitErrorReason(error));
  }
}
