import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gh } from "./targets.js";
import {
  defaultBranches,
  ensureWorktree,
  laneWorktreeAndBranch,
  listPorcelain,
  mainCopyFromPorcelain,
} from "./worktrees.js";

// Everything a plan workflow step writes for an issue — plans, decision log,
// body snapshots, results, metrics — lands in the issue's own worktree, never
// in the main copy. The worktree is created when the issue is first worked
// on (the end of /yaawn-prepare-plan, or /yaawn-create-plan) and reused by
// every later step, /yaawn-implement-plan's lane included.
//
// Usage: issue-worktree.ts <issue>   prints the worktree's absolute path

export interface IssueFacts {
  title: string;
  labels: string[];
}

const issuePattern = /^[1-9][0-9]{0,8}$/;

export function parseIssueArgument(argument: string | undefined): number | null {
  return argument !== undefined && issuePattern.test(argument)
    ? Number(argument)
    : null;
}

export function readIssueFacts(issue: number): IssueFacts {
  const parsed = JSON.parse(
    gh(["issue", "view", String(issue), "--json", "title,labels"]),
  ) as { title?: unknown; labels?: { name?: unknown }[] | null };
  return {
    title: typeof parsed.title === "string" ? parsed.title : "",
    labels: (parsed.labels ?? [])
      .map((label) => label.name)
      .filter((name): name is string => typeof name === "string"),
  };
}

// Git runs in the main copy, so a new branch starts from the main copy's
// HEAD and tracks its upstream's remote — wherever the session runs.
export function ensureIssueWorktree(
  issue: number,
  factsOf: (issue: number) => IssueFacts = readIssueFacts,
): string {
  const { title, labels } = factsOf(issue);
  const mainCopy = mainCopyFromPorcelain(listPorcelain(), defaultBranches());
  const previous = process.cwd();
  process.chdir(mainCopy);
  try {
    const { path: worktree, branch } = laneWorktreeAndBranch(issue, title, labels);
    ensureWorktree(worktree, branch);
    return worktree;
  } finally {
    process.chdir(previous);
  }
}

function isEntryPoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  const issue = parseIssueArgument(process.argv[2]);
  if (issue === null || process.argv.length > 3) {
    console.error("usage: issue-worktree.ts <issue>");
    process.exit(1);
  }
  try {
    console.log(`worktree: ${ensureIssueWorktree(issue)}`);
  } catch (error) {
    console.log(`FAIL ${error instanceof Error ? error.message.trim() : String(error)}`);
    process.exit(1);
  }
}
