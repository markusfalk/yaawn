import { type Messages, type ReviewPerspective, fill } from '../config/index.js';
import { type Palette, sanitize } from '../display/index.js';
import { causeName } from './failures-render.js';
import {
  type AbsentPr,
  type FailedRun,
  type IssueDetails,
  type RowTokens,
  type StageDetails,
  type StageKind,
  type StepDetails,
  type StepRunRow,
  type Timeline,
  type TimelineStage,
  issueDetailsOf,
  tokensOf,
} from './issue-details.js';
import { type IssueRuns, runsByState } from './issue-picker.js';
import type { LoggedOutcome, LoggedRun, PrState, RunStep, VerifyResult } from './log-reader.js';
import {
  issueName,
  localDate,
  localMinute,
  sessionNameText,
  stepNameOf,
  stepRunName,
} from './names.js';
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
  stateWord,
} from './render.js';
import type { PrOutcome, TokenSplit } from './report.js';

/** Keeps a label from the log on one line and free of terminal escape sequences. */
function oneLine(text: string): string {
  return sanitize(text).replace(/\s+/g, ' ').trim();
}

const COLUMN_GAP = ' ';
const STAGE_INDENT = '  ';
const SESSION_INDENT = '    ';
const MARKER_GAP = ' ';
const AGENT_SEPARATOR = ', ';

// The input and output columns come first and give way when they would squeeze the name or the bar.
const SPLIT_COLUMNS = 2;

// The tokens processed column has the widest title; when it still squeezes the name or the bar, it narrows to its
// numbers and its title is cut, but never below this width.
const TOTAL_COLUMN = 2;
const MIN_CUT_TITLE_WIDTH = 5;

// The duration column comes last, after share, and shows on every row, also on rows without usage.
const DURATION_COLUMN = 4;

// A name column narrower than this makes the split columns give way.
const MIN_NAME_WIDTH = 12;

type Paint = (text: string) => string;

/**
 * One table row before layout: plain text only; cells is undefined for a row without usage ("no data"), duration
 * is the formatted summed duration ("-" without one) shown on every row, and
 * barSplit is the split drawn as a bar, undefined for a row without one. peak is the recorded peak context that
 * colours the bar against the limit, like the limit check; the bar's tokens are summed over every turn and run, so
 * they are never compared with the limit. Step, stage and total rows, and session and run rows without a recorded
 * peak, have none and keep the brand colour. unassigned marks a run row whose session could not be named: it shows
 * "unassigned" instead of "no data".
 */
