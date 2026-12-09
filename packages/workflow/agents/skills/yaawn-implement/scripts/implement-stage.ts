import { existsSync, rmSync } from 'node:fs';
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
  type ImplementChunk,
  checkedStepCount,
  chunkStep,
  madeProgress,
  nextChunk,
  readProgressLog,
} from './progress-log.js';
import { refreshLlmPlan } from './prompts.js';
import {
  type MainSyncOutcome,
  type RepairLoopResult,
  type RepairOutcome,
  type RepairStage,
  type StageAttempt,
  repairsGivenUpAfter,
  runRepairLoop,
} from './repair-loop.js';
import { summaryPath } from './session-files.js';
import {
  classifyGhFailure,
  isOutsideCause,
  outsideCauseLine,
} from './session-retry.js';
import {
  type SessionHandle,
  implementRepairSession,
  implementSession,
  summarizeSession,
} from './session-specs.js';
import {
  CauseWaiter,
  announceStep,
  announceWait,
  recordExitCode,
  runSession,
} from './sessions.js';
import { type StuckPoint, recordBlocker, verdictBlocker } from './unblock.js';

// The implement and summarize stages of a target.

// The plan step the stage got stuck on and how many steps were checked
// then; a repair that leaves more steps checked made progress.
interface StuckStep {
  chunk: ImplementChunk;
  checked: number;
  // The LLM plan could not be fetched, so no session ran on the step.
  planUnavailable: boolean;
}

// Why the stage stopped before its budget ran out: no repair session can
// remove a cause outside the project (an expired login, a full disk) or
// fetch a plan that cannot be fetched, a "blocked" verdict says the plan
// step cannot pass, an outside verdict names a cause beyond the project, and
// a conflict with main no conflict session resolved needs a human.
type ImplementStop =
  | 'outside cause'
  | 'plan unavailable'
  | 'main conflict'
  | VerdictStop;

const stepLabel = ({ chunk }: StuckStep): string => `plan step ${chunk.index}`;

const stuckPoint = ({ chunk }: StuckStep): StuckPoint => ({
  kind: 'plan-step',
  step: chunk.index,
});

// Runs the implement stage in the shared repair loop: one session per first
// unchecked step until none is left; an interrupted run resumes from the
// progress log. A session that checks no new step leaves the step stuck,
// and a repair session reruns that step with the repair block, under the
// repair guard. The progress log, not the exit code, decides: an agent CLI
// can exit non-zero after a session that checked its step, so the exit
// code only stays in the tail for diagnosis. A
// session stopped before it finished (the session timeout, a stopping lane)
// is a failed attempt even when it checked a step: the step's work may be
// cut off partway, so its repair session reruns it.
class ImplementStage implements RepairStage<StuckStep, ImplementStop> {
  // The step the last kept repair session worked: it was that step's rerun,
  // so the next try only reads the log before running new sessions.
  private repaired: StuckStep | null = null;
  private readonly retries = new Map<number, number>();
  private readonly target: Issue;
  private readonly tail: string[];
  private readonly handle: SessionHandle;
  private readonly main: BehindMainCheck;

  constructor(target: Issue, tail: string[], handle: SessionHandle) {
    this.target = target;
    this.tail = tail;
    this.handle = handle;
    this.main = new BehindMainCheck('implement', target, tail, handle);
  }

  async attempt(): Promise<StageAttempt<StuckStep>> {
    const stillStuck = this.stillStuckAfterRepair();
    if (stillStuck !== null) return { passed: false, failure: stillStuck };
    for (;;) {
      const outcome = await this.runChunk();
      if (outcome === 'finished') return { passed: true, failure: null };
      if (outcome !== 'progressed') return { passed: false, failure: outcome };
    }
  }

  stopBeforeRepair(failure: StuckStep): ImplementStop | null {
    if (this.handle.outsideCause) return 'outside cause';
    return failure.planUnavailable ? 'plan unavailable' : null;
  }

  async repair(
    failure: StuckStep,
    repair: number,
    undone: string[],
  ): Promise<RepairOutcome<ImplementStop>> {
    const spec = implementRepairSession(this.target, failure.chunk, {
      repair,
      retry: this.nextRetry(failure.chunk.index),
      undone,
    });
    const result = await runGuardedRepair(
      {
        spec,
        stage: 'implement',
        repair,
        plansFiles: [progressPath(this.target.number)],
      },
      this.tail,
      this.handle,
    );
    if (result.undone) return { end: 'undone', violations: result.violations };
    this.repaired = failure;
    const stop = stopOnVerdict(
      result.verdict,
      'implement',
      stepLabel(failure),
      this.tail,
    );
    recordBlocker(
      this.handle,
      this.target.number,
      verdictBlocker(result.verdict, stuckPoint(failure)),
    );
    return stop === null
      ? { end: 'repaired' }
      : { end: 'stopped', reason: stop };
  }

  progressed(before: StuckStep, after: StuckStep): boolean {
    return after.checked > before.checked;
  }

