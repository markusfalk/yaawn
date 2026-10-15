import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";
import { finished } from "node:stream/promises";
import { setTimeout as delay } from "node:timers/promises";
import {
  type AgentChoice,
  type AgentName,
  agentToolCheck,
  readAgent,
} from "./agent.js";
import {
  keepMacAwakeWhileRunning,
  printWalkAwayBanner,
} from "./caffeinate.js";
import {
  type Issue,
  executionOrder,
  gh,
  issueFailures,
  issueRefs,
  plansDir,
  resolveTargets,
  resultPath,
  sectionContent,
  succeeds,
  uncommittedChanges,
} from "./targets.js";

// Several issues in one launch: one lane per issue, each in its own git
// worktree, each running today's single-issue `overnight.ts run <issue> --agent <name>`.

export interface LaunchRequest {
  issues: number[];
  ready: boolean;
  maxParallel: number | null;
}

interface Lane {
  issue: number;
  targets: Issue[];
}

type LaneState = "started" | "done" | "failed";

interface LaneRun {
  lane: Lane;
  agent: AgentName;
  worktree: string;
  state: LaneState;
  tail: string[];
  result: string;
}

interface FilesToChange {
  files: string[];
  invalid: string[];
}

const overnightScript = ".agents/skills/yaawn-implement-plan/scripts/overnight.ts";
const readyLabel = "Ready To Implement";
const readyListLimit = "1000";
const filesToChangeHeading = "Files to Change";
const numberPattern = /^\d+$/;
const bulletPattern = /^[-*+]\s+(.*)$/;
const exitCodeTerminated = 143;
const pgrepNoMatch = 1;
const maxResultBytes = 1024 * 1024;
const failureTailLines = 20;
const outputDrainTimeoutMs = 5000;

const branchName = (issue: number): string => `yaawn/${issue}`;

// --- arguments

function positiveInteger(token: string | undefined, label: string): number {
  const value = Number(token);
  if (!numberPattern.test(token ?? "") || !Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${label} must be a positive integer, got ${JSON.stringify(token ?? "")}`);
  }
  return value;
}

export function parseLaunchRequest(args: string[]): LaunchRequest {
  const issues = new Set<number>();
  let ready = false;
  let maxParallel: number | null = null;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--ready") ready = true;
    else if (arg === "--max-parallel" && maxParallel === null) {
      index += 1;
      maxParallel = positiveInteger(args[index], "--max-parallel");
    } else if (arg.startsWith("-")) throw new Error(`unexpected flag ${JSON.stringify(arg)}`);
    else issues.add(positiveInteger(arg, "issue"));
  }
  if (ready && issues.size > 0) throw new Error("--ready takes no issue numbers");
  if (!ready && issues.size === 0) throw new Error("no issue given");
  return { issues: [...issues], ready, maxParallel };
}

// --- lanes

function toIssueNumber(text: string): number | null {
  const value = Number(text.trim());
  return numberPattern.test(text.trim()) && Number.isSafeInteger(value) && value > 0
    ? value
    : null;
}

function readyIssues(): number[] {
  return gh([
    "issue", "list",
    "--label", readyLabel,
    "--state", "open",
    "--json", "number",
    "--limit", readyListLimit,
    "--jq", ".[].number",
  ])
    .split("\n")
    .map(toIssueNumber)
    .filter((issue): issue is number => issue !== null);
}

function isNotFound(error: unknown): boolean {
  const stderr = (error as { stderr?: unknown }).stderr;
  return typeof stderr === "string" && stderr.includes("HTTP 404");
}

function parentIssue(issue: number): number | null {
  try {
    const parent = execFileSync(
      "gh",
      ["api", `repos/{owner}/{repo}/issues/${issue}/parent`, "--jq", ".number"],
      { encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"] },
    );
    return toIssueNumber(parent);
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

// Ready sub-issues of the same parent share one lane: `run <parent>` runs
// them one after another, as a single-issue launch of the parent would.
function readyLaneIssues(): number[] {
  const laneIssues = readyIssues().map((issue) => parentIssue(issue) ?? issue);
  return [...new Set(laneIssues)].sort((a, b) => a - b);
}

function resolveLanes(request: LaunchRequest): Lane[] {
  const laneIssues = request.ready ? readyLaneIssues() : request.issues;
  return laneIssues.map((issue) => ({
    issue,
    targets: executionOrder(resolveTargets(issue)),
  }));
}

// --- worktrees

function git(args: string[]): string {
  return execFileSync("git", args, {
    encoding: "utf-8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function worktreePath(issue: number): string {
  const root = git(["rev-parse", "--show-toplevel"]).trim();
  return path.join(path.dirname(root), `${path.basename(root)}-yaawn-${issue}`);
}

function registeredWorktrees(): Set<string> {
  const prefix = "worktree ";
  return new Set(
    git(["worktree", "list", "--porcelain"])
      .split("\n")
      .filter((line) => line.startsWith(prefix))
      .map((line) => line.slice(prefix.length)),
  );
}

function branchExists(branch: string): boolean {
  return succeeds("git", ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`]);
}

