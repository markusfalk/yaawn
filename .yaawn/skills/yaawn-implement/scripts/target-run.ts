import { rmSync } from "node:fs";
import type { AgentName } from "../../../lib/yaawn-agents.js";
import { errorMessage } from "../../../lib/yaawn-errors.js";
import {
  type Issue,
  isDone,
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
import { readReviewReport, reviewCounts } from "./review-report.js";
import { fixTarget, reviewTarget } from "./review-stage.js";
import { reportFinalResult } from "./run-result.js";
import type { SessionHandle } from "./session-specs.js";
import { announceStage, stopSessionOnShutdown } from "./sessions.js";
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

async function startStage(
  stage: SessionKind,
  tail: string[],
  handle: SessionHandle,
): Promise<void> {
  const failure = await stageAgentFailure(stage);
  if (failure !== null) {
    tail.push(failure);
    printFailures([failure]);
    throw new StageNotStarted(failure);
  }
  announceStage(handle, stage);
}

async function runTarget(
  target: Issue,
  tail: string[],
  handle: SessionHandle,
): Promise<boolean> {
  await startStage("implement", tail, handle);
  if (!(await implementTarget(target, tail, handle))) return false;
  if (!isDone(target.number)) return false;
  await startStage("summarize", tail, handle);
  await summarizeTarget(target, tail, handle);
  // Prototypes skip the review: throwaway code carries no code-quality
  // requirements, so a review would be wasted effort.
  if (isPrototype(target.labels)) return true;
  if (!(await reviewAndFix(target, tail, handle))) return false;
  // A project without verification commands skips the stage and its record.
  if (!verificationConfigured()) return true;
  return runVerify(target, tail, handle);
}

async function runVerify(
  target: Issue,
  tail: string[],
  handle: SessionHandle,
): Promise<boolean> {
  await startStage("verify", tail, handle);
  return verifyTarget(target, tail, handle);
}

async function reviewAndFix(
  target: Issue,
  tail: string[],
  handle: SessionHandle,
): Promise<boolean> {
  await startStage("review", tail, handle);
  const counts = await reviewTarget(target, tail, handle);
  if (counts === null) return false;
  if (counts.findings > 0) {
    await startStage("fix", tail, handle);
    await fixTarget(target, counts, tail, handle);
  }
  return isDone(target.number);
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

// One session at a time, in dependency order. A failed target skips its
// dependents; independent targets still run. A stage that could not start
// stops the run: every target still pending, or done but with its
// verification pending, is skipped. Stage markers carry
// the lane issue, which the parent matches exactly.
async function runInOrder(
  ordered: Issue[],
  handle: SessionHandle,
): Promise<RunOutcome> {
  const states = new Map<number, RunState>(
    ordered.map((issue) => [
      issue.number,
      alreadyDone(issue) ? "done" : "pending",
    ]),
  );
  const tails = new Map<number, string[]>();

  const setState = (issue: number, state: RunState): void => {
    states.set(issue, state);
    console.log(`#${issue} ${state}`);
  };

  // False when a stage could not start, so the run must stop.
  const runTracked = async (
    target: Issue,
    stages: typeof runTarget,
  ): Promise<boolean> => {
    setState(target.number, "running");
    const tail: string[] = [];
    tails.set(target.number, tail);
    try {
      const succeeded = await stages(target, tail, handle);
      setState(target.number, succeeded ? "done" : "failed");
      return true;
    } catch (error) {
      if (!(error instanceof StageNotStarted)) throw error;
      setState(target.number, "failed");
      return false;
    }
  };

  let stopped = false;
  for (const target of ordered) {
    if (stopped) {
      const state = states.get(target.number);
      if (state === "pending" || (state === "done" && verificationPending(target)))
        setState(target.number, "skipped");
      continue;
    }
    if (states.get(target.number) === "done") {
      // Implemented and reviewed already: a failed, interrupted, or stale
      // verification reruns only the verify stage, from command 1 with a
      // fresh fix budget.
      if (verificationPending(target))
        stopped = !(await runTracked(target, runVerify));
      continue;
    }
    // Only a blocker that is a target of this run gates it: pre-flight already
    // dropped every lane an open blocker outside the run holds back.
    if (
      target.blockedBy.some(
        (blocker) => states.has(blocker) && states.get(blocker) !== "done",
      )
    ) {
      setState(target.number, "skipped");
      continue;
    }
    stopped = !(await runTracked(target, runTarget));
  }
  return { states, tails, usage: handle.usage };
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
