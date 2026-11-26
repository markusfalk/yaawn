import { errorMessage } from "../../../lib/yaawn-errors.js";
import type { Issue } from "../../../lib/yaawn-issues.js";
import { progressPath } from "../../../lib/yaawn-paths.js";
import {
  type VerdictStop,
  runGuardedRepair,
  stopOnVerdict,
} from "./guarded-repair.js";
import { BehindMainCheck, reviewBaseOf } from "./main-sync.js";
import {
  checkedStepCount,
  firstOpenFix,
  hasUncheckedBlockingFix,
  parseUncheckedSteps,
  readProgressLog,
  sanitizeStepText,
} from "./progress-log.js";
import { runReadOnlySession } from "./read-only-session.js";
import { prepareRepairReview, reviewStageRepairs } from "./repair-review.js";
import {
  type GiveUpReason,
  type MainSyncOutcome,
  type RepairOutcome,
  type RepairStage,
  type StageAttempt,
  freshRepairBudget,
  repairsGivenUpAfter,
  runRepairLoop,
} from "./repair-loop.js";
import {
  type ReviewChunk,
  changedFiles,
  packDiffChunks,
  toReviewChunks,
} from "./review-diff.js";
import {
  type ReviewCounts,
  chunkReportProblem,
  emptyReviewReport,
  mergeReviewReports,
  readChunkReport,
  removeStaleReviewReports,
  reviewCounts,
  writeReviewReport,
} from "./review-report.js";
import {
  type FixPass,
  reviewChunkReportPath,
  reviewReportPath,
} from "./session-files.js";
import {
  type SessionHandle,
  type SessionSpec,
  fixRepairSession,
  fixSession,
  reviewRetrySession,
  reviewSession,
} from "./session-specs.js";
import { recordExitCode, runSession } from "./sessions.js";
import { type StuckPoint, recordBlocker, verdictBlocker } from "./unblock.js";

// The review and fix stages of a target, each in the shared repair loop.

// The first chunk without a readable report, why, and how many chunk
// reports are readable; a rerun that leaves more readable made progress.
interface UnreadableChunk {
  chunk: ReviewChunk;
  reason: string;
  readable: number;
}

// A cause outside the project no session can remove (an expired login, a
// full disk), or a chunk session that changed HEAD (or a tree the run could
// not restore): the run cannot undo it, so the review fails closed.
type ReviewStop = "outside cause" | "tree changed";

const chunkLabel = ({ index, count }: ReviewChunk): string =>
  `chunk ${index} of ${count}`;

// Every chunk session runs under the read-only contract (see
// read-only-session.ts). The first try runs every chunk; a chunk without a
// readable report is rerun, told why, and readable reports are kept.
class ReviewStage implements RepairStage<UnreadableChunk, ReviewStop> {
  // The merged report, once every chunk report is readable.
  report: string | null = null;
  private ran = false;
  // Why a chunk's last session cannot be trusted, though its report parses.
  private readonly sessionProblems = new Map<number, string>();
  private readonly retries = new Map<number, number>();
  private readonly target: Issue;
  private readonly chunks: ReviewChunk[];
  private readonly tail: string[];
  private readonly handle: SessionHandle;
  // The commit every chunk's files are diffed against, reruns included.
  private readonly base: string;

  constructor(
    target: Issue,
    chunks: ReviewChunk[],
    tail: string[],
    handle: SessionHandle,
    base: string,
  ) {
    this.target = target;
    this.chunks = chunks;
    this.tail = tail;
    this.handle = handle;
    this.base = base;
  }

  async attempt(): Promise<StageAttempt<UnreadableChunk>> {
    if (!this.ran) {
      this.ran = true;
      if (!(await this.runEveryChunk()))
        return { passed: false, failure: null };
    }
    const unreadable = this.unreadableChunks();
    if (unreadable.length === 0) {
      this.report = this.mergedReport();
      return { passed: true, failure: null };
    }
    const [{ chunk, reason }] = unreadable;
    this.tail.push(
      `review: ${chunkLabel(chunk)} has no readable report: ${reason}`,
    );
    const readable = this.chunks.length - unreadable.length;
    return { passed: false, failure: { chunk, reason, readable } };
  }

  stopBeforeRepair(): ReviewStop | null {
    return this.handle.outsideCause ? "outside cause" : null;
  }

  async repair({
    chunk,
    reason,
  }: UnreadableChunk): Promise<RepairOutcome<ReviewStop>> {
    const spec = reviewRetrySession(this.target, chunk, this.base, {
      retry: this.nextRetry(chunk.index),
      reason,
    });
    return (await this.runChunk(spec, chunk))
      ? { end: "repaired" }
      : { end: "stopped", reason: "tree changed" };
  }

  progressed(before: UnreadableChunk, after: UnreadableChunk): boolean {
    return after.readable > before.readable;
  }

  private async runEveryChunk(): Promise<boolean> {
    for (const chunk of this.chunks) {
      if (!(await this.runChunk(reviewSession(this.target, chunk, this.base), chunk)))
        return false;
    }
    return true;
  }

