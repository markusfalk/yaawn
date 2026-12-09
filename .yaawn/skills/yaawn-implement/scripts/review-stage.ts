import { errorMessage } from '../../../lib/yaawn-errors.js';
import type { Issue } from '../../../lib/yaawn-issues.js';
import { progressPath } from '../../../lib/yaawn-paths.js';
import {
  type VerdictStop,
  runGuardedRepair,
  stopOnVerdict,
} from './guarded-repair.js';
import {
  InstalledPayloadWatch,
  recordInstalledChecks,
} from './installed-changes.js';
import { BehindMainCheck, reviewBaseOf } from './main-sync.js';
import {
  type FixStepCounts,
  checkedStepCount,
  firstOpenFix,
  firstUncheckedBlockingFix,
  fixLinesOf,
  fixStepCountsOf,
  parseUncheckedSteps,
  readProgressLog,
  sanitizeStepText,
} from './progress-log.js';
import { runReadOnlySession } from './read-only-session.js';
import {
  prepareRepairReview,
  removeStaleFixRepairReviewReports,
  reviewStageRepairs,
} from './repair-review.js';
import {
  type GiveUpReason,
  type MainSyncOutcome,
  type RepairOutcome,
  type RepairStage,
  type StageAttempt,
  freshRepairBudget,
  repairsGivenUpAfter,
  runRepairLoop,
} from './repair-loop.js';
import {
  type ReviewChunk,
  UnlistableFilesError,
  changedFiles,
  headBase,
  packDiffChunks,
  toReviewChunks,
} from './review-diff.js';
import {
  chunkReportProblem,
  hasNothingToJudge,
  readChunkReport,
  readReviewReport,
  recordReviewTurn,
  removeStaleReviewReports,
  turnFixCounts,
  wholeReportProblem,
  writeEmptyReviewReport,
} from './review-report.js';
import {
  type FixPass,
  type ReviewPart,
  type ReviewTurn,
  reviewPartReportPath,
  reviewReportPath,
  wholeChangePass,
} from './session-files.js';
import {
  type FixTurn,
  type ReviewChange,
  type ReviewedTurn,
  type SessionHandle,
  type SessionSpec,
  fixRepairSession,
  fixSession,
  reviewRetrySession,
  reviewSession,
  reviewWholeRetrySession,
  reviewWholeSession,
} from './session-specs.js';
import { recordExitCode, runSession } from './sessions.js';
import { type Blocker, type StuckPoint, recordBlocker, verdictBlocker } from './unblock.js';

// The review and fix stages of a target, each in the shared repair loop.

// The first part (or the whole-change pass) without a readable report,
// why, and how many of the turn's reports are readable; a rerun that leaves
// more readable made progress.
interface UnreadablePart {
  part: ReviewPart;
  reason: string;
  readable: number;
}

// A cause outside the project no session can remove (an expired login, a
// full disk), or a review session that changed HEAD (or a tree the run
// could not restore): the run cannot undo it, so the review fails closed.
type ReviewStop = 'outside cause' | 'tree changed';

// What one perspective's review covers: the target's chunks in one cycle,
// diffed against <base>.
interface ReviewScope {
  target: Issue;
  turn: ReviewTurn;
  change: ReviewChange;
}

// A perspective's readable reports: its parts' in part order, and its
// whole-change pass's when it ran one.
interface TurnReports {
  parts: string[];
  whole: string | null;
}

function partLabel({ perspective }: ReviewTurn, part: ReviewPart, count: number): string {
  return part === wholeChangePass
    ? `the ${perspective.name} review's whole-change pass`
    : `the ${perspective.name} review's part ${part} of ${count}`;
}

// One perspective's review of every part, and in a review in parts its
// whole-change pass once every part report is readable. Every session runs
// under the read-only contract (see read-only-session.ts). The first try
// runs every part; a part without a readable report is rerun, told why,
// and readable reports are kept. The whole-change pass runs, and reruns,
// the same way.
class ReviewStage implements RepairStage<UnreadablePart, ReviewStop> {
  reports: TurnReports | null = null;
  private ranParts = false;
  private ranWhole = false;
  // Why a part's last session cannot be trusted, though its report parses.
  private readonly sessionProblems = new Map<ReviewPart, string>();
  private readonly retries = new Map<ReviewPart, number>();
  private readonly target: Issue;
  private readonly turn: ReviewTurn;
  // Every part, and the commit their files are diffed against, reruns included.
  private readonly change: ReviewChange;
  private readonly tail: string[];
  private readonly handle: SessionHandle;

