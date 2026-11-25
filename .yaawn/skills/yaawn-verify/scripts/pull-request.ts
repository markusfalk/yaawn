import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
} from "node:fs";
import path from "node:path";
import { gh } from "../../../lib/yaawn-gh.js";
import { git } from "../../../lib/yaawn-git.js";
import { readyLabel, removeLabel } from "../../../lib/yaawn-labels.js";
import { branchName } from "../../../lib/yaawn-worktree-names.js";
import { mainCopy } from "../../../lib/yaawn-worktrees.js";
import {
  type PrOutcomeMetric,
  issueMetricsLogPath,
  outcomeMetricOf,
} from "../../yaawn-implement/scripts/metrics.js";
import {
  type RecordedOutcome,
  pushMetricsChanges,
  recordIssueOutcome,
} from "../../yaawn-implement/scripts/metrics-commit.js";

// Decisions and gh/git wiring for `verify.ts finish <issue>`: it opens a
// pull request for the issue's branch. It commits and pushes nothing but the
// metrics folder, once the pull request outcome is recorded.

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

// Built with the branch naming from the issue's current title, so it differs
// from a branch created before a title change; prototypes never open one, so
// no labels are passed.
export function pullRequestTitle(issue: number, title: string): string {
  return branchName(issue, [], title);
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

// A create that GitHub carried out but answered with an error (say, a 502)
// can leave the pull request without its assignee, and the retry only finds
// it. Assigns the developer then; a pull request someone already assigned is
// left as it is. True when it assigned.
export async function assignIfUnassigned(url: string): Promise<boolean> {
  const assignees = await gh(["pr", "view", url, "--json", "assignees", "--jq", ".assignees | length"]);
  if (assignees.trim() !== "0") return false;
  await gh(["pr", "edit", url, "--add-assignee", "@me"]);
  return true;
}

export interface PullRequestOutcomeInput {
  readonly issue: number;
  readonly url: string;
  readonly branch: string;
  readonly verifyResult: VerifyResult;
  readonly worktree: string;
  readonly now?: Date;
  readonly mainCopyOf?: () => string;
}

// Records through the metrics seam, which commits and pushes the line and
// returns a failure for the caller's one warning. An outcome already in the
// log is not appended again, but its commit and push still run, so a line an
// earlier finish left behind is pushed now.
export async function recordPullRequestOutcome({
  issue,
  url,
  branch,
  verifyResult,
  worktree,
  now = new Date(),
  mainCopyOf = mainCopy,
}: PullRequestOutcomeInput): Promise<RecordedOutcome> {
  const { number, createdAt } = await pullRequestFacts(url);
  const outcome: PrOutcomeMetric = {
    type: "outcome",
    timestamp: now.toISOString(),
    issue,
    kind: "pr",
    number,
    branch,
    state: "open",
    openedAt: createdAt,
    verifyResult,
  };
  if (logRecordsPullRequest(readLogLines(worktree, issue), outcome)) {
    return {
      logPath: path.join(worktree, issueMetricsLogPath(issue)),
      ...pushMetricsChanges(worktree, "verify", issue, mainCopyOf),
    };
  }
  return recordIssueOutcome(worktree, issue, outcome, mainCopyOf);
}

interface PullRequestFacts {
  number: number;
  createdAt: string;
}

const pullRequestUrlPattern = /^https:\/\/[^\s]+\/pull\/[1-9]\d*$/;
const maxTimestampLength = 64;
const maxLogBytes = 5 * 1024 * 1024;

// Fails closed: a guessed number or open time is never written to the log.
async function pullRequestFacts(url: string): Promise<PullRequestFacts> {
  if (!pullRequestUrlPattern.test(url)) {
    throw new Error("the pull request link is not a GitHub pull request URL");
  }
  const answer: unknown = JSON.parse(await gh(["pr", "view", url, "--json", "number,createdAt"]));
  if (!isPullRequestFacts(answer)) {
    throw new Error("gh pr view returned no valid pull request number and open time");
  }
  return { number: answer.number, createdAt: answer.createdAt };
}

function isPullRequestFacts(value: unknown): value is PullRequestFacts {
  if (typeof value !== "object" || value === null) return false;
  const { number, createdAt } = value as Record<string, unknown>;
  return (
    Number.isSafeInteger(number) &&
    (number as number) > 0 &&
    typeof createdAt === "string" &&
    createdAt.length <= maxTimestampLength &&
    !Number.isNaN(Date.parse(createdAt))
  );
}

// Windows has no O_NOFOLLOW or O_NONBLOCK.
const O_NOFOLLOW: number | undefined = constants.O_NOFOLLOW;
const O_NONBLOCK: number | undefined = constants.O_NONBLOCK;

// Only a regular file within the size limit is read: never a planted
// symlink, named pipe, or oversized file. A missing log holds no lines.
function readLogLines(worktree: string, issue: number): string[] {
  const logPath = path.join(worktree, issueMetricsLogPath(issue));
  const descriptor = openLog(logPath);
  if (descriptor === undefined) return [];
  try {
    const stats = fstatSync(descriptor);
    if (!stats.isFile()) throw new Error(`${logPath} is not a regular file`);
    if (stats.size > maxLogBytes) {
      throw new Error(`${logPath} is ${stats.size} bytes (limit ${maxLogBytes})`);
    }
    return readFileSync(descriptor, "utf-8").split("\n");
  } finally {
    closeSync(descriptor);
  }
}

// O_NONBLOCK keeps a named pipe at the log path from blocking the open;
// without it or O_NOFOLLOW, lstat rejects a special file or symlink first.
function openLog(logPath: string): number | undefined {
  try {
    if ((O_NOFOLLOW === undefined || O_NONBLOCK === undefined) && !lstatSync(logPath).isFile()) {
      throw new Error(`${logPath} is not a regular file`);
    }
    return openSync(logPath, constants.O_RDONLY | (O_NOFOLLOW ?? 0) | (O_NONBLOCK ?? 0));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

// Folds the issue's valid lines for this pull request like `npx @yaawn/workflow metrics`
// does — log order, later fields winning — and counts it as recorded only
// when the fold already holds the branch, an open time, and the current
// verification result. Any open time counts: enrichment may rewrite it in
// another format, and re-appending on every finish would break idempotency.
function logRecordsPullRequest(lines: string[], outcome: PrOutcomeMetric): boolean {
  const recorded = lines
    .map(prOutcomeOf)
    .filter(
      (line): line is PrOutcomeMetric =>
        line?.issue === outcome.issue && line.number === outcome.number,
    )
    .reduce<Partial<PrOutcomeMetric>>((folded, line) => ({ ...folded, ...line }), {});
  return (
    recorded.branch === outcome.branch &&
    recorded.openedAt !== undefined &&
    recorded.verifyResult === outcome.verifyResult
  );
}

// A malformed or invalid line records nothing.
function prOutcomeOf(line: string): PrOutcomeMetric | undefined {
  try {
    const outcome = outcomeMetricOf(JSON.parse(line));
    return outcome.kind === "pr" ? outcome : undefined;
  } catch {
    return undefined;
  }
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
