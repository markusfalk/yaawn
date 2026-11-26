import { fill, type Messages } from "../config/index.js";
import { sanitize } from "../display/index.js";
import { CAUSE_NOT_RECORDED_KEY, CAUSE_UNKNOWN_KEY, FAILURE_CAUSES } from "./failure-causes.js";
import {
  type AgentCount,
  type AgentShare,
  byCountThenLatest,
  type CauseBucket,
  type CauseCount,
  type FailureCauses,
} from "./failures.js";
import { localDate } from "./names.js";
import { type ReportStyle, shorten } from "./render.js";

const ROW_INDENT = "  ";
const AGENT_INDENT = "    ";
// Two spaces between columns, so a cause name with single spaces stays one column.
const COLUMN_GAP = "  ";
const AGENT_SEPARATOR = " · ";
// The mark of cause unknown and cause not recorded: neither lies inside or outside the project.
const NO_MARK = "-";

/** One cause row before layout, plain text only. */
interface CauseCells {
  readonly name: string;
  readonly count: string;
  readonly date: string;
  readonly mark: string;
  readonly agents: readonly AgentCount[];
}

/**
 * Why the lanes failed, in the run statistics: the failure causes, then the agent comparison. Without a failed lane
 * both collapse into one muted line saying so.
 */
export function renderLaneFailures(
  failures: FailureCauses,
  shares: readonly AgentShare[],
  messages: Messages,
  { palette, width }: ReportStyle,
): readonly string[] {
  if (failures.failedLanes === 0) {
    return [palette.muted(messages.metricsNoLaneFailed)];
  }
  return [...renderFailureCauses(failures, messages, width), ...renderAgentComparison(shares, messages, width)];
}

/**
 * The failure causes of the run statistics under their sub-header: how many lanes failed, then one row per cause
 * with its name, failed lanes, latest failure date and inside/outside mark, each followed by an indented line of
 * its failed lanes per stage agent when any of its lines names one. Causes come the most failed lanes first, then
 * the newest latest failure, then by the displayed name. Only the cause table's own texts are printed, never an id
 * from the log. Rows fit width: the cause name is shortened first, never the count, date or mark.
 */
function renderFailureCauses(failures: FailureCauses, messages: Messages, width: number): readonly string[] {
  const rows = failures.causes
    .map((cause) => ({ cause, cells: causeCells(cause, messages) }))
    .sort((a, b) => byCountThenLatest(a.cause, b.cause) || a.cells.name.localeCompare(b.cells.name))
    .map(({ cells }) => cells);
  const widest = (cell: (row: CauseCells) => string): number =>
    Math.max(0, ...rows.map((row) => Array.from(cell(row)).length));
  const countWidth = widest((row) => row.count);
  const dateWidth = widest((row) => row.date);
  const markWidth = widest((row) => row.mark);
  // Indent, then name, count, date and mark: four columns with a gap between each two.
  const fixedWidth = ROW_INDENT.length + countWidth + dateWidth + markWidth + 3 * COLUMN_GAP.length;
  const nameWidth = Math.max(1, Math.min(widest((row) => row.name), width - fixedWidth));
  return [
    messages.metricsFailureCausesTitle,
    fill(messages.metricsFailedLanes, { count: String(failures.failedLanes) }),
    ...rows.flatMap((row) => [
      ROW_INDENT +
        [
          padEnd(shorten(row.name, nameWidth), nameWidth),
          row.count.padStart(countWidth),
          padEnd(row.date, dateWidth),
          row.mark,
        ].join(COLUMN_GAP),
      ...agentCountLines(row.agents, width),
    ]),
  ];
}

function causeCells(cause: CauseCount, messages: Messages): CauseCells {
  return {
    name: causeName(cause.cause, messages),
    count: String(cause.count),
    date: localDate(cause.latest),
    mark: causeMark(cause.cause, messages),
    agents: cause.agents,
  };
}

/**
 * The agent comparison under its sub-header: one row per agent that ran a counted stage, with its failed and ran
 * stages and its whole failure percent, in the order given. Nothing without such an agent. Rows fit width: the agent
 * name is shortened first, never the counts or the percent.
 */
function renderAgentComparison(shares: readonly AgentShare[], messages: Messages, width: number): readonly string[] {
  if (shares.length === 0) {
    return [];
  }
  const rows = shares.map(({ agent, failed, ran }) => ({
    name: agentText(agent),
    stages: `${String(failed)}/${String(ran)}`,
    percent: `${String(Math.round((failed * 100) / ran))}%`,
  }));
  const widest = (cell: (row: (typeof rows)[number]) => string): number =>
    Math.max(0, ...rows.map((row) => Array.from(cell(row)).length));
  const stagesWidth = widest((row) => row.stages);
  const percentWidth = widest((row) => row.percent);
  // Indent, then name, stages and percent: three columns with a gap between each two.
  const fixedWidth = ROW_INDENT.length + stagesWidth + percentWidth + 2 * COLUMN_GAP.length;
  const nameWidth = Math.max(1, Math.min(widest((row) => row.name), width - fixedWidth));
  return [
    messages.metricsAgentComparisonTitle,
    ...rows.map(
      (row) =>
        ROW_INDENT +
        [
          padEnd(shorten(row.name, nameWidth), nameWidth),
          row.stages.padStart(stagesWidth),
          row.percent.padStart(percentWidth),
        ].join(COLUMN_GAP),
    ),
  ];
}

/**
 * A cause's failed lanes per stage agent on indented lines of at most width: "name count" entries joined by " · ",
 * a new line before an entry that would not fit. An entry too wide for a line of its own has its name shortened,
 * never its count, so every count stays visible. No line without an agent.
 */
function agentCountLines(agents: readonly AgentCount[], width: number): readonly string[] {
  const room = width - AGENT_INDENT.length;
  const lines: string[] = [];
  for (const entry of agents.map((agent) => agentCountText(agent, room))) {
    const current = lines.at(-1);
    const joined = current === undefined ? undefined : current + AGENT_SEPARATOR + entry;
    if (joined !== undefined && Array.from(joined).length <= room) {
      lines[lines.length - 1] = joined;
    } else {
      lines.push(entry);
    }
  }
  return lines.map((line) => AGENT_INDENT + line);
}

/** One agent's entry, "name count", at most room wide by shortening only the name when room allows. */
function agentCountText({ agent, count }: AgentCount, room: number): string {
  const countText = String(count);
  const nameRoom = Math.max(1, room - " ".length - countText.length);
  return `${shorten(agentText(agent), nameRoom)} ${countText}`;
}

/** An agent name comes from the log: kept on one line and free of terminal escape sequences. */
function agentText(agent: string): string {
  return sanitize(agent).replace(/\s+/g, " ").trim();
}

/** The name of a cause in the report, from the cause table; never the id from the log. */
export function causeName(cause: CauseBucket, messages: Messages): string {
  switch (cause) {
    case "unknown":
      return messages[CAUSE_UNKNOWN_KEY];
    case "not-recorded":
      return messages[CAUSE_NOT_RECORDED_KEY];
    default:
      return messages[FAILURE_CAUSES[cause].messageKey];
  }
}

function causeMark(cause: CauseBucket, messages: Messages): string {
  if (cause === "unknown" || cause === "not-recorded") {
    return NO_MARK;
  }
  return FAILURE_CAUSES[cause].side === "inside" ? messages.metricsCauseInside : messages.metricsCauseOutside;
}

function padEnd(text: string, width: number): string {
  return text + " ".repeat(Math.max(0, width - Array.from(text).length));
}
