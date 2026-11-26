import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";
import type { AgentName } from "../../../lib/yaawn-agents.js";
import { errorMessage } from "../../../lib/yaawn-errors.js";
import { moveStateLabel } from "../../../lib/yaawn-labels.js";
import { syncMainCopy } from "../../../lib/yaawn-main-copy-sync.js";
import { drainOutput } from "../../../lib/yaawn-processes.js";
import { commitAndPushStep } from "../../../lib/yaawn-step-push.js";
import {
  ensureWorktree,
  fastForwardWorktree,
  mainCopy,
} from "../../../lib/yaawn-worktrees.js";
import { readStageAgents, stagesByAgent } from "./agent.js";
import { keepAwakeWhileRunning, printWalkAwayBanner } from "./keep-awake.js";
import { recordRunMetric } from "./lane-metric.js";
import { commitFailedStepMetrics } from "./metrics-commit.js";
import {
  exitCodeTerminated,
  failureLines,
  keepTail,
  printFailures,
} from "./lane-output.js";
import {
  combinedResult,
  failedLaneCause,
  isLaneDone,
  laneReport,
  laneResult,
  printSummary,
  readWorktreeResult,
  removeEarlierResult,
  saveLaneResult,
  saveRunningResult,
  writeLiveResult,
} from "./lane-results.js";
import { type TitledLane, laneWorktreeAndBranchFor } from "./lanes.js";
import { type LaunchRequest, debugFlag } from "./launch-request.js";
import { checkedLanes } from "./preflight.js";
import {
  type LaneOutcomeState,
  type StageLabel,
  laneStartedLabel,
  parseStageMarker,
  stoppedResult,
} from "./stages.js";

// Every launch: one lane per issue, each in its own git worktree, each
// running `overnight.ts lane <issue>` there. Every stage of a lane reads its
// own saved agent from the main copy's settings file.

type LaneState = LaneOutcomeState;

export interface LaneRun {
  lane: TitledLane;
  // The lane's agent in its metric record: the implement stage's.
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
  ".yaawn/skills/yaawn-implement/scripts/overnight.ts";

// The lane must run the orchestrator code of its own worktree — never the
// main copy's — so the script is resolved against the worktree and handed to
// the child as an absolute path, whatever npx/tsx do with relative paths.
export function laneScriptPath(worktree: string): string {
  return path.resolve(worktree, overnightScript);
}

function logState(run: LaneRun, label: LaneState | StageLabel): void {
  console.log(`#${run.lane.issue} ${label}`);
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

// No agent goes along: each stage reads its own from the main copy's settings.
export function laneProcessArgs(run: LaneRun): string[] {
  return [
    "tsx",
    laneScriptPath(run.worktree),
    "lane",
    String(run.lane.issue),
    ...(run.debug ? [debugFlag] : []),
  ];
}

function startLaneProcess(run: LaneRun): ChildProcess {
  const child = spawn("npx", laneProcessArgs(run), {
    cwd: run.worktree,
    env: { ...process.env, NO_COLOR: "1" },
    stdio: ["pipe", "pipe", "pipe"],
  });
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

const isUnfinished = (run: LaneRun): boolean =>
  run.state !== "done" && run.state !== "failed";

function stopLane(run: LaneRun): void {
  run.state = "stopped";
  run.result = laneReport(
    run,
    `${stoppedResult(run.lane.issue, run.stage)}\n${failureLines(run.tail)}`,
  );
  writeLiveResult(run);
  recordRunMetric(run);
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

const isDone = (run: LaneRun): boolean => run.state === "done";

// Commits the metrics of each lane that did not end done — failed or stopped —
// on its own issue branch at the implement step's end; its other changes stay
// uncommitted, and a commit its agent made locally is never pushed with the
// metrics. A lane without a worktree recorded nothing, so it is skipped
// quietly; a failed commit only warns and never keeps the other lanes or the exit.
export function commitLaneMetrics(
  runs: LaneRun[],
  mainCopyOf: () => string = mainCopy,
): void {
  runs
    .filter((run) => !isDone(run) && existsSync(run.worktree))
    .forEach((run) =>
      commitFailedStepMetrics(run.worktree, "implement", run.lane.issue, mainCopyOf),
    );
}

// A done lane's implement step ended green: all its changes, its result
// included, are committed and pushed to its issue branch, so its worktree
// ends clean. The one step-push line joins the result before the commit —
// without the commit id, which only the commit makes — so the pushed result
// names where it went. A failure rewrites that line to its cause: the one
// change it adds to what the failure kept. With nothing to push, the branch
// already holds this very result, line included, and it stays.
// commitAndPushStep never throws, so one lane's failed push never keeps the
// other lanes or the exit.
function pushDoneLane(run: LaneRun, mainCopyOf: () => string): void {
  const resultBeforePush = run.result;
  const recordPushLine = (line: string): void => {
    run.result = `${resultBeforePush}\n\n${line}`;
    writeLiveResult(run);
  };
  const outcome = commitAndPushStep({
    worktree: run.worktree,
    step: "implement",
    issue: run.lane.issue,
    mainCopyOf,
    beforeCommit: recordPushLine,
  });
  if (outcome.result === "failed") recordPushLine(outcome.line);
}

function pushDoneLanes(runs: LaneRun[], mainCopyOf: () => string): void {
  runs
    .filter((run) => isDone(run) && existsSync(run.worktree))
    .forEach((run) => pushDoneLane(run, mainCopyOf));
}

// Ends the implement step of every lane: done lanes are committed and pushed,
// the others commit only their metrics.
export function closeLanes(
  runs: LaneRun[],
  mainCopyOf: () => string = mainCopy,
): void {
  pushDoneLanes(runs, mainCopyOf);
  commitLaneMetrics(runs, mainCopyOf);
}

// The stop path: every unfinished lane is stopped, then the lanes are closed —
// done lanes get the full commit and push on a signal too.
export function stopRun(
  runs: LaneRun[],
  mainCopyOf: () => string = mainCopy,
): void {
  runs.filter(isUnfinished).forEach(stopLane);
  closeLanes(runs, mainCopyOf);
}

interface LaneExitWait {
  ended: Promise<void>;
  endEarly: () => void;
}

// Ends once every lane exited, after laneExitWaitMs at the latest, or as soon
// as endEarly is called.
function waitForLaneExits(lanes: ChildProcess[]): LaneExitWait {
  let endEarly = (): void => {};
  let timer: NodeJS.Timeout | undefined;
  const waits = [
    Promise.all(lanes.map(laneExited)),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, laneExitWaitMs);
    }),
    new Promise<void>((resolve) => {
      endEarly = resolve;
    }),
  ];
  const ended = Promise.race(waits).then(() => clearTimeout(timer));
  return { ended, endEarly };
}

// Writes synchronously and exits: one lane's failed write never keeps the
// others, the summary, or the exit from happening.
function finishShutdown(runs: LaneRun[]): void {
  stopRun(runs);
  printSummary(runs);
  process.exit(exitCodeTerminated);
}

// Lanes get up to laneExitWaitMs in total to record their in-flight session
// and exit; a second signal cuts the wait short and records what is on disk.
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
    const wait = waitForLaneExits(lanes);
    endWait = wait.endEarly;
    void wait.ended.then(() => finishShutdown(runs));
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  process.on("SIGHUP", stop);
}

