import { rmSync } from 'node:fs';
import { errorMessage } from '../../../lib/yaawn-errors.js';
import type { Issue } from '../../../lib/yaawn-issues.js';
import { isPrototype } from '../../../lib/yaawn-worktree-names.js';
import {
  type FailureCause,
  type Suite,
  type VerifyOvernightRecord,
  allPassed,
  clearEarlierRun,
  loadSuites,
  logPath,
  oneLine,
  overnightRecordMatches,
  readStepStates,
  readVerifyOvernight,
  recordStep,
  runCommand,
  stepName,
  suiteResults,
  verifyOvernightPath,
  workingTreeFingerprint,
  writeSummary,
  writeVerifyOvernight,
} from '../../../lib/yaawn-verification.js';
import { filesToChange } from './groups.js';
import { BehindMainCheck } from './main-sync.js';
import { countLogProblems, readLogTail } from './problem-count.js';
import { appendVerificationFixFiles } from './progress-log.js';
import {
  InstalledPayloadWatch,
  recordInstalledChecks,
} from './installed-changes.js';
import { checkRepair, takeRepairSnapshot } from './repair-guard.js';
import { prepareRepairReview, reviewStageRepairs } from './repair-review.js';
import { recordOutOfIssue, recordYaawnDefects } from './run-result.js';
import {
  type GiveUpReason,
  type RepairBudget,
  type RepairLoopResult,
  type RepairOutcome,
  freshRepairBudget,
  maxRepairSessions,
  maxRepairsWithoutProgress,
  runRepairLoop,
} from './repair-loop.js';
import {
  type RepairVerdict,
  outsideCauseText,
  readRepairVerdict,
  repairVerdictPath,
  verifyFixSessionLabel,
} from './session-files.js';
import { classifyCommandFailure, outsideCauseLine } from './session-retry.js';
import { type SessionHandle, verifyFixSession } from './session-specs.js';
import { announceStep, recordExitCode, runSession } from './sessions.js';
import {
  type Blocker,
  type StuckPoint,
  recordBlocker,
  verdictBlocker,
} from './unblock.js';

// Runs the configured verification commands in the lane's worktree (the
// working directory) after the review. Commands come only from the commands
// file loaded at stage start — never reloaded after a fix. A failing command
// is repaired in the shared repair loop: each fix session is followed by a
// rerun of every command from command 1, and a fix session makes progress
// when the first failing command comes later in the list, or the same command
// reports fewer problems in its log. A fix session's verdict is data: only
// "blocked" and an outside cause stop the loop; a missing or invalid verdict
// still counts as a repair and progress decides. Each fix session runs
// under the repair guard: a session that weakened the project's checks (the
// commands file among them) is undone, counts as one without progress, and
// the next fix prompt names why. Before a fix session, a branch behind the
// remote default branch merges it and reruns the commands first (see
// main-sync.ts). Once the commands pass, the repair review checks the saved
// diffs of the stage's fix and conflict sessions — and those an earlier run
// left unreviewed — for weakened tests (see repair-review.ts). Any error fails the verification; the record is
// written only once the outcome is known.

interface CommandFailure {
  step: number;
  command: string;
  log: string;
  exitCode: number | null;
  cause?: FailureCause;
  // Null when the log could not be read.
  problems: number | null;
}

// The values one verify stage run passes unchanged to every attempt.
interface VerifyRun {
  target: Issue;
  suites: Suite[];
  tail: string[];
  handle: SessionHandle;
}

// Records what stopped the stage for the target's result.
type RecordBlocker = (blocker: Blocker | null) => void;

const commandPoint = ({ step, command }: CommandFailure): StuckPoint => ({
  kind: 'verification-command',
  step,
  command,
});

type RecordedFailure = NonNullable<VerifyOvernightRecord['failure']>;

interface StageOutcome {
  passed: boolean;
  failure?: RecordedFailure;
}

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
      record?.outcome !== 'passed' ||
      !overnightRecordMatches(record, loadSuites())
    );
  } catch {
    return true;
  }
}

// The verify step text of a command: a rerun after a fix session or a merge
// of main names its attempt, so the reader sees the run is retrying.
const commandStepText = (command: string, attempt: number): string =>
  attempt === 1 ? command : `${command} (attempt ${attempt})`;

// The verify step text of a fix session, announced under the failed command.
const fixSessionStepText = (fix: number): string =>
  `fixing the failed command, fix session ${fix}`;