// Reused on relaunch: an existing worktree keeps the work of an earlier run.
function ensureWorktree(worktree: string, issue: number): void {
  if (registeredWorktrees().has(worktree) && existsSync(worktree)) return;
  const branch = branchName(issue);
  const args = branchExists(branch)
    ? ["worktree", "add", worktree, branch]
    : ["worktree", "add", "-b", branch, worktree, "HEAD"];
  git(args);
}

// --- pre-flight

function toolFailures(choice: AgentChoice): string[] {
  const checks: [string, boolean][] = [
    ["gh not authenticated", succeeds("gh", ["auth", "status"])],
    agentToolCheck(choice),
    ["caffeinate not installed", succeeds("which", ["caffeinate"])],
    ["git worktree not available", succeeds("git", ["worktree", "list"])],
  ];
  return checks.filter(([, ok]) => !ok).map(([failure]) => failure);
}

function parentPid(pid: number): number {
  try {
    const parent = Number(execFileSync("ps", ["-o", "ppid=", "-p", String(pid)], { encoding: "utf-8" }).trim());
    return Number.isSafeInteger(parent) ? parent : 0;
  } catch {
    return 0;
  }
}

// npx and tsx start this orchestrator through parent processes whose command
// lines match the run pattern too; none of them is another run.
function ownProcessChain(): Set<number> {
  const chain = new Set<number>();
  for (let pid = process.pid; pid > 1 && !chain.has(pid); pid = parentPid(pid)) {
    chain.add(pid);
  }
  return chain;
}

function matchingPids(pattern: string): number[] {
  try {
    return execFileSync("pgrep", ["-f", pattern], { encoding: "utf-8" })
      .split("\n")
      .filter(Boolean)
      .map(Number);
  } catch (error) {
    if ((error as { status?: unknown }).status === pgrepNoMatch) return [];
    throw error;
  }
}

const runCommandMarker = "yaawn-implement-plan/scripts/overnight.ts run";

function commandLine(pid: number): string {
  try {
    return execFileSync("ps", ["-o", "args=", "-p", String(pid)], { encoding: "utf-8" }).trim();
  } catch {
    return "";
  }
}

function runArguments(args: string): string[] {
  const markerIndex = args.indexOf(runCommandMarker);
  if (markerIndex === -1) return [];
  return args.slice(markerIndex + runCommandMarker.length).split(/\s+/).filter(Boolean);
}

// The values after --max-parallel and --agent are not issues.
function runIssueArguments(tokens: string[]): number[] {
  return tokens
    .filter((token, index) => !["--max-parallel", "--agent"].includes(tokens[index - 1]))
    .map(toIssueNumber)
    .filter((value): value is number => value !== null);
}

// A --ready run's lanes are not on its command line, so it conflicts with every lane.
function otherRunFailures(pid: number, laneIssues: number[]): string[] {
  const tokens = runArguments(commandLine(pid));
  if (tokens.includes("--ready")) return [`overnight --ready run already active (pid ${pid})`];
  const activeIssues = runIssueArguments(tokens);
  return laneIssues
    .filter((issue) => activeIssues.includes(issue))
    .map((issue) => `overnight run already active for #${issue}`);
}

function laneIssueNumbers(lane: Lane): number[] {
  return [...new Set([lane.issue, ...lane.targets.map((target) => target.number)])];
}

function activeRunFailures(lanes: Lane[]): string[] {
  const ownChain = ownProcessChain();
  const laneIssues = [...new Set(lanes.flatMap(laneIssueNumbers))];
  const failures = matchingPids(runCommandMarker)
    .filter((pid) => !ownChain.has(pid))
    .flatMap((pid) => otherRunFailures(pid, laneIssues));
  return [...new Set(failures)];
}

function normalizedRepoPath(entry: string): string | null {
  const raw = entry.replaceAll("`", "").trim();
  if (!raw || path.posix.isAbsolute(raw) || path.win32.isAbsolute(raw)) return null;
  if (raw.split(/[\\/]/).includes("..")) return null;
  const normalized = path.posix.normalize(raw).replace(/\/+$/, "");
  return normalized && normalized !== "." ? normalized : null;
}

