import { FAILURE_CAUSES, type FailureCauseId, isFailureCauseId } from "./failure-causes.js";
import type { LaneStage, LoggedRun, LoggedSession } from "./log-reader.js";
import { retriedLabelOf, type SessionName, sessionNameOf } from "./names.js";

/** A known cause, cause unknown (an "unknown" or unlisted id), or not recorded (no cause key). */
export type CauseBucket = FailureCauseId | "unknown" | "not-recorded";

/** How many failed lanes of a cause ran their failed stage with one agent. */
export interface AgentCount {
  readonly agent: string;
  readonly count: number;
}

/**
 * One cause of the failed lanes: how many failed with it, when the latest of them failed (milliseconds since the
 * epoch), and how many of them failed in a stage of each agent, the most first, then by name; lanes whose line
 * names no stage agent count for none.
 */
export interface CauseCount {
  readonly cause: CauseBucket;
  readonly count: number;
  readonly latest: number;
  readonly agents: readonly AgentCount[];
}

/** The failed implement runs (lanes) and how many failed per cause, the most frequent cause first. */
export interface FailureCauses {
  readonly failedLanes: number;
  readonly causes: readonly CauseCount[];
}

/**
 * Counts the failed implement runs per cause, the most frequent cause first, ties by latest failure, then by
 * cause id, so the order never depends on the order of the log; the report breaks the count and latest ties by
 * the cause's displayed name instead. Every failed lane counts under exactly one cause.
 */
export function failureCausesOf(runs: readonly LoggedRun[]): FailureCauses {
  const failed = runs.filter(isFailedLane);
  const buckets = [...new Set(failed.map(causeBucketOf))];
  const causes = buckets
    .map((cause) => causeCountOf(cause, failed.filter((run) => causeBucketOf(run) === cause)))
    .sort((a, b) => byCountThenLatest(a, b) || a.cause.localeCompare(b.cause));
  return { failedLanes: failed.length, causes };
}

/** A lane is an implement run; it failed when its line says so. */
export function isFailedLane(run: LoggedRun): boolean {
  return run.step === "implement" && run.state === "failed";
}

/** The cause a failed line counts under: its listed id, unknown for any other id, not recorded without one. */
export function causeBucketOf({ cause }: LoggedRun): CauseBucket {
  if (cause === undefined) {
    return "not-recorded";
  }
  return isFailureCauseId(cause) ? cause : "unknown";
}

function causeCountOf(cause: CauseBucket, lanes: readonly LoggedRun[]): CauseCount {
  return {
    cause,
    count: lanes.length,
    latest: Math.max(...lanes.map((lane) => lane.time)),
    agents: agentCountsOf(lanes),
  };
}

function agentCountsOf(lanes: readonly LoggedRun[]): readonly AgentCount[] {
  const agents = lanes.flatMap((lane) => (lane.stageAgent === undefined ? [] : [lane.stageAgent]));
  return [...new Set(agents)]
    .map((agent) => ({ agent, count: agents.filter((named) => named === agent).length }))
    .sort((a, b) => b.count - a.count || a.agent.localeCompare(b.agent));
}

/** Orders causes by failed lanes, the most first, then by latest failure, the newest first; zero on a tie. */
export function byCountThenLatest(a: CauseCount, b: CauseCount): number {
  return b.count - a.count || b.latest - a.latest;
}

/** How many stages an agent ran over all lanes, and how many of them failed on a cause the agent is blamed for. */
export interface AgentShare {
  readonly agent: string;
  readonly failed: number;
  readonly ran: number;
}

/** The lane stage each kind of session runs in; a session whose label names no stage counts for none. */
const SESSION_STAGES: Readonly<Record<SessionName["kind"], LaneStage | undefined>> = {
  planStep: "implement",
  summary: "summarize",
  review: "review",
  fixBlocking: "fix",
  fixNonBlocking: "fix",
  verifyFix: "verify",
  perspectiveReview: "review",
  perspectiveFix: "fix",
  other: undefined,
  unnamed: undefined,
};

/**
 * The labels that name their stage first, which the session-name parser counts as other sessions: a conflict
 * session ("<stage>-conflict-<n>") and a repair review ("<stage>-repair-review").
 */
