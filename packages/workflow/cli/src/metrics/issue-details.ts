import { fill, type Messages } from "../config/index.js";
import { type Palette, sanitize } from "../display/index.js";
import type { LoggedRun, LoggedSession, RunState } from "./log-reader.js";
import { compactCount, type ReportStyle, shorten } from "./render.js";
import { addSplits, sessionSplit, type TokenSplit } from "./report.js";

/** The issue of a logged run; undefined groups the runs without an issue. */
export type IssueKey = number | undefined;

/** The logged runs of one issue in file order; latest is the newest, the later file line on a tie. */
export interface IssueRuns {
  readonly issue: IssueKey;
  readonly runs: readonly LoggedRun[];
  readonly latest: LoggedRun;
}

/** The runs of every state grouped by issue, the issue with the newest latest run first (ties: later file line first). */
export function issuesOf(runs: readonly LoggedRun[]): IssueRuns[] {
  const groups = new Map<IssueKey, { runs: LoggedRun[]; latest: LoggedRun; latestLine: number }>();
  runs.forEach((run, line) => {
    const group = groups.get(run.issue);
    if (group === undefined) {
      groups.set(run.issue, { runs: [run], latest: run, latestLine: line });
      return;
    }
    group.runs.push(run);
    if (run.time >= group.latest.time) {
      group.latest = run;
      group.latestLine = line;
    }
  });
  return [...groups.entries()]
    .sort(([, a], [, b]) => b.latest.time - a.latest.time || b.latestLine - a.latestLine)
    .map(([issue, group]) => ({ issue, runs: group.runs, latest: group.latest }));
}

/** The picker option of an issue: its name, latest run's local date and time, runs by state and total tokens. */
export function pickerLabel(issue: IssueRuns, messages: Messages): string {
  return sanitize(
    fill(messages.metricsPickerRow, {
      issue: issueName(issue.issue, messages),
      time: localMinute(issue.latest.time),
      runs: runsByState(issue.runs, messages),
      total: totalOf(issue.runs, messages),
    }),
  );
}

/** The run count per state in the order done, failed, stopped, zero counts left out, e.g. "2 done, 1 failed". */
export function runsByState(runs: readonly LoggedRun[], messages: Messages): string {
  const templates: Readonly<Record<RunState, string>> = {
    done: messages.metricsRunsDone,
    failed: messages.metricsRunsFailed,
    stopped: messages.metricsRunsStopped,
  };
  return RUN_STATE_ORDER.map((state) => [state, runs.filter((run) => run.state === state).length] as const)
    .filter(([, count]) => count > 0)
    .map(([state, count]) => fill(templates[state], { count: String(count) }))
    .join(", ");
}

const RUN_STATE_ORDER: readonly RunState[] = ["done", "failed", "stopped"];

/** Fresh, cached and output tokens of every session with usage over all runs; "no data" when none has usage. */
function totalOf(runs: readonly LoggedRun[], messages: Messages): string {
  const sessions = runs.flatMap((run) => run.sessions).filter((session) => session.usage !== undefined);
  if (sessions.length === 0) {
    return messages.metricsNoTokens;
  }
  const split = sessions.map(sessionSplit).reduce(addSplits);
  return compactCount(split.fresh + split.cached + split.output);
}

