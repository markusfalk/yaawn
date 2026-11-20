import { writeFileSync } from "node:fs";
import type { AgentName } from "../../../lib/yaawn-agents.js";
import { errorMessage } from "../../../lib/yaawn-errors.js";
import { issueRefs } from "../../../lib/yaawn-issues.js";
import { failureLines } from "./lane-output.js";
import {
  maxSessionFileBytes,
  readSessionFile,
  summaryPath,
} from "./session-files.js";
import { reportLaneMetric } from "./session-usage.js";
import { type StageSession, stageOverview } from "./stage-overview.js";
import type { StageProgress } from "./stage-progress.js";
import type { RunOutcome, RunState } from "./target-run.js";
import { laneResultPath } from "./targets.js";
import { sessionUsageBlock, usageBlock } from "./usage.js";

// The lane's final result: one short block per target and the run result line.
// No yaawn-owned file path appears anywhere in it.

export type TargetResultOptions = {
  tail?: string[];
  sessions?: StageSession[];
  debug?: boolean;
  progress?: StageProgress;
};

export function targetResult(
  issue: number,
  state: RunState,
  options: TargetResultOptions = {},
): string {
  const { tail = [], sessions = [], debug = false, progress } = options;
  const parts = [`#${issue} ${state}`];
  // Usage is always recorded; only a --debug run reports it in the result.
  const tokens = debug ? sessionUsageBlock("tokens", sessions) : null;
  // The blank line ends the list, so the summary never joins its last item.
  if (tokens) parts.push(`${tokens}\n`);
  // The console prints the summary file verbatim: console and file stay the
  // same short text.
  try {
    parts.push(readSessionFile(summaryPath(issue), maxSessionFileBytes).trim());
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      parts.push(`could not read the summary: ${errorMessage(error)}`);
    }
  }
  // The blank line keeps the table a markdown block of its own. Only a
  // --debug run adds the per-stage tokens and time column.
  const debugSessions = debug ? sessions : undefined;
  // The stage rows carry the review and verification results.
  parts.push(`\n${stageOverview(issue, state, progress, debugSessions)}`);
  // A failed target keeps its captured output tail — the only actionable
  // detail in the morning. The blank line keeps it out of the table.
  if (state === "failed") parts.push(`\n${failureLines(tail)}`);
  return parts.join("\n");
}

function targetsIn(states: Map<number, RunState>, state: RunState): number[] {
  return [...states]
    .filter(([, targetState]) => targetState === state)
    .map(([issue]) => issue);
}

function countWithRefs(issues: number[], label: string): string {
  const refs = issues.length > 0 ? ` (${issueRefs(issues)})` : "";
  return `${issues.length} ${label}${refs}`;
}

function runResultLine(states: Map<number, RunState>): string {
  const done = targetsIn(states, "done");
  if (done.length === states.size) {
    return `run result: all ${states.size} targets done`;
  }
  const failed = countWithRefs(targetsIn(states, "failed"), "failed");
  const skipped = countWithRefs(targetsIn(states, "skipped"), "skipped");
  return `run result: ${done.length} done, ${failed}, ${skipped}`;
}

// The lane total sits right under the run result line, so the parent's
// summary shows it per lane.
export function runLines(outcome: RunOutcome, debug: boolean): string {
  const tokens = debug
    ? usageBlock(
        "run tokens",
        [...outcome.usage.values()].flat().map((named) => named.usage),
      )
    : null;
  return [runResultLine(outcome.states), ...(tokens ? [tokens] : [])].join(
    "\n",
  );
}

function finalResult(outcome: RunOutcome, debug: boolean): string {
  const targets = [...outcome.states].map(([issue, state]) =>
    targetResult(issue, state, {
      tail: outcome.tails.get(issue),
      sessions: outcome.usage.get(issue),
      debug,
      progress: outcome.progress.get(issue),
    }),
  );
  return ["--- summary", ...targets, runLines(outcome, debug)].join("\n\n");
}

export function reportFinalResult(
  parent: number,
  outcome: RunOutcome,
  agent: AgentName,
  debug: boolean,
): void {
  const result = finalResult(outcome, debug);
  console.log(`\n${result}`);
  writeFileSync(laneResultPath(parent), `${result}\n`);
  reportLaneMetric(parent, outcome, agent);
}
