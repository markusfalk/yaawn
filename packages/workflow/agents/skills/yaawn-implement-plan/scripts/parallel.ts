import { type ChildProcess, execFile, spawn } from "node:child_process";
import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  rmSync,
  writeSync,
} from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { createInterface as createPrompt } from "node:readline/promises";
import type { Readable } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import {
  type AgentChoice,
  type AgentName,
  agentNames,
  claudeVersionArgs,
  claudeVersionFailure,
  claudeVersionTimeoutMs,
  readAgent,
} from "./agent.js";
import {
  detectKeepAwakeTool,
  keepAwakeWhileRunning,
  noKeepAwakeToolMessage,
  printWalkAwayBanner,
} from "./keep-awake.js";
import {
  type ImplementationGroup,
  type LabelAction,
  type Lane,
  allCompatibleGroups,
  assignGroups,
  conflictGraph,
  filesToChange,
  filesToChangeHeading,
  groupLabel,
  groupLabelRemovals,
  groupsOf,
  labelActions,
  laneFiles,
  laneIssueNumbers,
  laneOwners,
  lanePairs,
} from "./groups.js";
import {
  appendIssueRunMetric,
  laneMetricsPath,
  readLaneSessions,
  realDirBelow,
  type RunMetricState,
} from "./metrics.js";
import {
  type LeftoverSession,
  drainOutput,
  findLeftoverAgentSessions,
  isProcessAlive,
  killProcessGroupByPid,
} from "./processes.js";
import {
  type LaneOutcomeState,
  type StageLabel,
  laneStartedLabel,
  parseStageMarker,
  runResultLine as outcomeResultLine,
  runningResult,
  stoppedResult,
} from "./stages.js";
import {
  type Issue,
  addLabel,
  ensureGroupLabel,
  executionOrder,
  gh,
  ghAsync,
  issueFailuresAsync,
  issueRefs,
  laneResultPath,
  plansDir,
  removeGroupLabels,
  removeLabel,
  resolveTargets,
  resolveTargetsAsync,
  resultPath,
  succeedsAsync,
  uncommittedChangesAsync,
} from "./targets.js";
import {
  type MainCopyCheck,
  blockedUpdateReason,
  describeMainCopyState,
  ensureWorktree,
  fastForwardWorktree,
  fetchMainCopy,
  isBareLayout,
  isPrototype,
  laneWorktreeAndBranch,
  registeredWorktrees,
  syncMainCopy,
} from "./worktrees.js";

// Every launch: one lane per issue, each in its own git worktree, each
// running `overnight.ts lane <issue> --agent <name>` there.

export interface LaunchRequest {
  issues: number[];
  ready: boolean;
  maxParallel: number | null;
  // Token usage is always recorded, but only a --debug run reports it in
  // the results.
  debug: boolean;
}

type LaneState = LaneOutcomeState;

// The lane issue's title names a new worktree directory; an existing checkout
// of the lane branch is reused instead. Its labels mark a prototype, whose
// worktree and branch live under `prototype/`.
interface TitledLane extends Lane {
  title: string;
  labels: string[];
}

// What a pre-flight lookup found, or why it could not look.
interface Lookup<T> {
  value: T;
  failures: string[];
}

// The lanes that passed every pre-flight check, and the main copy's
// uncommitted changes (without the plans directory).
interface CheckedLaunch {
  lanes: TitledLane[];
  changes: string;
}

interface ActiveRun {
  pid: number;
  tokens: string[];
}

interface LaneRun {
  lane: TitledLane;
  agent: AgentName;
  // Forwarded to the lane so its result reports token usage only on --debug.
  debug: boolean;
  worktree: string;
  branch: string;
  state: LaneState;
  stage: StageLabel;
  tail: string[];
  result: string;
  // Epoch ms when the lane started; null while it waits in the pool.
  startedAt: number | null;
}

const overnightScript =
  ".yaawn/skills/yaawn-implement-plan/scripts/overnight.ts";

// The lane must run the orchestrator code of its own worktree — never the
// main copy's — so the script is resolved against the worktree and handed to
// the child as an absolute path, whatever npx/tsx do with relative paths.
export function laneScriptPath(worktree: string): string {
  return path.resolve(worktree, overnightScript);
}
const readyLabel = "Yaawn: Ready To Implement";
const issueListLimit = "1000";
const numberPattern = /^\d+$/;
const exitCodeTerminated = 143;
const pgrepNoMatch = 1;
const maxResultBytes = 1024 * 1024;
const failureTailLines = 20;
const execFileAsync = promisify(execFile);

// --- arguments

function positiveInteger(token: string | undefined, label: string): number {
  const value = Number(token);
  if (
    !numberPattern.test(token ?? "") ||
    !Number.isSafeInteger(value) ||
    value < 1
  ) {
    throw new Error(
      `${label} must be a positive integer, got ${JSON.stringify(token ?? "")}`,
    );
  }
  return value;
}

export const debugFlag = "--debug";

export interface DebugArguments {
  debug: boolean;
  rest: string[];
}

// --debug is a boolean flag: it takes no value and may appear only once.
export function splitDebugFlag(args: string[]): DebugArguments {
  const index = args.indexOf(debugFlag);
  if (index === -1) return { debug: false, rest: args };
  const rest = [...args.slice(0, index), ...args.slice(index + 1)];
  if (rest.includes(debugFlag))
    throw new Error(`${debugFlag} given more than once`);
  return { debug: true, rest };
}