  constructor({ target, turn, change }: ReviewScope, tail: string[], handle: SessionHandle) {
    this.target = target;
    this.turn = turn;
    this.change = change;
    this.tail = tail;
    this.handle = handle;
  }

  async attempt(): Promise<StageAttempt<UnreadablePart>> {
    if (!this.ranParts) {
      this.ranParts = true;
      if (!(await this.runEveryPart())) return { passed: false, failure: null };
    }
    const unreadableParts = this.unreadable(this.partNumbers());
    if (unreadableParts.length > 0) return this.failed(unreadableParts);
    const parts = this.partNumbers().map((part) => this.readReport(part));
    if (!this.needsWholePass(parts)) return this.passed({ parts, whole: null });
    if (!this.ranWhole) {
      this.ranWhole = true;
      const spec = reviewWholeSession(this.target, this.turn, this.change);
      if (!(await this.runPart(spec, wholeChangePass)))
        return { passed: false, failure: null };
    }
    const unreadableWhole = this.unreadable([wholeChangePass]);
    if (unreadableWhole.length > 0) return this.failed(unreadableWhole);
    return this.passed({ parts, whole: this.readReport(wholeChangePass) });
  }

  stopBeforeRepair(): ReviewStop | null {
    return this.handle.outsideCause ? 'outside cause' : null;
  }

  async repair({ part, reason }: UnreadablePart): Promise<RepairOutcome<ReviewStop>> {
    const retry = { retry: this.nextRetry(part), reason };
    const spec =
      part === wholeChangePass
        ? reviewWholeRetrySession(this.target, this.turn, this.change, retry)
        : reviewRetrySession(this.target, this.turn, this.chunk(part), this.change, retry);
    return (await this.runPart(spec, part))
      ? { end: 'repaired' }
      : { end: 'stopped', reason: 'tree changed' };
  }

  progressed(before: UnreadablePart, after: UnreadablePart): boolean {
    return after.readable > before.readable;
  }

  private passed(reports: TurnReports): StageAttempt<UnreadablePart> {
    this.reports = reports;
    return { passed: true, failure: null };
  }

  // Every part report is readable by the time the whole-change pass is
  // checked, so its readable count is one past the parts'.
  private failed(unreadable: { part: ReviewPart; reason: string }[]): StageAttempt<UnreadablePart> {
    const [{ part, reason }] = unreadable;
    this.tail.push(
      `review: ${partLabel(this.turn, part, this.parts())} has no readable report: ${reason}`,
    );
    const checked = part === wholeChangePass ? this.parts() + 1 : this.parts();
    const readable = checked - unreadable.length;
    return { passed: false, failure: { part, reason, readable } };
  }

  // A change in one part needs no whole-change pass; neither does an
  // on-demand perspective whose every part had nothing to judge.
  private needsWholePass(parts: string[]): boolean {
    return (
      this.parts() > 1 && !hasNothingToJudge(parts, this.turn.perspective.onDemand)
    );
  }

  private async runEveryPart(): Promise<boolean> {
    for (const chunk of this.change.chunks) {
      const spec = reviewSession(this.target, this.turn, chunk, this.change);
      if (!(await this.runPart(spec, chunk.index))) return false;
    }
    return true;
  }

  // False when the session left a change the run cannot undo.
  private async runPart(spec: SessionSpec, part: ReviewPart): Promise<boolean> {
    const session = await runReadOnlySession(
      spec,
      { reportPath: this.reportPath(part), stageName: 'review' },
      this.tail,
      this.handle,
    );
    this.sessionProblems.delete(part);
    if (session.end === 'unrecoverable') return false;
    if (session.end === 'untrusted') this.sessionProblems.set(part, session.reason);
    return true;
  }

