import { fill, type Messages } from "../config/index.js";
import { sanitize } from "../display/index.js";
import type { Aggregates, PrStanding, ValueClassRow, WorkItemTypeRow } from "./aggregates.js";
import { compactCount, formatDuration, type ReportStyle, shorten } from "./render.js";

// Two spaces between columns, so a name with single spaces stays one column.
const COLUMN_GAP = "  ";
const NO_SHARE = "-";
// The pull request columns of a work-item type after merged and deployed; unknown shows only when some issue has it.
const UNMERGED_STANDINGS: readonly PrStanding[] = ["open", "closed", "none"];

/**
 * The aggregated outcomes: a title saying whether the open backlog came from GitHub or only the logged issues
 * count, the token cost per resolved issue, one row per value class (open issues and their backlog share, tokens
 * and their effort share, median cycle time) and one row per work-item type (issues, merged, deployed, open,
 * closed and missing pull requests, tokens). Each row is cut to the width where its name allows.
 */
export function renderAggregates(aggregates: Aggregates, messages: Messages, style: ReportStyle): readonly string[] {
  const { palette } = style;
  return [
    palette.title(aggregates.backlogFromGitHub ? messages.metricsAggregatesTitle : messages.metricsAggregatesTitleLogged),
    palette.muted(messages.metricsAggregatesLegend),
    costPerResolvedText(aggregates, messages),
    "",
    ...valueClassTable(aggregates, messages, style),
    "",
    ...workItemTypeTable(aggregates.workItemTypes, messages, style),
  ];
}

/**
 * The average over the measured resolved issues only, marked partial when some resolved issue lacks usage, and
 * "no data" when none has it: an unmeasured cost is unknown, never zero.
 */
function costPerResolvedText(aggregates: Aggregates, messages: Messages): string {
  const { resolvedIssues, measuredResolvedIssues, measuredResolvedTokens } = aggregates;
  if (resolvedIssues === 0) {
    return messages.metricsAggregatesNoResolved;
  }
  if (measuredResolvedIssues === 0) {
    return fill(messages.metricsAggregatesCostNoUsage, { count: String(resolvedIssues) });
  }
  const message =
    measuredResolvedIssues === resolvedIssues
      ? messages.metricsAggregatesCostPerResolved
      : messages.metricsAggregatesCostPerResolvedPartial;
  return fill(message, {
    tokens: compactCount(measuredResolvedTokens / measuredResolvedIssues),
    measured: String(measuredResolvedIssues),
    count: String(resolvedIssues),
  });
}

function valueClassTable(aggregates: Aggregates, messages: Messages, style: ReportStyle): readonly string[] {
  if (aggregates.valueClasses.length === 0) {
    return [messages.metricsAggregatesNone];
  }
  const header = [
    messages.metricsAggregatesValueClass,
    messages.metricsAggregatesOpen,
    messages.metricsAggregatesBacklogShare,
    messages.metricsAggregatesTokens,
    messages.metricsAggregatesEffortShare,
    messages.metricsAggregatesCycleTime,
  ];
  const rows = aggregates.valueClasses.map((row) => valueClassCells(row, aggregates, messages));
  return table(header, rows, style);
}

function valueClassCells(row: ValueClassRow, aggregates: Aggregates, messages: Messages): readonly string[] {
  return [
    row.valueClass === undefined ? messages.metricsAggregatesNoValueClass : oneLine(row.valueClass),
    String(row.openIssues),
    shareOf(row.openIssues, aggregates.openIssues),
    compactCount(row.tokens),
    shareOf(row.tokens, aggregates.tokens),
    formatDuration(row.medianCycleMs),
  ];
}

function workItemTypeTable(
  rows: readonly WorkItemTypeRow[],
  messages: Messages,
  style: ReportStyle,
): readonly string[] {
  if (rows.length === 0) {
    return [messages.metricsAggregatesNone];
  }
  const withUnknown = rows.some((row) => row.byStanding.unknown > 0);
  const standings: readonly PrStanding[] = withUnknown ? [...UNMERGED_STANDINGS, "unknown"] : UNMERGED_STANDINGS;
  const standingTitles: Readonly<Record<PrStanding, string>> = {
    merged: messages.metricsAggregatesMerged,
    open: messages.metricsAggregatesPrOpen,
    closed: messages.metricsAggregatesPrClosed,
    none: messages.metricsAggregatesNoPr,
    unknown: messages.metricsAggregatesPrUnknown,
  };
  const header = [
    messages.metricsAggregatesType,
    messages.metricsAggregatesIssues,
    standingTitles.merged,
    messages.metricsAggregatesDeployed,
    ...standings.map((standing) => standingTitles[standing]),
    messages.metricsAggregatesTokens,
  ];
  const cells = rows.map((row) => [
    row.type ?? messages.metricsAggregatesNoType,
    String(row.issues),
    String(row.byStanding.merged),
    String(row.deployed),
    ...standings.map((standing) => String(row.byStanding[standing])),
    compactCount(row.tokens),
  ]);
  return table(header, cells, style);
}

/**
 * The header and rows as aligned lines: the name column left-aligned and cut to what the width leaves it, the
 * number columns right-aligned. The header is muted.
 */
function table(header: readonly string[], rows: readonly (readonly string[])[], style: ReportStyle): readonly string[] {
  const all = [header, ...rows];
  const widths = header.map((_, column) => Math.max(0, ...all.map((row) => Array.from(row[column] ?? "").length)));
  const numbersWidth = widths.slice(1).reduce((sum, width) => sum + width + COLUMN_GAP.length, 0);
  const nameWidth = Math.max(1, Math.min(widths[0] ?? 0, style.width - numbersWidth));
  const line = (row: readonly string[]): string =>
    row
      .map((cell, column) =>
        column === 0 ? padEnd(shorten(cell, nameWidth), nameWidth) : cell.padStart(widths[column] ?? 0),
      )
      .join(COLUMN_GAP)
      .trimEnd();
  return [style.palette.muted(line(header)), ...rows.map(line)];
}

function padEnd(text: string, width: number): string {
  return text + " ".repeat(Math.max(0, width - Array.from(text).length));
}

/** The part as a whole percent of the total; "-" when the total is zero. */
function shareOf(part: number, total: number): string {
  return total === 0 ? NO_SHARE : `${String(Math.round((part / total) * 100))}%`;
}

/** Keeps a value class from the log on one line and free of terminal escape sequences. */
function oneLine(text: string): string {
  return sanitize(text).replace(/\s+/g, " ").trim();
}