// Stops at the first failing command; later commands stay unrecorded. An
// interrupted command counts as failed, never as passed. Each command is
// announced as a verify step as it starts.
async function runSuites(
  { target, suites, tail, handle }: VerifyRun,
  attempt: number,
): Promise<CommandFailure | null> {
  const issue = target.number;
  const options = { timeoutMs: handle.timeouts.verifyCommandMs };
  for (const [index, suite] of suites.entries()) {
    const step = index + 1;
    const log = logPath(issue, suite.name);
    announceStep(handle, 'verify', step, commandStepText(suite.command, attempt));
    const { outcome, exitCode, cause } = await runCommand(
      suite.command,
      log,
      options,
    );
    const state = outcome === 'passed' ? 'passed' : 'failed';
    recordStep(issue, step, state);
    if (state === 'failed') {
      tail.push(`${stepName(step)} ${state} — ${oneLine(suite.command)}`);
      return {
        step,
        command: suite.command,
        log,
        exitCode,
        cause,
        problems: countLogProblems(log),
      };
    }
  }
  return null;
}

// A command past its timeout is killed and fails like any other command, so
// the repair loop repairs it; its log keeps the output and the timeout line.
async function runAttempt(
  run: VerifyRun,
  attempt: number,
): Promise<{ passed: boolean; failure: CommandFailure | null }> {
  const { target, suites } = run;
  clearEarlierRun(target.number);
  const failure = await runSuites(run, attempt);
  const results = suiteResults(suites, readStepStates(target.number));
  writeSummary(target.number, [target], results);
  return { passed: failure === null && allPassed(results), failure };
}

// A cause outside the project the session met (an expired login, a full
// disk, a lasting outage) ends the loop as a foreign failure once the guard
// has handled the session's changes: no rerun, no merge of main, no further
// fix session. runSession already named the cause in the tail.
const stoppedByOutsideCause = (
  handle: SessionHandle,
): RepairOutcome<RecordedFailure['cause']> | null =>
  handle.outsideCause ? { end: 'stopped', reason: 'foreign' } : null;

// Runs fix session <fix> on the failure under the repair guard. An undone
// session's verdict is ignored: the tree is back where it was. The session
// is announced as a step of the failed command, so the reader sees the run
// is repairing it.
async function runFixSession(
  target: Issue,
  failure: CommandFailure,
  fix: number,
  undone: string[],
  tail: string[],
  handle: SessionHandle,
): Promise<RepairOutcome<RecordedFailure['cause']>> {
  const label = verifyFixSessionLabel(fix);
  const verdictPath = repairVerdictPath(target.number, 'verify', fix);
  rmSync(verdictPath, { force: true });
  announceStep(handle, 'verify', failure.step, fixSessionStepText(fix));
  const snapshot = takeRepairSnapshot();
  const watch = InstalledPayloadWatch.start('verify');
  const spec = verifyFixSession(target, { index: fix, ...failure, undone });
  const code = await runSession(spec, tail, handle);
  recordExitCode(code, `${label} session`, tail);
  const guard = checkRepair(snapshot, {
    issue: target.number,
    stage: 'verify',
    repair: fix,
    allowedFiles: filesToChange(target).files,
  });
  // After an undo too: the guard leaves ignored installed files as they are.
  recordInstalledChecks(handle, target, watch.finish());
  appendVerificationFixFiles(
    target.number,
    fix,
    guard.undone ? [] : guard.changed,
  );
  if (guard.undone) {
    tail.push(`${label} was undone: it ${guard.violations.join('; ')}`);
    return (
      stoppedByOutsideCause(handle) ?? {
        end: 'undone',
        violations: guard.violations,
      }
    );
  }
  const verdict = readRepairVerdict(verdictPath);
  recordOutOfIssue(handle, target, {
    changed: guard.changed,
    outOfIssue: verdict.outOfIssue,
  });
  recordYaawnDefects(handle, target, verdict.yaawnDefects);
  const outside = stoppedByOutsideCause(handle);
  if (outside !== null) return outside;
  const stop = stopOnVerdict(verdict, failure, fix, tail);
  recordBlocker(
    handle,
    target.number,
    verdictBlocker(verdict, commandPoint(failure)),
  );
  return stop === null ? { end: 'repaired' } : { end: 'stopped', reason: stop };
}

// Empty when the log cannot be read: the classifier then sees no output.
function logLines(log: string): string[] {
  try {
    return readLogTail(log).split('\n');
  } catch {
    return [];
  }
}

// A full disk or a missing tool the project declares nowhere is foreign: no
// fix session can repair it. A declared tool that is missing, or a command
// that cannot be executed, is the issue's own failure: a fix session
// repairs it. The command runs in the lane's worktree, the working
// directory, so that is the project whose manifests count.
function stopBeforeFix(
  failure: CommandFailure,
  tail: string[],
  record: RecordBlocker,
): RecordedFailure['cause'] | null {
  const cause = classifyCommandFailure(
    {
      exitCode: failure.exitCode,
      logLines: logLines(failure.log),
      projectRoot: process.cwd(),
    },
    {},
  );
  if (cause === null) return null;
  tail.push(
    `verification failed: ${outsideCauseLine(cause, oneLine(failure.command))}`,
  );
  record({ kind: 'outside', cause, subject: failure.command });
  return 'foreign';
}

