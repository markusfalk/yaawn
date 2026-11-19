import { issueRefs } from "../../../lib/yaawn-issues.js";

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

export function runningResult(issue: number, stage: StageLabel): string {
  return `#${issue} running — stage ${stage}`;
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