  private unreadable(parts: ReviewPart[]): { part: ReviewPart; reason: string }[] {
    return parts.flatMap((part) => {
      const reason = this.sessionProblems.get(part) ?? this.reportProblem(part);
      return reason === null ? [] : [{ part, reason }];
    });
  }

  // Design Decision 51: only a part of a review in parts adds a digest, and
  // the whole-change pass always judges — it runs only when a part judged.
  private reportProblem(part: ReviewPart): string | null {
    if (part === wholeChangePass) return wholeReportProblem(this.reportPath(part));
    const digest = this.parts() > 1 ? 'digest' : 'no digest';
    return chunkReportProblem(
      this.reportPath(part),
      this.turn.perspective.onDemand,
      digest,
    );
  }

  private readReport(part: ReviewPart): string {
    return readChunkReport(this.reportPath(part));
  }

  private reportPath(part: ReviewPart): string {
    return reviewPartReportPath(this.target.number, this.turn, part);
  }

  private partNumbers(): number[] {
    return this.change.chunks.map(({ index }) => index);
  }

  private parts(): number {
    return this.change.chunks.length;
  }

  private chunk(part: number): ReviewChunk {
    const chunk = this.change.chunks.find(({ index }) => index === part);
    if (chunk === undefined) throw new Error(`review part ${part} is not part of the change`);
    return chunk;
  }

  private nextRetry(part: ReviewPart): number {
    const retry = (this.retries.get(part) ?? 0) + 1;
    this.retries.set(part, retry);
    return retry;
  }
}

function reviewGaveUpLine(
  { turn, change }: ReviewScope,
  failure: UnreadablePart,
  reason: GiveUpReason,
): string {
  return `review failed: ${partLabel(turn, failure.part, change.chunks.length)} has no readable report after ${repairsGivenUpAfter(reason)}: ${failure.reason}`;
}

function reviewStuckPoint({ turn, change }: ReviewScope, part: ReviewPart): StuckPoint {
  return {
    kind: 'review-chunk',
    perspective: turn.perspective.name,
    cycle: turn.cycle,
    part:
      part === wholeChangePass
        ? wholeChangePass
        : { index: part, count: change.chunks.length },
  };
}

// One perspective's turn — its parts and whole-change pass — in its own
// repair loop with a fresh budget (Design Decision 54); null when it gave
// up or stopped.
async function reviewTurn(
  scope: ReviewScope,
  tail: string[],
  handle: SessionHandle,
): Promise<TurnReports | null> {
  const stage = new ReviewStage(scope, tail, handle);
  const result = await runRepairLoop(stage, freshRepairBudget());
  if (result.end === 'gave-up') {
    tail.push(reviewGaveUpLine(scope, result.failure, result.reason));
    recordBlocker(handle, scope.target.number, {
      kind: 'gave-up',
      at: reviewStuckPoint(scope, result.failure.part),
    });
  }
  return stage.reports;
}

// Run-written, so no fetch error reaches the line.
const lostChange =
  'the change this review saw is gone against HEAD — the review base when the remote default branch cannot be fetched, which leaves committed work out; relaunch once it can be fetched';

// The review's own failure when a change it saw is gone against HEAD.
class LostChangeError extends Error {
  constructor() {
    super(lostChange);
  }
}

// What the blocker says of a listing failure. Fixed texts on purpose: a
// git or filesystem message can carry local paths and environment details,
// and the blocker reaches the issue result (OWASP A10).
const lostChangeBlocked =
  'the change this review saw is gone against HEAD because the remote default branch cannot be fetched';
const listingFailed = 'git could not list the changed files';

// The base every turn of one review diffs against. Resolved once, so a
// fetch that fails between turns never shrinks the change, and again only
// after a main merge moved the branch. A change the review saw never turns
// into no change against a HEAD base: that base leaves the lane's committed
// work out, so the turn fails instead (fail closed).
export class ReviewBase {
  private base: string | null = null;
  private moved = false;
  private seenChange: boolean;
  private readonly handle: SessionHandle;

  // <seenChange>: the stored review this one continues found a change.
  constructor(handle: SessionHandle, seenChange: boolean) {
    this.handle = handle;
    this.seenChange = seenChange;
  }