function filesToChange(issue: Issue): FilesToChange {
  const result: FilesToChange = { files: [], invalid: [] };
  sectionContent(issue.body, filesToChangeHeading)
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .forEach((line) => {
      const entry = bulletPattern.exec(line)?.[1];
      const file = entry === undefined ? null : normalizedRepoPath(entry);
      if (file) result.files.push(file);
      else result.invalid.push(line);
    });
  return result;
}

function filesFailures(issue: Issue): string[] {
  const { files, invalid } = filesToChange(issue);
  const failures: string[] = [];
  if (files.length === 0) {
    failures.push(`#${issue.number} lists no files under ### ${filesToChangeHeading} (run yaawn-create-plan)`);
  }
  if (invalid.length > 0) {
    failures.push(`#${issue.number} ### ${filesToChangeHeading} entries that are not repo-relative paths: ${invalid.join(", ")}`);
  }
  return failures;
}

function worktreeFailures(lane: Lane): string[] {
  const worktree = worktreePath(lane.issue);
  return existsSync(worktree) && !registeredWorktrees().has(worktree)
    ? [`lane #${lane.issue}: ${worktree} exists but is not a git worktree of this repository`]
    : [];
}

function laneFailures(lane: Lane): string[] {
  return [
    ...lane.targets.flatMap((target) => [...issueFailures(target), ...filesFailures(target)]),
    ...worktreeFailures(lane),
  ];
}

function laneFiles(lane: Lane): Set<string> {
  return new Set(lane.targets.flatMap((target) => filesToChange(target).files));
}

function lanePairs(lanes: Lane[]): [Lane, Lane][] {
  return lanes.flatMap((first, index) =>
    lanes.slice(index + 1).map((second): [Lane, Lane] => [first, second]),
  );
}

function fileConflicts(lanes: Lane[]): string[] {
  const files = new Map(lanes.map((lane) => [lane.issue, laneFiles(lane)]));
  return lanePairs(lanes).flatMap(([first, second]) => {
    const shared = [...(files.get(first.issue) ?? [])].filter((file) =>
      files.get(second.issue)?.has(file),
    );
    return shared.length === 0
      ? []
      : [`lanes #${first.issue} and #${second.issue} both change: ${shared.join(", ")}`];
  });
}

// Every issue a lane covers — its own number and its targets — mapped to the
// lanes that cover it.
function laneOwners(lanes: Lane[]): Map<number, number[]> {
  const owners = new Map<number, number[]>();
  lanes.forEach((lane) =>
    laneIssueNumbers(lane).forEach((issue) =>
      owners.set(issue, [...(owners.get(issue) ?? []), lane.issue]),
    ),
  );
  return owners;
}

function sharedTargetConflicts(owners: Map<number, number[]>): string[] {
  return [...owners]
    .filter(([, laneIssues]) => laneIssues.length > 1)
    .map(([issue, laneIssues]) => `#${issue} is part of lanes ${issueRefs(laneIssues)}`);
}

function dependencyConflicts(lanes: Lane[], owners: Map<number, number[]>): string[] {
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

// Adjacency map: lane issue → set of lane issues it conflicts with.
function conflictGraph(lanes: Lane[]): Map<number, Set<number>> {
  const graph = new Map<number, Set<number>>();
  lanes.forEach((lane) => graph.set(lane.issue, new Set()));
  const addEdge = (a: number, b: number): void => {
    if (a === b) return;
    graph.get(a)?.add(b);
    graph.get(b)?.add(a);
  };

  const owners = laneOwners(lanes);
  const files = new Map(lanes.map((lane) => [lane.issue, laneFiles(lane)]));

  lanePairs(lanes).forEach(([first, second]) => {
    const shared = [...(files.get(first.issue) ?? [])].filter((file) =>
      files.get(second.issue)?.has(file),
    );
    if (shared.length > 0) addEdge(first.issue, second.issue);
  });

  [...owners].forEach(([, laneIssues]) => {
    for (let i = 0; i < laneIssues.length; i++) {
      for (let j = i + 1; j < laneIssues.length; j++) {
        addEdge(laneIssues[i], laneIssues[j]);
      }
    }
  });

  lanes.forEach((lane) => {
    lane.targets.forEach((target) => {
      target.externalDependsOn.forEach((dependency) => {
        (owners.get(dependency) ?? [])
          .filter((owner) => owner !== lane.issue)
          .forEach((owner) => addEdge(lane.issue, owner));
      });
    });
  });

  return graph;
}

// Every maximal independent set in the conflict graph — each is a group of
// lanes that can run together (no shared files, targets, or cross-lane deps).
// Recursive: pick a vertex v; every MIS either contains v (recurse on the
// rest minus v's neighbours) or excludes v (recurse on the rest, keep only
// sets that touch a neighbour of v so they stay maximal in the full graph).
function allCompatibleGroups(
  vertices: number[],
  graph: Map<number, Set<number>>,
): number[][] {
  if (vertices.length === 0) return [[]];
  const [v, ...rest] = vertices;
  const neighbors = graph.get(v) ?? new Set<number>();
  const withoutNeighbors = rest.filter((u) => !neighbors.has(u));
  const withV = allCompatibleGroups(withoutNeighbors, graph).map((s) => [v, ...s]);
  const withoutV = allCompatibleGroups(rest, graph).filter((s) =>
    s.some((u) => neighbors.has(u)),
  );
  return [...withV, ...withoutV];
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
    console.log("No two issues can be implemented together (all conflict pairwise).");
    console.log("Run them one at a time:");
    lanes.forEach((lane) =>
      console.log(`  /yaawn-implement-plan ${lane.issue}`),
    );
  } else {
    console.log("These groups can be implemented together (no shared files within a group):");
    groups.forEach((group) =>
      console.log(`  /yaawn-implement-plan ${group.join(", ")}`),
    );
  }
}

