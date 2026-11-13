import { errorMessage, firstLine } from "../../../lib/yaawn-errors.js";
import { gh } from "../../../lib/yaawn-gh.js";
import { resolveTargets } from "../../../lib/yaawn-issues.js";
import { readyLabel } from "../../../lib/yaawn-labels.js";
import { laneWorktreeAndBranch } from "../../../lib/yaawn-worktrees.js";
import type { Lane } from "./groups.js";
import { type LaunchRequest, toIssueNumber } from "./launch-request.js";
import { executionOrder } from "./targets.js";

// Resolves the lanes of a launch: one per issue, with its targets in
// execution order.

// The lane issue's title names a new worktree directory; an existing checkout
// of the lane branch is reused instead. Its labels mark a prototype, whose
// worktree and branch live under `prototype/`.
export interface TitledLane extends Lane {
  title: string;
  labels: string[];
}

// What a pre-flight lookup found, or why it could not look.
interface Lookup<T> {
  value: T;
  failures: string[];
}

export const issueListLimit = "1000";

// Only issues assigned to the authenticated user: a teammate may already
// have implemented their ready issues on their own machine, so --ready must
// never pick those up here.
const readyIssuesArgs = [
  "issue",
  "list",
  "--label",
  readyLabel,
  "--assignee",
  "@me",
  "--state",
  "open",
  "--json",
  "number",
  "--limit",
  issueListLimit,
  "--jq",
  ".[].number",
];

function laneIssueNumbersFrom(output: string): number[] {
  const issues = output
    .split("\n")
    .map(toIssueNumber)
    .filter((issue): issue is number => issue !== null);
  return [...new Set(issues)].sort((a, b) => a - b);
}

export async function readyLaneIssues(): Promise<number[]> {
  return laneIssueNumbersFrom(await gh(readyIssuesArgs));
}

export async function resolvedLane(issue: number): Promise<Lane> {
  return { issue, targets: executionOrder(await resolveTargets(issue)) };
}

function titledLane(lane: Lane): TitledLane {
  const [issue] = lane.targets;
  return { ...lane, title: issue.title, labels: issue.labels };
}

// Both the worktree path and its actual branch come from one porcelain
// lookup, so a relaunch after a rename reports the branch that is really
// checked out — never a branch recomputed from the new title.
export const laneWorktreeAndBranchFor = (
  lane: TitledLane,
): { path: string; branch: string } =>
  laneWorktreeAndBranch(lane.issue, lane.title, lane.labels);

export const prototypeNote = (issue: number): string =>
  `prototype: the branch is never merged and no pull request is opened — run /yaawn-extract-learnings ${issue}`;

async function lookedUpLane(issue: number): Promise<Lookup<TitledLane[]>> {
  return lookup(
    resolveTargets(issue).then((targets) => [
      titledLane({ issue, targets: executionOrder(targets) }),
    ]),
    [],
    `lane #${issue}: could not resolve`,
  );
}

// Every lane is fetched in parallel and every lookup runs to completion, so
// all failures show at once; the lanes keep the order of their issues.
export async function resolveLanes(
  request: LaunchRequest,
): Promise<Lookup<TitledLane[]>> {
  const laneIssues = request.ready
    ? await lookup(
        readyLaneIssues(),
        [],
        `could not list "${readyLabel}" issues`,
      )
    : { value: request.issues, failures: [] };
  const lanes = await Promise.all(laneIssues.value.map(lookedUpLane));
  return {
    value: lanes.flatMap(({ value }) => value),
    failures: [
      ...laneIssues.failures,
      ...lanes.flatMap(({ failures }) => failures),
    ],
  };
}

// Turns a failed lookup into a FAIL line, so parallel lookups never reject.
export async function lookup<T>(
  work: Promise<T>,
  fallback: T,
  failure: string,
): Promise<Lookup<T>> {
  try {
    return { value: await work, failures: [] };
  } catch (error) {
    return {
      value: fallback,
      failures: [`${failure}: ${firstLine(errorMessage(error))}`],
    };
  }
}
