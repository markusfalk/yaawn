import { existsSync } from 'node:fs';
import { errorMessage, firstLine } from '../../../lib/yaawn-errors.js';
import { gh } from '../../../lib/yaawn-gh.js';
import {
  type BlockedIssue,
  type BlockingGraph,
  chainView,
  evaluateBlocked,
  fetchBlocking,
  issueRefs,
  resolveTargets,
  withBlockedBy,
} from '../../../lib/yaawn-issues.js';
import { stateLabelFor } from '../../../lib/yaawn-labels.js';
import { issueBranchQuery } from '../../../lib/yaawn-worktree-names.js';
import {
  type IssueWorktreeResolution,
  type RemoteBranchListing,
  listRemoteIssueBranches,
  registeredWorktrees,
  resolveIssueWorktree,
} from '../../../lib/yaawn-worktrees.js';
import type { Lane } from './groups.js';
import { notLaunchedLine } from './lane-output.js';
import { type LaunchRequest, toIssueNumber } from './launch-request.js';

// Resolves the lanes of a launch: one per issue, with its targets and their
// native blocking links.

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

// The candidate issues an open native blocker holds back, and every blocking
// chain across the candidates and their transitive blockers.
export interface Blocking {
  blocked: BlockedIssue[];
  chains: string[];
}

// The lanes of the unblocked candidates, and the blocked candidates that got
// no lane.
export interface ResolvedLanes extends Lookup<TitledLane[]> {
  blocking: Blocking;
}

interface BlockingLookup extends Blocking {
  graph: BlockingGraph;
}

const noBlocking: BlockingLookup = {
  blocked: [],
  chains: [],
  graph: { states: new Map(), blockedBy: new Map() },
};

export const issueListLimit = '1000';

const toBeImplementedLabel = stateLabelFor('implement');

const readyIssuesArgs = [
  'issue',
  'list',
  '--label',
  toBeImplementedLabel,
  '--assignee',
  '@me',
  '--state',
  'open',
  '--json',
  'number',
  '--limit',
  issueListLimit,
  '--jq',
  '.[].number',
];

// The same ready issues without the assignee filter, keeping only the ones
// nobody was assigned.
const unassignedReadyIssuesArgs = [
  'issue',
  'list',
  '--label',
  toBeImplementedLabel,
  '--state',
  'open',
  '--json',
  'number,assignees',
  '--limit',
  issueListLimit,
  '--jq',
  '.[] | select((.assignees | length) == 0) | .number',
];

function laneIssueNumbersFrom(output: string): number[] {
  const issues = output
    .split('\n')
    .map(toIssueNumber)
    .filter((issue): issue is number => issue !== null);
  return [...new Set(issues)].sort((a, b) => a - b);
}

export async function readyLaneIssues(): Promise<number[]> {
  return laneIssueNumbersFrom(await gh(readyIssuesArgs));
}

export async function unassignedReadyIssues(): Promise<number[]> {
  return laneIssueNumbersFrom(await gh(unassignedReadyIssuesArgs));
}

// A ready issue with no assignee stops a --ready launch instead of being
// skipped: the assignee is what keeps a teammate's ready issue out of this
// run, so an unassigned one means nobody claimed it — name it and stop.
const unassignedReadyFailure = (issues: number[]): string[] =>
  issues.length === 0
    ? []
    : [
        `nothing to launch: open issues labelled "${toBeImplementedLabel}" with no assignee: ${issueRefs(issues)} — run /yaawn-implement <issue> for each one first`,
      ];

export async function resolvedLane(
  issue: number,
  graph: BlockingGraph,
): Promise<Lane> {
  return { issue, targets: withBlockedBy(await resolveTargets(issue), graph) };
}

function titledLane(lane: Lane): TitledLane {
  const [issue] = lane.targets;
  return { ...lane, title: issue.title, labels: issue.labels };
}

// A lane with the worktree and branch the resolver found for its issue by
// number, so a renamed issue keeps the branch it was created with.
// `foundBranch` is set when the branch exists without a worktree: the lane
// start opens it exactly as found — `remote` is the main copy's upstream it
// exists on only, null when it is local.
export interface ResolvedLane extends TitledLane {
  worktree: string;
  branch: string;
  foundBranch?: { remote: string | null };
}

export type LaneWorktree =
  | { kind: 'launch'; lane: ResolvedLane }
  | { kind: 'skip'; line: string };

// One time-bounded `ls-remote` covers every lane's prefix, so the launch
// asks the remote once. Fails closed: an error is a failed listing.
export function laneRemoteListing(lanes: readonly TitledLane[]): RemoteBranchListing {
  try {
    return listRemoteIssueBranches(lanes.map((lane) => issueBranchQuery(lane.issue, lane)));
  } catch (error) {
    return {
      kind: 'fail',
      reason: `could not list the issue branches on the remote: ${firstLine(errorMessage(error))}`,
      fix: 'check the network connection and the remote, then rerun',
    };
  }
}

