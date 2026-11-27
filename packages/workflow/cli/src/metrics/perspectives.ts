import type { ReviewPerspective } from "../config/index.js";
import type { LoggedReviewTurn, LoggedRun, LoggedSession } from "./log-reader.js";
import { retriedLabelOf, type SessionName, sessionNameOf } from "./names.js";
import { sessionSplit, totalDurationOf } from "./report.js";

/** The summed tokens of some sessions and their summed duration, undefined when none of them logged one. */
export interface SessionCost {
  readonly tokens: number;
  readonly durationMs: number | undefined;
}

/**
 * One review perspective summed over every run that recorded its review: the cost of its review sessions and of
 * its fix sessions (repair reviews included), the findings its turns raised and settled, and how many of its turns
 * found nothing to judge out of all its turns.
 */
export interface PerspectiveRow {
  readonly id: string;
  readonly name: string;
  readonly onDemand: boolean;
  readonly review: SessionCost;
  readonly fix: SessionCost;
  readonly blocking: number;
  readonly nonBlocking: number;
  readonly applied: number;
  readonly rejected: number;
  readonly nothingToJudge: number;
  readonly turns: number;
}

/** The findings every perspective raised in one review cycle. */
export interface CycleRow {
  readonly cycle: number;
  readonly blocking: number;
  readonly nonBlocking: number;
}

/**
 * The review perspectives view: how many runs recorded a review, one row per perspective in list order, and one
 * row per cycle a counted turn ran in, in cycle order.
 */
export interface PerspectiveStats {
  readonly runs: number;
  readonly perspectives: readonly PerspectiveRow[];
  readonly cycles: readonly CycleRow[];
}

/** A session of a run that recorded its review, with what its label names. */
interface NamedSession {
  readonly session: LoggedSession;
  readonly name: SessionName;
}

/**
 * Sums the review perspectives over the runs that recorded a review. A run without one counts for nothing, so its
 * sessions are not attributed to a perspective even when their labels name one; turns and sessions of an id the
 * list does not hold count for no perspective and no cycle.
 */
export function perspectiveStatsOf(
  runs: readonly LoggedRun[],
  perspectives: readonly ReviewPerspective[],
): PerspectiveStats {
  const reviewed = runs.filter((run) => run.review !== undefined);
  const known = new Set(perspectives.map(({ id }) => id));
  const turns = reviewed
    .flatMap((run) => run.review?.turns ?? [])
    .filter((turn) => known.has(turn.perspective));
  const sessions = reviewed.flatMap((run) =>
    run.sessions.map((session) => ({ session, name: sessionNameOf(retriedLabelOf(session.label)) })),
  );
  return {
    runs: reviewed.length,
    perspectives: perspectives.map((perspective) => perspectiveRow(perspective, turns, sessions)),
    cycles: cycleRows(turns),
  };
}

function perspectiveRow(
  { id, name, onDemand }: ReviewPerspective,
  turns: readonly LoggedReviewTurn[],
  sessions: readonly NamedSession[],
): PerspectiveRow {
  const own = turns.filter((turn) => turn.perspective === id);
  const ofKind = (kind: SessionName["kind"]): readonly LoggedSession[] =>
    sessions
      .filter(({ name: sessionName }) => sessionName.kind === kind && perspectiveIdOf(sessionName) === id)
      .map(({ session }) => session);
  return {
    id,
    name,
    onDemand,
    review: costOf(ofKind("perspectiveReview")),
    fix: costOf(ofKind("perspectiveFix")),
    blocking: sumOf(own, "blocking"),
    nonBlocking: sumOf(own, "nonBlocking"),
    applied: sumOf(own, "applied"),
    rejected: sumOf(own, "rejected"),
    nothingToJudge: own.filter((turn) => turn.state === "nothing to judge").length,
    turns: own.length,
  };
}

function perspectiveIdOf(name: SessionName): string | undefined {
  return name.kind === "perspectiveReview" || name.kind === "perspectiveFix" ? name.perspective : undefined;
}

function cycleRows(turns: readonly LoggedReviewTurn[]): readonly CycleRow[] {
  return [...new Set(turns.map((turn) => turn.cycle))]
    .sort((a, b) => a - b)
    .map((cycle) => {
      const inCycle = turns.filter((turn) => turn.cycle === cycle);
      return { cycle, blocking: sumOf(inCycle, "blocking"), nonBlocking: sumOf(inCycle, "nonBlocking") };
    });
}

function costOf(sessions: readonly LoggedSession[]): SessionCost {
  const split = sessions.map(sessionSplit);
  return {
    tokens: split.reduce((sum, { fresh, cached, output }) => sum + fresh + cached + output, 0),
    durationMs: totalDurationOf(sessions),
  };
}

type FindingCount = "blocking" | "nonBlocking" | "applied" | "rejected";

function sumOf(turns: readonly LoggedReviewTurn[], count: FindingCount): number {
  return turns.reduce((sum, turn) => sum + turn[count], 0);
}