/** The local date and time as YYYY-MM-DD HH:MM. */
function localMinute(time: number): string {
  const date = new Date(time);
  return `${localDate(time)} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** The local date as YYYY-MM-DD. */
function localDate(time: number): string {
  const date = new Date(time);
  return `${String(date.getFullYear())}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

function two(value: number): string {
  return String(value).padStart(2, "0");
}

/** "#<issue>", or the "no issue" text for the runs without one. */
export function issueName(issue: IssueKey, messages: Messages): string {
  return issue === undefined ? sanitize(messages.metricsNoIssue) : `#${issue}`;
}

/** The stages of an issue's details in the order they show. */
export const STAGE_ORDER = ["implement", "summarize", "review", "fix", "other"] as const;

export type StageKind = (typeof STAGE_ORDER)[number];

/** What a session label names; label is the raw label made safe for one terminal line. */
export type SessionName =
  | { readonly kind: "planStep"; readonly step: number }
  | { readonly kind: "summary" }
  | { readonly kind: "review"; readonly round: number }
  | { readonly kind: "fixBlocking" }
  | { readonly kind: "fixNonBlocking" }
  | { readonly kind: "other"; readonly label: string }
  | { readonly kind: "unnamed" };

/** The tokens of a row; share is the whole percent of the issue total. */
export interface RowTokens {
  readonly split: TokenSplit;
  readonly total: number;
  readonly share: number;
}

/** One session label merged over the issue's runs; tokens is undefined ("no data") when no run has usage for it. */
export interface SessionRow {
  readonly name: SessionName;
  /** Some sessions with this label have usage and some have none; tokens sum the ones with usage. */
  readonly partial: boolean;
  readonly tokens: RowTokens | undefined;
}

/** One stage with its session rows; subtotal is undefined when none of its rows has usage. */
export interface StageDetails {
  readonly stage: StageKind;
  readonly subtotal: RowTokens | undefined;
  readonly sessions: readonly SessionRow[];
}

/** The tokens of an issue per stage and session; total is undefined when no session has usage. */
export interface IssueDetails {
  readonly stages: readonly StageDetails[];
  readonly total: { readonly split: TokenSplit; readonly total: number } | undefined;
}

/** A session label merged over runs before the shares are known. */
interface MergedSession {
  readonly name: SessionName;
  readonly split: TokenSplit | undefined;
  readonly partial: boolean;
}

/**
 * Merges the sessions of every run by label, one row per label in order of first appearance with the usage
 * added, and sorts the rows into the stages of STAGE_ORDER, empty stages left out. No session is dropped.
 */
export function issueDetailsOf(runs: readonly LoggedRun[]): IssueDetails {
  const merged = mergeSessions(runs.flatMap((run) => run.sessions));
  const totalSplit = sumSplits(merged.map((session) => session.split));
  const issueTotal = totalSplit === undefined ? 0 : tokensOf(totalSplit);
  const stages = STAGE_ORDER.map((stage) => stageDetails(stage, merged, issueTotal)).filter(
    (stage) => stage.sessions.length > 0,
  );
  return { stages, total: totalSplit === undefined ? undefined : { split: totalSplit, total: issueTotal } };
}

/** Groups the sessions by label in order of first appearance; labels that are missing or not text form one group. */
function mergeSessions(sessions: readonly LoggedSession[]): MergedSession[] {
  const groups = new Map<string | undefined, LoggedSession[]>();
  for (const session of sessions) {
    const group = groups.get(session.label);
    if (group === undefined) {
      groups.set(session.label, [session]);
    } else {
      group.push(session);
    }
  }
  return [...groups.entries()].map(([label, group]) => mergedSession(label, group));
}

function mergedSession(label: string | undefined, sessions: readonly LoggedSession[]): MergedSession {
  const withUsage = sessions.filter((session) => session.usage !== undefined);
  return {
    name: sessionNameOf(label),
    split: sumSplits(withUsage.map(sessionSplit)),
    partial: withUsage.length > 0 && withUsage.length < sessions.length,
  };
}

const PLAN_STEP_LABEL = /^overnight-session-(\d+)$/;
const REVIEW_LABEL = /^review-(\d+)$/;
const FIXED_LABELS: Readonly<Record<string, SessionName>> = {
  summarize: { kind: "summary" },
  "fix-session-blocking": { kind: "fixBlocking" },
  "fix-session-non-blocking": { kind: "fixNonBlocking" },
};

/**
 * What a raw session label names; a number beyond the safe integers keeps the label as an other session, and a
 * label that is empty once made safe is unnamed.
 */
function sessionNameOf(label: string | undefined): SessionName {
  if (label === undefined) {
    return { kind: "unnamed" };
  }
  const fixed = Object.hasOwn(FIXED_LABELS, label) ? FIXED_LABELS[label] : undefined;
  const step = numberIn(label, PLAN_STEP_LABEL);
  const round = numberIn(label, REVIEW_LABEL);
  if (fixed !== undefined) {
    return fixed;
  }
  if (step !== undefined) {
    return { kind: "planStep", step };
  }
  if (round !== undefined) {
    return { kind: "review", round };
  }
  const safeLabel = oneLine(label);
  return safeLabel === "" ? { kind: "unnamed" } : { kind: "other", label: safeLabel };
}

function numberIn(label: string, pattern: RegExp): number | undefined {
  const digits = pattern.exec(label)?.[1];
  const value = digits === undefined ? Number.NaN : Number(digits);
  return Number.isSafeInteger(value) ? value : undefined;
}

const STAGE_OF: Readonly<Record<SessionName["kind"], StageKind>> = {
  planStep: "implement",
  summary: "summarize",
  review: "review",
  fixBlocking: "fix",
  fixNonBlocking: "fix",
  other: "other",
  unnamed: "other",
};

function stageDetails(stage: StageKind, merged: readonly MergedSession[], issueTotal: number): StageDetails {
  const members = merged.filter((session) => STAGE_OF[session.name.kind] === stage);
  return {
    stage,
    subtotal: rowTokens(sumSplits(members.map((session) => session.split)), issueTotal),
    sessions: members.map((session) => ({
      name: session.name,
      partial: session.partial,
      tokens: rowTokens(session.split, issueTotal),
    })),
  };
}

function rowTokens(split: TokenSplit | undefined, issueTotal: number): RowTokens | undefined {
  if (split === undefined) {
    return undefined;
  }
  const total = tokensOf(split);
  return { split, total, share: issueTotal === 0 ? 0 : Math.round((total * 100) / issueTotal) };
}

/** The sum of the splits with usage; undefined when there is none. */
function sumSplits(splits: readonly (TokenSplit | undefined)[]): TokenSplit | undefined {
  const known = splits.filter((split): split is TokenSplit => split !== undefined);
  return known.length === 0 ? undefined : known.reduce(addSplits);
}

function tokensOf(split: TokenSplit): number {
  return split.fresh + split.cached + split.output;
}

/** Keeps a label from the log on one line and free of terminal escape sequences. */
function oneLine(text: string): string {
  return sanitize(text).replace(/\s+/g, " ").trim();
}

const COLUMN_GAP = " ";
const SESSION_INDENT = "  ";
const MARKER_GAP = " ";
const AGENT_SEPARATOR = ", ";

type Paint = (text: string) => string;

/** One table row before layout: plain text only; cells is undefined for a row without usage ("no data"). */
interface DetailsRow {
  readonly indent: string;
  readonly name: string;
  readonly partial: boolean;
  readonly cells: readonly string[] | undefined;
}

/** The column widths of the table; the name column takes what the number columns leave of the width. */
interface DetailsLayout {
  readonly nameWidth: number;
  readonly numberWidths: readonly number[];
}

/**
 * The lines of the picked issue's details: the title, a header with the first and latest run date, the runs by
 * state and the agents used, then a table of every stage with its sessions indented below and the issue total.
 * Every line fits style.width; widths are measured on the plain text and colours are added last.
 */
export function renderIssueDetails(issue: IssueRuns, messages: Messages, style: ReportStyle): string[] {
  const { width, palette } = style;
  const details = issueDetailsOf(issue.runs);
  const rows = [...details.stages.flatMap((stage) => stageRows(stage, messages)), totalRow(details, messages)];
  const titles = [
    messages.metricsColumnFresh,
    messages.metricsColumnCached,
    messages.metricsColumnOutput,
    messages.metricsColumnTotal,
    messages.metricsColumnShare,
  ].map(oneLine);
  const marker = oneLine(messages.metricsDetailsPartial);
  const layout = detailsLayout(rows, titles, oneLine(messages.metricsColumnName), marker, width);
  const title = fill(messages.metricsIssueDetailsTitle, { issue: issueName(issue.issue, messages) });
  const agents = fill(messages.metricsDetailsAgents, { agents: agentsOf(issue.runs, messages) });
  return [
    palette.title(shorten(oneLine(title), width)),
    shorten(oneLine(runsLine(issue, messages)), width),
    shorten(oneLine(agents), width),
    palette.muted(titleRow(oneLine(messages.metricsColumnName), titles, layout)),
    ...rows.map((row) => tableRow(row, layout, marker, messages, palette)),
  ];
}

function runsLine(issue: IssueRuns, messages: Messages): string {
  const first = issue.runs.reduce((earliest, run) => Math.min(earliest, run.time), issue.latest.time);
  return fill(messages.metricsDetailsRuns, {
    first: localDate(first),
    latest: localDate(issue.latest.time),
    runs: runsByState(issue.runs, messages),
  });
}

/** The distinct agents of the runs in first-seen order; a run without one counts as "unknown". */
function agentsOf(runs: readonly LoggedRun[], messages: Messages): string {
  const unknown = oneLine(messages.metricsAgentUnknown);
  const agents = runs.map((run) => {
    const agent = run.agent === undefined ? "" : oneLine(run.agent);
    return agent === "" ? unknown : agent;
  });
  return [...new Set(agents)].join(AGENT_SEPARATOR);
}

function stageRows(stage: StageDetails, messages: Messages): DetailsRow[] {
  return [
    {
      indent: "",
      name: oneLine(stageNameOf(stage.stage, messages)),
      partial: false,
      cells: tokenCells(stage.subtotal, messages),
    },
    ...stage.sessions.map((session) => ({
      indent: SESSION_INDENT,
      name: oneLine(sessionNameText(session.name, messages)),
      partial: session.partial,
      cells: tokenCells(session.tokens, messages),
    })),
  ];
}

function totalRow(details: IssueDetails, messages: Messages): DetailsRow {
  const cells =
    details.total === undefined ? undefined : [...splitCells(details.total.split), compactCount(details.total.total)];
  return { indent: "", name: oneLine(messages.metricsDetailsTotal), partial: false, cells };
}

function tokenCells(tokens: RowTokens | undefined, messages: Messages): string[] | undefined {
  if (tokens === undefined) {
    return undefined;
  }
  return [
    ...splitCells(tokens.split),
    compactCount(tokens.total),
    oneLine(fill(messages.metricsShare, { percent: String(tokens.share) })),
  ];
}

function splitCells(split: TokenSplit): string[] {
  return [compactCount(split.fresh), compactCount(split.cached), compactCount(split.output)];
}

/** Number columns as wide as their title or widest value; the name column as wide as needed or what is left. */
function detailsLayout(
  rows: readonly DetailsRow[],
  titles: readonly string[],
  nameTitle: string,
  marker: string,
  width: number,
): DetailsLayout {
  const numberWidths = titles.map((title, column) =>
    Math.max(title.length, ...rows.map((row) => row.cells?.[column]?.length ?? 0)),
  );
  const numbersWidth = numberWidths.reduce((sum, columnWidth) => sum + columnWidth + COLUMN_GAP.length, 0);
  const neededWidth = Math.max(
    Array.from(nameTitle).length,
    ...rows.map((row) => Array.from(fullName(row, marker)).length),
  );
  return { nameWidth: Math.max(1, Math.min(neededWidth, width - numbersWidth)), numberWidths };
}

function fullName(row: DetailsRow, marker: string): string {
  return row.indent + row.name + (row.partial ? MARKER_GAP + marker : "");
}

function titleRow(nameTitle: string, titles: readonly string[], layout: DetailsLayout): string {
  return [
    padText(shorten(nameTitle, layout.nameWidth), layout.nameWidth),
    ...titles.map((title, column) => title.padStart(layout.numberWidths[column] ?? 0)),
  ].join(COLUMN_GAP);
}

/** A row: the name cut to the name column with its partial marker kept, then the numbers or "no data". */
function tableRow(
  row: DetailsRow,
  layout: DetailsLayout,
  marker: string,
  messages: Messages,
  palette: Palette,
): string {
  const name = nameCell(row, layout.nameWidth, marker, palette.warning);
  const cells =
    row.cells === undefined
      ? [palette.muted(oneLine(messages.metricsNoTokens))]
      : row.cells.map((cell, column) => cell.padStart(layout.numberWidths[column] ?? 0));
  return [name, ...cells].join(COLUMN_GAP).trimEnd();
}

/** The indented name padded to width; a partial marker stays whole and the name before it is cut instead. */
function nameCell(row: DetailsRow, width: number, marker: string, paintMarker: Paint): string {
  const room = width - row.indent.length;
  const markerText = row.partial ? MARKER_GAP + marker : "";
  const nameRoom = room - Array.from(markerText).length;
  if (nameRoom < 1) {
    return padText(shorten(row.indent + row.name + markerText, width), width);
  }
  const plain = row.indent + shorten(row.name, nameRoom);
  const padding = " ".repeat(Math.max(0, width - Array.from(plain + markerText).length));
  return plain + (row.partial ? MARKER_GAP + paintMarker(marker) : "") + padding;
}

function padText(text: string, width: number): string {
  return text + " ".repeat(Math.max(0, width - Array.from(text).length));
}

/** The plain-word name of a stage. */
export function stageNameOf(stage: StageKind, messages: Messages): string {
  const names: Readonly<Record<StageKind, string>> = {
    implement: messages.metricsStageImplement,
    summarize: messages.metricsStageSummarize,
    review: messages.metricsStageReview,
    fix: messages.metricsStageFix,
    other: messages.metricsStageOther,
  };
  return names[stage];
}

/** The plain-word name of a session, e.g. "plan step 2" or "fix blocking findings". */
export function sessionNameText(name: SessionName, messages: Messages): string {
  switch (name.kind) {
    case "planStep":
      return fill(messages.metricsSessionPlanStep, { step: String(name.step) });
    case "summary":
      return messages.metricsSessionSummary;
    case "review":
      return fill(messages.metricsSessionReview, { round: String(name.round) });
    case "fixBlocking":
      return messages.metricsSessionFixBlocking;
    case "fixNonBlocking":
      return messages.metricsSessionFixNonBlocking;
    case "other":
      return name.label;
    case "unnamed":
      return messages.metricsSessionUnnamed;
  }
}