function describeLane(lane: Lane): string[] {
  const header = `  #${lane.issue} — worktree ${worktreePath(lane.issue)}, branch ${branchName(lane.issue)}`;
  const targets = lane.targets.map((target, index) => {
    const after = target.dependsOn.length > 0 ? ` — after ${issueRefs(target.dependsOn)}` : "";
    return `    ${index + 1}. #${target.number} ${target.title}${after}`;
  });
  return [header, ...targets];
}

function printLanes(lanes: Lane[], maxParallel: number | null): void {
  const limit = maxParallel === null ? "all at once" : `at most ${maxParallel} at once`;
  console.log(`mode: parallel lanes (${limit}, one worktree each)`);
  console.log("lanes (targets of a lane run one at a time):");
  lanes.flatMap(describeLane).forEach((line) => console.log(line));
}

function printFailures(failures: string[]): void {
  failures.forEach((failure) => console.log(`FAIL ${failure}`));
}

function printUncommittedChanges(): void {
  console.log(
    `--- uncommitted changes in the main copy (without ${plansDir}/) — not in the worktrees, which branch from HEAD`,
  );
  console.log(uncommittedChanges());
}

// Prints the pre-flight and returns the lanes only when every check passes.
function checkedLanes(request: LaunchRequest, choice: AgentChoice): Lane[] | null {
  const tools = toolFailures(choice);
  if (tools.length > 0) {
    printFailures(tools);
    return null;
  }
  const lanes = resolveLanes(request);
  if (lanes.length === 0) {
    printFailures([`nothing to implement: no open issue is labelled "${readyLabel}"`]);
    return null;
  }
  const conflicts = crossLaneConflicts(lanes);
  const failures = [
    ...activeRunFailures(lanes),
    ...lanes.flatMap(laneFailures),
    ...conflicts,
  ];
  printLanes(lanes, request.maxParallel);
  printFailures(failures);
  printUncommittedChanges();
  if (failures.length > 0) {
    printCompatibleSuggestion(lanes, conflicts);
    return null;
  }
  return lanes;
}

// The agent is read in the main copy: a lane worktree branches from HEAD and
// may lack an uncommitted settings file, so each lane gets it as --agent.
export function preflightMany(request: LaunchRequest, agentOption: string | null): boolean {
  return checkedLanes(request, readAgent(agentOption)) !== null;
}

// --- process output

function keepTail(stream: Readable | null, tail: string[]): void {
  if (!stream) return;
  createInterface({ input: stream }).on("line", (line) => {
    tail.push(line);
    if (tail.length > failureTailLines) tail.shift();
  });
}

function processStreams(child: ChildProcess): Readable[] {
  return [child.stdout, child.stderr].filter(
    (stream): stream is Readable => stream !== null,
  );
}

