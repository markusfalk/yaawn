import { existsSync } from "node:fs";
import path from "node:path";
import { errorMessage } from "../../../lib/yaawn-errors.js";
import { isPrototype } from "../../../lib/yaawn-worktree-names.js";
import {
  type RunMetricState,
  appendIssueRunMetric,
  laneMetricsPath,
  readLaneSessions,
} from "./metrics.js";
import type { LaneRun } from "./parallel.js";

// The run metric each lane appends to its issue's log.

// Wall-clock, whatever the lane's outcome. A lane stopped before it started
// has no duration; a clock that jumps back reads 0, never a negative one.
export function laneDurationOf(startedAt: number | null): {
  durationMs?: number;
} {
  if (startedAt === null) return {};
  return { durationMs: Math.max(0, Date.now() - startedAt) };
}

// Appends the lane's run metric to the issue's log in the lane's worktree —
// committed on the issue's branch, never written to the main copy. A lane
// without a worktree has nowhere to record it. A failed append never fails
// the lane.
export function recordRunMetric(run: LaneRun): void {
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
    appendIssueRunMetric(run.worktree, run.lane.issue, {
      timestamp: new Date().toISOString(),
      issue: run.lane.issue,
      step: "implement",
      state,
      ...(run.state === "stopped" ? { stage: run.stage } : {}),
      agent: run.agent,
      debug: run.debug,
      prototype: isPrototype(run.lane.labels),
      worktree: run.worktree,
      branch: run.branch,
      ...laneDurationOf(run.startedAt),
      sessions: readLaneSessions(
        path.join(run.worktree, laneMetricsPath(run.lane.issue)),
        run.lane.issue,
      ),
    });
  } catch (error) {
    console.error(
      `could not append the run metric for #${run.lane.issue}: ${errorMessage(error)}`,
    );
  }
}
