import { lstatSync } from "node:fs";
import { reviewPerspectives } from "../../../lib/yaawn-review-perspectives.js";
import { readReviewReport, reviewFindingNumbers } from "./review-report.js";
import type { ReviewEnding } from "./review-turns.js";
import {
  readSessionFile,
  reviewReportPath,
  reviewStatePath,
  writeReportFile,
} from "./session-files.js";

// The review's position, stored after every step of a turn so a relaunch
// continues where the review stopped (Design Decision 48). The file lies in
// the plans directory, which --yolo sessions can write, so it is read as
// untrusted data: strict shape, known ids only, whole numbers, bounded size,
// and a reason that never repeats the file's text.

// Where a turn stands: its review started, its review done (the fix may
// still be open), an on-demand perspective with nothing to judge, or a turn
// sat out because the change was as the perspective last reviewed it.
export type TurnState = "started" | "reviewed" | "nothing to judge" | "sat out";

export interface StoredTurn {
  // An id from the shipped perspective list.
  perspective: string;
  cycle: number;
  state: TurnState;
  // The parts the review ran in; 0 when none ran.
  parts: number;
  // The findings the turn raised, by severity.
  blocking: number;
  nonBlocking: number;
  // The turn's findings its fix applied and rejected.
  applied: number;
  rejected: number;
  numbers: number[];
  blockingNumbers: number[];
  // The fingerprint of the files as the turn found them.
  snapshot: string;
  finished: boolean;
}

export interface ReviewEnd {
  ending: ReviewEnding;
  cyclesRun: number;
  findingsRaised: boolean;
}

export interface ReviewState {
  version: 1;
  // The cycles configured when the review last ran.
  cycles: number;
  // The cycle the review is in, or ended in.
  cycle: number;
  turns: StoredTurn[];
  end: ReviewEnd | null;
}

export type StoredReview =
  | { kind: "missing" }
  | { kind: "invalid"; reason: string }
  | { kind: "valid"; state: ReviewState };

const maxReviewStateBytes = 64 * 1024;
// Six perspectives over many cycles, and many findings per turn, fit well
// inside the size cap; anything longer is no position this run wrote.
const maxTurns = 600;
const maxNumbersPerTurn = 1000;

const stateKeys = ["version", "cycles", "cycle", "turns", "end"];
const turnKeys = [
  "perspective",
  "cycle",
  "state",
  "parts",
  "blocking",
  "nonBlocking",
  "applied",
  "rejected",
  "numbers",
  "blockingNumbers",
  "snapshot",
  "finished",
];
const countKeys = ["parts", "blocking", "nonBlocking", "applied", "rejected"] as const;
const endKeys = ["ending", "cyclesRun", "findingsRaised"];
const turnStates: readonly string[] = ["started", "reviewed", "nothing to judge", "sat out"];
const plainEndings: readonly string[] = ["clean", "configured", "nothing to review", "switched off"];
const fingerprintPattern = /^[0-9a-f]{64}$/;