// The skip line names what to do and never suggests a relaunch: the
// resolver's own "then rerun" is dropped.
const skippedLane = (lane: TitledLane, reason: string, fix: string): LaneWorktree => ({
  kind: 'skip',
  line: notLaunchedLine(lane.issue, `${reason}; ${fix.replace(/, then rerun$/, '')}`),
});

// A folder at the new worktree's place that is not a worktree is never
// overwritten.
const isTakenFolder = (folder: string): boolean =>
  existsSync(folder) && !registeredWorktrees().has(folder);

// Keeps where the resolver found a branch without a worktree, so the lane
// start never looks for it again from the launcher's folder.
const foundBranchOf = (
  found: IssueWorktreeResolution,
): Pick<ResolvedLane, 'foundBranch'> =>
  found.kind === 'open' ? { foundBranch: { remote: found.remote } } : {};

// The lane's worktree, or the line of a lane that cannot launch: two
// branches, a missing checkout, or a taken folder skip only that lane.
export function laneWorktree(
  lane: TitledLane,
  remoteListing: RemoteBranchListing,
): LaneWorktree {
  const found = resolveIssueWorktree(lane.issue, lane, { remoteListing });
  if (found.kind === 'ambiguous' || found.kind === 'fail') {
    return skippedLane(lane, found.reason, found.fix);
  }
  if (found.kind === 'none' && isTakenFolder(found.path)) {
    return skippedLane(
      lane,
      `${found.path} exists but is not a git worktree of this repository`,
      'move the folder away',
    );
  }
  return {
    kind: 'launch',
    lane: { ...lane, worktree: found.path, branch: found.branch, ...foundBranchOf(found) },
  };
}

export const prototypeNote = (issue: number): string =>
  `prototype: the branch is never merged and no pull request is opened — run /yaawn-extract-learnings ${issue}`;

async function lookedUpLane(
  issue: number,
  graph: BlockingGraph,
): Promise<Lookup<TitledLane[]>> {
  return lookup(
    resolveTargets(issue).then((targets) => [
      titledLane({
        issue,
        targets: withBlockedBy(targets, graph),
      }),
    ]),
    [],
    `lane #${issue}: could not resolve`,
  );
}

// The lib's blocking errors carry their own "FAIL:" prefix; the pre-flight
// adds it again when it prints the failure.
const withoutFailPrefix = (message: string): string =>
  message.replace(/^FAIL:\s*/, '');

// Fails closed: a cycle or a blocker whose state cannot be read stops the
// launch, naming the cycle or the unresolved issue.
async function lookedUpBlocking(
  issues: number[],
): Promise<Lookup<BlockingLookup>> {
  if (issues.length === 0) return { value: noBlocking, failures: [] };
  try {
    const graph = await fetchBlocking(issues);
    return {
      value: {
        blocked: evaluateBlocked(issues, graph),
        chains: chainView(issues, graph),
        graph,
      },
      failures: [],
    };
  } catch (error) {
    return {
      value: noBlocking,
      failures: [withoutFailPrefix(firstLine(errorMessage(error)))],
    };
  }
}

// Blocked candidates are dropped before any lane is built, so they never get
// a lane or a worktree. Every lane is fetched in parallel and every lookup
// runs to completion, so all failures show at once; the lanes keep the order
// of their issues.
export async function resolveLanes(
  request: LaunchRequest,
): Promise<ResolvedLanes> {
  const laneIssues = request.ready
    ? await lookup(
        readyLaneIssues(),
        [],
        `could not list "${toBeImplementedLabel}" issues`,
      )
    : { value: request.issues, failures: [] };
  const unassigned = request.ready
    ? await lookup(
        unassignedReadyIssues(),
        [],
        `could not list unassigned "${toBeImplementedLabel}" issues`,
      )
    : { value: [] as number[], failures: [] };
  const blocking = await lookedUpBlocking(laneIssues.value);
  const { blocked, chains, graph } = blocking.value;
  const failures = [
    ...laneIssues.failures,
    ...blocking.failures,
    ...unassigned.failures,
    ...unassignedReadyFailure(unassigned.value),
  ];
  if (failures.length > 0) {
    return {
      value: [],
      blocking: { blocked: [], chains: [] },
      failures,
    };
  }
  const blockedIssues = new Set(blocked.map(({ issue }) => issue));
  const lanes = await Promise.all(
    laneIssues.value
      .filter((issue) => !blockedIssues.has(issue))
      .map((issue) => lookedUpLane(issue, graph)),
  );
  return {
    value: lanes.flatMap(({ value }) => value),
    blocking: { blocked, chains },
    failures: lanes.flatMap(({ failures }) => failures),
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