const STAGE_PREFIXED_LABELS: readonly (readonly [RegExp, LaneStage])[] = [
  [/^implement-conflict-\d+$/, "implement"],
  [/^fix-(?:conflict-\d+|repair-review)$/, "fix"],
  [/^verify-(?:conflict-\d+|repair-review)$/, "verify"],
];

/**
 * Per agent, the stages it ran over every done, failed and stopped lane and the failed ones blamed on it, the
 * highest failure share first, then by name. A stage counts once per lane for each agent one of its sessions names,
 * retries included; a failed lane's known stage that no session names an agent for counts for its stage agent.
 * Sessions without an agent or a stage count for none, and so does a failed lane whose stage is not known. A
 * blamed failure counts only when its stage agent ran the failed stage in that lane, so an agent never fails more
 * stages than it ran, even on a log whose sessions name another agent for the failed stage.
 */
export function agentSharesOf(runs: readonly LoggedRun[]): readonly AgentShare[] {
  const lanes = runs.filter((run) => run.step === "implement");
  const ranStages = lanes.flatMap(agentStagesOf);
  const blamed = lanes
    .filter(isBlamedFailure)
    .filter(ranFailedStage)
    .map((lane) => lane.stageAgent);
  return [...new Set(ranStages.map(({ agent }) => agent))]
    .map((agent) => ({
      agent,
      failed: blamed.filter((named) => named === agent).length,
      ran: ranStages.filter((stage) => stage.agent === agent).length,
    }))
    .sort(byShareThenAgent);
}

/** One stage an agent ran in a lane. */
interface AgentStage {
  readonly agent: string;
  readonly stage: LaneStage;
}

/**
 * The distinct stages one lane ran per agent: those its sessions name, and a failed lane's known stage for its
 * stage agent when no session names an agent for that stage.
 */
function agentStagesOf(lane: LoggedRun): readonly AgentStage[] {
  const sessionStages = lane.sessions.flatMap(sessionAgentStageOf);
  const stages = [...sessionStages, ...unsessionedFailedStageOf(lane, sessionStages)];
  return stages.filter(
    (pair, index) => stages.findIndex((other) => other.agent === pair.agent && other.stage === pair.stage) === index,
  );
}

/** A failed lane's known stage for its stage agent, none when a session names who ran that stage. */
function unsessionedFailedStageOf(lane: LoggedRun, sessionStages: readonly AgentStage[]): readonly AgentStage[] {
  const { stage, stageAgent } = lane;
  if (!isFailedLane(lane) || stage === undefined || stageAgent === undefined) {
    return [];
  }
  return sessionStages.some((ran) => ran.stage === stage) ? [] : [{ agent: stageAgent, stage }];
}

/** The session's agent and stage, none when the session names no agent or its label no stage. */
function sessionAgentStageOf(session: LoggedSession): readonly AgentStage[] {
  const stage = sessionStageOf(retriedLabelOf(session.label));
  return session.agent === undefined || stage === undefined ? [] : [{ agent: session.agent, stage }];
}

/** The stage a session label (without its retry suffix) names, from its kind or else its stage prefix. */
function sessionStageOf(label: string | undefined): LaneStage | undefined {
  if (label === undefined) {
    return undefined;
  }
  return (
    SESSION_STAGES[sessionNameOf(label).kind] ?? STAGE_PREFIXED_LABELS.find(([pattern]) => pattern.test(label))?.[1]
  );
}

/** Whether the lane's stage agent ran the stage the lane failed in, by its sessions or as the unsessioned stage. */
function ranFailedStage(lane: LoggedRun & { readonly stageAgent: string }): boolean {
  return agentStagesOf(lane).some(({ agent, stage }) => agent === lane.stageAgent && stage === lane.stage);
}

/** A failed lane counts against its stage agent when its cause lies inside the project or is tied to an agent. */
function isBlamedFailure(lane: LoggedRun): lane is LoggedRun & { readonly stageAgent: string } {
  const cause = causeBucketOf(lane);
  if (!isFailedLane(lane) || lane.stageAgent === undefined || cause === "unknown" || cause === "not-recorded") {
    return false;
  }
  return FAILURE_CAUSES[cause].side === "inside" || FAILURE_CAUSES[cause].agentTied;
}

/** Compares the failure shares without division, so equal shares tie exactly. */
function byShareThenAgent(a: AgentShare, b: AgentShare): number {
  return b.failed * a.ran - a.failed * b.ran || a.agent.localeCompare(b.agent);
}