// 'exit' can fire before the last output lines are read. Wait for the pipes
// to close, but not forever: a background process a lane left running may
// hold them open, which would also keep this orchestrator from exiting.
async function drainOutput(child: ChildProcess): Promise<void> {
  const streams = processStreams(child);
  const allClosed = Promise.all(
    streams.map((stream) => finished(stream).catch(() => undefined)),
  );
  await Promise.race([allClosed, delay(outputDrainTimeoutMs)]);
  streams.forEach((stream) => stream.destroy());
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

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

function logState(run: LaneRun, state: LaneState): void {
  run.state = state;
  console.log(`${new Date().toISOString()} #${run.lane.issue} ${state}`);
}

function startLaneProcess(run: LaneRun): ChildProcess {
  const child = spawn(
    "npx",
    ["tsx", overnightScript, "run", String(run.lane.issue), "--agent", run.agent],
    {
      cwd: run.worktree,
      env: { ...process.env, NO_COLOR: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  keepTail(child.stdout, run.tail);
  keepTail(child.stderr, run.tail);
  return child;
}

function runLaneProcess(run: LaneRun, children: Set<ChildProcess>): Promise<number | null> {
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

function stopChildrenOnSignal(children: Set<ChildProcess>): void {
  const stop = (): void => {
    children.forEach((child) => child.kill("SIGTERM"));
    process.exit(exitCodeTerminated);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

// O_NOFOLLOW: the lane's sessions run with all tools allowed, so the result
// file could be a symlink to a secret — never follow it into the main copy.
function readBoundedFile(file: string): string {
  const descriptor = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const { size } = fstatSync(descriptor);
    if (size > maxResultBytes) throw new Error(`${file} is ${size} bytes (limit ${maxResultBytes})`);
    return readFileSync(descriptor, "utf-8");
  } finally {
    closeSync(descriptor);
  }
}

function readWorktreeResult(run: LaneRun): string | null {
  const file = path.join(run.worktree, resultPath(run.lane.issue));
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
  return code === 0 && result !== null && /^run result: all \d+ targets done$/m.test(result);
}

function recordExitCode(code: number | null, tail: string[]): void {
  if (code === 0) return;
  tail.push(code === null ? "lane run did not exit normally" : `lane run exited with code ${code}`);
}

function laneResult(run: LaneRun, worktreeResult: string | null): string {
  const body = worktreeResult ?? `#${run.lane.issue} ${run.state}\n${failureLines(run.tail)}`;
  return [body, `worktree: ${run.worktree}`, `branch: ${branchName(run.lane.issue)}`].join("\n\n");
}

// Fails the lane when its main result file cannot be written.
function saveLaneResult(run: LaneRun): void {
  try {
    writeFileSync(resultPath(run.lane.issue), `${run.result}\n`);
  } catch (error) {
    const failure = `could not write ${resultPath(run.lane.issue)}: ${errorMessage(error)}`;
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
  logState(run, run.state);
}

// A lane that cannot get its worktree fails alone; the other lanes go on.
async function runLane(run: LaneRun, children: Set<ChildProcess>): Promise<void> {
  logState(run, "started");
  try {
    ensureWorktree(run.worktree, run.lane.issue);
  } catch (error) {
    run.tail.push(`could not create worktree ${run.worktree}: ${errorMessage(error)}`);
    finishLane(run, null);
    return;
  }
  finishLane(run, await runLaneProcess(run, children));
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
  await Promise.all(Array.from({ length: Math.min(maxParallel, runs.length) }, worker));
}

function runResultLine(runs: LaneRun[]): string {
  const done = runs.filter((run) => run.state === "done");
  if (done.length === runs.length) return `run result: all ${runs.length} lanes done`;
  const failed = runs.filter((run) => run.state !== "done").map((run) => run.lane.issue);
  return `run result: ${done.length} done, ${failed.length} failed (${issueRefs(failed)})`;
}

function combinedResult(runs: LaneRun[]): string {
  return ["--- summary", ...runs.map((run) => run.result), runResultLine(runs)].join("\n\n");
}

function newLaneRun(lane: Lane, agent: AgentName): LaneRun {
  return { lane, agent, worktree: worktreePath(lane.issue), state: "started", tail: [], result: "" };
}

export async function runMany(request: LaunchRequest, agentOption: string | null): Promise<boolean> {
  const choice = readAgent(agentOption);
  const lanes = checkedLanes(request, choice);
  if (lanes === null || !choice.ok) return false;
  lanes.forEach((lane) => rmSync(resultPath(lane.issue), { force: true }));
  const { agent } = choice;
  const runs = lanes.map((lane) => newLaneRun(lane, agent));
  await keepMacAwakeWhileRunning();
  printWalkAwayBanner(agent);
  const children = new Set<ChildProcess>();
  stopChildrenOnSignal(children);
  await runPool(runs, request.maxParallel ?? runs.length, (run) => runLane(run, children));
  console.log(`\n${combinedResult(runs)}`);
  return runs.every((run) => run.state === "done");
}
