import { existsSync, readFileSync } from "node:fs";
import { gh } from "../../../lib/yaawn-gh.js";
import { git } from "../../../lib/yaawn-git.js";
import { readyLabel, removeLabel } from "../../../lib/yaawn-labels.js";
import { titleSlug } from "../../../lib/yaawn-worktree-names.js";

// Decisions and gh/git wiring for `verify.ts finish <issue>`: it opens a
// pull request for the issue's branch — it never commits or pushes.

export type VerifyResult = "passed" | "failed" | "missing";

export interface PushedState {
  uncommittedChanges: string;
  hasUpstream: boolean;
  aheadCount: number;
}

const resultPattern = /^Result:\s*(passed|failed)\s*$/m;

export function pushedStateFailures(state: PushedState): string[] {
  const failures: string[] = [];
  if (state.uncommittedChanges.trim() !== "") {
    failures.push("uncommitted changes outside .yaawn/plans — commit and push them, then run again");
  }
  if (!state.hasUpstream) {
    failures.push("the branch has no upstream — push it (git push -u), then run again");
  } else if (state.aheadCount > 0) {
    failures.push(`${state.aheadCount} commit(s) not pushed — push them, then run again`);
  }
  return failures;
}

export function defaultBranchFailure(current: string, defaultBranch: string): string | null {
  if (current === "") {
    return "HEAD is detached — check out a branch, commit, push, then run again";
  }
  return current === defaultBranch
    ? `on the default branch ${defaultBranch} — create a branch, commit, push, then run again`
    : null;
}

export function parseVerifyResult(summary: string | null): VerifyResult {
  if (summary === null) return "missing";
  const match = resultPattern.exec(summary);
  return match ? (match[1] as VerifyResult) : "missing";
}

export function readVerifyResult(summaryPath: string): VerifyResult {
  return parseVerifyResult(existsSync(summaryPath) ? readFileSync(summaryPath, "utf-8") : null);
}

// --- gh/git wiring

function stderrOf(error: unknown): string {
  const stderr = (error as { stderr?: unknown }).stderr;
  return typeof stderr === "string" ? stderr : String(stderr ?? "");
}

export const currentBranch = (): string => git(["branch", "--show-current"]).trim();

export const defaultBranch = async (): Promise<string> =>
  (await gh(["repo", "view", "--json", "defaultBranchRef", "--jq", ".defaultBranchRef.name"])).trim();

function hasUpstream(): boolean {
  try {
    git(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
    return true;
  } catch {
    return false;
  }
}

function aheadOfUpstream(): number {
  const count = Number(git(["rev-list", "--count", "@{u}..HEAD"]).trim());
  if (!Number.isInteger(count)) throw new Error("could not count unpushed commits");
  return count;
}

export function readPushedState(uncommittedChanges: string): PushedState {
  const upstream = hasUpstream();
  return {
    uncommittedChanges,
    hasUpstream: upstream,
    aheadCount: upstream ? aheadOfUpstream() : 0,
  };
}

export async function openPullRequestUrl(branch: string): Promise<string | null> {
  const urls = (await gh([
    "pr", "list", "--head", branch, "--state", "open", "--json", "url", "--jq", ".[].url",
  ]))
    .split("\n")
    .map((url) => url.trim())
    .filter(Boolean);
  return urls[0] ?? null;
}

async function issueTitle(issue: number): Promise<string> {
  return (await gh(["issue", "view", String(issue), "--json", "title", "--jq", ".title"])).trim();
}

export function pullRequestTitle(issue: number, title: string): string {
  const slug = titleSlug(title);
  return slug ? `yaawn/${issue}-${slug}` : `yaawn/${issue}`;
}

export async function createPullRequest(
  issue: number,
  branch: string,
  base: string,
): Promise<string> {
  const output = await gh([
    "pr", "create",
    "--title", pullRequestTitle(issue, await issueTitle(issue)),
    "--body", `Closes #${issue}`,
    "--assignee", "@me",
    "--base", base,
    "--head", branch,
  ]);
  const url = output.split("\n").map((line) => line.trim()).filter(Boolean).pop();
  if (!url) throw new Error("gh pr create returned no pull request link");
  return url;
}

// A label that is already gone (or never existed) is not an error.
export async function removeReadyLabel(issue: number): Promise<void> {
  try {
    await removeLabel(issue, readyLabel);
  } catch (error) {
    if (!/not found/i.test(stderrOf(error))) {
      throw new Error(`could not remove label "${readyLabel}" from #${issue}`);
    }
  }
}