// The run line of a failed lane names the cause of the To-unblock line the
// parent added to its result, if any.
export function finishLane(run: LaneRun, code: number | null): void {
  const worktreeResult = readWorktreeResult(run);
  run.state = isLaneDone(code, worktreeResult) ? "done" : "failed";
  run.result = laneResult(run, worktreeResult);
  saveLaneResult(run);
  setState(run, run.state);
  recordRunMetric(run, failedLaneCause(run, worktreeResult));
}

// A lane that finished as done moves its issue on from To Be Implemented; a
// failed or stopped lane keeps it there. The move only warns, never fails: a
// warning, with its rerun command, joins the lane's saved result and summary,
// and the lane stays done.
export async function moveLaneStateLabel(run: LaneRun): Promise<void> {
  if (run.state !== "done") return;
  const warning = await moveStateLabel(run.lane.issue, { finished: "implement" });
  if (warning === null) return;
  run.result = `${run.result}\n\n${warning}`;
  writeLiveResult(run);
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
  await moveLaneStateLabel(run);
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

// The stage agents are read once here for the pre-flight; the pre-flight
// prints an incomplete setup as a failure.
export async function runMany(request: LaunchRequest): Promise<boolean> {
  const stageAgents = readStageAgents();
  const checked = await checkedLanes(request, stageAgents);
  if (checked === null || !stageAgents.ok) return false;
  // Once, before any lane's worktree exists, so every lane starts from it.
  const sync = await syncMainCopy();
  if (!sync.ok) {
    printFailures([sync.reason]);
    return false;
  }
  const { lanes } = checked;
  const { agents } = stageAgents;
  const runs = lanes.map((lane) =>
    newLaneRun(lane, agents.implement, request.debug),
  );
  runs.forEach(removeEarlierResult);
  await keepAwakeWhileRunning();
  printWalkAwayBanner([...stagesByAgent(agents).keys()]);
  const children = new Set<ChildProcess>();
  const shutdown: Shutdown = { stopping: false };
  stopLanesOnSignal(runs, children, shutdown);
  await runPool(runs, request.maxParallel ?? runs.length, (run) =>
    runLane(run, children, shutdown),
  );
  // The stop path closes the lanes, prints the summary, and exits.
  if (shutdown.stopping) return false;
  closeLanes(runs);
  console.log(`\n${combinedResult(runs)}`);
  return runs.every((run) => run.state === "done");
}
