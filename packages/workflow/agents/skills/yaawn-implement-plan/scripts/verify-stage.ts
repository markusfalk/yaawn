import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readlinkSync, rmSync } from "node:fs";
import { errorMessage } from "../../../lib/yaawn-errors.js";
import type { Issue } from "../../../lib/yaawn-issues.js";
import { isPrototype } from "../../../lib/yaawn-worktree-names.js";
import {
  type FailureCause,
  type Suite,
  type VerifyOvernightRecord,
  allPassed,
  clearEarlierRun,
  loadSuites,
  logPath,
  overnightCommandTimeoutMs,
  overnightRecordMatches,
  readStepStates,
  readVerifyOvernight,
  recordStep,
  runCommand,
  stepResultLine,
  suiteResults,
  suitesPath,
  summaryPath,
  verifyOvernightPath,
  workingTreeFingerprint,
  writeSummary,
  writeVerifyOvernight,
} from "../../../lib/yaawn-verification.js";
import { appendVerificationFixFiles } from "./progress-log.js";
import {
  readSessionFile,
  verifyFixSessionLabel,
  verifyFixVerdictPath,
} from "./session-files.js";
import { type SessionHandle, verifyFixSession } from "./session-specs.js";
import { recordExitCode, runSession } from "./sessions.js";

// Runs the configured verification commands in the lane's worktree (the
// working directory) after the review. Commands come only from the commands
// file loaded at stage start — never reloaded after a fix. An own failure
// gets up to verifyFixBudget fix sessions, each followed by a rerun of every
// command from command 1. Any error fails the verification; the record is
// written only once the outcome is known.

export const verifyFixBudget = 3;

const maxVerdictBytes = 4096;
const unreadableFile = "unreadable";
const snapshotArgs = [
  "ls-files",
  "-z",
  "--cached",
  "--others",
  "--exclude-standard",
  "--",
  ".",
  ":(exclude).yaawn/plans",
  ":(exclude).yaawn/metrics",
];

interface CommandFailure {
  step: number;
  command: string;
  log: string;
  cause?: FailureCause;
}

type RecordedFailure = NonNullable<VerifyOvernightRecord["failure"]>;

interface StageOutcome {
  passed: boolean;
  failure?: RecordedFailure;
}

type Verdict = "own" | "foreign";

// Fails closed: an unreadable commands file counts as configured, so the
// stage runs and fails instead of being skipped.
export function verificationConfigured(): boolean {
  try {
    return loadSuites().length > 0;
  } catch {
    return true;
  }
}

// Whether a target the overnight run already implemented and reviewed still
// needs the verify stage on relaunch: only a passed record made on this code
// with these commands lets it skip. Prototypes and projects without commands
// never need it. Any error counts as pending (fail closed).
export function verificationPending(target: Issue): boolean {
  if (isPrototype(target.labels) || !verificationConfigured()) return false;
  try {
    const record = readVerifyOvernight(target.number);
    return (
      record?.outcome !== "passed" ||
      !overnightRecordMatches(record, loadSuites())
    );
  } catch {
    return true;
  }
}

// Stops at the first failing command; later commands stay unrecorded. A
// timed-out or interrupted command counts as failed, never as passed.
async function runSuites(
  issue: number,
  suites: Suite[],
  tail: string[],
): Promise<CommandFailure | null> {
  for (const [index, suite] of suites.entries()) {
    const step = index + 1;
    const log = logPath(issue, suite.name);
    const { outcome, cause } = await runCommand(suite.command, log, {
      timeoutMs: overnightCommandTimeoutMs,
    });
    const state = outcome === "passed" ? "passed" : "failed";
    recordStep(issue, step, state);
    if (state === "failed") {
      tail.push(stepResultLine(step, state, suite.command, log));
      return { step, command: suite.command, log, cause };
    }
  }
  return null;
}

async function runAttempt(
  target: Issue,
  suites: Suite[],
  tail: string[],
): Promise<{ passed: boolean; failure: CommandFailure | null }> {
  clearEarlierRun(target.number);
  const failure = await runSuites(target.number, suites, tail);
  const results = suiteResults(suites, readStepStates(target.number));
  writeSummary(target.number, [target], results);
  return { passed: failure === null && allPassed(results), failure };
}

function fileFingerprint(file: string): string {
  try {
    const stats = lstatSync(file);
    if (stats.isSymbolicLink()) return `symlink:${readlinkSync(file)}`;
    if (!stats.isFile()) return unreadableFile;
    return createHash("sha256").update(readFileSync(file)).digest("hex");
  } catch {
    return unreadableFile;
  }
}

// Tracked and untracked files (minus ignored ones and the run's own files),
// plus the commands file even when it is ignored, mapped to a content hash.
// A symlink is never followed. Arguments are an array: no shell.
function snapshotFiles(): Map<string, string> {
  const listed = execFileSync("git", snapshotArgs, {
    encoding: "utf-8",
    maxBuffer: 256 * 1024 * 1024,
  });
  const files = new Set(listed.split("\0").filter((file) => file !== ""));
  files.add(suitesPath);
  return new Map([...files].map((file) => [file, fileFingerprint(file)]));
}

