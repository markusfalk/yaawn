import { alignTable } from "../../../lib/yaawn-markdown.js";
import { reviewPerspectives } from "../../../lib/yaawn-review-perspectives.js";
import {
  allPassed,
  parseStepStates,
  readVerifyOvernight,
  type StepState,
  type SuiteResult,
  stepName,
  stepStatesPath,
  suiteResults,
  type VerifyOvernightRecord,
} from "../../../lib/yaawn-verification.js";
import { readReviewSettings } from "./agent.js";
import {
  checkedReviewCounts,
  type ReviewCounts,
  readReviewReport,
  type UnresolvedFinding,
  unresolvedFindings,
} from "./review-report.js";
import { type ReviewState, readReviewState, type StoredTurn } from "./review-state.js";
import { endingText } from "./review-turns.js";
import {
  maxSessionFileBytes,
  readSessionFile,
  stageOfSession,
  summaryPath,
} from "./session-files.js";
import type { StageProgress, StageStatus } from "./stage-progress.js";
import { STAGES, type Stage } from "./stages.js";
import type { RunState } from "./target-run.js";
import { type NamedSessionUsage, usageLine } from "./usage.js";

// The stage overview: one row per run stage with that stage's final state,
// appended to each per-issue result block.

export interface StageRow {
  stage: Stage;
  state: string;
  // Only a --debug run reports the stage's tokens and wall-clock time.
  usage?: string;
}

// One session's usage record; durationMs is missing in older records.
export type StageSession = NamedSessionUsage & { durationMs?: number };

const stageStates: Record<RunState, string> = {
  pending: "not run",
  running: "unresolved",
  done: "passed",
  failed: "failed",
  skipped: "not run — target skipped",
};

// What a stage's artifact says about its final state.
interface ArtifactState {
  failed: boolean;
  detail?: string;
}

interface StageArtifact {
  name: string;
  // Throws when the artifact is missing or malformed.
  read: (issue: number) => ArtifactState;
}

function summaryState(issue: number): ArtifactState {
  readSessionFile(summaryPath(issue), maxSessionFileBytes);
  return { failed: false };
}

interface CheckedReview extends ReviewCounts {
  unresolved: UnresolvedFinding[];
}

// Throws when the report is missing, lacks a section, or its verdict counts
// disagree with the findings it lists.
function readCheckedReview(issue: number): CheckedReview {
  const report = readReviewReport(issue);
  return {
    ...checkedReviewCounts(report),
    unresolved: unresolvedFindings(report),
  };
}

// Final state only: findings a fix pass marked fixed are dropped, the open
// ones keep their final note.
function reviewState(issue: number): ArtifactState {
  const { blocking, findings, unresolved } = readCheckedReview(issue);
  if (findings === 0) return { failed: false, detail: "no findings" };
  const counts = `${findings} finding(s), ${blocking} blocking`;
  if (unresolved.length === 0)
    return { failed: false, detail: `${counts}; all fixed` };
  const open = unresolved.map(({ title, note }) => `${title} (${note})`);
  return { failed: true, detail: `${counts}; unresolved: ${open.join("; ")}` };
}

function fixState(issue: number): ArtifactState {
  const { unresolved } = readCheckedReview(issue);
  return unresolved.length === 0
    ? { failed: false, detail: "all fixed" }
    : { failed: true, detail: `${unresolved.length} unresolved` };
}

// Bounded and symlink-refusing. Only a failed run may lack the file: it can
// stop before its first command records a state.
function stepStatesText(issue: number, outcome: StepState): string {
  try {
    return readSessionFile(stepStatesPath(issue), maxSessionFileBytes);
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === "ENOENT";
    if (outcome === "failed" && missing) return "";
    throw error;
  }
}

// Throws unless every line is a step state, each step recorded once and
// within the record's commands. Steps left unrecorded count as skipped.
function checkedStepStates(
  text: string,
  commands: number,
): Map<number, StepState> {
  const lines = text.split("\n").filter((line) => line.trim() !== "");
  const states = new Map(lines.flatMap((line) => [...parseStepStates(line)]));
  const inRange = [...states.keys()].every((step) => step <= commands);
  if (states.size !== lines.length || !inRange)
    throw new Error("malformed step states");
  return states;
}

// A passed record counts only with a passed state for each of its commands.
function stepResults(
  issue: number,
  record: VerifyOvernightRecord,
): SuiteResult[] {
  const suites = record.commands.map((command, index) => ({
    name: stepName(index + 1),
    command,
  }));
  const text = stepStatesText(issue, record.outcome);
  const states = checkedStepStates(text, suites.length);
  const results = suiteResults(suites, states);
  const passed = record.outcome === "passed";
  if (passed && (record.failure !== undefined || !allPassed(results)))
    throw new Error("passed record without passing steps");
  return results;
}

