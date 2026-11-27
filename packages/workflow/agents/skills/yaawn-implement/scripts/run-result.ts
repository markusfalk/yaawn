import { writeFileSync } from "node:fs";
import type { AgentName } from "../../../lib/yaawn-agents.js";
import { errorMessage } from "../../../lib/yaawn-errors.js";
import { type Issue, issueRefs } from "../../../lib/yaawn-issues.js";
import { failedStageFields } from "./agent.js";
import { type RecordedCause, UNKNOWN_CAUSE } from "./failure-causes.js";
import { filesToChange } from "./groups.js";
import { prototypeNote } from "./lanes.js";
import type { LaneFailure } from "./metrics.js";
import { plainText } from "./result-text.js";
import {
  maxSessionFileBytes,
  readSessionFile,
  summaryPath,
} from "./session-files.js";
import type { SessionHandle } from "./session-specs.js";
import { reportLaneMetric } from "./session-usage.js";
import {
  reviewPerspectivesSection,
  type StageSession,
  stageOverview,
} from "./stage-overview.js";
import type { StageProgress } from "./stage-progress.js";
import type { RunOutcome, RunState } from "./target-run.js";
import { laneResultPath } from "./targets.js";
import { type Blocker, blockerCause, unblockLine } from "./unblock.js";
import { sessionUsageBlock, usageBlock } from "./usage.js";

// The lane's final result: one short block per target and the run result line.
// No yaawn-owned file path appears anywhere in it.

export type TargetResultOptions = {
  sessions?: StageSession[];
  debug?: boolean;
  progress?: StageProgress;
  outOfIssue?: string[];
  // A prototype target ends with the prototype note.
  prototype?: boolean;
  // What blocked a failed target, or skipped it after an outside cause.
  blocker?: Blocker;
};

// --- out-of-issue lines

// What one repair session left behind that the result may name: the files
// the repair guard saw it change and its verdict's out-of-issue lines.
export interface RepairChanges {
  changed: string[];
  outOfIssue: string[];
}

const outOfIssueLead = "Also repaired outside this issue: ";
const maxOutOfIssueLineLength = 200;
const maxListLength = maxOutOfIssueLineLength - outOfIssueLead.length;

const outOfIssueLine = (text: string): string =>
  plainText(`${outOfIssueLead}${text}`).slice(0, maxOutOfIssueLineLength);

// A Files to Change entry lists the file itself or a directory above it.
const isListed = (file: string, allowedFiles: string[]): boolean =>
  allowedFiles.some(
    (listed) => file === listed || file.startsWith(`${listed}/`),
  );

const pathCharacter = /[\p{L}\p{N}_./-]/u;
// A dot ends a sentence after a path; a dot followed by more of a path,
// as in lib/a.ts.backup, names another file.
const pathContinuation = /^\.?[\p{L}\p{N}_/-]/u;

// The name stands as a whole path in the text, not as part of a longer one.
function namesPath(text: string, name: string): boolean {
  const matchAt = (from: number): boolean => {
    const start = text.indexOf(name, from);
    if (start < 0) return false;
    const before = text.slice(0, start).at(-1) ?? "";
    const after = text.slice(start + name.length);
    const whole = !pathCharacter.test(before) && !pathContinuation.test(after);
    return whole || matchAt(start + 1);
  };
  return name !== "" && matchAt(0);
}

// A name longer than one line goes over several lines of its own.
const nameParts = (name: string): string[] =>
  Array.from({ length: Math.ceil(name.length / maxListLength) }, (_, index) =>
    name.slice(index * maxListLength, (index + 1) * maxListLength),
  );

// As many names per line as fit, so every name shows in full.
function fileLists(names: string[]): string[] {
  const short = names.filter((name) => name.length <= maxListLength);
  const long = names.filter((name) => name.length > maxListLength);
  const packed = short.reduce<string[]>((lists, name) => {
    const last = lists.at(-1);
    const joined = `${last}, ${name}`;
    return last !== undefined && joined.length <= maxListLength
      ? [...lists.slice(0, -1), joined]
      : [...lists, name];
  }, []);
  return [...packed, ...long.flatMap(nameParts)];
}

