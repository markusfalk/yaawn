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
  type SessionTiming,
  checkedLaneReview,
  laneMetricsPath,
  writeLaneMetric,
} from "./metrics.js";
import { type PeakContext, codexPeak, vibeLastTurn } from "./peak.js";
import { type ReviewState, type StoredTurn, readReviewState } from "./review-state.js";
import type { SessionHandle, SessionSpec } from "./session-specs.js";
import type { RunOutcome } from "./target-run.js";
import {
  type SessionUsage,
  readSessionUsage,
  removeUsageReport,
} from "./usage.js";

// Token usage, peak context, duration, start and end, and agent of every
// session, recorded in the lane's metrics file. A Codex session's usage and
// peak come from its own rollout, found by the lane's worktree and the
// session's start. An Antigravity session records no peak: agy's stream-json
// names no per-call context size.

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

// What one finished session attempt leaves to record: its stream-json result
// event, how to read its Claude peak, and when it ran.
export interface SessionOutcome {
  readonly resultEvent: unknown;
  readonly claudePeak: () => PeakContext | null;
  readonly timing: SessionTiming;
}

// Usage is informational: a missing or malformed report never fails a target.
// Every agent's session passes through here, so each one records when it ran.
export function recordUsage(
  spec: SessionSpec,
  outcome: SessionOutcome,
  tail: string[],
  handle: SessionHandle,
): void {
  const { resultEvent, claudePeak, timing } = outcome;
  const { durationMs, startedAt, endedAt } = timing;
  const sessions = handle.usage.get(spec.target.number) ?? [];
  handle.usage.set(spec.target.number, sessions);
  const peakContext = readPeakContext(spec, claudePeak, tail, durationMs);
  sessions.push({
    session: spec.label,
    usage: readUsageOrNull(spec, resultEvent, durationMs, tail),
    peakContext,
    durationMs,
    startedAt,
    endedAt,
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

// null: the agent reports no peak at all, which is not a failure.
function sessionPeak(
  spec: SessionSpec,
  claudePeak: () => PeakContext | null,
  durationMs: number,
): PeakContext | null {
  switch (spec.agent) {
    case "claude": {
      const peak = claudePeak();
      if (!peak) throw new Error("no model call seen on stdout");
      return peak;
    }
    case "vibe":
      return vibeLastTurn(spec.usagePath);
    case "codex":
      return codexPeak(findCodexRollout(codexSession(durationMs)));
    case "antigravity":
      return null;
    default:
      // The registry is plain JSON, so an agent without a peak reader
      // fails closed here instead of at compile time.
      throw new Error(`no peak reader for the ${spec.agent} agent`);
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

// What the stored review held when this lane run started: the turns it had
// finished and whether it had ended. They belong to earlier runs, whose
// lines already hold them, so this run's line leaves them out and the
// report can sum the lines of one issue without counting a turn twice.
export interface EarlierReview {
  turns: ReadonlySet<string>;
  ended: boolean;
}

// The review of one lane run: what an earlier run left, and whether this
// run stored a position of its own.
interface RunReview {
  earlier: EarlierReview;
  stored: boolean;
}

const noEarlierReview: EarlierReview = { turns: new Set(), ended: false };
const runReviews = new Map<number, RunReview>();

const turnKey = ({ perspective, cycle }: StoredTurn): string => `${perspective} ${cycle}`;

const earlierReviewOf = (state: ReviewState): EarlierReview => ({
  turns: new Set(state.turns.filter(isFinishedTurn).map(turnKey)),
  ended: state.end !== null,
});

// At lane start, before any session: the stored position as this run finds
// it. A missing or invalid one holds nothing of an earlier run's.
export function noteReviewAtLaunch(issue: number): void {
  let earlier = noEarlierReview;
  try {
    const stored = readReviewState(issue);
    if (stored.kind === "valid") earlier = earlierReviewOf(stored.state);
  } catch {
    // A metric problem never fails the lane: nothing is left out.
  }
  runReviews.set(issue, { earlier, stored: false });
}

// After every position this run stores. A fresh review's position replaces
// the earlier run's, so from its first one on every stored turn is this
// run's; a continued review keeps leaving out what it continued from.
export function noteReviewStored(issue: number, fresh: boolean): void {
  const earlier = fresh ? noEarlierReview : (runReviews.get(issue)?.earlier ?? noEarlierReview);
  runReviews.set(issue, { earlier, stored: true });
}

// The lane's review from its stored position: only the turns this run
// finished, and the ending only when this run reached it. Until the review
// ends it has no ending, and its cycles run are the highest cycle with a
// finished turn. An unchanged ending's rejected count is not repeated: the
// turns carry it.
export function laneReviewOf(
  state: ReviewState,
  switchedOff: string[],
  earlier: EarlierReview = noEarlierReview,
): LaneReview {
  const finished = state.turns
    .filter(isFinishedTurn)
    .filter((turn) => !earlier.turns.has(turnKey(turn)));
  const end = earlier.ended ? null : state.end;
  return {
    cycles: state.cycles,
    cyclesRun: end?.cyclesRun ?? highestOf(finished.map(({ cycle }) => cycle)),
    ...(end === null ? {} : { ending: end.ending.kind }),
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
// position, and absent when this lane run stored none of its own — a
// relaunch that only verified, or a lane that failed before its review —
// so no run line repeats an earlier run's review. A metric problem never
// fails the lane: an unreadable position, perspective list or settings
// file, or a review that does not validate, only leaves the key out.
function laneReviewField(issue: number): { review?: LaneReview } {
  const run = runReviews.get(issue);
  if (run !== undefined && !run.stored) return {};
  try {
    const stored = readReviewState(issue);
    if (stored.kind !== "valid") return {};
    const earlier = run?.earlier ?? noEarlierReview;
    return {
      review: checkedLaneReview(
        laneReviewOf(stored.state, switchedOffPerspectiveIds(), earlier),
      ),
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
// recorded here. Only a failed lane records its failure; its presence tells
// the parent the lane made its final write.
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
