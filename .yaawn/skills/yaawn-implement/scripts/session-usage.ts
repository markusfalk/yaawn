import type { AgentName } from "../../../lib/yaawn-agents.js";
import { errorMessage } from "../../../lib/yaawn-errors.js";
import { reviewPerspectives } from "../../../lib/yaawn-review-perspectives.js";
import { readReviewSettings } from "./agent.js";
import {
  type CodexSessionContext,
  codexHome,
  findCodexRollout,
} from "./codex-rollout.js";
import {
  type LaneFailure,
  type LaneReview,
  type LaneReviewTurn,
  type LaneReviewTurnState,
  type RunMetricState,
  checkedLaneReview,
  laneMetricsPath,
  writeLaneMetric,
} from "./metrics.js";
import {
  type PeakContext,
  codexPeak,
  copilotEventsPath,
  copilotPeak,
  vibeLastTurn,
} from "./peak.js";
import { type ReviewState, type StoredTurn, readReviewState } from "./review-state.js";
import type { SessionHandle, SessionSpec } from "./session-specs.js";
import type { RunOutcome } from "./target-run.js";
import {
  type SessionUsage,
  readSessionUsage,
  removeUsageReport,
} from "./usage.js";

// Token usage, peak context, duration and agent of every session, recorded in
// the lane's metrics file. A Codex session's usage and peak come from its own
// rollout, found by the lane's worktree and the session's start.

export function clearUsageReport(spec: SessionSpec, tail: string[]): void {
  try {
    removeUsageReport(spec.usagePath);
  } catch (error) {
    tail.push(`could not remove the usage report: ${errorMessage(error)}`);
  }
}

// The session ran in the lane's working directory, as codex exec --cd, and
// started durationMs ago.
function codexSession(durationMs: number): CodexSessionContext {
  const now = new Date();
  return {
    codexHome: codexHome(),
    workingDirectory: process.cwd(),
    startedAt: new Date(now.getTime() - durationMs),
    now,
  };
}

// Usage is informational: a missing or malformed report never fails a target.
export function recordUsage(
  spec: SessionSpec,
  resultEvent: unknown,
  claudePeak: () => PeakContext | null,
  durationMs: number,
  tail: string[],
  handle: SessionHandle,
): void {
  const sessions = handle.usage.get(spec.target.number) ?? [];
  handle.usage.set(spec.target.number, sessions);
  const peakContext = readPeakContext(spec, claudePeak, tail, durationMs);
  sessions.push({
    session: spec.label,
    usage: readUsageOrNull(spec, resultEvent, durationMs, tail),
    peakContext,
    durationMs,
    agent: spec.agent,
  });
}

function readUsageOrNull(
  spec: SessionSpec,
  resultEvent: unknown,
  durationMs: number,
  tail: string[],
): SessionUsage {
  try {
    return readSessionUsage(
      spec.agent,
      spec.usagePath,
      resultEvent,
      codexSession(durationMs),
    );
  } catch (error) {
    tail.push(`no usage from the ${spec.label} session: ${errorMessage(error)}`);
    return null;
  }
}

function sessionPeak(
  spec: SessionSpec,
  claudePeak: () => PeakContext | null,
  durationMs: number,
): PeakContext {
  switch (spec.agent) {
    case "copilot":
      return copilotPeak(copilotEventsPath(spec.sessionId));
    case "claude": {
      const peak = claudePeak();
      if (!peak) throw new Error("no model call seen on stdout");
      return peak;
    }
    case "vibe":
      return vibeLastTurn(spec.usagePath);
    case "codex":
      return codexPeak(findCodexRollout(codexSession(durationMs)));
  }
}

// A peak is informational like usage: any failure means "not recorded",
// never a failed target, and never the session total in its place.
export function readPeakContext(
  spec: SessionSpec,
  claudePeak: () => PeakContext | null,
  tail: string[],
  durationMs: number,
): PeakContext | null {
  try {
    return sessionPeak(spec, claudePeak, durationMs);
  } catch (error) {
    tail.push(`no peak from the ${spec.label} session: ${errorMessage(error)}`);
    return null;
  }
}

