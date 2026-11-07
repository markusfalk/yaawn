import { type Messages, fill } from "../config/index.js";
import { type Palette, sanitize } from "../display/index.js";
import {
  type IssueDetails,
  type RowTokens,
  type StageDetails,
  type StageKind,
  type StepDetails,
  type StepRunRow,
  issueDetailsOf,
  tokensOf,
} from "./issue-details.js";
import { type IssueRuns, runsByState } from "./issue-picker.js";
import type { LoggedRun, RunStep } from "./log-reader.js";
import {
  issueName,
  localDate,
  sessionNameText,
  stepNameOf,
  stepRunName,
} from "./names.js";
import {
  type ReportStyle,
  bar,
  compactCount,
  formatDuration,
  levelPaint,
  maxLabelWidthOf,
  MIN_BAR_WIDTH,
  MIN_READABLE_BAR_WIDTH,
  padPainted,
  shorten,
} from "./render.js";
import type { TokenSplit } from "./report.js";

/** Keeps a label from the log on one line and free of terminal escape sequences. */
function oneLine(text: string): string {
  return sanitize(text).replace(/\s+/g, " ").trim();
}

const COLUMN_GAP = " ";
const STAGE_INDENT = "  ";
const SESSION_INDENT = "    ";
const MARKER_GAP = " ";
const AGENT_SEPARATOR = ", ";

// The fresh, cached and output columns come first and give way when they would squeeze the name or the bar.
const SPLIT_COLUMNS = 3;

// The duration column comes last, after share, and shows on every row, also on rows without usage.
const DURATION_COLUMN = 5;

// A name column narrower than this makes the split columns give way.
const MIN_NAME_WIDTH = 12;

type Paint = (text: string) => string;

/**
 * One table row before layout: plain text only; cells is undefined for a row without usage ("no data"), duration
 * is the formatted summed duration ("-" without one) shown on every row, and
 * barSplit is the split drawn as a bar, undefined for a row without one. peak is the recorded peak context that
 * colours the bar against the limit, like the limit check; the bar's tokens are summed over every turn and run, so
 * they are never compared with the limit. Step, stage and total rows, and session and run rows without a recorded
 * peak, have none and keep the brand colour.
 */
interface DetailsRow {
  readonly indent: string;
  readonly name: string;
  readonly partial: boolean;
  readonly cells: readonly string[] | undefined;
  readonly duration: string;
  readonly barSplit: TokenSplit | undefined;
  readonly peak: number | undefined;
}

/** The column widths of the table and the bar scale shared by every row. */
interface DetailsLayout {
  readonly nameWidth: number;
  readonly barWidth: number;
  /** The number columns shown, as indexes into the cells. */
  readonly columns: readonly number[];
  /** The width of each number column, indexed like the cells. */
  readonly numberWidths: readonly number[];
  /** The tokens that fill the whole bar: the largest row with a bar. */
  readonly largest: number;
}

/**
 * The lines of the picked issue's details: the title, a header with the first and latest run date, the runs by
 * state, the agents used and the bar legend, then a table of all five workflow steps and the issue total. Below
 * the implement step its stages are indented with their sessions indented further; below every other step its
 * runs are indented, each named by its step and local date and time. Each row with usage gets a stacked bar scaled
 * to the largest of them; session and run bars are coloured by their highest recorded peak context against the
 * context limit (levelPaint), step and stage bars and rows without a recorded peak keep the brand colour. Laid out like the all-runs report: name, bar, numbers.
 * Every line fits style.width where possible; when the numbers would leave too little room, the fresh, cached
 * and output columns give way to the bar. Widths are measured on the plain text and colours are added last.
 */