function changedFiles(
  before: Map<string, string>,
  after: Map<string, string>,
): string[] {
  const paths = new Set([...before.keys(), ...after.keys()]);
  return [...paths]
    .filter((file) => before.get(file) !== after.get(file))
    .sort();
}

// A missing, unreadable, or invalid verdict yields null: fail closed.
function readVerdict(path: string): Verdict | null {
  try {
    const firstLine = readSessionFile(path, maxVerdictBytes)
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line !== "")
      ?.toLowerCase();
    return firstLine === "own" || firstLine === "foreign" ? firstLine : null;
  } catch {
    return null;
  }
}

// Runs fix session <fix> on the failure. Returns its verdict, or null when
// the run must fail closed (commands file changed, or no valid verdict).
async function runFixSession(
  target: Issue,
  failure: CommandFailure,
  fix: number,
  tail: string[],
  handle: SessionHandle,
): Promise<Verdict | null> {
  const label = verifyFixSessionLabel(fix);
  const verdictPath = verifyFixVerdictPath(target.number, fix);
  rmSync(verdictPath, { force: true });
  const before = snapshotFiles();
  const spec = verifyFixSession(target, handle.agent, {
    index: fix,
    ...failure,
  });
  const code = await runSession(spec, tail, handle);
  recordExitCode(code, `${label} session`, tail);
  const changed = changedFiles(before, snapshotFiles());
  appendVerificationFixFiles(target.number, fix, changed);
  if (changed.includes(suitesPath)) {
    tail.push(
      `verification failed: ${label} changed the commands file ${suitesPath}`,
    );
    return null;
  }
  const verdict = readVerdict(verdictPath);
  if (verdict === null)
    tail.push(
      `verification failed: ${label} wrote no valid verdict — ${verdictPath}`,
    );
  return verdict;
}

// Why fixing stops before a session starts: a tool error is foreign, an
// exhausted budget leaves an unfixed own failure. Null: fixing continues.
function stopBeforeFix(
  failure: CommandFailure,
  fix: number,
  tail: string[],
): RecordedFailure["cause"] | null {
  if (failure.cause === "tool-error") {
    tail.push(
      `verification failed: ${failure.command} could not run (tool error) — the cause lies outside the issue — ${failure.log}`,
    );
    return "foreign";
  }
  if (fix <= verifyFixBudget) return null;
  tail.push(
    `verification failed: ${failure.command} still fails after ${verifyFixBudget} fix sessions — ${failure.log}`,
  );
  return "own";
}

function failedWith(
  { step, command, log }: CommandFailure,
  cause: RecordedFailure["cause"],
): StageOutcome {
  return { passed: false, failure: { step, command, log, cause } };
}

async function verifyWithFixes(
  target: Issue,
  suites: Suite[],
  tail: string[],
  handle: SessionHandle,
): Promise<StageOutcome> {
  for (let fix = 1; ; fix += 1) {
    const { passed, failure } = await runAttempt(target, suites, tail);
    if (failure === null) return { passed };
    const stopCause = stopBeforeFix(failure, fix, tail);
    if (stopCause !== null) return failedWith(failure, stopCause);
    const verdict = await runFixSession(target, failure, fix, tail, handle);
    if (verdict === "foreign")
      tail.push(
        `verification failed: ${verifyFixSessionLabel(fix)} judged the cause of ${failure.command} foreign — ${failure.log}`,
      );
    if (verdict !== "own") return failedWith(failure, verdict ?? "own");
  }
}

function recordOutcome(
  issue: number,
  suites: Suite[],
  { passed, failure }: StageOutcome,
  tail: string[],
): boolean {
  try {
    writeVerifyOvernight(issue, {
      outcome: passed ? "passed" : "failed",
      fingerprint: workingTreeFingerprint(),
      commands: suites.map(({ command }) => command),
      finishedAt: new Date().toISOString(),
      ...(failure && { failure }),
    });
  } catch (error) {
    tail.push(`verification failed: no record written: ${errorMessage(error)}`);
    return false;
  }
  tail.push(
    `verification ${passed ? "passed" : "failed"} — ${summaryPath(issue)}`,
  );
  return passed;
}

export async function verifyTarget(
  target: Issue,
  tail: string[],
  handle: SessionHandle,
): Promise<boolean> {
  let suites: Suite[] = [];
  let outcome: StageOutcome = { passed: false };
  try {
    rmSync(verifyOvernightPath(target.number), { force: true });
    suites = loadSuites();
    outcome = await verifyWithFixes(target, suites, tail, handle);
  } catch (error) {
    tail.push(`verification failed: ${errorMessage(error)}`);
  }
  return recordOutcome(target.number, suites, outcome, tail);
}
