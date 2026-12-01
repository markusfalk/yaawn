import type { ReviewPerspective } from '../config/index.js';
import type { LoggedReviewTurn, LoggedRun, LoggedSession } from './log-reader.js';
import { retriedLabelOf, sessionNameOf } from './names.js';
import { addSplits, sessionSplit, type TokenSplit, totalDurationOf } from './report.js';

/**
 * The cost of some sessions. tokens sums the sessions that logged usage and is undefined ("no data") when none of
 * them did; partial marks that only some of them did, so tokens miss the others — a session without usage is
 * unknown, never zero. durationMs is their summed duration, undefined when none of them logged one.
 */
export interface SessionCost {
  readonly tokens: number | undefined;
  readonly partial: boolean;
  readonly durationMs: number | undefined;
}

/**
 * One review perspective: the cost of its review sessions and of its fix sessions (repair reviews included) over
 * every run, and over the runs that recorded their review the findings its turns raised and settled, and how many
 * of the turns it ran found nothing to judge.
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
  /** The turns that ran the perspective (reviewed or nothing to judge); a sat-out turn never ran it. */
  readonly turnsRun: number;
}

/** The findings every perspective raised in one review cycle. */
export interface CycleRow {
  readonly cycle: number;
  readonly blocking: number;
  readonly nonBlocking: number;
}

/**
 * The review perspectives view: how many runs recorded a review, how many sessions of a listed perspective the
 * runs hold, one row per perspective in list order, and one row per cycle a counted turn ran in, in cycle order.
 */
export interface PerspectiveStats {
  readonly runs: number;
  readonly sessions: number;
  readonly perspectives: readonly PerspectiveRow[];
  readonly cycles: readonly CycleRow[];
}

/** A session whose label names a perspective's review or fix, retries included. */
interface PerspectiveSession {
  readonly session: LoggedSession;
  readonly kind: 'perspectiveReview' | 'perspectiveFix';
  readonly perspective: string;
}

/**
 * Sums the review perspectives. The sessions count on every run by their label alone, so a run whose line lost its
 * review object still spends its tokens on its perspectives; lines from before perspectives existed carry no
 * perspective labels. The findings and the run count come only from the runs that recorded a review. Turns and
 * sessions of an id the list does not hold count for no perspective and no cycle.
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
  const sessions = runs
    .flatMap((run) => run.sessions.flatMap(perspectiveSessionOf))
    .filter((session) => known.has(session.perspective));
  return {
    runs: reviewed.length,
    sessions: sessions.length,
    perspectives: perspectives.map((perspective) => perspectiveRow(perspective, turns, sessions)),
    cycles: cycleRows(turns),
  };
}

function perspectiveRow(
  { id, name, onDemand }: ReviewPerspective,
  turns: readonly LoggedReviewTurn[],
  sessions: readonly PerspectiveSession[],
): PerspectiveRow {
  const own = turns.filter((turn) => turn.perspective === id);
  const ofKind = (kind: PerspectiveSession['kind']): readonly LoggedSession[] =>
    sessions
      .filter((named) => named.kind === kind && named.perspective === id)
      .map(({ session }) => session);
  return {
    id,
    name,
    onDemand,
    review: costOf(ofKind('perspectiveReview')),
    fix: costOf(ofKind('perspectiveFix')),
    blocking: sumOf(own, 'blocking'),
    nonBlocking: sumOf(own, 'nonBlocking'),
    applied: sumOf(own, 'applied'),
    rejected: sumOf(own, 'rejected'),
    nothingToJudge: own.filter((turn) => turn.state === 'nothing to judge').length,
    turnsRun: own.filter((turn) => turn.state !== 'sat out').length,
  };
}

/** The session with the perspective its label names; nothing for a session of no perspective. */
function perspectiveSessionOf(session: LoggedSession): readonly PerspectiveSession[] {
  const name = sessionNameOf(retriedLabelOf(session.label));
  return name.kind === 'perspectiveReview' || name.kind === 'perspectiveFix'
    ? [{ session, kind: name.kind, perspective: name.perspective }]
    : [];
}

function cycleRows(turns: readonly LoggedReviewTurn[]): readonly CycleRow[] {
  return [...new Set(turns.map((turn) => turn.cycle))]
    .sort((a, b) => a - b)
    .map((cycle) => {
      const inCycle = turns.filter((turn) => turn.cycle === cycle);
      return { cycle, blocking: sumOf(inCycle, 'blocking'), nonBlocking: sumOf(inCycle, 'nonBlocking') };
    });
}

/** Sums only the sessions with usage, like the issue details: a session without usage is unknown, not zero. */
function costOf(sessions: readonly LoggedSession[]): SessionCost {
  const withUsage = sessions.filter((session) => session.usage !== undefined);
  return {
    tokens: withUsage.length === 0 ? undefined : totalOf(withUsage.map(sessionSplit).reduce(addSplits)),
    partial: withUsage.length > 0 && withUsage.length < sessions.length,
    durationMs: totalDurationOf(sessions),
  };
}

function totalOf({ fresh, cached, output }: TokenSplit): number {
  return fresh + cached + output;
}

type FindingCount = 'blocking' | 'nonBlocking' | 'applied' | 'rejected';

function sumOf(turns: readonly LoggedReviewTurn[], count: FindingCount): number {
  return turns.reduce((sum, turn) => sum + turn[count], 0);
}