export function parseLaunchRequest(args: string[]): LaunchRequest {
  const issues = new Set<number>();
  let ready = false;
  let maxParallel: number | null = null;
  let debug = false;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--ready") ready = true;
    else if (arg === debugFlag) debug = true;
    else if (arg === "--max-parallel" && maxParallel === null) {
      index += 1;
      maxParallel = positiveInteger(args[index], "--max-parallel");
    } else if (arg.startsWith("-"))
      throw new Error(`unexpected flag ${JSON.stringify(arg)}`);
    else issues.add(positiveInteger(arg, "issue"));
  }
  if (ready && issues.size > 0)
    throw new Error("--ready takes no issue numbers");
  if (!ready && issues.size === 0) throw new Error("no issue given");
  return { issues: [...issues], ready, maxParallel, debug };
}

// --- lanes

function toIssueNumber(text: string): number | null {
  const value = Number(text.trim());
  return numberPattern.test(text.trim()) &&
    Number.isSafeInteger(value) &&
    value > 0
    ? value
    : null;
}

const readyIssuesArgs = [
  "issue",
  "list",
  "--label",
  readyLabel,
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

export function readyLaneIssues(): number[] {
  return laneIssueNumbersFrom(gh(readyIssuesArgs));
}

async function readyLaneIssuesAsync(): Promise<number[]> {
  return laneIssueNumbersFrom(await ghAsync(readyIssuesArgs));
}

function resolvedLane(issue: number): Lane {
  return { issue, targets: executionOrder(resolveTargets(issue)) };
}

function titledLane(lane: Lane): TitledLane {
  const [issue] = lane.targets;
  return { ...lane, title: issue.title, labels: issue.labels };
}

// Both the worktree path and its actual branch come from one porcelain
// lookup, so a relaunch after a rename reports the branch that is really
// checked out — never a branch recomputed from the new title.
const laneWorktreeAndBranchFor = (
  lane: TitledLane,
): { path: string; branch: string } =>
  laneWorktreeAndBranch(lane.issue, lane.title, lane.labels);

const prototypeNote = (issue: number): string =>
  `prototype: the branch is never merged and no pull request is opened — run /yaawn-extract-learnings ${issue}`;

async function lookedUpLane(issue: number): Promise<Lookup<TitledLane[]>> {
  return lookup(
    resolveTargetsAsync(issue).then((targets) => [
      titledLane({ issue, targets: executionOrder(targets) }),
    ]),
    [],
    `lane #${issue}: could not resolve`,
  );
}

// Every lane is fetched in parallel and every lookup runs to completion, so
// all failures show at once; the lanes keep the order of their issues.
async function resolveLanes(
  request: LaunchRequest,
): Promise<Lookup<TitledLane[]>> {
  const laneIssues = request.ready
    ? await lookup(
        readyLaneIssuesAsync(),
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

// --- pre-flight

// Turns a failed lookup into a FAIL line, so parallel lookups never reject.
async function lookup<T>(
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

async function output(command: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync(command, args, { encoding: "utf-8" });
  return stdout;
}

async function toolFailure(
  failure: string,
  command: string,
  args: string[],
): Promise<string | null> {
  return (await succeedsAsync(command, args)) ? null : failure;
}

// Async counterpart of agent.ts's agentToolCheck; choice.agent comes from its allow-list.
async function agentToolFailure(choice: AgentChoice): Promise<string | null> {
  if (!choice.ok) return choice.failure;
  const notInstalled = await toolFailure(
    `${choice.agent} not installed`,
    "which",
    [choice.agent],
  );
  if (notInstalled !== null || choice.agent !== "claude") return notInstalled;
  return claudeVersionProbeFailure();
}

async function claudeVersionProbeFailure(): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync("claude", claudeVersionArgs, {
      encoding: "utf-8",
      timeout: claudeVersionTimeoutMs,
    });
    return claudeVersionFailure(stdout);
  } catch {
    return "unreadable claude version";
  }
}

async function toolFailures(choice: AgentChoice): Promise<string[]> {
  const failures = await Promise.all([
    toolFailure("gh not authenticated", "gh", ["auth", "status"]),
    agentToolFailure(choice),
    detectKeepAwakeTool() === undefined ? noKeepAwakeToolMessage : null,
    toolFailure("git worktree not available", "git", ["worktree", "list"]),
  ]);
  return failures.filter((failure): failure is string => failure !== null);
}

async function parentPid(pid: number): Promise<number> {
  try {
    const parent = Number(
      (await output("ps", ["-o", "ppid=", "-p", String(pid)])).trim(),
    );
    return Number.isSafeInteger(parent) ? parent : 0;
  } catch {
    return 0;
  }
}

// npx and tsx start this orchestrator through parent processes whose command
// lines match the run pattern too; none of them is another run.
async function ownProcessChain(): Promise<Set<number>> {
  const chain = new Set<number>();
  for (
    let pid = process.pid;
    pid > 1 && !chain.has(pid);
    pid = await parentPid(pid)
  ) {
    chain.add(pid);
  }
  return chain;
}

async function matchingPids(pattern: string): Promise<number[]> {
  try {
    return (await output("pgrep", ["-f", pattern]))
      .split("\n")
      .filter(Boolean)
      .map(Number);
  } catch (error) {
    if ((error as { code?: unknown }).code === pgrepNoMatch) return [];
    throw error;
  }
}

const runCommandMarker = "yaawn-implement-plan/scripts/overnight.ts run";

async function commandLine(pid: number): Promise<string> {
  try {
    return (await output("ps", ["-o", "args=", "-p", String(pid)])).trim();
  } catch {
    return "";
  }
}

function runArguments(args: string): string[] {
  const markerIndex = args.indexOf(runCommandMarker);
  if (markerIndex === -1) return [];
  return args
    .slice(markerIndex + runCommandMarker.length)
    .split(/\s+/)
    .filter(Boolean);
}

// The values after --max-parallel and --agent are not issues.
function runIssueArguments(tokens: string[]): number[] {
  return tokens
    .filter(
      (token, index) =>
        !["--max-parallel", "--agent"].includes(tokens[index - 1]),
    )
    .map(toIssueNumber)
    .filter((value): value is number => value !== null);
}

// Read before the lanes are known, so it can run alongside the other checks.
async function otherActiveRuns(): Promise<ActiveRun[]> {
  const [ownChain, pids] = await Promise.all([
    ownProcessChain(),
    matchingPids(runCommandMarker),
  ]);
  return Promise.all(
    pids
      .filter((pid) => !ownChain.has(pid))
      .map(async (pid) => ({
        pid,
        tokens: runArguments(await commandLine(pid)),
      })),
  );
}

// A --ready run's lanes are not on its command line, so it conflicts with every lane.
function otherRunFailures(
  { pid, tokens }: ActiveRun,
  laneIssues: number[],
): string[] {
  if (tokens.includes("--ready"))
    return [`overnight --ready run already active (pid ${pid})`];
  const activeIssues = runIssueArguments(tokens);
  return laneIssues
    .filter((issue) => activeIssues.includes(issue))
    .map((issue) => `overnight run already active for #${issue}`);
}

function activeRunFailures(lanes: Lane[], activeRuns: ActiveRun[]): string[] {
  const laneIssues = [...new Set(lanes.flatMap(laneIssueNumbers))];
  const failures = activeRuns.flatMap((run) =>
    otherRunFailures(run, laneIssues),
  );
  return [...new Set(failures)];
}

function filesFailures(issue: Issue): string[] {
  const { files, invalid } = filesToChange(issue);
  const failures: string[] = [];
  if (files.length === 0) {
    failures.push(
      `#${issue.number} lists no files under ### ${filesToChangeHeading} (run yaawn-create-plan)`,
    );
  }
  if (invalid.length > 0) {
    failures.push(
      `#${issue.number} ### ${filesToChangeHeading} entries that are not repo-relative paths: ${invalid.join(", ")}`,
    );
  }
  return failures;
}

// Worktrees live inside the project only in the bare-repo layout, so a repo
// that has not adopted it fails before any worktree is created.
async function bareLayoutFailures(): Promise<string[]> {
  const layout = await lookup(
    output("git", ["worktree", "list", "--porcelain"]).then(isBareLayout),
    false,
    "could not read the git worktree layout",
  );
  if (layout.failures.length > 0) return layout.failures;
  return layout.value
    ? []
    : [
        "this repository does not use the bare-repo layout (project root = bare .git, main copy in <project>/main) — set it up as described in .yaawn/yaawn-worktrees.md, or stay on the previous @yaawn/workflow version",
      ];
}

// Reporting only: pre-flight fetches to count commits but never merges.
function mainCopyFailures(check: MainCopyCheck, changes: string): string[] {
  if (!check.ok) return [check.reason];
  const { state } = check;
  if (state.kind === "diverged") return [describeMainCopyState(state)];
  return state.kind === "behind" && changes.trim()
    ? [blockedUpdateReason(state.behind)]
    : [];
}

function printMainCopyState(check: MainCopyCheck): void {
  if (check.ok && check.state.kind !== "diverged") {
    console.log(describeMainCopyState(check.state));
  }
}

function worktreeFailures(lane: TitledLane): string[] {
  const { path: worktree } = laneWorktreeAndBranchFor(lane);
  return existsSync(worktree) && !registeredWorktrees().has(worktree)
    ? [
        `lane #${lane.issue}: ${worktree} exists but is not a git worktree of this repository`,
      ]
    : [];
}

async function targetFailures(target: Issue): Promise<string[]> {
  return [...(await issueFailuresAsync(target)), ...filesFailures(target)];
}

async function laneFailures(lane: TitledLane): Promise<string[]> {
  const targets = await Promise.all(lane.targets.map(targetFailures));
  return [...targets.flat(), ...worktreeFailures(lane)];
}

function fileConflicts(lanes: Lane[]): string[] {
  const files = new Map(lanes.map((lane) => [lane.issue, laneFiles(lane)]));
  return lanePairs(lanes).flatMap(([first, second]) => {
    const shared = [...(files.get(first.issue) ?? [])].filter((file) =>
      files.get(second.issue)?.has(file),
    );
    return shared.length === 0
      ? []
      : [
          `lanes #${first.issue} and #${second.issue} both change: ${shared.join(", ")}`,
        ];
  });
}

function sharedTargetConflicts(owners: Map<number, number[]>): string[] {
  return [...owners]
    .filter(([, laneIssues]) => laneIssues.length > 1)
    .map(
      ([issue, laneIssues]) =>
        `#${issue} is part of lanes ${issueRefs(laneIssues)}`,
    );
}

function dependencyConflicts(
  lanes: Lane[],
  owners: Map<number, number[]>,
): string[] {
  return lanes.flatMap((lane) =>
    lane.targets.flatMap((target) =>
      target.externalDependsOn.flatMap((dependency) =>
        (owners.get(dependency) ?? [])
          .filter((owner) => owner !== lane.issue)
          .map(
            (owner) =>
              `#${target.number} (lane #${lane.issue}) depends on #${dependency} (lane #${owner}) — lanes run independently`,
          ),
      ),
    ),
  );
}

function crossLaneConflicts(lanes: Lane[]): string[] {
  const owners = laneOwners(lanes);
  return [
    ...sharedTargetConflicts(owners),
    ...fileConflicts(lanes),
    ...dependencyConflicts(lanes, owners),
  ];
}

function printCompatibleSuggestion(lanes: Lane[], conflicts: string[]): void {
  if (conflicts.length === 0) return;
  const graph = conflictGraph(lanes);
  const allGroups = allCompatibleGroups(
    lanes.map((lane) => lane.issue),
    graph,
  );
  // Groups of 2+ are the useful "run together" suggestions; singletons are
  // just issues that can run alone (always possible, not informative here).
  const groups = allGroups.filter((group) => group.length >= 2);
  console.log("");
  if (groups.length === 0) {
    console.log(
      "No two issues can be implemented together (all conflict pairwise).",
    );
    console.log("Run them one at a time:");
    lanes.forEach((lane) =>
      console.log(`  /yaawn-implement-plan ${lane.issue}`),
    );
  } else {
    console.log(
      "These groups can be implemented together (no shared files within a group):",
    );
    groups.forEach((group) =>
      console.log(`  /yaawn-implement-plan ${group.join(", ")}`),
    );
  }
}

// --- implementation groups

interface OpenIssue {
  number: number;
  labels: { name: string }[];
}

const isSingleIssueRun = (request: LaunchRequest): boolean =>
  !request.ready && request.issues.length === 1;

const isIssueNumber = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) > 0;

function openIssues(): OpenIssue[] {
  const raw = JSON.parse(
    gh([
      "issue",
      "list",
      "--state",
      "open",
      "--json",
      "number,labels",
      "--limit",
      issueListLimit,
    ]),
  ) as unknown;
  return Array.isArray(raw) ? (raw as OpenIssue[]) : [];
}

function hasGroupLabel({ number, labels }: OpenIssue): boolean {
  const names = Array.isArray(labels) ? labels.map(({ name }) => name) : [];
  return groupLabelRemovals(number, names).length > 0;
}

// Closed issues keep their labels: they record the group they ran in.
function wipeGroupLabels(): void {
  openIssues()
    .filter(({ number }) => isIssueNumber(number))
    .filter(hasGroupLabel)
    .forEach(({ number }) => removeGroupLabels(number));
}

// Groups span every ready lane issue, not only the lanes of this run.
function readyLanes(request: LaunchRequest, runLanes: Lane[]): Lane[] {
  if (request.ready) return runLanes;
  const known = new Map(runLanes.map((lane) => [lane.issue, lane]));
  return readyLaneIssues().map(
    (issue) => known.get(issue) ?? resolvedLane(issue),
  );
}

// A failed action only warns.
function applyLabelActions(actions: LabelAction[]): void {
  actions.forEach(({ issue, label, kind }) => {
    try {
      if (kind === "add") addLabel(issue, label);
      else removeLabel(issue, label);
      console.log(
        `${kind === "add" ? "added" : "removed"} label "${label}" on #${issue}`,
      );
    } catch (error) {
      console.log(
        `WARN could not ${kind} label "${label}" on #${issue}: ${errorMessage(error)}`,
      );
    }
  });
}

function ensuredGroupLabels(groups: ImplementationGroup[]): Set<string> {
  return new Set(
    groups
      .map(({ number }) => groupLabel(number))
      .filter((label) => {
        try {
          ensureGroupLabel(label);
          return true;
        } catch (error) {
          console.log(
            `WARN could not create label "${label}": ${errorMessage(error)}`,
          );
          return false;
        }
      }),
  );
}

// Every group label was just wiped, so the lanes start without any.
function labelGroups(lanes: Lane[]): ImplementationGroup[] {
  const assignment = assignGroups(lanes);
  const groups = groupsOf(assignment);
  const ensured = ensuredGroupLabels(groups);
  applyLabelActions(
    labelActions(assignment, new Map()).filter(({ label }) =>
      ensured.has(label),
    ),
  );
  return groups;
}

// At every --ready or multi-issue run start, all group labels are wiped and
// recalculated from scratch; single-issue runs leave them untouched. Labeling
// never blocks a launch: on any failure it warns and returns null, as it does
// for runs without ready lane issues.
function implementationGroups(
  request: LaunchRequest,
  lanes: Lane[],
): ImplementationGroup[] | null {
  if (isSingleIssueRun(request)) return null;
  try {
    wipeGroupLabels();
    const ready = readyLanes(request, lanes);
    return ready.length === 0 ? null : labelGroups(ready);
  } catch (error) {
    console.log(
      `WARN implementation groups not labeled: ${errorMessage(error)}`,
    );
    return null;
  }
}

function printImplementationGroups(groups: ImplementationGroup[]): void {
  console.log("");
  console.log(
    "Implementation groups (the issues of a group can be implemented together):",
  );
  groups.forEach(({ number, issues }) =>
    console.log(`  ${number}. /yaawn-implement-plan ${issues.join(" ")}`),
  );
}

function describeLane(lane: TitledLane): string[] {
  const prototype = isPrototype(lane.labels) ? ` (${prototypeNote(lane.issue)})` : "";
  const { path: worktree, branch } = laneWorktreeAndBranchFor(lane);
  const header = `  #${lane.issue} — worktree ${worktree}, branch ${branch}${prototype}`;
  const targets = lane.targets.map((target, index) => {
    const after =
      target.dependsOn.length > 0
        ? ` — after ${issueRefs(target.dependsOn)}`
        : "";
    return `    ${index + 1}. #${target.number} ${target.title}${after}`;
  });
  return [header, ...targets];
}

function printLanes(lanes: TitledLane[], maxParallel: number | null): void {
  const limit =
    maxParallel === null ? "all at once" : `at most ${maxParallel} at once`;
  console.log(`mode: parallel lanes (${limit}, one worktree each)`);
  console.log("lanes (targets of a lane run one at a time):");
  lanes.flatMap(describeLane).forEach((line) => console.log(line));
}

function printFailures(failures: string[]): void {
  failures.forEach((failure) => console.log(`FAIL ${failure}`));
}

function printUncommittedChanges(changes: string): void {
  console.log(
    `--- uncommitted changes in the main copy (without ${plansDir}/) — they stay in the main copy and never enter the worktrees; they block the update when the main copy is behind`,
  );
  console.log(changes);
}

// Prints the pre-flight and returns the lanes only when every check passes.
// Independent checks run in parallel; results print in a fixed order.
async function checkedLanes(
  request: LaunchRequest,
  choice: AgentChoice,
): Promise<CheckedLaunch | null> {
  const [tools, layout, mainCopy, activeRuns, changes] = await Promise.all([
    toolFailures(choice),
    bareLayoutFailures(),
    fetchMainCopy(),
    lookup(otherActiveRuns(), [], "could not check for active overnight runs"),
    lookup(uncommittedChangesAsync(), "", "could not list uncommitted changes"),
  ]);
  if (tools.length > 0) {
    printFailures(tools);
    return null;
  }
  if (layout.length > 0) {
    printFailures(layout);
    return null;
  }
  const resolved = await resolveLanes(request);
  if (resolved.failures.length > 0) {
    printFailures(resolved.failures);
    return null;
  }
  const lanes = resolved.value;
  if (lanes.length === 0) {
    printFailures([
      `nothing to implement: no open issue is labelled "${readyLabel}"`,
    ]);
    return null;
  }
  const conflicts = crossLaneConflicts(lanes);
  const failures = [
    ...activeRuns.failures,
    ...activeRunFailures(lanes, activeRuns.value),
    ...(await Promise.all(lanes.map(laneFailures))).flat(),
    ...changes.failures,
    ...mainCopyFailures(mainCopy, changes.value),
    ...conflicts,
  ];
  const leftoversCleared =
    failures.length === 0 && (await leftoverSessionsCleared(lanes));
  printLanes(lanes, request.maxParallel);
  printFailures(failures);
  printMainCopyState(mainCopy);
  printUncommittedChanges(changes.value);
  const groups = implementationGroups(request, lanes);
  if (groups) printImplementationGroups(groups);
  if (failures.length > 0) {
    if (!groups) printCompatibleSuggestion(lanes, conflicts);
    return null;
  }
  if (!leftoversCleared) return null;
  return { lanes, changes: changes.value };
}

// --- leftover agent sessions

const leftoverStopTimeoutMs = 5000;
const leftoverPollIntervalMs = 250;

// Paths come from the process table: control characters are replaced so
// a crafted directory name cannot rewrite the terminal.
const printable = (text: string): string =>
  // eslint-disable-next-line no-control-regex -- matches the C0/C1 control characters a crafted path could use to rewrite the terminal
  text.replace(/[\u0000-\u001f\u007f-\u009f]/g, "?");

function describeLeftover(session: LeftoverSession): string {
  const cwd = session.cwd === null ? "unreadable" : printable(session.cwd);
  const worktree = session.worktree ?? "unknown";
  return `  pid ${session.pid} — ${session.agent}, cwd ${cwd}, worktree ${worktree}`;
}

function printLeftovers(sessions: LeftoverSession[]): void {
  console.log(
    "--- agent sessions from a previous run are still running in the lane worktrees (an unreadable working directory counts, to fail closed)",
  );
  sessions.map(describeLeftover).forEach((line) => console.log(line));
}

async function scannedLeftovers(
  lanes: TitledLane[],
): Promise<LeftoverSession[] | null> {
  const worktrees = lanes.map((lane) => laneWorktreeAndBranchFor(lane).path);
  try {
    return await findLeftoverAgentSessions(worktrees, agentNames);
  } catch (error) {
    printFailures([
      `could not check for leftover agent sessions: ${errorMessage(error)}`,
    ]);
    return null;
  }
}

// Anything but an explicit "stop" refuses: the orchestrator never kills on
// its own, and never without a terminal to ask.
async function leftoverChoice(): Promise<"stop" | "refuse"> {
  if (!process.stdin.isTTY) {
    console.log(
      "no terminal to choose whether to stop them; refusing to start. Stop the sessions (or ask the human) before launching",
    );
    return "refuse";
  }
  const prompt = createPrompt({ input: process.stdin, output: process.stdout });
  try {
    const answer = await prompt.question(
      "stop them, or refuse to start? [stop/refuse] (default: refuse) ",
    );
    return /^stop( them)?$/i.test(answer.trim()) ? "stop" : "refuse";
  } finally {
    prompt.close();
  }
}

async function survivorsAfterStop(pids: number[]): Promise<number[]> {
  const deadline = Date.now() + leftoverStopTimeoutMs;
  let alive = pids.filter(isProcessAlive);
  while (alive.length > 0 && Date.now() < deadline) {
    await delay(leftoverPollIntervalMs);
    alive = alive.filter(isProcessAlive);
  }
  return alive;
}

function signalLeftovers(pids: number[]): string[] {
  return pids.flatMap((pid) => {
    try {
      killProcessGroupByPid(pid, "SIGTERM");
      return [];
    } catch (error) {
      return [`could not stop pid ${pid}: ${errorMessage(error)}`];
    }
  });
}

async function stoppedLeftovers(sessions: LeftoverSession[]): Promise<boolean> {
  const pids = sessions.map((session) => session.pid);
  const signalFailures = signalLeftovers(pids);
  const survivors = await survivorsAfterStop(pids);
  const failures = [
    ...signalFailures,
    ...survivors.map(
      (pid) =>
        `pid ${pid} still running ${leftoverStopTimeoutMs / 1000}s after SIGTERM — not starting`,
    ),
  ];
  printFailures(failures);
  if (failures.length > 0) return false;
  console.log("leftover agent sessions stopped");
  return true;
}

// Runs after the lanes resolve and before the results print, only once
// every other check passed, so the sessions of another active run (whose
// lanes already fail the pre-flight) are never offered for stopping.
async function leftoverSessionsCleared(lanes: TitledLane[]): Promise<boolean> {
  const sessions = await scannedLeftovers(lanes);
  if (sessions === null) return false;
  if (sessions.length === 0) return true;
  printLeftovers(sessions);
  const choice = await leftoverChoice();
  if (choice === "refuse") {
    console.log("leftover agent sessions: chose to refuse to start");
    return false;
  }
  console.log("leftover agent sessions: chose to stop them");
  return stoppedLeftovers(sessions);
}

// Without a terminal nobody can answer: fail closed so preflight never
// passes without a confirmation, and the caller asks the human instead.
async function confirmedUncommittedChanges(): Promise<boolean> {
  if (!process.stdin.isTTY) {
    console.log(
      "uncommitted changes in the main copy — no terminal to confirm; not continuing. Confirm with the human (or commit the changes) before launching",
    );
    return false;
  }
  const prompt = createPrompt({ input: process.stdin, output: process.stdout });
  try {
    const answer = await prompt.question("continue anyway? [y/N] ");
    return /^y(es)?$/i.test(answer.trim());
  } finally {
    prompt.close();
  }
}

// The agent is read in the main copy: a lane worktree branches from HEAD and
// may lack an uncommitted settings file, so each lane gets it as --agent.
export async function preflightMany(
  request: LaunchRequest,
  agentOption: string | null,
): Promise<boolean> {
  const checked = await checkedLanes(request, readAgent(agentOption));
  if (checked === null) return false;
  return checked.changes.trim() ? confirmedUncommittedChanges() : true;
}

// --- process output

function keepTail(stream: Readable | null, tail: string[]): void {
  if (!stream) return;
  createInterface({ input: stream }).on("line", (line) => {
    tail.push(line);
    if (tail.length > failureTailLines) tail.shift();
  });
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const firstLine = (text: string): string => text.split("\n")[0];

function codeBlock(lines: string[]): string {
  const longestBacktickRun = Math.max(
    0,
    ...lines
      .flatMap((line) => line.match(/`+/g) ?? [])
      .map((run) => run.length),
  );
  const fence = "`".repeat(Math.max(3, longestBacktickRun + 1));
  return [fence, ...lines, fence].join("\n");
}

function failureLines(tail: string[]): string {
  return tail.length === 0
    ? "no output captured"
    : `last ${tail.length} output lines:\n${codeBlock(tail)}`;
}

// --- run

function logState(run: LaneRun, label: LaneState | StageLabel): void {
  console.log(`${new Date().toISOString()} #${run.lane.issue} ${label}`);
}

function setState(run: LaneRun, state: LaneState): void {
  run.state = state;
  logState(run, state);
}

// Only the exact marker of the lane's own issue moves its stage; every other
// line of lane output is never interpreted.
function watchStages(run: LaneRun, stream: Readable | null): void {
  if (!stream) return;
  createInterface({ input: stream }).on("line", (line) => {
    const stage = parseStageMarker(line, run.lane.issue);
    if (stage === undefined || run.state !== "started") return;
    run.stage = stage;
    logState(run, stage);
    saveRunningResult(run);
  });
}

// The pipe stays open for the lane's life: the lane stops itself when its
// stdin ends, so it never outlives this process.
function keepStdinOpen(child: ChildProcess, run: LaneRun): void {
  child.stdin?.on("error", (error) => {
    run.tail.push(`lane stdin closed: ${error.message}`);
  });
}

function startLaneProcess(run: LaneRun): ChildProcess {
  const child = spawn(
    "npx",
    [
      "tsx",
      laneScriptPath(run.worktree),
      "lane",
      String(run.lane.issue),
      "--agent",
      run.agent,
      ...(run.debug ? [debugFlag] : []),
    ],
    {
      cwd: run.worktree,
      env: { ...process.env, NO_COLOR: "1" },
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  keepStdinOpen(child, run);
  watchStages(run, child.stdout);
  keepTail(child.stdout, run.tail);
  keepTail(child.stderr, run.tail);
  return child;
}

function runLaneProcess(
  run: LaneRun,
  children: Set<ChildProcess>,
): Promise<number | null> {
  return new Promise((resolve) => {
    const child = startLaneProcess(run);
    children.add(child);
    let settled = false;
    const settle = (code: number | null): void => {
      if (settled) return;
      settled = true;
      children.delete(child);
      resolve(code);
    };
    child.on("error", (error) => {
      run.tail.push(`failed to start: ${error.message}`);
      settle(null);
    });
    child.on("exit", (code) => {
      void drainOutput(child).then(() => settle(code));
    });
  });
}

function terminateChild(child: ChildProcess): void {
  try {
    child.kill("SIGTERM");
  } catch (error) {
    console.error(`could not stop lane process: ${errorMessage(error)}`);
  }
}

// Wall-clock, whatever the lane's outcome. A lane stopped before it started
// has no duration; a clock that jumps back reads 0, never a negative one.
export function laneDurationOf(startedAt: number | null): {
  durationMs?: number;
} {
  if (startedAt === null) return {};
  return { durationMs: Math.max(0, Date.now() - startedAt) };
}

const isUnfinished = (run: LaneRun): boolean =>
  run.state !== "done" && run.state !== "failed";

// Appends the lane's run metric to the issue's log in the lane's worktree —
// committed on the issue's branch, never written to the main copy. A lane
// without a worktree has nowhere to record it. A failed append never fails
// the lane.
function recordRunMetric(run: LaneRun): void {
  if (!existsSync(run.worktree)) {
    console.error(
      `run metric for #${run.lane.issue} not recorded: no worktree ${run.worktree}`,
    );
    return;
  }
  try {
    const state: RunMetricState =
      run.state === "done"
        ? "done"
        : run.state === "stopped"
          ? "stopped"
          : "failed";
    appendIssueRunMetric(run.worktree, run.lane.issue, {
      timestamp: new Date().toISOString(),
      issue: run.lane.issue,
      step: "implement",
      state,
      ...(run.state === "stopped" ? { stage: run.stage } : {}),
      agent: run.agent,
      debug: run.debug,
      prototype: isPrototype(run.lane.labels),
      worktree: run.worktree,
      branch: run.branch,
      ...laneDurationOf(run.startedAt),
      sessions: readLaneSessions(
        path.join(run.worktree, laneMetricsPath(run.lane.issue)),
        run.lane.issue,
      ),
    });
  } catch (error) {
    console.error(
      `could not append the run metric for #${run.lane.issue}: ${errorMessage(error)}`,
    );
  }
}

function stopLane(run: LaneRun): void {
  run.state = "stopped";
  run.result = laneReport(
    run,
    `${stoppedResult(run.lane.issue, run.stage)}\n${failureLines(run.tail)}`,
  );
  writeLiveResult(run);
  recordRunMetric(run);
}

function printSummary(runs: LaneRun[]): void {
  try {
    console.log(`\n${combinedResult(runs)}`);
  } catch (error) {
    console.error(`could not print the summary: ${errorMessage(error)}`);
  }
}

// Set once a shutdown signal arrives: from then on the stop path owns every
// unfinished lane, so no lane starts and none finishes as done or failed.
interface Shutdown {
  stopping: boolean;
}

const laneExitWaitMs = 5000;

function laneExited(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve();
  }
  return new Promise((resolve) => child.once("exit", () => resolve()));
}

// Lanes get up to laneExitWaitMs in total to record their in-flight session
// and exit; a second signal cuts the wait short and records what is on disk.
// Then writes synchronously and exits: one lane's failed write never keeps
// the others, the summary, or the exit from happening.
function stopLanesOnSignal(
  runs: LaneRun[],
  children: Set<ChildProcess>,
  shutdown: Shutdown,
): void {
  let endWait = (): void => {};
  const stop = (): void => {
    if (shutdown.stopping) {
      endWait();
      return;
    }
    shutdown.stopping = true;
    const lanes = [...children];
    lanes.forEach(terminateChild);
    let timer: NodeJS.Timeout | undefined;
    const waits = [
      Promise.all(lanes.map(laneExited)),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, laneExitWaitMs);
      }),
      new Promise<void>((resolve) => {
        endWait = resolve;
      }),
    ];
    void Promise.race(waits).then(() => {
      clearTimeout(timer);
      runs.filter(isUnfinished).forEach(stopLane);
      printSummary(runs);
      process.exit(exitCodeTerminated);
    });
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  process.on("SIGHUP", stop);
}

// O_NOFOLLOW: the lane's sessions run with all tools allowed, so the result
// file could be a symlink to a secret — never follow it into the main copy.
function readBoundedFile(file: string): string {
  const descriptor = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const { size } = fstatSync(descriptor);
    if (size > maxResultBytes)
      throw new Error(`${file} is ${size} bytes (limit ${maxResultBytes})`);
    return readFileSync(descriptor, "utf-8");
  } finally {
    closeSync(descriptor);
  }
}

function readWorktreeResult(run: LaneRun): string | null {
  const file = path.join(run.worktree, laneResultPath(run.lane.issue));
  try {
    return readBoundedFile(file).trim();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      run.tail.push(`could not read ${file}: ${errorMessage(error)}`);
    }
    return null;
  }
}

// Mirrors the single-issue run: exit code 0 only when every target is done,
// and its result ends with "run result: all N targets done".
function isLaneDone(code: number | null, result: string | null): boolean {
  return (
    code === 0 &&
    result !== null &&
    /^run result: all \d+ targets done$/m.test(result)
  );
}

function recordExitCode(code: number | null, tail: string[]): void {
  if (code === 0) return;
  tail.push(
    code === null
      ? "lane run did not exit normally"
      : `lane run exited with code ${code}`,
  );
}

function laneReport(run: LaneRun, body: string): string {
  return [
    body,
    ...(isPrototype(run.lane.labels) ? [prototypeNote(run.lane.issue)] : []),
  ].join("\n\n");
}

function laneResult(run: LaneRun, worktreeResult: string | null): string {
  return laneReport(
    run,
    worktreeResult ??
      `#${run.lane.issue} ${run.state}\n${failureLines(run.tail)}`,
  );
}

const resultFileOf = (run: LaneRun): string =>
  path.join(run.worktree, resultPath(run.lane.issue));

// The result goes into the lane's worktree, never the main copy. A lane whose
// worktree could not be created has no file: its result is in the summary
// printed at the end. O_NOFOLLOW and real folders only: the lane's sessions
// run with all tools allowed and could plant a symlink there.
function writeResultFile(run: LaneRun): void {
  if (!existsSync(run.worktree)) return;
  realDirBelow(run.worktree, plansDir);
  const descriptor = openSync(
    resultFileOf(run),
    constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW,
  );
  try {
    writeSync(descriptor, `${run.result}\n`);
  } finally {
    closeSync(descriptor);
  }
}

// A live result that cannot be written leaves the lane's state untouched.
function writeLiveResult(run: LaneRun): void {
  try {
    writeResultFile(run);
  } catch (error) {
    console.error(`could not write ${resultFileOf(run)}: ${errorMessage(error)}`);
  }
}

function saveRunningResult(run: LaneRun): void {
  run.result = laneReport(run, runningResult(run.lane.issue, run.stage));
  writeLiveResult(run);
}

// Fails the lane when its main result file cannot be written.
function saveLaneResult(run: LaneRun): void {
  try {
    writeResultFile(run);
  } catch (error) {
    const failure = `could not write ${resultFileOf(run)}: ${errorMessage(error)}`;
    console.error(failure);
    run.state = "failed";
    run.tail.push(failure);
    run.result = `${run.result}\n\n${failure}`;
  }
}

function finishLane(run: LaneRun, code: number | null): void {
  recordExitCode(code, run.tail);
  const worktreeResult = readWorktreeResult(run);
  run.state = isLaneDone(code, worktreeResult) ? "done" : "failed";
  run.result = laneResult(run, worktreeResult);
  saveLaneResult(run);
  setState(run, run.state);
  recordRunMetric(run);
}

// A worktree created by planning may lag the freshly synced main copy. A lag
// that cannot be fast-forwarded is reported, never fatal.
function bringWorktreeUpToDate(run: LaneRun): void {
  try {
    const stays = fastForwardWorktree(run.worktree);
    if (stays !== null) {
      console.log(`#${run.lane.issue}: worktree not brought up to date — ${stays}`);
    }
  } catch (error) {
    console.log(
      `#${run.lane.issue}: worktree not brought up to date — ${errorMessage(error)}`,
    );
  }
}

// A lane that cannot get its worktree fails alone; the other lanes go on.
async function runLane(
  run: LaneRun,
  children: Set<ChildProcess>,
  shutdown: Shutdown,
): Promise<void> {
  if (shutdown.stopping) return;
  run.startedAt = Date.now();
  setState(run, "started");
  try {
    ensureWorktree(run.worktree, run.branch);
  } catch (error) {
    run.tail.push(
      `could not create worktree ${run.worktree}: ${errorMessage(error)}`,
    );
    finishLane(run, null);
    return;
  }
  bringWorktreeUpToDate(run);
  saveRunningResult(run);
  const code = await runLaneProcess(run, children);
  if (shutdown.stopping) return;
  finishLane(run, code);
}

// A waiting lane starts as soon as a running one ends.
async function runPool(
  runs: LaneRun[],
  maxParallel: number,
  runOne: (run: LaneRun) => Promise<void>,
): Promise<void> {
  const waiting = [...runs];
  const worker = async (): Promise<void> => {
    for (let run = waiting.shift(); run !== undefined; run = waiting.shift()) {
      await runOne(run);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(maxParallel, runs.length) }, worker),
  );
}

function runResultLine(runs: LaneRun[]): string {
  return outcomeResultLine(
    runs.map((run) => ({
      issue: run.lane.issue,
      state: run.state,
      stage: run.stage,
    })),
  );
}

function combinedResult(runs: LaneRun[]): string {
  return [
    "--- summary",
    ...runs.map((run) => run.result),
    runResultLine(runs),
  ].join("\n\n");
}

// Only a regular file in a real plans folder: never follow a planted link.
function removeEarlierResult(run: LaneRun): void {
  try {
    const plans = path.join(run.worktree, plansDir);
    if (!lstatSync(plans).isDirectory()) return;
    if (lstatSync(resultFileOf(run)).isFile()) rmSync(resultFileOf(run));
  } catch {
    // No worktree, no plans folder or no earlier result: nothing to remove.
  }
}

function newLaneRun(
  lane: TitledLane,
  agent: AgentName,
  debug: boolean,
): LaneRun {
  const { path: worktree, branch } = laneWorktreeAndBranchFor(lane);
  return {
    lane,
    agent,
    debug,
    worktree,
    branch,
    state: "started",
    stage: laneStartedLabel,
    tail: [],
    result: "",
    startedAt: null,
  };
}

export async function runMany(
  request: LaunchRequest,
  agentOption: string | null,
): Promise<boolean> {
  const choice = readAgent(agentOption);
  const checked = await checkedLanes(request, choice);
  if (checked === null || !choice.ok) return false;
  // Once, before any lane's worktree exists, so every lane starts from it.
  const sync = await syncMainCopy();
  if (!sync.ok) {
    printFailures([sync.reason]);
    return false;
  }
  if (sync.updated) console.log("main copy brought up to date");
  const { lanes } = checked;
  const { agent } = choice;
  const runs = lanes.map((lane) => newLaneRun(lane, agent, request.debug));
  runs.forEach(removeEarlierResult);
  await keepAwakeWhileRunning();
  printWalkAwayBanner(agent);
  const children = new Set<ChildProcess>();
  const shutdown: Shutdown = { stopping: false };
  stopLanesOnSignal(runs, children, shutdown);
  await runPool(runs, request.maxParallel ?? runs.length, (run) =>
    runLane(run, children, shutdown),
  );
  // The stop path prints the summary and exits.
  if (shutdown.stopping) return false;
  console.log(`\n${combinedResult(runs)}`);
  return runs.every((run) => run.state === "done");
}
