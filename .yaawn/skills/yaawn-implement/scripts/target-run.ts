import { rmSync } from "node:fs";
import type { AgentName } from "../../../lib/yaawn-agents.js";
import { errorMessage } from "../../../lib/yaawn-errors.js";
import {
  type Issue,
  isDone,
  issueRefs,
  resolveTargets,
} from "../../../lib/yaawn-issues.js";
import { isPrototype } from "../../../lib/yaawn-worktree-names.js";
import {
  type SessionKind,
  agentToolFailure,
  readStageAgents,
  sessionAgent,
  stagesByAgent,
} from "./agent.js";
import { implementTarget, summarizeTarget } from "./implement-stage.js";
import { keepAwakeWhileRunning, printWalkAwayBanner } from "./keep-awake.js";
import { printFailures } from "./lane-output.js";
import { type LaneSession, laneMetricsPath } from "./metrics.js";
import { parseUncheckedSteps, readProgressLog } from "./progress-log.js";
import { readReviewReport, reviewCounts } from "./review-report.js";
import { fixTarget, reviewTarget } from "./review-stage.js";
import { reportFinalResult } from "./run-result.js";
import type { SessionHandle } from "./session-specs.js";
import { announceStage, stopSessionOnShutdown } from "./sessions.js";
import {
  type StageProgress,
  StageRecorder,
  notRunReasons,
  openStepsNote,
  stopNotes,
  targetSkipped,
} from "./stage-progress.js";
import { STAGES } from "./stages.js";
import { laneResultPath } from "./targets.js";
import {
  verificationConfigured,
  verificationPending,
  verifyTarget,
} from "./verify-stage.js";

// Runs a lane's targets one at a time through their stages.

export type RunState = "pending" | "running" | "done" | "failed" | "skipped";

export interface RunOutcome {
  states: Map<number, RunState>;
  tails: Map<number, string[]>;
  usage: Map<number, LaneSession[]>;
  progress: Map<number, StageProgress>;
}

// One target's pass through its stages: the output tail every stage appends
// to, the lane's session handle, and the stage progress the result renders.
interface TargetLane {
  tail: string[];
  handle: SessionHandle;
  stages: StageRecorder;
}

// A stage whose agent is not ready never starts: the whole run stops there.
class StageNotStarted extends Error {}

// Re-checked at every stage start, so an agent signed out or uninstalled
// since the pre-flight stops the run instead of failing each session.
async function stageAgentFailure(stage: SessionKind): Promise<string | null> {
  let agent: AgentName;
  try {
    agent = sessionAgent(stage);
  } catch (error) {
    return `${stage} stage not started: ${errorMessage(error)}`;
  }
  const failure = await agentToolFailure(agent);
  return failure === null
    ? null
    : `${stage} stage not started: agent ${agent} not ready — ${failure}`;
}

async function startStage(stage: SessionKind, lane: TargetLane): Promise<void> {
  const failure = await stageAgentFailure(stage);
  if (failure !== null) {
    lane.tail.push(failure);
    printFailures([failure]);
    lane.stages.notStarted(stage);
    throw new StageNotStarted(failure);
  }
  lane.stages.start(stage);
  announceStage(lane.handle, stage);
}

// The final state of a stage that stopped on open steps: how many steps the
// progress log still lists unchecked. Fails closed to a generic note, so no
// path or parser message reaches the stage row.
function openStepsStopNote(issue: number): string {
  let log: string | null;
  try {
    log = readProgressLog(issue);
  } catch {
    return stopNotes.progressLogUnreadable;
  }
  const open = log === null ? 0 : parseUncheckedSteps(log).length;
  return open > 0 ? openStepsNote(open) : stopNotes.seeFailureOutput;
}

async function runTarget(target: Issue, lane: TargetLane): Promise<boolean> {
  const { tail, handle } = lane;
  await startStage("implement", lane);
  const implemented = await implementTarget(target, tail, handle);
  if (!implemented || !isDone(target.number)) {
    lane.stages.stop(openStepsStopNote(target.number));
    return false;
  }
  await startStage("summarize", lane);
  await summarizeTarget(target, tail, handle);
  // Prototypes skip the review: throwaway code carries no code-quality
  // requirements, so a review would be wasted effort.
  if (isPrototype(target.labels)) {
    lane.stages.skip(["review", "fix", "verify"], notRunReasons.prototype);
    return true;
  }
  if (!(await reviewAndFix(target, lane))) return false;
  // A project without verification commands skips the stage and its record.
  if (!verificationConfigured()) {
    lane.stages.skip(["verify"], notRunReasons.noVerification);
    return true;
  }
  return runVerify(target, lane);
}

async function runVerify(target: Issue, lane: TargetLane): Promise<boolean> {
  await startStage("verify", lane);
  return verifyTarget(target, lane.tail, lane.handle);
}

async function reviewAndFix(target: Issue, lane: TargetLane): Promise<boolean> {
  const { tail, handle } = lane;
  await startStage("review", lane);
  const counts = await reviewTarget(target, tail, handle);
  if (counts === null) {
    lane.stages.stop(stopNotes.noReviewReport);
    return false;
  }
  if (counts.findings > 0) {
    await startStage("fix", lane);
    await fixTarget(target, counts, tail, handle);
  } else {
    lane.stages.skip(["fix"], notRunReasons.noFindings);
  }
  if (isDone(target.number)) return true;
  lane.stages.stop(openStepsStopNote(target.number));
  return false;
}