  // After main came in, the try runs a fresh session on the stuck step.
  syncMain(
    _failure: StuckStep,
    conflictSession: number | null,
  ): Promise<MainSyncOutcome<ImplementStop>> {
    return this.main.sync<ImplementStop>(conflictSession, 'main conflict');
  }

  // Fetched fresh before every chunk. A gh usage limit or outage is waited
  // out and the fetch runs again; an expired gh login, a full disk, or an
  // outage that outlasts its waits stops the lane like a session's outside
  // cause. Any other fetch failure stays "plan unavailable".
  private async fetchPlan(): Promise<string | null> {
    const waiter = new CauseWaiter(this.handle, this.tail);
    for (;;) {
      const planError = await refreshLlmPlan(this.target.number, this.tail);
      if (planError === null) return null;
      const cause = classifyGhFailure(planError.split('\n'), { now: Date.now() });
      if (cause === null) return planError;
      if (isOutsideCause(cause)) {
        this.handle.outsideCause = cause;
        this.tail.push(outsideCauseLine(cause));
        return planError;
      }
      announceWait(this.handle, 'plan fetch', 'gh', cause);
      if (!(await waiter.waitOut(cause, 'gh', 'plan fetch'))) return planError;
    }
  }

  private nextRetry(chunk: number): number {
    const retry = (this.retries.get(chunk) ?? 0) + 1;
    this.retries.set(chunk, retry);
    return retry;
  }

  // The stuck step again when the repair session left it unchecked, so no
  // fresh session reruns a step its repair could not finish.
  private stillStuckAfterRepair(): StuckStep | null {
    const repaired = this.repaired;
    this.repaired = null;
    if (repaired === null) return null;
    const log = readProgressLog(this.target.number);
    const chunk = nextChunk(log);
    if (chunk === null || checkedStepCount(log ?? '') > repaired.checked)
      return null;
    this.tail.push(
      `implement failed: ${stepLabel(repaired)} is still unchecked after its repair session`,
    );
    return { chunk, checked: repaired.checked, planUnavailable: false };
  }

  private async runChunk(): Promise<'progressed' | 'finished' | StuckStep> {
    const { number } = this.target;
    const before = readProgressLog(number);
    const chunk = nextChunk(before);
    if (chunk === null) return 'finished';
    const { step, text } = chunkStep(chunk);
    announceStep(this.handle, 'implement', step, text);
    const checked = checkedStepCount(before ?? '');
    if ((await this.fetchPlan()) !== null) {
      return { chunk, checked, planUnavailable: true };
    }
    const spec = implementSession(this.target, chunk);
    const watch = InstalledPayloadWatch.start('implement');
    const code = await runSession(spec, this.tail, this.handle);
    recordInstalledChecks(this.handle, this.target, watch.finish());
    recordExitCode(code, `${spec.agent} chunk ${chunk.index}`, this.tail);
    if (code === null) {
      this.tail.push(
        `implement failed: chunk ${chunk.index} was stopped before it finished, so a step it checked is not trusted`,
      );
      return { chunk, checked, planUnavailable: false };
    }
    if (madeProgress(before, readProgressLog(number))) return 'progressed';
    this.tail.push(
      `implement failed: chunk ${chunk.index} checked no new step in the progress log`,
    );
    return { chunk, checked, planUnavailable: false };
  }
}

function gaveUpLine(
  result: Extract<
    RepairLoopResult<StuckStep, ImplementStop>,
    { end: 'gave-up' }
  >,
): string {
  return `implement failed: ${stepLabel(result.failure)} is still unchecked after ${repairsGivenUpAfter(result.reason)}`;
}

export async function implementTarget(
  target: Issue,
  tail: string[],
  handle: SessionHandle,
): Promise<boolean> {
  try {
    const result = await runRepairLoop(
      new ImplementStage(target, tail, handle),
    );
    if (result.end === 'gave-up') {
      tail.push(gaveUpLine(result));
      recordBlocker(handle, target.number, {
        kind: 'gave-up',
        at: stuckPoint(result.failure),
      });
    }
    return result.end === 'finished' && result.passed;
  } catch (error) {
    tail.push(`implement failed: ${errorMessage(error)}`);
    return false;
  }
}

function removeStaleSummary(issue: number): void {
  rmSync(summaryPath(issue), { force: true });
}

// The summary is informational: a missing one never fails the target.
export async function summarizeTarget(
  target: Issue,
  tail: string[],
  handle: SessionHandle,
): Promise<void> {
  try {
    removeStaleSummary(target.number);
  } catch (error) {
    tail.push(`could not remove the summary file: ${errorMessage(error)}`);
  }
  const code = await runSession(
    summarizeSession(target, reviewBaseOf(handle)),
    tail,
    handle,
  );
  recordExitCode(code, 'summarize session', tail);
  if (!existsSync(summaryPath(target.number))) {
    tail.push('summarize session wrote no summary file');
  }
}