  // False when the session left a change the run cannot undo.
  private async runChunk(
    spec: SessionSpec,
    chunk: ReviewChunk,
  ): Promise<boolean> {
    const session = await runReadOnlySession(
      spec,
      {
        reportPath: reviewChunkReportPath(this.target.number, chunk.index),
        stageName: "review",
      },
      this.tail,
      this.handle,
    );
    this.sessionProblems.delete(chunk.index);
    if (session.end === "unrecoverable") return false;
    if (session.end === "untrusted")
      this.sessionProblems.set(chunk.index, session.reason);
    return true;
  }

  private unreadableChunks(): { chunk: ReviewChunk; reason: string }[] {
    return this.chunks.flatMap((chunk) => {
      const reason =
        this.sessionProblems.get(chunk.index) ??
        chunkReportProblem(
          reviewChunkReportPath(this.target.number, chunk.index),
        );
      return reason === null ? [] : [{ chunk, reason }];
    });
  }

  private mergedReport(): string {
    return mergeReviewReports(
      this.target.number,
      this.chunks.map((chunk) =>
        readChunkReport(reviewChunkReportPath(this.target.number, chunk.index)),
      ),
    );
  }

  private nextRetry(chunk: number): number {
    const retry = (this.retries.get(chunk) ?? 0) + 1;
    this.retries.set(chunk, retry);
    return retry;
  }
}

function reviewGaveUpLine(
  failure: UnreadableChunk,
  reason: GiveUpReason,
): string {
  return `review failed: ${chunkLabel(failure.chunk)} has no readable report after ${repairsGivenUpAfter(reason)}: ${failure.reason}`;
}

async function reviewChunks(
  target: Issue,
  chunks: ReviewChunk[],
  tail: string[],
  handle: SessionHandle,
  base: string,
): Promise<string | null> {
  const stage = new ReviewStage(target, chunks, tail, handle, base);
  const result = await runRepairLoop(stage);
  if (result.end === "gave-up") {
    tail.push(reviewGaveUpLine(result.failure, result.reason));
    const { index, count } = result.failure.chunk;
    recordBlocker(handle, target.number, {
      kind: "gave-up",
      at: { kind: "review-chunk", chunk: index, count },
    });
  }
  return stage.report;
}