// A target counts as done at launch only when its review stage completed
// too: a failed review leaves every progress step checked but no valid
// report, and such a target must be rerun, not skipped. Prototypes skip
// the review, so their progress log alone decides.
export function alreadyDone(target: Issue): boolean {
  if (!isDone(target.number)) return false;
  if (isPrototype(target.labels)) return true;
  try {
    reviewCounts(readReviewReport(target.number));
    return true;
  } catch {
    return false;
  }
}

// The bookkeeping of one ordered run: each target's state, output tail, and
// stage recorder. A target done at launch reruns at most its verify stage.
class TargetRuns {
  readonly states: Map<number, RunState>;
  private readonly tails = new Map<number, string[]>();
  private readonly recorders: Map<number, StageRecorder>;
  private readonly handle: SessionHandle;

  constructor(ordered: Issue[], handle: SessionHandle) {
    this.handle = handle;
    this.states = new Map<number, RunState>(
      ordered.map((issue) => [
        issue.number,
        alreadyDone(issue) ? "done" : "pending",
      ]),
    );
    this.recorders = new Map(
      ordered.map((issue) => [issue.number, new StageRecorder()]),
    );
    [...this.states]
      .filter(([, state]) => state === "done")
      .forEach(([issue]) =>
        this.stagesOf(issue).skip(STAGES, notRunReasons.alreadyDone),
      );
  }

  skip(issue: number, why: string): void {
    this.setState(issue, "skipped");
    this.stagesOf(issue).skip(STAGES, targetSkipped(why));
  }

  // False when a stage could not start, so the run must stop. Any other
  // error propagates unchanged.
  async track(target: Issue, stages: typeof runTarget): Promise<boolean> {
    this.setState(target.number, "running");
    const tail: string[] = [];
    this.tails.set(target.number, tail);
    const lane = {
      tail,
      handle: this.handle,
      stages: this.stagesOf(target.number),
    };
    try {
      const succeeded = await stages(target, lane);
      lane.stages.finish(succeeded);
      this.setState(target.number, succeeded ? "done" : "failed");
      return true;
    } catch (error) {
      if (!(error instanceof StageNotStarted)) throw error;
      lane.stages.finish(false);
      this.setState(target.number, "failed");
      return false;
    }
  }

  outcome(): RunOutcome {
    const progress = new Map(
      [...this.recorders].map(([issue, recorder]) => [
        issue,
        recorder.progress,
      ]),
    );
    return {
      states: this.states,
      tails: this.tails,
      usage: this.handle.usage,
      progress,
    };
  }

  private setState(issue: number, state: RunState): void {
    this.states.set(issue, state);
    console.log(`#${issue} ${state}`);
  }

  private stagesOf(issue: number): StageRecorder {
    return this.recorders.get(issue) ?? new StageRecorder();
  }
}

// One session at a time, in dependency order. A failed target skips its
// dependents; independent targets still run. A stage that could not start
// stops the run: every target still pending, or done but with its
// verification pending, is skipped. Stage markers carry
// the lane issue, which the parent matches exactly.
export async function runInOrder(
  ordered: Issue[],
  handle: SessionHandle,
): Promise<RunOutcome> {
  const runs = new TargetRuns(ordered, handle);
  const { states } = runs;
  let stopped = false;
  for (const target of ordered) {
    if (stopped) {
      const state = states.get(target.number);
      if (state === "pending" || (state === "done" && verificationPending(target)))
        runs.skip(target.number, "run stopped");
      continue;
    }
    if (states.get(target.number) === "done") {
      // Implemented and reviewed already: a failed, interrupted, or stale
      // verification reruns only the verify stage, from command 1 with a
      // fresh fix budget.
      if (verificationPending(target))
        stopped = !(await runs.track(target, runVerify));
      continue;
    }
    // Only a blocker that is a target of this run gates it: pre-flight already
    // dropped every lane an open blocker outside the run holds back.
    const openBlockers = target.blockedBy.filter(
      (blocker) => states.has(blocker) && states.get(blocker) !== "done",
    );
    if (openBlockers.length > 0) {
      runs.skip(target.number, `blocked by ${issueRefs(openBlockers)}`);
      continue;
    }
    stopped = !(await runs.track(target, runTarget));
  }
  return runs.outcome();
}

// An incomplete stage setup fails closed before any side effect, so no
// session starts on a guessed agent.
export async function run(
  parent: number,
  debug: boolean,
): Promise<boolean> {
  const stageAgents = readStageAgents();
  if (!stageAgents.ok) {
    printFailures([stageAgents.failure]);
    return false;
  }
  const { agents } = stageAgents;
  rmSync(laneResultPath(parent), { force: true });
  // A resumed run must not report an earlier run's usage.
  rmSync(laneMetricsPath(parent), { force: true });
  const ordered = await resolveTargets(parent);
  await keepAwakeWhileRunning();
  printWalkAwayBanner([...stagesByAgent(agents).keys()]);
  const handle: SessionHandle = {
    laneAgent: agents.implement,
    laneIssue: parent,
    usage: new Map(),
    current: null,
    inFlight: null,
  };
  const releaseShutdownWatch = stopSessionOnShutdown(handle);
  let outcome: RunOutcome;
  try {
    outcome = await runInOrder(ordered, handle);
  } finally {
    releaseShutdownWatch();
  }
  reportFinalResult(parent, outcome, agents.implement, debug);
  return [...outcome.states.values()].every((state) => state === "done");
}
