import { writeFileSync } from "node:fs";
import type { AgentName } from "../../../lib/yaawn-agents.js";
import { errorMessage } from "../../../lib/yaawn-errors.js";
import { issueRefs } from "../../../lib/yaawn-issues.js";
import {
  type SuiteState,
  logPath,
  readStepStates,
  readVerifyOvernight,
  stepName,
  suiteResults,
} from "../../../lib/yaawn-verification.js";
import { failureLines } from "./lane-output.js";
import { readReviewReport } from "./review-report.js";
import {
  maxSessionFileBytes,
  readSessionFile,
  reviewReportPath,
  summaryPath,
} from "./session-files.js";
import { reportLaneMetric } from "./session-usage.js";
import type { RunOutcome, RunState } from "./target-run.js";
import { laneResultPath } from "./targets.js";
import {
  type NamedSessionUsage,
  sessionUsageBlock,
  usageBlock,
} from "./usage.js";

// The lane's final result: one block per target and the run result line.

function reviewResult(issue: number): string {
  try {
    return `### Review\n\n${readReviewReport(issue).trim()}`;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
    return `### Review\n\ncould not read ${reviewReportPath(issue)}: ${errorMessage(error)}`;
  }
}

// Record fields are shown on one line each, so a tampered record cannot
// forge extra result lines.
const oneLine = (text: string): string =>
  text.replace(/[\u0000-\u001f\u007f]+/g, " ");

const verificationLine = (
  step: number,
  state: SuiteState,
  command: string,
  issue: number,
): string =>
  `- ${stepName(step)} ${state} — ${oneLine(command)} — ${logPath(issue, stepName(step))}`;

// One line per command of the overnight verification, from its record and
// step states. No record (prototype, no commands, or never run): no block.
function verificationResult(issue: number): string {
  const record = readVerifyOvernight(issue);
  if (record === null) return "";
  const suites = record.commands.map((command, index) => ({
    name: stepName(index + 1),
    command,
  }));
  const lines = suiteResults(suites, readStepStates(issue)).map(
    ({ suite, state }, index) =>
      verificationLine(index + 1, state, suite.command, issue),
  );
  const { failure } = record;
  if (failure) {
    const cause =
      failure.cause === "foreign" ? " — cause outside the issue" : "";
    lines.push(
      "",
      `failed in verification: ${oneLine(failure.command)} — ${oneLine(failure.log)}${cause}`,
    );
  }
  // The blank line ends the block, so the next part never joins its last line.
  return `### Verification\n\n${lines.join("\n")}\n`;
}

export function targetResult(
  issue: number,
  state: RunState,
  tail: string[] = [],
  sessions: NamedSessionUsage[] = [],
  debug = false,
): string {
  const parts = [`#${issue} ${state}`];
  // Usage is always recorded; only a --debug run reports it in the result.
  const tokens = debug ? sessionUsageBlock("tokens", sessions) : null;
  // The blank line ends the list, so the summary never joins its last item.
  if (tokens) parts.push(`${tokens}\n`);
  try {
    parts.push(readSessionFile(summaryPath(issue), maxSessionFileBytes).trim());
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      parts.push(`could not read ${summaryPath(issue)}: ${errorMessage(error)}`);
    }
  }
  const review = reviewResult(issue);
  if (review) parts.push(review);
  const verification = verificationResult(issue);
  if (verification) parts.push(verification);
  if (state === "failed") parts.push(failureLines(tail));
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
    targetResult(
      issue,
      state,
      outcome.tails.get(issue),
      outcome.usage.get(issue),
      debug,
    ),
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