export function renderIssueDetails(
  issue: IssueRuns,
  limit: number,
  messages: Messages,
  style: ReportStyle,
): string[] {
  const { width, palette } = style;
  const details = issueDetailsOf(issue.runs);
  const rows = [...details.steps.flatMap((step) => stepRows(step, messages)), totalRow(details, messages)];
  const titles = [
    messages.metricsColumnFresh,
    messages.metricsColumnCached,
    messages.metricsColumnOutput,
    messages.metricsColumnTotal,
    messages.metricsColumnShare,
    messages.metricsColumnDuration,
  ].map(oneLine);
  const nameTitle = oneLine(messages.metricsColumnName);
  const marker = oneLine(messages.metricsDetailsPartial);
  const layout = detailsLayout(rows, titles, nameTitle, marker, width);
  const title = fill(messages.metricsIssueDetailsTitle, { issue: issueName(issue.issue, messages) });
  const agents = fill(messages.metricsDetailsAgents, { agents: agentsOf(issue.runs, messages) });
  return [
    palette.title(shorten(oneLine(title), width)),
    shorten(oneLine(runsLine(issue, messages)), width),
    shorten(oneLine(agents), width),
    palette.muted(shorten(sanitize(messages.metricsLegend), width)),
    palette.muted(titleRow(nameTitle, titles, layout)),
    ...rows.map((row) => tableRow(row, layout, limit, marker, messages, palette)),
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

/** The step's subtotal row, then its stages and sessions (implement) or its runs (every other step). */
function stepRows(step: StepDetails, messages: Messages): DetailsRow[] {
  const subtotalRow: DetailsRow = {
    indent: "",
    name: oneLine(stepNameOf(step.kind === "implement" ? "implement" : step.step, messages)),
    partial: false,
    cells: tokenCells(step.subtotal, messages),
    duration: formatDuration(step.durationMs),
    barSplit: step.subtotal?.split,
    peak: undefined,
  };
  if (step.kind === "implement") {
    return [subtotalRow, ...step.stages.flatMap((stage) => stageRows(stage, messages))];
  }
  return [subtotalRow, ...step.runs.map((run) => runRow(step.step, run, messages))];
}

function runRow(step: RunStep, run: StepRunRow, messages: Messages): DetailsRow {
  return {
    indent: STAGE_INDENT,
    name: oneLine(stepRunName(step, run.time, messages)),
    partial: false,
    cells: tokenCells(run.tokens, messages),
    duration: formatDuration(run.durationMs),
    barSplit: run.tokens?.split,
    peak: run.peak,
  };
}

function stageRows(stage: StageDetails, messages: Messages): DetailsRow[] {
  return [
    {
      indent: STAGE_INDENT,
      name: oneLine(stageNameOf(stage.stage, messages)),
      partial: false,
      cells: tokenCells(stage.subtotal, messages),
      duration: formatDuration(stage.durationMs),
      barSplit: stage.subtotal?.split,
      peak: undefined,
    },
    ...stage.sessions.map((session) => ({
      indent: SESSION_INDENT,
      name: oneLine(sessionNameText(session.name, messages)),
      partial: session.partial,
      cells: tokenCells(session.tokens, messages),
      duration: formatDuration(session.durationMs),
      barSplit: session.tokens?.split,
      peak: session.peak,
    })),
  ];
}

/** The totals row; its share cell stays blank, so the duration lines up with the duration column. */
function totalRow(details: IssueDetails, messages: Messages): DetailsRow {
  const cells =
    details.total === undefined
      ? undefined
      : [...splitCells(details.total.split), compactCount(details.total.total), ""];
  return {
    indent: "",
    name: oneLine(messages.metricsDetailsTotal),
    partial: false,
    cells,
    duration: formatDuration(details.durationMs),
    barSplit: undefined,
    peak: undefined,
  };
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

/**
 * Number columns as wide as their title or widest value; the name column as wide as needed, at most half the
 * width; the bar takes the rest. When all number columns leave the name column under MIN_NAME_WIDTH beside a
 * readable bar, only total, share and duration stay.
 */
function detailsLayout(
  rows: readonly DetailsRow[],
  titles: readonly string[],
  nameTitle: string,
  marker: string,
  width: number,
): DetailsLayout {
  const numberWidths = titles.map((title, column) =>
    Math.max(title.length, ...rows.map((row) => cellOf(row, column)?.length ?? 0)),
  );
  const neededWidth = Math.max(
    Array.from(nameTitle).length,
    ...rows.map((row) => Array.from(fullName(row, marker)).length),
  );
  const nameWidthBeside = (columns: readonly number[]): number =>
    Math.min(
      neededWidth,
      maxLabelWidthOf(width),
      width - numbersWidthOf(columns, numberWidths) - COLUMN_GAP.length - MIN_READABLE_BAR_WIDTH,
    );
  const allColumns = titles.map((_title, column) => column);
  const columns =
    nameWidthBeside(allColumns) >= Math.min(neededWidth, MIN_NAME_WIDTH)
      ? allColumns
      : allColumns.slice(SPLIT_COLUMNS);
  const nameWidth = Math.max(1, nameWidthBeside(columns));
  const barWidth = Math.max(
    MIN_BAR_WIDTH,
    width - nameWidth - COLUMN_GAP.length - numbersWidthOf(columns, numberWidths),
  );
  const largest = Math.max(0, ...rows.map((row) => (row.barSplit === undefined ? 0 : tokensOf(row.barSplit))));
  return { nameWidth, barWidth, columns, numberWidths, largest };
}

function cellOf(row: DetailsRow, column: number): string | undefined {
  return column === DURATION_COLUMN ? row.duration : row.cells?.[column];
}

/** The width of the given number columns, each with the gap before it. */
function numbersWidthOf(columns: readonly number[], numberWidths: readonly number[]): number {
  return columns.reduce((sum, column) => sum + (numberWidths[column] ?? 0) + COLUMN_GAP.length, 0);
}

function fullName(row: DetailsRow, marker: string): string {
  return row.indent + row.name + (row.partial ? MARKER_GAP + marker : "");
}

function titleRow(nameTitle: string, titles: readonly string[], layout: DetailsLayout): string {
  return [
    padText(shorten(nameTitle, layout.nameWidth), layout.nameWidth),
    " ".repeat(layout.barWidth),
    ...layout.columns.map((column) => (titles[column] ?? "").padStart(layout.numberWidths[column] ?? 0)),
  ]
    .join(COLUMN_GAP)
    .trimEnd();
}

/**
 * A row: the name cut to the name column with its partial marker kept, the bar, then the shown numbers and the
 * duration; a row without usage has no bar and "no data" instead of the token numbers, its duration still aligned.
 */
function tableRow(
  row: DetailsRow,
  layout: DetailsLayout,
  limit: number,
  marker: string,
  messages: Messages,
  palette: Palette,
): string {
  const name = nameCell(row, layout.nameWidth, marker, palette.warning);
  const barText = row.barSplit === undefined ? "" : bar(row.barSplit, layout.largest, layout.barWidth);
  const tokenColumns = layout.columns.filter((column) => column !== DURATION_COLUMN);
  const duration = row.duration.padStart(layout.numberWidths[DURATION_COLUMN] ?? 0);
  const { cells } = row;
  const numbers =
    cells === undefined
      ? [noDataCell(messages, numbersWidthOf(tokenColumns, layout.numberWidths) - COLUMN_GAP.length, palette), duration]
      : [
          ...tokenColumns.flatMap((column) => {
            const cell = cells[column];
            return cell === undefined ? [] : [cell.padStart(layout.numberWidths[column] ?? 0)];
          }),
          duration,
        ];
  const paint =
    row.peak === undefined || row.barSplit === undefined ? palette.brand : levelPaint(row.peak, limit, palette);
  return [name, padPainted(barText, layout.barWidth, paint), ...numbers].join(COLUMN_GAP).trimEnd();
}

/** "no data" padded to the width of the token columns it stands in for. */
function noDataCell(messages: Messages, width: number, palette: Palette): string {
  const text = oneLine(messages.metricsNoTokens);
  return palette.muted(text) + " ".repeat(Math.max(0, width - Array.from(text).length));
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
    verify: messages.metricsStageVerify,
    other: messages.metricsStageOther,
  };
  return names[stage];
}