interface DetailsRow {
  readonly indent: string;
  readonly name: string;
  readonly partial: boolean;
  readonly cells: readonly string[] | undefined;
  readonly unassigned?: boolean;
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
 * state, the issue's failed lanes (failuresBlock), the agents used and the bar legend, then a table of all five workflow steps and the issue total. Below
 * the implement step its stages, each named with the agents that ran it (stageRowName), are indented with their
 * sessions indented further; below every other step its
 * runs are indented, each named by its step and local date and time. Each row with usage gets a stacked bar scaled
 * to the largest of them; session and run bars are coloured by their highest recorded peak context against the
 * context limit (levelPaint), step and stage bars and rows without a recorded peak keep the brand colour. Laid out like the all-runs report: name, bar, numbers.
 * Every line fits style.width where possible; when the numbers would leave too little room, the input and output
 * columns give way to the bar, then the tokens processed column narrows to its numbers. Widths are measured on the plain text and colours are added last.
 * Below the table come the lifecycle timeline (timelinePanel) and the linked pull request (prPanel), or, without
 * one, the outcome its absence stands for (absentPrLine); now is the report time an open pull request's waiting
 * time runs to. A review perspective's sessions are named by the perspective's name from perspectives.
 */
export function renderIssueDetails(
  issue: IssueRuns,
  limit: number,
  messages: Messages,
  style: ReportStyle,
  perspectives: readonly ReviewPerspective[],
  outcomes: readonly LoggedOutcome[] = [],
  now: number = Date.now(),
): string[] {
  const { width, palette } = style;
  const details = issueDetailsOf(
    issue.runs,
    outcomes.filter((outcome) => outcome.issue === issue.issue),
    now,
  );
  const timeline = timelinePanel(details.timeline, messages, style);
  const rows = [...details.steps.flatMap((step) => stepRows(step, messages, perspectives)), totalRow(details, messages)];
  const titles = [
    messages.metricsColumnInput,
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
    ...failuresBlock(details.failedRuns, messages, width),
    shorten(oneLine(agents), width),
    palette.muted(shorten(sanitize(messages.metricsLegend), width)),
    palette.muted(titleRow(nameTitle, titles, layout)),
    ...rows.map((row) => tableRow(row, layout, limit, marker, messages, palette)),
    ...(timeline.length === 0 ? [] : ['', ...timeline]),
    ...(details.pr === undefined ? [] : ['', ...prPanel(details.pr, messages, style)]),
    ...(details.absentPr === undefined ? [] : ['', absentPrLine(details.absentPr, messages, style)]),
  ];
}

/** The outcome of an issue without a pull request: "no PR" for a spike, "not merged" for a prototype. */
function absentPrLine(absentPr: AbsentPr, messages: Messages, style: ReportStyle): string {
  const texts: Readonly<Record<AbsentPr, string>> = {
    noPr: messages.metricsOutcomeNoPr,
    notMerged: messages.metricsOutcomeNotMerged,
  };
  return style.palette.title(shorten(oneLine(texts[absentPr]), style.width));
}

const NOT_RECORDED = '-';
const PANEL_INDENT = '  ';
const TIMELINE_GAP = '  ';
// Two spaces between columns, so a cause name with single spaces stays one column.
const FAILURE_GAP = '  ';

/**
 * The issue's failed lanes under the runs line: one row per failed run, oldest first, with its local date, the
 * stage it failed in ("-" for none) and its cause name from the cause table, never the id from the log. Rows fit
 * width: the cause is cut, never the date or the stage. Nothing for an issue without a failed lane.
 */
function failuresBlock(failedRuns: readonly FailedRun[], messages: Messages, width: number): string[] {
  const rows = failedRuns.map((run) => ({
    date: localDate(run.time),
    stage: run.stage === undefined ? NOT_RECORDED : oneLine(stageNameOf(run.stage, messages)),
    cause: oneLine(causeName(run.cause, messages)),
  }));
  const stageWidth = Math.max(0, ...rows.map((row) => Array.from(row.stage).length));
  return rows.map((row) => {
    const fixed = PANEL_INDENT + [row.date, padText(row.stage, stageWidth), ''].join(FAILURE_GAP);
    return fixed + shorten(row.cause, Math.max(1, width - Array.from(fixed).length));
  });
}

/** One timeline row before layout: the local time ("" on the total row), the name and the duration ("" for none). */
interface TimelineRow {
  readonly time: string;
  readonly name: string;
  readonly duration: string;
}

/**
 * The lifecycle timeline: one row per milestone with its local time, its name and the duration of the stage up
 * to it, then the end-to-end total, then how long a still-open pull request has been waiting. The name column
 * is cut so every row fits style.width; nothing shows when no milestone has a recorded time.
 */
function timelinePanel(timeline: Timeline, messages: Messages, style: ReportStyle): string[] {
  const { width, palette } = style;
  const rows = timelineRows(timeline, messages);
  if (rows.length === 0) {
    return [];
  }
  const timeWidth = Math.max(...rows.map((row) => row.time.length));
  const durationWidth = Math.max(...rows.map((row) => row.duration.length));
  const nameWidth = Math.max(
    1,
    Math.min(
      Math.max(...rows.map((row) => Array.from(row.name).length)),
      width - PANEL_INDENT.length - timeWidth - 2 * TIMELINE_GAP.length - durationWidth,
    ),
  );
  const line = (row: TimelineRow): string =>
    shorten(
      [
        PANEL_INDENT + row.time.padEnd(timeWidth),
        padText(shorten(row.name, nameWidth), nameWidth),
        row.duration.padStart(durationWidth),
      ]
        .join(TIMELINE_GAP)
        .trimEnd(),
      width,
    );
  return [
    palette.title(shorten(oneLine(messages.metricsTimelineTitle), width)),
    ...rows.map(line),
    ...waitingLines(timeline.waiting, messages, width),
  ];
}

/** The milestone rows oldest first, then the end-to-end total when there are at least two milestones. */
function timelineRows(timeline: Timeline, messages: Messages): TimelineRow[] {
  if (timeline.stages.length === 0) {
    return [];
  }
  return [
    ...timeline.stages.map((stage) => ({
      time: localMinute(stage.time),
      name: oneLine(milestoneName(stage.milestone, messages)),
      duration: stage.durationMs === undefined ? '' : formatDuration(stage.durationMs),
    })),
    ...(timeline.totalMs === undefined
      ? []
      : [{ time: '', name: oneLine(messages.metricsTimelineTotal), duration: formatDuration(timeline.totalMs) }]),
  ];
}

/** How long a still-open pull request has been waiting for review and merge; nothing for any other. */
function waitingLines(waiting: Timeline['waiting'], messages: Messages, width: number): string[] {
  if (waiting === undefined) {
    return [];
  }
  const text = fill(messages.metricsTimelineWaiting, {
    number: String(waiting.number),
    duration: formatDuration(waiting.durationMs),
    opened: localMinute(waiting.openedAt),
  });
  return [PANEL_INDENT + shorten(oneLine(text), width - PANEL_INDENT.length)];
}

function milestoneName(milestone: TimelineStage['milestone'], messages: Messages): string {
  switch (milestone.kind) {
    case 'issueCreated':
      return messages.metricsTimelineIssueCreated;
    case 'step':
      return milestone.state === 'done'
        ? stepNameOf(milestone.step, messages)
        : fill(messages.metricsTimelineStepState, {
            step: stepNameOf(milestone.step, messages),
            state: stateWord(milestone.state, messages),
          });
    case 'prOpened':
      return fill(messages.metricsTimelinePrOpened, { number: String(milestone.number) });
    case 'prMerged':
      return fill(messages.metricsTimelinePrMerged, { number: String(milestone.number) });
    case 'deployed':
      return milestone.environment === undefined
        ? messages.metricsTimelineDeployed
        : fill(messages.metricsTimelineDeployedTo, { environment: milestone.environment });
    case 'issueClosed':
      return messages.metricsTimelineIssueClosed;
  }
}

/**
 * The linked pull request below the table: its number and state, then when it was opened and merged, its size,
 * review rounds and comments, and the recorded verification result; a field no outcome line recorded shows "-".
 */
function prPanel(pr: PrOutcome, messages: Messages, style: ReportStyle): string[] {
  const { width, palette } = style;
  const states: Readonly<Record<PrState, string>> = {
    open: messages.metricsPrStateOpen,
    merged: messages.metricsPrStateMerged,
    closed: messages.metricsPrStateClosed,
  };
  const results: Readonly<Record<VerifyResult, string>> = {
    passed: messages.metricsPrVerifyPassed,
    failed: messages.metricsPrVerifyFailed,
    missing: messages.metricsPrVerifyMissing,
  };
  const timeText = (time: number | undefined): string => (time === undefined ? NOT_RECORDED : localMinute(time));
  const countText = (count: number | undefined): string => (count === undefined ? NOT_RECORDED : String(count));
  const title = fill(messages.metricsPrTitle, {
    number: String(pr.number),
    state: pr.state === undefined ? messages.metricsPrStateUnknown : states[pr.state],
  });
  const lines = [
    fill(messages.metricsPrTimes, { opened: timeText(pr.openedAt), merged: timeText(pr.mergedAt) }),
    fill(messages.metricsPrSize, {
      additions: countText(pr.additions),
      deletions: countText(pr.deletions),
      rounds: countText(pr.reviewRounds),
      comments: countText(pr.comments),
    }),
    fill(messages.metricsPrVerify, {
      result: pr.verifyResult === undefined ? NOT_RECORDED : results[pr.verifyResult],
    }),
  ];
  return [
    palette.title(shorten(oneLine(title), width)),
    ...lines.map((line) => PANEL_INDENT + shorten(oneLine(line), width - PANEL_INDENT.length)),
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

/**
 * The distinct agents of the runs and of their sessions in first-seen order; a run without one counts as "unknown",
 * a session without one adds none, since its run's agent ran it.
 */
function agentsOf(runs: readonly LoggedRun[], messages: Messages): string {
  const agents = runs.flatMap((run) => [
    agentName(run.agent, messages),
    ...run.sessions.flatMap((session) => (session.agent === undefined ? [] : [agentName(session.agent, messages)])),
  ]);
  return [...new Set(agents)].join(AGENT_SEPARATOR);
}

/** An agent from the log on one line; "unknown" when there is none. */
function agentName(agent: string | undefined, messages: Messages): string {
  const name = agent === undefined ? '' : oneLine(agent);
  return name === '' ? oneLine(messages.metricsAgentUnknown) : name;
}

/** The stage's name with the agents that ran it; the bare name when none of its sessions recorded one. */
function stageRowName(stage: StageDetails, messages: Messages): string {
  const name = stageNameOf(stage.stage, messages);
  if (stage.agents.every((agent) => agent === undefined)) {
    return oneLine(name);
  }
  const agents = [...new Set(stage.agents.map((agent) => agentName(agent, messages)))].join(AGENT_SEPARATOR);
  return oneLine(fill(messages.metricsDetailsStageAgents, { stage: name, agents }));
}

/**
 * The step's subtotal row, then its stages and sessions (implement) or its runs (every other step); a perspective's
 * session is named by its perspective's name from perspectives.
 */
function stepRows(step: StepDetails, messages: Messages, perspectives: readonly ReviewPerspective[]): DetailsRow[] {
  const subtotalRow: DetailsRow = {
    indent: '',
    name: oneLine(stepNameOf(step.kind === 'implement' ? 'implement' : step.step, messages)),
    partial: false,
    cells: tokenCells(step.subtotal, messages),
    duration: formatDuration(step.durationMs),
    barSplit: step.subtotal?.split,
    peak: undefined,
  };
  if (step.kind === 'implement') {
    return [subtotalRow, ...step.stages.flatMap((stage) => stageRows(stage, messages, perspectives))];
  }
  return [subtotalRow, ...step.runs.map((run) => runRow(step.step, run, messages))];
}

function runRow(step: RunStep, run: StepRunRow, messages: Messages): DetailsRow {
  return {
    indent: STAGE_INDENT,
    name: oneLine(stepRunName(step, run.time, messages)),
    partial: false,
    cells: tokenCells(run.tokens, messages),
    unassigned: run.unassigned,
    duration: formatDuration(run.durationMs),
    barSplit: run.tokens?.split,
    peak: run.peak,
  };
}

function stageRows(stage: StageDetails, messages: Messages, perspectives: readonly ReviewPerspective[]): DetailsRow[] {
  return [
    {
      indent: STAGE_INDENT,
      name: stageRowName(stage, messages),
      partial: false,
      cells: tokenCells(stage.subtotal, messages),
      duration: formatDuration(stage.durationMs),
      barSplit: stage.subtotal?.split,
      peak: undefined,
    },
    ...stage.sessions.map((session) => ({
      indent: SESSION_INDENT,
      name: oneLine(sessionNameText(session.name, messages, perspectives)),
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
      : [...splitCells(details.total.split), compactCount(details.total.total), ''];
  return {
    indent: '',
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

/** The input cell (fresh and cached tokens together) and the output cell. */
function splitCells(split: TokenSplit): string[] {
  return [compactCount(split.fresh + split.cached), compactCount(split.output)];
}

/** The shown number columns and the width of each, indexed like the cells. */
interface NumberColumns {
  readonly columns: readonly number[];
  readonly numberWidths: readonly number[];
}

/**
 * Number columns as wide as their title or widest value; the name column as wide as needed, at most half the
 * width; the bar takes the rest. The columns give way in steps until the name column reaches MIN_NAME_WIDTH
 * beside a readable bar: first input and output go, leaving tokens processed, share and duration; then the
 * tokens processed column narrows to its numbers (at least MIN_CUT_TITLE_WIDTH) and its title is cut.
 */
function detailsLayout(
  rows: readonly DetailsRow[],
  titles: readonly string[],
  nameTitle: string,
  marker: string,
  width: number,
): DetailsLayout {
  const valueWidths = titles.map((_title, column) =>
    Math.max(0, ...rows.map((row) => cellOf(row, column)?.length ?? 0)),
  );
  const titledWidths = titles.map((title, column) => Math.max(title.length, valueWidths[column] ?? 0));
  const cutWidths = titledWidths.map((titled, column) =>
    column === TOTAL_COLUMN ? Math.min(titled, Math.max(valueWidths[column] ?? 0, MIN_CUT_TITLE_WIDTH)) : titled,
  );
  const neededWidth = Math.max(
    Array.from(nameTitle).length,
    ...rows.map((row) => Array.from(fullName(row, marker)).length),
  );
  const nameWidthBeside = ({ columns, numberWidths }: NumberColumns): number =>
    Math.min(
      neededWidth,
      maxLabelWidthOf(width),
      width - numbersWidthOf(columns, numberWidths) - COLUMN_GAP.length - MIN_READABLE_BAR_WIDTH,
    );
  const allColumns = titles.map((_title, column) => column);
  const withoutSplit = allColumns.slice(SPLIT_COLUMNS);
  const narrowest: NumberColumns = { columns: withoutSplit, numberWidths: cutWidths };
  const steps: readonly NumberColumns[] = [
    { columns: allColumns, numberWidths: titledWidths },
    { columns: withoutSplit, numberWidths: titledWidths },
  ];
  const { columns, numberWidths } =
    steps.find((step) => nameWidthBeside(step) >= Math.min(neededWidth, MIN_NAME_WIDTH)) ?? narrowest;
  const nameWidth = Math.max(1, nameWidthBeside({ columns, numberWidths }));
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
  return row.indent + row.name + (row.partial ? MARKER_GAP + marker : '');
}

function titleRow(nameTitle: string, titles: readonly string[], layout: DetailsLayout): string {
  return [
    padText(shorten(nameTitle, layout.nameWidth), layout.nameWidth),
    ' '.repeat(layout.barWidth),
    ...layout.columns.map((column) => {
      const columnWidth = layout.numberWidths[column] ?? 0;
      return shorten(titles[column] ?? '', columnWidth).padStart(columnWidth);
    }),
  ]
    .join(COLUMN_GAP)
    .trimEnd();
}

/**
 * A row: the name cut to the name column with its partial marker kept, the bar, then the shown numbers and the
 * duration; a row without usage has no bar and "no data" (or "unassigned") instead of the token numbers, its duration
 * still aligned.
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
  const barText = row.barSplit === undefined ? '' : bar(row.barSplit, layout.largest, layout.barWidth);
  const tokenColumns = layout.columns.filter((column) => column !== DURATION_COLUMN);
  const duration = row.duration.padStart(layout.numberWidths[DURATION_COLUMN] ?? 0);
  const { cells } = row;
  const numbers =
    cells === undefined
      ? [
          noDataCell(
            row.unassigned === true ? messages.metricsUnassigned : messages.metricsNoTokens,
            numbersWidthOf(tokenColumns, layout.numberWidths) - COLUMN_GAP.length,
            palette,
          ),
          duration,
        ]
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

/** "no data" or "unassigned" padded to the width of the token columns it stands in for. */
function noDataCell(message: string, width: number, palette: Palette): string {
  const text = oneLine(message);
  return palette.muted(text) + ' '.repeat(Math.max(0, width - Array.from(text).length));
}

/** The indented name padded to width; a partial marker stays whole and the name before it is cut instead. */
function nameCell(row: DetailsRow, width: number, marker: string, paintMarker: Paint): string {
  const room = width - row.indent.length;
  const markerText = row.partial ? MARKER_GAP + marker : '';
  const nameRoom = room - Array.from(markerText).length;
  if (nameRoom < 1) {
    return padText(shorten(row.indent + row.name + markerText, width), width);
  }
  const plain = row.indent + shorten(row.name, nameRoom);
  const padding = ' '.repeat(Math.max(0, width - Array.from(plain + markerText).length));
  return plain + (row.partial ? MARKER_GAP + paintMarker(marker) : '') + padding;
}

function padText(text: string, width: number): string {
  return text + ' '.repeat(Math.max(0, width - Array.from(text).length));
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