// One line per out-of-issue line of the repair's verdict, plus lines naming
// the files it changed outside the plan's Files to Change that no shown
// verdict line names — nothing out of scope goes unnamed.
export function outOfIssueLines(
  { changed, outOfIssue }: RepairChanges,
  allowedFiles: string[],
): string[] {
  const verdictLines = outOfIssue
    .filter((text) => plainText(text) !== "")
    .map(outOfIssueLine);
  const shownTexts = verdictLines.map((line) =>
    line.slice(outOfIssueLead.length),
  );
  const unnamed = changed
    .filter((file) => !isListed(file, allowedFiles))
    .map(plainText)
    .filter(
      (name) =>
        name !== "" && !shownTexts.some((text) => namesPath(text, name)),
    );
  const fileLines = fileLists(unnamed).map(
    (list) => `${outOfIssueLead}${list}`,
  );
  return [...verdictLines, ...fileLines];
}

// Adds one kept repair's lines to its target's lines for the result.
export function recordOutOfIssue(
  handle: SessionHandle,
  target: Issue,
  repair: RepairChanges,
): void {
  const lines = outOfIssueLines(repair, filesToChange(target).files);
  if (lines.length === 0) return;
  const recorded = handle.outOfIssue.get(target.number) ?? [];
  handle.outOfIssue.set(target.number, [...recorded, ...lines]);
}

// Each distinct line once: every repair stays named.
function outOfIssueBlock(lines: string[]): string | null {
  const distinct = [...new Set(lines)];
  if (distinct.length === 0) return null;
  return distinct.map((line) => `- ${line}`).join("\n");
}

// A done target shows no To-unblock line, so it hands on no cause either.
const shownBlocker = (state: RunState, blocker: Blocker | undefined): Blocker | null =>
  blocker !== undefined && state !== "done" ? blocker : null;

// The cause id a target hands on: the one its To-unblock line names, or null
// when the result shows no such line.
export function targetCause(
  state: RunState,
  blocker: Blocker | undefined,
): RecordedCause | null {
  const shown = shownBlocker(state, blocker);
  return shown === null ? null : blockerCause(shown);
}

// What the lane's metric records when its issue did not end done: the cause
// its To-unblock line names ("unknown" when it shows none), the stage it
// failed in and that stage's agent. null for a done issue.
export function laneFailure(parent: number, outcome: RunOutcome): LaneFailure | null {
  const state = outcome.states.get(parent) ?? "failed";
  if (state === "done") return null;
  return {
    cause: targetCause(state, outcome.blockers.get(parent)) ?? UNKNOWN_CAUSE,
    ...failedStageFields(outcome.lastStages.get(parent)),
  };
}

export function targetResult(
  issue: number,
  state: RunState,
  options: TargetResultOptions = {},
): string {
  const {
    sessions = [],
    debug = false,
    progress,
    outOfIssue = [],
    prototype = false,
    blocker,
  } = options;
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
  // Per perspective and cycle what the review did; none when no turn ran.
  const perspectives = reviewPerspectivesSection(issue);
  if (perspectives) parts.push(`\n${perspectives}`);
  // Repairs outside the issue go into its branch: each is named once.
  const repairs = outOfIssueBlock(outOfIssue);
  if (repairs) parts.push(`\n${repairs}`);
  if (prototype) parts.push(`\n${prototypeNote(issue)}`);
  // Last: what the Developer must do. A done target shows no repair details.
  const shown = shownBlocker(state, blocker);
  if (shown) parts.push(`\n${unblockLine(shown)}`);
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
      sessions: outcome.usage.get(issue),
      debug,
      progress: outcome.progress.get(issue),
      outOfIssue: outcome.outOfIssue.get(issue),
      prototype: outcome.prototypes.has(issue),
      blocker: outcome.blockers.get(issue),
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
  reportLaneMetric(parent, outcome, agent, laneFailure(parent, outcome));
}