  // The change as it is now: later perspectives also review the fixes of
  // the perspectives before them (Design Decision 40), so each turn diffs
  // afresh — against the review's one base.
  change(): ReviewChange {
    const base = this.current();
    const chunks = toReviewChunks(packDiffChunks(changedFiles(base)));
    if (chunks.length === 0 && this.seenChange && base === headBase)
      throw new LostChangeError();
    this.seenChange ||= chunks.length > 0;
    return { chunks, base };
  }

  // The fix stage merged main into the branch before a repair session.
  mainMerged(): void {
    this.moved = true;
  }

  private current(): string {
    if (this.base === null || this.moved) this.base = this.resolved(this.base);
    this.moved = false;
    return this.base;
  }

  // HEAD after a merge means the fetch failed — the merge proves a remote
  // and a shared history — so the earlier base stays: it also holds the
  // merged main changes, which is more review, never less.
  private resolved(earlier: string | null): string {
    const base = reviewBaseOf(this.handle);
    return base === headBase && earlier !== null ? earlier : base;
  }
}

// What the issue result says about a failed listing: only run-written
// text, never the raw error.
const listingFailureMessage = (error: unknown): string =>
  error instanceof LostChangeError ? lostChangeBlocked : listingFailed;

// Why the review could not list the change: names outside the reviewable
// character set, or any other listing failure (git, the review base).
function listingBlocker(error: unknown): Blocker {
  return error instanceof UnlistableFilesError
    ? { kind: 'unlistable-files', files: error.files }
    : { kind: 'review-listing-failed', message: listingFailureMessage(error) };
}

// The change as it is now. A listing that fails records why as the
// target's blocker, so the To-unblock line names the real reason, and
// fails the stage: no reviewer session starts on a partial change.
function listedChange(base: ReviewBase, issue: number, handle: SessionHandle): ReviewChange {
  try {
    return base.change();
  } catch (error) {
    recordBlocker(handle, issue, listingBlocker(error));
    throw error;
  }
}

function removeStaleReports(issue: number): void {
  removeStaleReviewReports(issue);
  removeStaleFixRepairReviewReports(issue);
}

// A fresh review with every perspective switched off still clears an
// earlier run's reports and leaves the empty report next to its stored
// ending. A failure only leaves an earlier run's reports behind, so it is
// noted and the lane goes on.
export function skipReview(target: Issue, tail: string[]): void {
  try {
    removeStaleReports(target.number);
    writeEmptyReviewReport(target.number);
  } catch (error) {
    tail.push(`review skipped, but its reports were not cleared: ${errorMessage(error)}`);
  }
}

// Whether a perspective has a change to review: with no changes outside
// the plans directory, the empty report is written and none reviews.
export type ReviewStart = 'review' | 'no changes';

// At the start of a fresh review, once: the reports of an earlier run go —
// never between a turn's tries, which keep the readable part reports. Null
// when the stage failed.
export function startReview(
  target: Issue,
  tail: string[],
  handle: SessionHandle,
  base: ReviewBase,
): ReviewStart | null {
  try {
    removeStaleReports(target.number);
    if (listedChange(base, target.number, handle).chunks.length > 0) return 'review';
    writeEmptyReviewReport(target.number);
    tail.push('review: no changes to review');
    return 'no changes';
  } catch (error) {
    tail.push(`review failed: ${errorMessage(error)}`);
    return null;
  }
}

// A relaunch that continues a stored review keeps the one report its
// stored turns name, so nothing is removed or rewritten here.
export function resumeReview(
  target: Issue,
  tail: string[],
  handle: SessionHandle,
  base: ReviewBase,
): ReviewStart | null {
  try {
    if (listedChange(base, target.number, handle).chunks.length > 0) return 'review';
    tail.push('review: no changes to review');
    return 'no changes';
  } catch (error) {
    tail.push(`review failed: ${errorMessage(error)}`);
    return null;
  }
}

// A turn whose change is gone against the review's base — its fixes undid
// it — ran no part and raised nothing.
const noChangeTurn = (turn: ReviewTurn): ReviewedTurn => ({
  ...turn,
  numbers: [],
  blockingNumbers: [],
  fixLinesBefore: [],
  raised: { blocking: 0, nonBlocking: 0 },
  parts: 0,
  nothingToJudge: false,
});