export function writeReviewState(issue: number, state: ReviewState): void {
  writeReportFile(reviewStatePath(issue), `${JSON.stringify(state, null, 2)}\n`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: unknown, keys: string[]): value is Record<string, unknown> {
  if (!isRecord(value)) return false;
  const actual = Object.keys(value);
  return actual.length === keys.length && actual.every((key) => keys.includes(key));
}

const isWholeAtLeast = (value: unknown, least: number): value is number =>
  Number.isSafeInteger(value) && (value as number) >= least;

const isNumberList = (value: unknown): value is number[] =>
  Array.isArray(value) &&
  value.length <= maxNumbersPerTurn &&
  value.every((number) => isWholeAtLeast(number, 1)) &&
  new Set(value).size === value.length;

// Why <turn> is not a turn this run could have stored, or null. Only fixed
// texts and the turn's position, never a value from the file.
function turnShapeProblem(turn: unknown, cycle: number, ids: string[]): string | null {
  if (!hasExactKeys(turn, turnKeys)) return "does not have exactly the keys of a turn";
  if (typeof turn.perspective !== "string" || !ids.includes(turn.perspective))
    return "names an unknown perspective";
  if (!isWholeAtLeast(turn.cycle, 1) || turn.cycle > cycle)
    return "has a cycle that is not a whole number from 1 to the stored cycle";
  if (typeof turn.state !== "string" || !turnStates.includes(turn.state))
    return "has an unknown state";
  if (!countKeys.every((key) => isWholeAtLeast(turn[key], 0)))
    return "has a count that is not a whole number of at least 0";
  if (!isNumberList(turn.numbers) || !isNumberList(turn.blockingNumbers))
    return "has finding numbers that are not distinct whole numbers of at least 1";
  if (typeof turn.snapshot !== "string" || !fingerprintPattern.test(turn.snapshot))
    return "has a snapshot that is not 64 lower-case hex digits";
  if (typeof turn.finished !== "boolean") return "has a finished flag that is not true or false";
  return null;
}

const noCounts = (turn: StoredTurn): boolean =>
  countKeys.every((key) => key === "parts" || turn[key] === 0);

// The counts a turn in its state can hold: a started or sat-out turn holds
// none, a turn with nothing to judge raised nothing, and a reviewed turn's
// raised counts, and once fixed its applied and rejected, add up to its
// numbers.
function turnStateProblem(turn: StoredTurn): string | null {
  const raised = turn.numbers.length;
  if (!turn.blockingNumbers.every((number) => turn.numbers.includes(number)))
    return "names a blocking finding it did not raise";
  if (turn.state === "started" || turn.state === "sat out") {
    const finished = turn.state === "sat out";
    return turn.finished === finished && raised === 0 && turn.parts === 0 && noCounts(turn)
      ? null
      : `does not match its ${turn.state} state`;
  }
  if (turn.state === "nothing to judge")
    return turn.finished && raised === 0 && noCounts(turn)
      ? null
      : "does not match its nothing-to-judge state";
  const fixed = turn.finished ? raised : 0;
  return turn.blocking + turn.nonBlocking === raised &&
    turn.applied + turn.rejected === fixed &&
    (turn.finished || raised > 0)
    ? null
    : "does not match its reviewed state";
}

function turnProblem(turn: unknown, cycle: number, ids: string[]): string | null {
  return turnShapeProblem(turn, cycle, ids) ?? turnStateProblem(turn as StoredTurn);
}

function turnsProblem(turns: unknown, cycle: number): string | null {
  if (!Array.isArray(turns) || turns.length > maxTurns)
    return `has turns that are not a list of at most ${maxTurns}`;
  const ids = reviewPerspectives().map(({ id }) => id);
  const problems = turns.map((turn) => turnProblem(turn, cycle, ids));
  const index = problems.findIndex((problem) => problem !== null);
  if (index >= 0) return `${problems[index]} in turn ${index + 1}`;
  const keys = (turns as StoredTurn[]).map(({ perspective, cycle }) => `${perspective} ${cycle}`);
  return new Set(keys).size === keys.length
    ? null
    : "has two turns of one perspective in one cycle";
}

function endingProblem(ending: unknown): string | null {
  if (!isRecord(ending) || typeof ending.kind !== "string") return "has an unknown ending";
  if (plainEndings.includes(ending.kind))
    return hasExactKeys(ending, ["kind"]) ? null : "has an unknown ending";
  return ending.kind === "unchanged" &&
    hasExactKeys(ending, ["kind", "rejected"]) &&
    isWholeAtLeast(ending.rejected, 0)
    ? null
    : "has an unknown ending";
}

function endProblem(end: unknown, cycle: number): string | null {
  if (end === null) return null;
  if (!hasExactKeys(end, endKeys)) return "has an end that does not have exactly its keys";
  if (!isWholeAtLeast(end.cyclesRun, 0) || end.cyclesRun > cycle)
    return "has an end whose cycles run are not a whole number up to the stored cycle";
  if (typeof end.findingsRaised !== "boolean")
    return "has an end whose findings flag is not true or false";
  return endingProblem(end.ending);
}

// Why <value> is no position this run could have stored, or null.
function stateProblem(value: unknown): string | null {
  if (!hasExactKeys(value, stateKeys)) return "does not have exactly the keys of a review state";
  if (value.version !== 1) return "has a version other than 1";
  if (!isWholeAtLeast(value.cycles, 1) || !isWholeAtLeast(value.cycle, 1))
    return "has cycles that are not whole numbers of at least 1";
  return turnsProblem(value.turns, value.cycle) ?? endProblem(value.end, value.cycle);
}

// Every finding a turn names must be one the one report lists; a turn with
// findings next to a missing or unreadable report contradicts it.
function reportProblem(issue: number, state: ReviewState): string | null {
  const named = state.turns.flatMap(({ numbers }) => numbers);
  if (named.length === 0) return null;
  let listed: number[];
  try {
    listed = reviewFindingNumbers(readReviewReport(issue));
  } catch {
    return "names findings, but the review report is missing or unreadable";
  }
  return named.every((number) => listed.includes(number))
    ? null
    : "names a finding the review report does not list";
}

const invalid = (reason: string): StoredReview => ({ kind: "invalid", reason });

// Anything but a valid position that matches the report is missing or
// invalid, with a run-written reason. Throws only when the shipped
// perspective list is unreadable, which stops every lane anyway.
export function readReviewState(issue: number): StoredReview {
  let text: string;
  try {
    text = readSessionFile(reviewStatePath(issue), maxReviewStateBytes);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT"
      ? { kind: "missing" }
      : invalid(`is not a regular file of at most ${maxReviewStateBytes} bytes`);
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return invalid("is not valid JSON");
  }
  const problem = stateProblem(value) ?? reportProblem(issue, value as ReviewState);
  return problem === null ? { kind: "valid", state: value as ReviewState } : invalid(problem);
}

function reviewReportExists(issue: number): boolean {
  try {
    lstatSync(reviewReportPath(issue));
    return true;
  } catch {
    return false;
  }
}

// The one warning of a review that starts again from cycle 1: a position
// the run cannot trust, or an earlier run's report without one. Null for a
// first review.
export function restartWarning(issue: number, stored: StoredReview): string | null {
  if (stored.kind === "invalid")
    return `#${issue}: the stored review position ${stored.reason} — reviewing again from cycle 1`;
  if (stored.kind === "missing" && reviewReportExists(issue))
    return `#${issue}: an earlier review report has no stored review position — reviewing again from cycle 1`;
  return null;
}