// Null lets the loop rerun the commands: "repaired" and a missing or
// invalid verdict alike, since progress decides. "blocked" stops at once as
// the issue's own failure; an outside cause stops as a foreign one.
function stopOnVerdict(
  verdict: RepairVerdict,
  failure: CommandFailure,
  fix: number,
  tail: string[],
): RecordedFailure['cause'] | null {
  if (verdict.status === 'blocked') {
    tail.push(
      `verification failed: verification command ${failure.step} (${oneLine(failure.command)}) cannot pass — rework the plan: ${verdict.reason}`,
    );
    return 'own';
  }
  if (verdict.status === 'outside') {
    tail.push(
      `verification failed: ${verifyFixSessionLabel(fix)} found a cause outside the project: ${outsideCauseText(verdict)}`,
    );
    return 'foreign';
  }
  return null;
}

// An unreadable log on either side claims no progress (fail closed).
const fewerProblems = (
  before: number | null,
  after: number | null,
): boolean => before !== null && after !== null && after < before;

function verifyProgressed(
  before: CommandFailure,
  after: CommandFailure,
): boolean {
  return (
    after.step > before.step ||
    (after.step === before.step &&
      fewerProblems(before.problems, after.problems))
  );
}

function gaveUpLine(command: string, reason: GiveUpReason): string {
  return reason === 'no-progress'
    ? `verification failed: ${command} still fails after ${maxRepairsWithoutProgress} fix sessions in a row without progress`
    : `verification failed: ${command} still fails after ${maxRepairSessions} fix sessions`;
}

function failedWith(
  { step, command, log }: CommandFailure,
  cause: RecordedFailure['cause'],
): StageOutcome {
  return { passed: false, failure: { step, command, log, cause } };
}

function stageOutcome(
  result: RepairLoopResult<CommandFailure, RecordedFailure['cause']>,
  tail: string[],
  record: RecordBlocker,
): StageOutcome {
  if (result.end === 'finished') return { passed: result.passed };
  if (result.end === 'stopped')
    return failedWith(result.failure, result.reason);
  tail.push(gaveUpLine(result.failure.command, result.reason));
  record({ kind: 'gave-up', at: commandPoint(result.failure) });
  return failedWith(result.failure, 'own');
}

async function verifyWithFixes(
  target: Issue,
  suites: Suite[],
  tail: string[],
  handle: SessionHandle,
  budget: RepairBudget,
): Promise<StageOutcome> {
  const main = new BehindMainCheck('verify', target, tail, handle);
  const record: RecordBlocker = (blocker) =>
    recordBlocker(handle, target.number, blocker);
  // Main comes in before the first try, so the record covers the code the
  // pull request will hold; a conflict session counts as a repair session.
  const first = await main.bringInFirst(budget.repairs + 1);
  if (first === 'failed') return { passed: false };
  if (first === 'resolved') budget.repairs += 1;
  const run: VerifyRun = { target, suites, tail, handle };
  let attempts = 0;
  const result = await runRepairLoop<CommandFailure, RecordedFailure['cause']>(
    {
      attempt: () => {
        attempts += 1;
        return runAttempt(run, attempts);
      },
      stopBeforeRepair: (failure) => stopBeforeFix(failure, tail, record),
      repair: (failure, fix, undone) =>
        runFixSession(target, failure, fix, undone, tail, handle),
      progressed: verifyProgressed,
      // A conflict with main no conflict session resolved is the issue's own.
      syncMain: (_failure, conflictSession) =>
        main.sync<RecordedFailure['cause']>(conflictSession, 'own'),
    },
    budget,
  );
  return stageOutcome(result, tail, record);
}

function recordOutcome(
  issue: number,
  suites: Suite[],
  { passed, failure }: StageOutcome,
  tail: string[],
): boolean {
  try {
    writeVerifyOvernight(issue, {
      outcome: passed ? 'passed' : 'failed',
      fingerprint: workingTreeFingerprint(),
      commands: suites.map(({ command }) => command),
      finishedAt: new Date().toISOString(),
      ...(failure && { failure }),
    });
  } catch (error) {
    tail.push(`verification failed: no record written: ${errorMessage(error)}`);
    return false;
  }
  tail.push(`verification ${passed ? 'passed' : 'failed'}`);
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
    prepareRepairReview(target.number, 'verify');
    suites = loadSuites();
    const budget = freshRepairBudget();
    const verified = await verifyWithFixes(
      target,
      suites,
      tail,
      handle,
      budget,
    );
    // A repair that weakened a test fails the stage: no command failed.
    outcome =
      verified.passed &&
      !(await reviewStageRepairs(target, 'verify', tail, handle, budget))
        ? { passed: false }
        : verified;
  } catch (error) {
    tail.push(`verification failed: ${errorMessage(error)}`);
  }
  return recordOutcome(target.number, suites, outcome, tail);
}
