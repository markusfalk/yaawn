import { issueRefs } from "../../../lib/yaawn-issues.js";
import {
  type ReviewPerspective,
  reviewPerspectives,
} from "../../../lib/yaawn-review-perspectives.js";

export const STAGES = [
  "implement",
  "summarize",
  "review",
  "fix",
  "verify",
] as const;

export type Stage = (typeof STAGES)[number];

// A lane that stops before its first stage marker arrives has no stage yet.
export const laneStartedLabel = "started";

export type StageLabel = Stage | typeof laneStartedLabel;

export type LaneOutcomeState = "started" | "done" | "failed" | "stopped";

export interface LaneOutcome {
  issue: number;
  state: LaneOutcomeState;
  stage?: StageLabel;
}

const stageMarkerPrefix = "yaawn-stage:";

export function stageMarker(issue: number, stage: Stage): string {
  return `${stageMarkerPrefix} ${issue} ${stage}`;
}

// Lane output is untrusted: accept only the exact marker of the lane's own issue.
export function parseStageMarker(line: string, issue: number): Stage | undefined {
  return STAGES.find((stage) => line === stageMarker(issue, stage));
}

// The review turn a lane announces before each turn's review and fix.
export interface ReviewTurnMark {
  perspective: ReviewPerspective;
  cycle: number;
  cycles: number;
}

const reviewTurnMarkerPrefix = "yaawn-review-turn:";

export function reviewTurnMarker(
  issue: number,
  id: string,
  cycle: number,
  cycles: number,
): string {
  return `${reviewTurnMarkerPrefix} ${issue} ${id} ${cycle} ${cycles}`;
}

// Bounded fields only; the exact form is checked by rebuilding the line.
const reviewTurnPattern = /^yaawn-review-turn: \d{1,9} ([a-z]{1,32}) (\d{1,9}) (\d{1,9})$/;

// The shipped perspective with <id>, or undefined. A list that cannot be read
// shows the plain stage instead of stopping the launcher on a lane's line.
function knownPerspective(id: string): ReviewPerspective | undefined {
  try {
    return reviewPerspectives().find((perspective) => perspective.id === id);
  } catch {
    return undefined;
  }
}

// Lane output is untrusted: accept only the exact marker of the lane's own
// issue with a shipped perspective id and 1 <= cycle <= cycles.
export function parseReviewTurnMarker(
  line: string,
  issue: number,
): ReviewTurnMark | undefined {
  const match = reviewTurnPattern.exec(line);
  if (match === null) return undefined;
  const [, id, cycleText, cyclesText] = match;
  const cycle = Number(cycleText);
  const cycles = Number(cyclesText);
  if (cycle < 1 || cycle > cycles) return undefined;
  if (line !== reviewTurnMarker(issue, id, cycle, cycles)) return undefined;
  const perspective = knownPerspective(id);
  return perspective === undefined ? undefined : { perspective, cycle, cycles };
}

// The stage as a progress line names it: with the review turn when one is known.
export function stageWithTurn(stage: StageLabel, turn?: ReviewTurnMark): string {
  if (turn === undefined) return stage;
  return `${stage} — ${turn.perspective.name} (cycle ${turn.cycle} of ${turn.cycles})`;
}

export function runningResult(
  issue: number,
  stage: StageLabel,
  turn?: ReviewTurnMark,
): string {
  return `#${issue} running — stage ${stageWithTurn(stage, turn)}`;
}

export function stoppedResult(issue: number, stage: StageLabel): string {
  return `#${issue} stopped in ${stage}`;
}

function issuesIn(lanes: LaneOutcome[], states: LaneOutcomeState[]): number[] {
  return lanes
    .filter((lane) => states.includes(lane.state))
    .map((lane) => lane.issue);
}

function failedPart(failed: number[]): string {
  const refs = failed.length > 0 ? ` (${issueRefs(failed)})` : "";
  return `${failed.length} failed${refs}`;
}

function stoppedPart(stopped: LaneOutcome[]): string {
  const refs = stopped
    .map((lane) => `#${lane.issue} in ${lane.stage ?? laneStartedLabel}`)
    .join(", ");
  return `, ${stopped.length} stopped (${refs})`;
}

export function runResultLine(lanes: LaneOutcome[]): string {
  const done = issuesIn(lanes, ["done"]);
  if (done.length === lanes.length)
    return `run result: all ${lanes.length} lanes done`;
  const failed = issuesIn(lanes, ["started", "failed"]);
  const stopped = lanes.filter((lane) => lane.state === "stopped");
  const stoppedSuffix = stopped.length > 0 ? stoppedPart(stopped) : "";
  return `run result: ${done.length} done, ${failedPart(failed)}${stoppedSuffix}`;
}