// Every error path fails the target (returns null). The reports of an
// earlier run go once, at the stage start — never between the loop's
// tries, which keep the readable chunk reports. With no changes outside
// the plans directory, the empty report is written without a session.
export async function reviewTarget(
  target: Issue,
  tail: string[],
  handle: SessionHandle,
): Promise<ReviewCounts | null> {
  try {
    removeStaleReviewReports(target.number);
    const base = reviewBaseOf(handle);
    const chunks = toReviewChunks(packDiffChunks(changedFiles(base)));
    const report =
      chunks.length === 0
        ? emptyReviewReport(target.number)
        : await reviewChunks(target, chunks, tail, handle, base);
    if (report === null) return null;
    writeReviewReport(target.number, report);
    const counts = reviewCounts(report);
    tail.push(
      `review: ${counts.blocking} blocking, ${counts.findings} total finding(s) in ${chunks.length} chunk(s)`,
    );
    return counts;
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
type FixStop = "outside cause" | "main conflict" | VerdictStop;

const fixStepNumberPattern = /^Fix (\d+) —/;

function fixStepNumber({ step }: OpenFixSteps): number | null {
  const number = fixStepNumberPattern.exec(step)?.[1];
  return number === undefined ? null : Number(number);
}

const fixStepPoint = (open: OpenFixSteps): StuckPoint => ({
  kind: "fix-step",
  step: fixStepNumber(open),
});

function fixStepLabel(open: OpenFixSteps): string {
  const step = fixStepNumber(open);
  return step === null ? "the fix steps" : `fix step ${step}`;
}

// Blocking pass first, in a session of its own, so its fixes land even if
// the non-blocking session is interrupted. A pass with no findings is
// skipped, and each pass runs once: a pass that leaves fix steps unchecked
// or unwritten is a failed try, and a repair session reruns that pass with
// the repair block, under the repair guard — the next try only reads the
// log. A pass session stopped before it finished (the session timeout, a
// stopping lane) or ended by an outside cause is a failed try too, even
// when its fix steps are checked. The non-blocking pass never starts while
// a blocking fix-step is still open.
class FixStage implements RepairStage<OpenFixSteps, FixStop> {
  private readonly passesRun = new Set<FixPass>();
  // Passes whose last session did not finish, until a repair reruns them.
  private readonly unfinished = new Set<FixPass>();
  private readonly retries = new Map<FixPass, number>();
  private readonly target: Issue;
  private readonly counts: ReviewCounts;
  private readonly tail: string[];
  private readonly handle: SessionHandle;
  private readonly main: BehindMainCheck;

  constructor(
    target: Issue,
    counts: ReviewCounts,
    tail: string[],
    handle: SessionHandle,
  ) {
    this.target = target;
    this.counts = counts;
    this.tail = tail;
    this.handle = handle;
    this.main = new BehindMainCheck("fix", target, tail, handle);
  }

  async attempt(): Promise<StageAttempt<OpenFixSteps>> {
    const { blocking, findings } = this.counts;
    await this.runPassOnce("blocking", blocking > 0);
    const afterBlocking = this.outcome("blocking");
    if (!afterBlocking.passed) return afterBlocking;
    await this.runPassOnce("non-blocking", findings > blocking);
    return this.outcome("non-blocking");
  }

  stopBeforeRepair(): FixStop | null {
    return this.handle.outsideCause ? "outside cause" : null;
  }

  async repair(
    failure: OpenFixSteps,
    repair: number,
    undone: string[],
  ): Promise<RepairOutcome<FixStop>> {
    const { number } = this.target;
    const spec = fixRepairSession(this.target, failure.pass, {
      repair,
      retry: this.nextRetry(failure.pass),
      undone,
      step: failure.step,
    });
    const result = await runGuardedRepair(
      {
        spec,
        stage: "fix",
        repair,
        plansFiles: [progressPath(number), reviewReportPath(number)],
      },
      this.tail,
      this.handle,
    );
    if (result.undone) return { end: "undone", violations: result.violations };
    this.unfinished.delete(failure.pass);
    const stop = stopOnVerdict(
      result.verdict,
      "fix",
      fixStepLabel(failure),
      this.tail,
    );
    recordBlocker(
      this.handle,
      number,
      verdictBlocker(result.verdict, fixStepPoint(failure)),
    );
    return stop === null
      ? { end: "repaired" }
      : { end: "stopped", reason: stop };
  }

  progressed(before: OpenFixSteps, after: OpenFixSteps): boolean {
    return after.checked > before.checked;
  }

  // Once main came in, the try reruns the pass that left the steps open.
  async syncMain(
    failure: OpenFixSteps,
    conflictSession: number | null,
  ): Promise<MainSyncOutcome<FixStop>> {
    const synced = await this.main.sync<FixStop>(
      conflictSession,
      "main conflict",
    );
    if (synced.end === "merged" || synced.end === "resolved")
      this.passesRun.delete(failure.pass);
    return synced;
  }

  private async runPassOnce(
    pass: FixPass,
    hasFindings: boolean,
  ): Promise<void> {
    if (!hasFindings || this.passesRun.has(pass)) return;
    this.passesRun.add(pass);
    const code = await runSession(
      fixSession(this.target, pass),
      this.tail,
      this.handle,
    );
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

  // Passed when <pass>'s session finished and no step is open after it.
  private outcome(pass: FixPass): StageAttempt<OpenFixSteps> {
    const log = readProgressLog(this.target.number) ?? "";
    const unfinished = this.unfinished.has(pass);
    const step = unfinished
      ? this.unfinishedStep(pass)
      : this.openStep(pass, log);
    if (step === null) return { passed: true, failure: null };
    const open = {
      pass,
      checked: checkedStepCount(log),
      step: sanitizeStepText(step),
    };
    if (!unfinished)
      this.tail.push(
        `fix failed: ${fixStepLabel(open)} is still unchecked after the ${pass} fix pass`,
      );
    return { passed: false, failure: open };
  }

  // Fix steps 1 to the pass's last finding must be written and checked —
  // blocking findings come first, so a missing progress log leaves them
  // open. After the blocking pass no blocking step may be open, after the
  // non-blocking pass no step at all.
  private openStep(pass: FixPass, log: string): string | null {
    const { blocking, findings } = this.counts;
    const required = pass === "blocking" ? blocking : findings;
    const anyOpen =
      pass === "non-blocking" || hasUncheckedBlockingFix(this.target.number);
    const open = anyOpen ? parseUncheckedSteps(log)[0] : undefined;
    return firstOpenFix(log, required) ?? open ?? null;
  }

  // The pass's first fix step, so its repair reruns the whole pass.
  private unfinishedStep(pass: FixPass): string {
    const first = pass === "blocking" ? 1 : this.counts.blocking + 1;
    return `Fix ${first} — the ${pass} fix session did not finish; work every ${pass} fix step again`;
  }

  private nextRetry(pass: FixPass): number {
    const retry = (this.retries.get(pass) ?? 0) + 1;
    this.retries.set(pass, retry);
    return retry;
  }
}

// True when the stage passed: every fix step is checked, and the repair
// review found no test its repairs weakened.
export async function fixTarget(
  target: Issue,
  counts: ReviewCounts,
  tail: string[],
  handle: SessionHandle,
): Promise<boolean> {
  try {
    prepareRepairReview(target.number, "fix");
    const budget = freshRepairBudget();
    const result = await runRepairLoop(
      new FixStage(target, counts, tail, handle),
      budget,
    );
    if (result.end === "gave-up") {
      tail.push(
        `fix failed: ${fixStepLabel(result.failure)} is still unchecked after ${repairsGivenUpAfter(result.reason)}`,
      );
      recordBlocker(handle, target.number, {
        kind: "gave-up",
        at: fixStepPoint(result.failure),
      });
    }
    return (
      result.end === "finished" &&
      result.passed &&
      (await reviewStageRepairs(target, "fix", tail, handle, budget))
    );
  } catch (error) {
    tail.push(`fix failed: ${errorMessage(error)}`);
    return false;
  }
}