function verifyState(issue: number): ArtifactState {
  const record = readVerifyOvernight(issue);
  if (record === null) throw new Error("no valid verification record");
  const results = stepResults(issue, record);
  const passed = results.filter(({ state }) => state === "passed").length;
  const counts = `${passed}/${results.length} commands passed`;
  const { failure } = record;
  if (!failure) return { failed: record.outcome === "failed", detail: counts };
  return {
    failed: true,
    detail: `${counts}; ${stepName(failure.step)} failed: ${failure.command}`,
  };
}

const artifacts: Partial<Record<Stage, StageArtifact>> = {
  summarize: { name: "summary file", read: summaryState },
  review: { name: "review report", read: reviewState },
  fix: { name: "review report", read: fixState },
  verify: { name: "verification record", read: verifyState },
};

// A stage that ran is described by its artifact. Fails closed per row: a
// passed stage whose artifact is missing or malformed is unreadable, while a
// failed stage may never have written one. The message stays generic, so no
// file path or parser detail reaches the result.
function ranText(issue: number, stage: Stage, outcome: string): string {
  const artifact = artifacts[stage];
  if (outcome === "unresolved" || artifact === undefined) return outcome;
  let state: ArtifactState;
  try {
    state = artifact.read(issue);
  } catch {
    return outcome === "failed"
      ? "failed"
      : `unreadable — ${artifact.name} missing or malformed`;
  }
  const word = outcome === "failed" || state.failed ? "failed" : "passed";
  return state.detail ? `${word} — ${state.detail}` : word;
}

const maxNoteLength = 200;

// Capped, so a note can never bloat the table; tableCell sanitizes it with
// the rest of the cell.
function withNote(text: string, note: string | undefined): string {
  if (!note) return text;
  const short =
    note.length > maxNoteLength ? `${note.slice(0, maxNoteLength)}…` : note;
  return text.includes(" — ") ? `${text}; ${short}` : `${text} — ${short}`;
}

function statusText(
  issue: number,
  stage: Stage,
  status: StageStatus | undefined,
): string {
  // A stage the run never recorded fails closed: its end is unknown.
  if (status === undefined) return "unresolved";
  if (!status.ran) return `not run — ${status.reason}`;
  return withNote(ranText(issue, stage, status.outcome), status.note);
}

// Rows come from the run's stage list, so a stage added there later appears
// as a row without touching this module. Without recorded progress, every
// row follows the target's run state.
export function stageRows(
  issue: number,
  state: RunState,
  progress?: StageProgress,
): StageRow[] {
  return STAGES.map((stage) => ({
    stage,
    state: progress
      ? statusText(issue, stage, progress.get(stage))
      : stageStates[state],
  }));
}

// Cells carry untrusted artifact text: each run of C0 or C1 control
// characters collapses to one space, and every backslash and pipe is
// escaped, so no cell can end early or open a row of its own.
export function tableCell(text: string): string {
  return text
    // eslint-disable-next-line no-control-regex -- matches the C0/C1 control characters an artifact could use to break the table or drive the terminal
    .replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ")
    .trim()
    .replace(/[\\|]/g, (char) => `\\${char}`);
}

// Cells are padded to their column's width, so the table source itself is
// aligned in a terminal or a raw file; renderers still see a normal GFM
// table. A row without usage gets an empty debug cell, so the table stays
// even.
export function stageTable(rows: StageRow[]): string {
  const debug = rows.some((row) => row.usage !== undefined);
  const header = debug
    ? ["Stage", "State", "Tokens and time"]
    : ["Stage", "State"];
  const body = rows.map(({ stage, state, usage }) =>
    debug
      ? [tableCell(stage), tableCell(state), tableCell(usage ?? "")]
      : [tableCell(stage), tableCell(state)],
  );
  return ["## Stages", "", ...alignTable(header, body)].join("\n");
}