// One perspective's turn over every chunk of the change as it is now; the
// one report grows by its findings — its whole-change pass's too. Returns
// what its fix works — the numbers the turn raised, and those of them the
// report lists as blocking — and what the run stores of it: the raised
// counts, the parts, and whether it had nothing to judge. The perspective
// comes only from the shipped list, never from session output. Null when
// the turn gave up, stopped, or failed.
export async function reviewPerspective(
  target: Issue,
  turn: ReviewTurn,
  tail: string[],
  handle: SessionHandle,
  base: ReviewBase,
): Promise<ReviewedTurn | null> {
  try {
    const change = listedChange(base, target.number, handle);
    if (change.chunks.length === 0) return noChangeTurn(turn);
    const reports = await reviewTurn({ target, turn, change }, tail, handle);
    if (reports === null) return null;
    const { perspective, cycle } = turn;
    const { numbers, blockingNumbers, raised } = recordReviewTurn(target.number, {
      perspective: perspective.name,
      onDemand: perspective.onDemand,
      cycle,
      reports: reports.parts,
      ...(reports.whole === null ? {} : { whole: reports.whole }),
    });
    tail.push(
      `review: ${perspective.name}: ${raised.blocking} blocking, ${numbers.length} finding(s) in ${change.chunks.length} chunk(s)`,
    );
    return {
      ...turn,
      numbers,
      blockingNumbers,
      // Review sessions are read-only, so the log is as the fix will find it.
      fixLinesBefore: fixLinesOf(readProgressLog(target.number) ?? '', numbers),
      raised,
      parts: change.chunks.length,
      nothingToJudge: hasNothingToJudge(reports.parts, perspective.onDemand),
    };
  } catch (error) {
    tail.push(`review failed: ${errorMessage(error)}`);
    return null;
  }
}

// The fix steps a pass left unchecked: the pass whose session works them
// again, how many steps were checked then, and the first open step; a
// repair that leaves more steps checked made progress.
interface OpenFixSteps {
  pass: FixPass;
  checked: number;
  step: string;
}

// A cause outside the project no session can remove, a verdict that ends
// the stage, or a conflict with main no conflict session resolved.
type FixStop = 'outside cause' | 'main conflict' | VerdictStop;

const fixStepNumberPattern = /^Fix (\d+) —/;

function fixStepNumber({ step }: Pick<OpenFixSteps, 'step'>): number | null {
  const number = fixStepNumberPattern.exec(step)?.[1];
  return number === undefined ? null : Number(number);
}

const fixStepPoint = (open: OpenFixSteps): StuckPoint => ({
  kind: 'fix-step',
  step: fixStepNumber(open),
});

function fixStepLabel(open: Pick<OpenFixSteps, 'step'>): string {
  const step = fixStepNumber(open);
  return step === null ? 'the fix steps' : `fix step ${step}`;
}

// One perspective's fix turn: the findings its review raised, how many
// fix-step lines each number had before the turn — a number is done only
// once the turn wrote a new, checked line for it (Design Decision 36) —
// and the review's base, which a main merge moves.
interface FixScope {
  target: Issue;
  turn: FixTurn;
  before: FixStepCounts;
  base: ReviewBase;
}

// Blocking pass first, in a session of its own, so its fixes land even if
// the non-blocking session is interrupted (Design Decision 41). A pass with
// no findings in the turn is skipped, and each pass runs once: a pass that
// leaves fix steps unchecked or unwritten is a failed try, and a repair
// session reruns that pass with the repair block, under the repair guard —
// the next try only reads the log. A pass that leaves the review report
// unreadable is a failed try as well: the run reads its Action lines once
// the turn passed. A pass session stopped before it finished (the session
// timeout, a stopping lane) or ended by an outside cause is a failed try
// too, even when its fix steps are checked. The non-blocking pass never
// starts while a blocking fix-step of the turn is still open.
class FixStage implements RepairStage<OpenFixSteps, FixStop> {
  private readonly passesRun = new Set<FixPass>();
  // Passes whose last session did not finish, until a repair reruns them.
  private readonly unfinished = new Set<FixPass>();
  private readonly retries = new Map<FixPass, number>();
  private readonly target: Issue;
  private readonly turn: FixTurn;
  private readonly before: FixStepCounts;
  private readonly base: ReviewBase;
  private readonly tail: string[];
  private readonly handle: SessionHandle;
  private readonly main: BehindMainCheck;

