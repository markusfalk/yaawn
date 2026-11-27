import { fill, type Messages } from "../config/index.js";
import type { PerspectiveRow, PerspectiveStats } from "./perspectives.js";
import { compactCount, formatDuration, type ReportStyle, shorten } from "./render.js";

const ROW_INDENT = "  ";
const DETAIL_INDENT = "    ";
const PART_SEPARATOR = " · ";

/**
 * The review perspectives view: its title, then per perspective in list order its name, the cost of its review and
 * fix sessions, and the findings it raised, applied and rejected, with how many of its turns found nothing to judge
 * for an on-demand perspective; then the findings raised per cycle. Without a run that recorded a review it is one
 * muted line saying so. Every line is shortened to the width; the names come from the validated perspective list.
 */
export function renderPerspectiveStats(
  stats: PerspectiveStats,
  messages: Messages,
  { palette, width }: ReportStyle,
): readonly string[] {
  if (stats.runs === 0) {
    return [palette.muted(messages.metricsPerspectiveNone)];
  }
  const lines = [
    ...stats.perspectives.flatMap((row) => perspectiveLines(row, messages)),
    `${ROW_INDENT}${messages.metricsPerspectiveCyclesTitle}`,
    ...stats.cycles.map(
      (cycle) =>
        DETAIL_INDENT +
        fill(messages.metricsPerspectiveCycle, {
          cycle: String(cycle.cycle),
          blocking: String(cycle.blocking),
          nonBlocking: String(cycle.nonBlocking),
        }),
    ),
  ];
  return [
    palette.title(shorten(fill(messages.metricsPerspectiveTitle, { runs: String(stats.runs) }), width)),
    ...lines.map((line) => shorten(line, width)),
  ];
}

function perspectiveLines(row: PerspectiveRow, messages: Messages): readonly string[] {
  const cost = fill(messages.metricsPerspectiveCost, {
    reviewTokens: compactCount(row.review.tokens),
    reviewDuration: formatDuration(row.review.durationMs),
    fixTokens: compactCount(row.fix.tokens),
    fixDuration: formatDuration(row.fix.durationMs),
  });
  const findings = fill(messages.metricsPerspectiveFindings, {
    blocking: String(row.blocking),
    nonBlocking: String(row.nonBlocking),
    applied: String(row.applied),
    rejected: String(row.rejected),
  });
  const nothingToJudge = row.onDemand
    ? [fill(messages.metricsPerspectiveNothingToJudge, { count: String(row.nothingToJudge), turns: String(row.turns) })]
    : [];
  return [
    `${ROW_INDENT}${row.name}`,
    `${DETAIL_INDENT}${cost}`,
    DETAIL_INDENT + [findings, ...nothingToJudge].join(PART_SEPARATOR),
  ];
}