// Compact wall-clock time, e.g. "45s", "2m 5s", "1h 2m".
function durationText(ms: number): string {
  const seconds = Math.round(ms / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
  return `${seconds}s`;
}

// A session's duration counts only when it is a real, non-negative time.
function totalDuration(sessions: StageSession[]): number | null {
  const durations = sessions
    .map(({ durationMs }) => durationMs)
    .filter(
      (ms): ms is number => typeof ms === "number" && Number.isFinite(ms) && ms >= 0,
    );
  return durations.length > 0
    ? durations.reduce((total, ms) => total + ms, 0)
    : null;
}

// The summed tokens and wall-clock time of the stage's sessions; a session
// whose label names no stage counts nowhere.
function stageUsage(stage: Stage, sessions: StageSession[]): string {
  const own = sessions.filter(({ session }) => stageOfSession(session) === stage);
  const tokens = usageLine(own.map(({ usage }) => usage));
  if (tokens === null) return "—";
  const duration = totalDuration(own);
  return duration === null ? tokens : `${tokens}; ${durationText(duration)}`;
}

// debugSessions is given only in a --debug run: the lane's per-session usage
// records, which add the tokens and time column.
export function stageOverview(
  issue: number,
  state: RunState,
  progress?: StageProgress,
  debugSessions?: StageSession[],
): string {
  const rows = stageRows(issue, state, progress);
  if (debugSessions === undefined) return stageTable(rows);
  return stageTable(
    rows.map((row) => ({ ...row, usage: stageUsage(row.stage, debugSessions) })),
  );
}

// --- the review perspectives section (Design Decision 52)

const perspectivesHeading = "## Review perspectives";
// Fixed text: an invalid position is untrusted data and never echoed.
const unreadablePosition = "unreadable — stored review position malformed";

const countOf = (count: number, noun: string): string =>
  `${count} ${noun}${count === 1 ? "" : "s"}`;

// What a reviewed turn raised, and once its fix finished, what that fix
// applied and rejected.
function reviewedText({ blocking, nonBlocking, applied, rejected, finished }: StoredTurn): string {
  const raised = blocking + nonBlocking;
  if (raised === 0) return "no findings";
  const findings = `${countOf(raised, "finding")} (${blocking} blocking)`;
  return finished
    ? `${findings}; ${applied} applied, ${rejected} rejected`
    : `${findings}; fix not finished`;
}

function turnText(turn: StoredTurn): string {
  switch (turn.state) {
    case "started":
      return "review not finished";
    case "reviewed":
      return reviewedText(turn);
    case "nothing to judge":
    case "sat out":
      return turn.state;
  }
}

function endLine({ end, cycle, cycles }: ReviewState): string {
  return end === null
    ? `Review stopped in cycle ${cycle} of ${cycles}`
    : `Review ended: ${endingText(end.ending)} (${end.cyclesRun} of ${cycles} cycle(s) run)`;
}

// One row per perspective of the list, one column per cycle that ran. A
// perspective without a turn in such a cycle was switched off — the review
// ended so, or the settings switch it off now — or else simply not run: a
// stopped review did not reach it, or the review ended before its turn.
class PerspectivesTable {
  private readonly perspectives = reviewPerspectives();
  private readonly switchedOn = new Set(readReviewSettings().perspectives.map(({ id }) => id));

  constructor(private readonly state: ReviewState) {}

  section(): string {
    const cycles = this.cyclesRun();
    const header = ["Perspective", ...cycles.map((cycle) => `Cycle ${cycle}`)];
    const body = this.perspectives.map(({ id, name }) =>
      [name, ...cycles.map((cycle) => this.cell(id, cycle))].map(tableCell),
    );
    const parts = this.partsLine();
    return [
      perspectivesHeading,
      "",
      ...alignTable(header, body),
      "",
      endLine(this.state),
      ...(parts === null ? [] : [parts]),
    ].join("\n");
  }

  private cyclesRun(): number[] {
    const { turns, cycle, end } = this.state;
    const last = Math.max(end?.cyclesRun ?? cycle, ...turns.map((turn) => turn.cycle));
    return Array.from({ length: last }, (_, index) => index + 1);
  }

  private cell(id: string, cycle: number): string {
    const turn = this.state.turns.find(
      (stored) => stored.perspective === id && stored.cycle === cycle,
    );
    if (turn !== undefined) return turnText(turn);
    return this.isSwitchedOff(id) ? "switched off" : "not run";
  }

  private isSwitchedOff(id: string): boolean {
    return this.state.end?.ending.kind === "switched off" || !this.switchedOn.has(id);
  }

  // Only a reviewed turn of more than one part ran a whole-change pass; part
  // counts can differ between cycles, so each distinct one is named.
  private partsLine(): string | null {
    const counts = [
      ...new Set(
        this.state.turns
          .filter(({ state, parts }) => state === "reviewed" && parts > 1)
          .map(({ parts }) => parts),
      ),
    ].sort((a, b) => a - b);
    return counts.length === 0
      ? null
      : `Reviewed in ${counts.join(" or ")} parts plus a whole-change pass`;
  }
}

// The section after ## Stages, read from the stored review position through
// its strict reader. A review without a turn shows only its ending when
// there was nothing to review (Design Decision 49); otherwise — no
// position, or every perspective switched off — there is no section, since
// the stage rows already say why.
export function reviewPerspectivesSection(issue: number): string | null {
  const stored = readReviewState(issue);
  if (stored.kind === "missing") return null;
  if (stored.kind === "invalid") return [perspectivesHeading, "", unreadablePosition].join("\n");
  const { state } = stored;
  if (state.turns.length > 0) return new PerspectivesTable(state).section();
  return state.end?.ending.kind === "nothing to review"
    ? [perspectivesHeading, "", endLine(state)].join("\n")
    : null;
}
