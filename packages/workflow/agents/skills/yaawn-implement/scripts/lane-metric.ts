import { existsSync } from "node:fs";
import path from "node:path";
import { errorMessage } from "../../../lib/yaawn-errors.js";
import { isPrototype } from "../../../lib/yaawn-worktree-names.js";
import { failedStageFields } from "./agent.js";
import { type RecordedCause, UNKNOWN_CAUSE } from "./failure-causes.js";
import {
  type LaneFailure,
  type RunMetricState,
  appendIssueRunMetric,
  laneMetricsPath,
  readLaneRecord,
} from "./metrics.js";
import type { LaneRun } from "./parallel.js";
import { laneStartedLabel } from "./stages.js";

// The run metric each lane appends to its issue's log.

// Wall-clock, whatever the lane's outcome. A lane stopped before it started
// has no duration; a clock that jumps back reads 0, never a negative one.
export function laneDurationOf(startedAt: number | null): {
  durationMs?: number;
} {
  if (startedAt === null) return {};
  return { durationMs: Math.max(0, Date.now() - startedAt) };
}

// A failed line always carries a cause. The lane's final write names its
// own target's cause, stage and stage agent; it stands unless the parent
// added its own To-unblock line to the lane's result, or the lane died
// before that write. Then the line takes the parent's cause ("unknown"
// when it added none), the last stage marker and the settings' agent for it.
function failureOf(
  run: LaneRun,
  recorded: LaneFailure | null,
  failedCause: RecordedCause | null,
): LaneFailure {
  if (failedCause === null && recorded !== null) return recorded;
  const stage = run.stage === laneStartedLabel ? undefined : run.stage;
  return { cause: failedCause ?? UNKNOWN_CAUSE, ...failedStageFields(stage) };
}

// Appends the lane's run metric to the issue's log in the lane's worktree —
// committed on the issue's branch, never written to the main copy. A lane
// without a worktree has nowhere to record it. A failed append never fails
// the lane. failedCause is the cause of the To-unblock line the parent added
// to a failed lane's result, or null when the lane's own result stands.
export function recordRunMetric(
  run: LaneRun,
  failedCause: RecordedCause | null = null,
): void {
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
    const lane = readLaneRecord(
      path.join(run.worktree, laneMetricsPath(run.lane.issue)),
      run.lane.issue,
    );
    appendIssueRunMetric(run.worktree, run.lane.issue, {
      timestamp: new Date().toISOString(),
      issue: run.lane.issue,
      step: "implement",
      state,
      ...(state === "stopped" ? { stage: run.stage } : {}),
      ...(state === "failed" ? failureOf(run, lane.failure, failedCause) : {}),
      agent: run.agents.implement,
      // The --debug flag is gone; the field stays so older lines keep their meaning.
      debug: false,
      prototype: isPrototype(run.lane.labels),
      worktree: run.worktree,
      branch: run.branch,
      ...laneDurationOf(run.startedAt),
      ...(lane.review === null ? {} : { review: lane.review }),
      sessions: lane.sessions,
    });
  } catch (error) {
    console.error(
      `could not append the run metric for #${run.lane.issue}: ${errorMessage(error)}`,
    );
  }
}