type FinishedTurn = StoredTurn & { state: LaneReviewTurnState };

const isFinishedTurn = (turn: StoredTurn): turn is FinishedTurn =>
  turn.finished && turn.state !== "started";

const highestOf = (values: number[]): number => Math.max(0, ...values);

const reviewTurnEntry = ({
  cycle,
  perspective,
  state,
  blocking,
  nonBlocking,
  applied,
  rejected,
}: FinishedTurn): LaneReviewTurn => ({
  cycle,
  perspective,
  state,
  blocking,
  nonBlocking,
  applied,
  rejected,
});

// The lane's review from its stored position. Only finished turns count, so
// a lane that failed mid-review records the turns it finished; until the
// review ends it has no ending, and its cycles run are the highest cycle
// with a finished turn. An unchanged ending's rejected count is not repeated:
// the turns carry it.
export function laneReviewOf(state: ReviewState, switchedOff: string[]): LaneReview {
  const finished = state.turns.filter(isFinishedTurn);
  return {
    cycles: state.cycles,
    cyclesRun: state.end?.cyclesRun ?? highestOf(finished.map(({ cycle }) => cycle)),
    ...(state.end === null ? {} : { ending: state.end.ending.kind }),
    parts: highestOf(finished.map(({ parts }) => parts)),
    switchedOff,
    turns: finished.map(reviewTurnEntry),
  };
}

// The perspectives the settings switch off, in list order.
function switchedOffPerspectiveIds(): string[] {
  const switchedOn = readReviewSettings().perspectives.map(({ id }) => id);
  return reviewPerspectives()
    .map(({ id }) => id)
    .filter((id) => !switchedOn.includes(id));
}

// The review key of the lane's metrics file, absent without a valid stored
// position. A metric problem never fails the lane: an unreadable position,
// perspective list or settings file, or a review that does not validate,
// only leaves the key out.
function laneReviewField(issue: number): { review?: LaneReview } {
  try {
    const stored = readReviewState(issue);
    if (stored.kind !== "valid") return {};
    return {
      review: checkedLaneReview(laneReviewOf(stored.state, switchedOffPerspectiveIds())),
    };
  } catch {
    return {};
  }
}

export function writeLaneFile(
  handle: SessionHandle,
  state: RunMetricState,
): void {
  writeLaneMetric(laneMetricsPath(handle.laneIssue), {
    issue: handle.laneIssue,
    state,
    agent: handle.laneAgent,
    ...laneReviewField(handle.laneIssue),
    sessions: handle.usage.get(handle.laneIssue) ?? [],
  });
}

// Written after every session, so a lane that ends early still leaves its
// sessions behind. Until the lane's final write replaces it, a lane that
// dies mid-run counts as failed.
export function writeLaneProgress(handle: SessionHandle, tail: string[]): void {
  try {
    writeLaneFile(handle, "failed");
  } catch (error) {
    tail.push(
      `could not write the lane metrics file: ${errorMessage(error)}`,
    );
  }
}

// The lane's own machine-readable record, read by the main copy when the
// lane ends and appended to the committed metrics log there. Usage is always
// recorded here, not only in a --debug run. Only a failed lane records its
// failure; its presence tells the parent the lane made its final write.
export function reportLaneMetric(
  parent: number,
  outcome: RunOutcome,
  agent: AgentName,
  failure: LaneFailure | null,
): void {
  const state = outcome.states.get(parent) === "done" ? "done" : "failed";
  writeLaneMetric(laneMetricsPath(parent), {
    issue: parent,
    state,
    agent,
    ...(state === "failed" && failure !== null ? failure : {}),
    ...laneReviewField(parent),
    sessions: outcome.usage.get(parent) ?? [],
  });
}