  constructor({ target, turn, before, base }: FixScope, tail: string[], handle: SessionHandle) {
    this.target = target;
    this.turn = turn;
    this.before = before;
    this.base = base;
    this.tail = tail;
    this.handle = handle;
    this.main = new BehindMainCheck('fix', target, tail, handle);
  }

  async attempt(): Promise<StageAttempt<OpenFixSteps>> {
    await this.runPassOnce('blocking');
    const afterBlocking = this.outcome('blocking');
    if (!afterBlocking.passed) return afterBlocking;
    await this.runPassOnce('non-blocking');
    return this.outcome('non-blocking');
  }

  stopBeforeRepair(): FixStop | null {
    return this.handle.outsideCause ? 'outside cause' : null;
  }

  async repair(
    failure: OpenFixSteps,
    repair: number,
    undone: string[],
  ): Promise<RepairOutcome<FixStop>> {
    const { number } = this.target;
    const spec = fixRepairSession(this.target, this.turn, failure.pass, {
      repair,
      retry: this.nextRetry(failure.pass),
      undone,
      step: failure.step,
    });
    const result = await runGuardedRepair(
      {
        spec,
        stage: 'fix',
        repair,
        plansFiles: [progressPath(number), reviewReportPath(number)],
      },
      this.tail,
      this.handle,
    );
    if (result.undone) return { end: 'undone', violations: result.violations };
    this.unfinished.delete(failure.pass);
    const stop = stopOnVerdict(
      result.verdict,
      'fix',
      fixStepLabel(failure),
      this.tail,
    );
    recordBlocker(
      this.handle,
      number,
      verdictBlocker(result.verdict, fixStepPoint(failure)),
    );
    return stop === null
      ? { end: 'repaired' }
      : { end: 'stopped', reason: stop };
  }

  progressed(before: OpenFixSteps, after: OpenFixSteps): boolean {
    return after.checked > before.checked;
  }

  // Once main came in, the try reruns the pass that left the steps open,
  // and the next review turn diffs against the moved branch's base.
  async syncMain(
    failure: OpenFixSteps,
    conflictSession: number | null,
  ): Promise<MainSyncOutcome<FixStop>> {
    const synced = await this.main.sync<FixStop>(
      conflictSession,
      'main conflict',
    );
    if (synced.end === 'merged' || synced.end === 'resolved') {
      this.passesRun.delete(failure.pass);
      this.base.mainMerged();
    }
    return synced;
  }

  private async runPassOnce(pass: FixPass): Promise<void> {
    if (this.passNumbers(pass).length === 0 || this.passesRun.has(pass)) return;
    this.passesRun.add(pass);
    const watch = InstalledPayloadWatch.start('fix');
    const code = await runSession(
      fixSession(this.target, this.turn, pass),
      this.tail,
      this.handle,
    );
    recordInstalledChecks(this.handle, this.target, watch.finish());
    recordExitCode(code, `${pass} fix session`, this.tail);
    if (code !== null && !this.handle.outsideCause) {
      this.unfinished.delete(pass);
      return;
    }
    this.unfinished.add(pass);
    this.tail.push(
      `fix failed: the ${pass} fix session did not finish, so the fix steps it checked are not trusted`,
    );
  }

  // Passed when <pass>'s session finished, no step is open after it, and
  // the review report it edits still reads.
  private outcome(pass: FixPass): StageAttempt<OpenFixSteps> {
    const log = readProgressLog(this.target.number) ?? '';
    const step = this.unfinished.has(pass)
      ? this.unfinishedStep(pass)
      : this.failedStep(pass, log);
    if (step === null) return { passed: true, failure: null };
    return {
      passed: false,
      failure: { pass, checked: checkedStepCount(log), step: sanitizeStepText(step) },
    };
  }

  // What a finished pass left undone, named in the tail: an open step,
  // else a review report no reader parses.
  private failedStep(pass: FixPass, log: string): string | null {
    const open = this.openStep(pass, log);
    if (open !== null) {
      this.tail.push(
        `fix failed: ${fixStepLabel({ step: sanitizeStepText(open) })} is still unchecked after the ${pass} fix pass`,
      );
      return open;
    }
    const problem = this.reportProblem();
    if (problem === null) return null;
    this.tail.push(
      `fix failed: the review report is unreadable after the ${pass} fix pass: ${problem}`,
    );
    return this.unreadableReportStep(pass, problem);
  }

  // Read as the run reads the turn's Action lines once the turn passed.
  private reportProblem(): string | null {
    try {
      turnFixCounts(readReviewReport(this.target.number), this.turn.numbers);
      return null;
    } catch (error) {
      return errorMessage(error);
    }
  }

  // Named after the pass's first fix step, so its repair reruns the pass
  // and the reason reaches the repair block.
  private unreadableReportStep(pass: FixPass, problem: string): string {
    const first = this.passNumbers(pass)[0] ?? this.sortedNumbers()[0];
    return `Fix ${first} — the ${pass} fix pass left the review report unreadable (${problem}); make it read again, keeping every finding and its Action line`;
  }

  // Every number of the pass needs a new, checked fix-step line from this
  // turn — a missing progress log leaves them open. After the blocking pass
  // no blocking fix-step of the turn may be open, after the non-blocking
  // pass no step at all.
  private openStep(pass: FixPass, log: string): string | null {
    const required = pass === 'blocking' ? this.passNumbers(pass) : this.sortedNumbers();
    const open = firstOpenFix(log, required, this.before);
    if (open !== null) return open;
    return pass === 'blocking'
      ? firstUncheckedBlockingFix(log, this.sortedNumbers())
      : (parseUncheckedSteps(log)[0] ?? null);
  }

  // The pass's first fix step, so its repair reruns the whole pass.
  private unfinishedStep(pass: FixPass): string {
    const [first] = this.passNumbers(pass);
    return `Fix ${first} — the ${pass} fix session did not finish; work every ${pass} fix step again`;
  }

  // The turn's numbers of <pass>, in number order.
  private passNumbers(pass: FixPass): number[] {
    const blocking = new Set(this.turn.blockingNumbers);
    return this.sortedNumbers().filter(
      (number) => blocking.has(number) === (pass === 'blocking'),
    );
  }

  private sortedNumbers(): number[] {
    return [...this.turn.numbers].sort((left, right) => left - right);
  }

  private nextRetry(pass: FixPass): number {
    const retry = (this.retries.get(pass) ?? 0) + 1;
    this.retries.set(pass, retry);
    return retry;
  }
}

// One perspective's fix turn, with its own repair budget (Design Decision
// 54). True when the turn passed: every fix step of its findings is
// checked, and the repair review of its repairs found no weakened test.
export async function fixTarget(
  target: Issue,
  turn: FixTurn,
  tail: string[],
  handle: SessionHandle,
  base: ReviewBase,
): Promise<boolean> {
  try {
    prepareRepairReview(target.number, turn);
    // Taken when the turn's review ended and stored with it, so a relaunch
    // that continues this fix still counts the lines its earlier sessions
    // wrote as the turn's own.
    const before = fixStepCountsOf(turn.numbers, turn.fixLinesBefore);
    const budget = freshRepairBudget();
    const result = await runRepairLoop(
      new FixStage({ target, turn, before, base }, tail, handle),
      budget,
    );
    if (result.end === 'gave-up') {
      tail.push(
        `fix failed: ${fixStepLabel(result.failure)} is still unchecked after ${repairsGivenUpAfter(result.reason)}`,
      );
      recordBlocker(handle, target.number, {
        kind: 'gave-up',
        at: fixStepPoint(result.failure),
      });
    }
    return (
      result.end === 'finished' &&
      result.passed &&
      (await reviewStageRepairs(target, turn, tail, handle, budget))
    );
  } catch (error) {
    tail.push(`fix failed: ${errorMessage(error)}`);
    return false;
  }
}
