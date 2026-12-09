import { rmSync } from 'node:fs';
import type { AgentName } from '../../../lib/yaawn-agents.js';
import { errorMessage } from '../../../lib/yaawn-errors.js';
import {
  type Issue,
  isDone,
  issueRefs,
  resolveTargets,
} from '../../../lib/yaawn-issues.js';
import { abortLeftoverMerge } from '../../../lib/yaawn-main-merge.js';
import { isPrototype } from '../../../lib/yaawn-worktree-names.js';
import {
  type SessionKind,
  agentToolFailure,
  readLaneTimeouts,
  readReviewSettings,
  readStageAgents,
  sessionAgent,
  stagesByAgent,
} from './agent.js';
import { implementTarget, summarizeTarget } from './implement-stage.js';
import { keepAwakeWhileRunning, printWalkAwayBanner } from './keep-awake.js';
import { printFailures } from './lane-output.js';
import { type LaneSession, laneMetricsPath } from './metrics.js';
import {
  type OpenWork,
  openWorkOf,
  parseUncheckedSteps,
  readProgressLog,
} from './progress-log.js';
import { snapshotFingerprint, treeSnapshot } from './review-diff.js';
import {
  type FixCounts,
  readReviewReport,
  turnFindingMarks,
  turnFixCounts,
} from './review-report.js';
import {
  ReviewBase,
  type ReviewStart,
  fixTarget,
  resumeReview,
  reviewPerspective,
  skipReview,
  startReview,
} from './review-stage.js';
import {
  type ReviewEnd,
  type ReviewState,
  changedAfterReviewWarning,
  readReviewState,
  restartWarning,
  writeReviewState,
} from './review-state.js';
import {
  type ChangeFound,
  type ReviewEnding,
  type ReviewRun,
  type ReviewSettings,
  type ReviewTurnSteps,
  endingText,
  runReviewCycles,
} from './review-turns.js';
import { reportFinalResult } from './run-result.js';
import type { InstalledCheck } from './installed-changes.js';
import type { ReviewTurn, YaawnDefect } from './session-files.js';
import type { FixTurn, ReviewedTurn, SessionHandle } from './session-specs.js';
import { noteReviewAtLaunch, noteReviewStored } from './session-usage.js';
import {
  announceFinding,
  announceFix,
  announceReviewTurn,
  announceStage,
  announceStep,
  announceUnblock,
  stopSessionOnShutdown,
} from './sessions.js';
import {
  type StageProgress,
  StageRecorder,
  notRunReasons,
  openStepsNote,
  stopNotes,
  targetSkipped,
} from './stage-progress.js';
import { STAGES, type Stage } from './stages.js';
import { laneResultPath } from './targets.js';
import { type Blocker, isOutsideBlocker, recordBlocker } from './unblock.js';
import {
  verificationConfigured,
  verificationPending,
  verifyTarget,
} from './verify-stage.js';

// Runs a lane's targets one at a time through their stages.

export type RunState = 'pending' | 'running' | 'done' | 'failed' | 'skipped';

export interface RunOutcome {
  states: Map<number, RunState>;
  usage: Map<number, LaneSession[]>;
  progress: Map<number, StageProgress>;
  outOfIssue: Map<number, string[]>;
  yaawnDefects: Map<number, YaawnDefect[]>;
  installedChanges: Map<number, InstalledCheck[]>;
  // Per failed target, and per target skipped after an outside cause or a
  // stage that could not start: what the Developer must unblock.
  blockers: Map<number, Blocker>;
  prototypes: Set<number>;
  // Per target that started a stage: the stage it is in, or last was.
  lastStages: Map<number, Stage>;
}

// One target's pass through its stages: the output tail every stage appends
// to, the lane's session handle, and the stage progress the result renders.
interface TargetLane {
  issue: number;
  tail: string[];
  handle: SessionHandle;
  stages: StageRecorder;
}

interface StageFailure {
  line: string;
  blocker: Blocker;
}

// A stage whose agent is not ready never starts: the whole run stops there.
class StageNotStarted extends Error {}

// Re-checked at every stage start, so an agent signed out or uninstalled
// since the pre-flight stops the run instead of failing each session. Local
// signals only: the auth smoke runs at pre-flight.
async function stageAgentFailure(
  stage: SessionKind,
): Promise<StageFailure | null> {
  let agent: AgentName;
  try {
    agent = sessionAgent(stage);
  } catch (error) {
    return {
      line: `${stage} stage not started: ${errorMessage(error)}`,
      blocker: { kind: 'stage-failed', stage },
    };
  }
  const failure = await agentToolFailure(agent);
  return failure === null
    ? null
    : {
        line: `${stage} stage not started: agent ${agent} not ready — ${failure}`,
        blocker: { kind: 'agent-not-ready', stage, agent },
      };
}

async function startStage(stage: SessionKind, lane: TargetLane): Promise<void> {
  const failure = await stageAgentFailure(stage);
  if (failure !== null) {
    lane.tail.push(failure.line);
    printFailures([failure.line]);
    recordBlocker(lane.handle, lane.issue, failure.blocker);
    lane.stages.notStarted(stage);
    throw new StageNotStarted(failure.line);
  }
  lane.stages.start(stage);
  announceStage(lane.handle, stage);
}

// The final state of a stage that stopped on open steps: how many steps the
// progress log still lists unchecked. Fails closed to a generic note, so no
// path or parser message reaches the stage row.
function openStepsStopNote(issue: number): string {
  let log: string | null;
  try {
    log = readProgressLog(issue);
  } catch {
    return stopNotes.progressLogUnreadable;
  }
  const open = log === null ? 0 : parseUncheckedSteps(log).length;
  return open > 0 ? openStepsNote(open) : stopNotes.seeUnblockLine;
}

// The implement stage's work as the lane starts; an unreadable log counts as
// a plan step, so a stored review is never continued on changed code.
function openWorkAtStart(issue: number): OpenWork {
  try {
    return openWorkOf(readProgressLog(issue));
  } catch {
    return { open: true, planStep: true };
  }
}

// The summarize stage's one step: the run, not the session, names it.
const summaryStep = 'writing the change summary';

// One bullet per finding of the fix turn, under its fix line.
function announceFindings(handle: SessionHandle, issue: number, numbers: number[]): void {
  try {
    turnFindingMarks(readReviewReport(issue), numbers).forEach(({ finding, text }) =>
      announceFinding(handle, finding, text),
    );
  } catch {
    // The bullets only show progress: an unreadable report leaves the fix
    // line without them, and the fix stage's own report check names it.
  }
}

async function runTarget(target: Issue, lane: TargetLane): Promise<boolean> {
  const { tail, handle } = lane;
  const work = openWorkAtStart(target.number);
  await startStage('implement', lane);
  const implemented = await implementTarget(target, tail, handle);
  if (!implemented || !isDone(target.number)) {
    lane.stages.stop(openStepsStopNote(target.number));
    return false;
  }
  await startStage('summarize', lane);
  announceStep(handle, 'summarize', 1, summaryStep);
  await summarizeTarget(target, tail, handle);
  // Prototypes skip the review: throwaway code carries no code-quality
  // requirements, so a review would be wasted effort.
  if (isPrototype(target.labels)) {
    lane.stages.skip(['review', 'fix', 'verify'], notRunReasons.prototype);
    return true;
  }
  if (!(await reviewAndFix(target, lane, work))) return false;
  // A project without verification commands skips the stage and its record.
  if (!verificationConfigured()) {
    lane.stages.skip(['verify'], notRunReasons.noVerification);
    return true;
  }
  return runVerify(target, lane);
}

async function runVerify(target: Issue, lane: TargetLane): Promise<boolean> {
  await startStage('verify', lane);
  return verifyTarget(target, lane.tail, lane.handle);
}

// The lane's side of a review turn: each review and fix starts its stage
// again and announces its turn with the configured cycles, and a stop
// records its note on the stage it stopped in. A fresh
// review clears an earlier run's reports when it starts; a continued one
// keeps them. Every turn diffs against the review's one base.
class LaneReviewSteps implements ReviewTurnSteps {
  private readonly target: Issue;
  private readonly lane: TargetLane;
  private readonly begin: () => ReviewStart | null;
  private readonly cycles: number;
  private readonly fresh: boolean;
  private readonly base: ReviewBase;

  constructor(target: Issue, lane: TargetLane, stored: ReviewState | null, cycles: number) {
    this.target = target;
    this.lane = lane;
    this.cycles = cycles;
    this.fresh = stored === null;
    const { tail, handle } = lane;
    // A stored position is only written once the review found a change.
    this.base = new ReviewBase(handle, stored !== null);
    this.begin =
      stored === null
        ? () => startReview(target, tail, handle, this.base)
        : () => resumeReview(target, tail, handle, this.base);
  }

  async findChange(): Promise<ChangeFound> {
    await startStage('review', this.lane);
    const start = this.begin();
    if (start === null) {
      this.stop(this.reviewStopNote());
      return 'failed';
    }
    return start === 'review' ? 'change' : 'no change';
  }

  snapshot(): string | null {
    try {
      return snapshotFingerprint(treeSnapshot());
    } catch (error) {
      this.lane.tail.push(`review failed: ${errorMessage(error)}`);
      return this.stop(stopNotes.seeUnblockLine);
    }
  }

  async review(turn: ReviewTurn): Promise<ReviewedTurn | null> {
    // After a fix turn, the lane is back in the review stage.
    if (this.lane.stages.stage !== 'review') await startStage('review', this.lane);
    const { tail, handle } = this.lane;
    announceReviewTurn(handle, turn, this.cycles);
    const reviewed = await reviewPerspective(this.target, turn, tail, handle, this.base);
    return reviewed ?? this.stop(this.reviewStopNote());
  }

  async fix(turn: FixTurn): Promise<FixCounts | null> {
    const { tail, handle } = this.lane;
    announceFix(handle, turn.numbers.length, turn.blockingNumbers.length);
    await startStage('fix', this.lane);
    announceReviewTurn(handle, turn, this.cycles);
    announceFindings(handle, this.target.number, turn.numbers);
    if (!(await fixTarget(this.target, turn, tail, handle, this.base)))
      return this.stop(openStepsStopNote(this.target.number));
    try {
      return turnFixCounts(readReviewReport(this.target.number), turn.numbers);
    } catch (error) {
      tail.push(`fix failed: ${errorMessage(error)}`);
      return this.stop(stopNotes.noReviewReport);
    }
  }

  // A position that cannot be stored fails the review (fail closed).
  save(state: ReviewState): boolean {
    try {
      writeReviewState(this.target.number, state);
      noteReviewStored(this.target.number, this.fresh);
      return true;
    } catch (error) {
      this.lane.tail.push(
        `review failed: could not store the review's position: ${errorMessage(error)}`,
      );
      this.stop(stopNotes.seeUnblockLine);
      return false;
    }
  }

  // A listing that failed recorded why as the target's blocker; every other
  // failed review keeps the run's general note.
  private reviewStopNote(): string {
    const blocker = this.lane.handle.blockers.get(this.target.number);
    if (blocker?.kind === 'unlistable-files') return stopNotes.unlistableFiles;
    if (blocker?.kind === 'review-listing-failed') return stopNotes.changeNotListed;
    return stopNotes.noReviewReport;
  }

  private stop(note: string): null {
    this.lane.stages.stop(note);
    return null;
  }
}

function reviewEndLine(run: Extract<ReviewRun, { kind: 'ended' }>, cycles: number): string {
  return `review ended: ${endingText(run.ending)} (${run.cyclesRun} of ${cycles} cycle(s) run)`;
}

// The position an earlier run stored, or null to review from cycle 1. A
// position the run cannot trust, or an earlier run's report without one,
// restarts the review with one warning: more review, never less (Design
// Decision 48).
function storedReviewPosition(issue: number): ReviewState | null {
  const stored = readReviewState(issue);
  if (stored.kind === 'valid') return stored.state;
  const warning = restartWarning(issue, stored);
  if (warning !== null) console.log(`WARN ${warning}`);
  return null;
}

// The implement stage worked a plan step in this run, or any step after
// the review had ended: the code changed since the stored review saw it.
const changedSinceReview = ({ end }: ReviewState, work: OpenWork): boolean =>
  work.open && (work.planStep || end !== null);

// A review that ended with every perspective switched off reviewed
// nothing: once the settings switch one on, it no longer stands.
const switchedOnSince = ({ end }: ReviewState, { perspectives }: ReviewSettings): boolean =>
  end?.ending.kind === 'switched off' && perspectives.length > 0;

// A stored review covers the code as its turns saw it, with the
// perspectives switched on then. When the code changed since, the review
// starts again from cycle 1 with one warning — more review, never less
// (Design Decision 48); so it does once a perspective is switched on after
// a review that ended with all of them off. Only the fix steps a stopped
// fix turn left open keep the position: its fix goes on where it stopped.
function reviewPositionAfter(
  issue: number,
  work: OpenWork,
  settings: ReviewSettings,
): ReviewState | null {
  const stored = storedReviewPosition(issue);
  if (stored === null) return null;
  if (changedSinceReview(stored, work)) {
    console.log(`WARN ${changedAfterReviewWarning(issue)}`);
    return null;
  }
  return switchedOnSince(stored, settings) ? null : stored;
}

// The endings no perspective session ran in, and the reason their rows give.
const notRunEndings: Partial<Record<ReviewEnding['kind'], string>> = {
  'switched off': notRunReasons.switchedOff,
  'nothing to review': notRunReasons.nothingToReview,
};

// The review and fix rows of an ended review. A row this run did not start
// — a continued review whose last turns raised nothing, say — reads from
// the turns an earlier run of the lane stored (Design Decision 48).
function recordReviewRows(stages: StageRecorder, { ending, findingsRaised }: ReviewEnd): void {
  const notRun = notRunEndings[ending.kind];
  if (notRun !== undefined) {
    stages.skip(['review', 'fix'], notRun);
    return;
  }
  stages.ranInEarlierRun(['review']);
  if (findingsRaised) stages.ranInEarlierRun(['fix']);
  else stages.skip(['fix'], notRunReasons.noFindings);
}

// The review runs in cycles of perspective turns, each perspective's
// findings fixed before the next reviews (Design Decisions 40, 43–49). The
// settings are read as they are when the review starts or continues; their
// warnings were printed at run start. With every perspective switched off,
// review and fix are skipped and verify still runs.
async function reviewAndFix(target: Issue, lane: TargetLane, work: OpenWork): Promise<boolean> {
  const settings = readReviewSettings();
  const stored = reviewPositionAfter(target.number, work, settings);
  const steps = new LaneReviewSteps(target, lane, stored, settings.cycles);
  const run = await runReviewCycles(settings, steps, stored);
  if (run.kind === 'failed') return false;
  lane.tail.push(reviewEndLine(run, settings.cycles));
  recordReviewRows(lane.stages, run);
  if (run.ending.kind === 'switched off') {
    if (stored === null) skipReview(target, lane.tail);
    return true;
  }
  if (isDone(target.number)) return true;
  lane.stages.stop(openStepsStopNote(target.number));
  return false;
}

// A target counts as done at launch only when its review stored its ending
// too: a failed review leaves every progress step checked but no ending,
// and such a target must be rerun, not skipped — as must one whose review
// ended with every perspective switched off, once one is switched on. An
// earlier run's report without a stored position, or a position that
// contradicts the report, is reviewed again. Prototypes skip the review, so
// their progress log alone decides.
export function alreadyDone(target: Issue): boolean {
  if (!isDone(target.number)) return false;
  if (isPrototype(target.labels)) return true;
  const stored = readReviewState(target.number);
  return (
    stored.kind === 'valid' &&
    stored.state.end !== null &&
    !switchedOnSince(stored.state, readReviewSettings())
  );
}

// The bookkeeping of one ordered run: each target's state, stage recorder,
// and blocker. A target done at launch reruns at most its verify stage.
class TargetRuns {
  readonly states: Map<number, RunState>;
  private readonly recorders: Map<number, StageRecorder>;
  private readonly blockers = new Map<number, Blocker>();
  private readonly prototypes: Set<number>;
  private readonly handle: SessionHandle;

  constructor(ordered: Issue[], handle: SessionHandle) {
    this.handle = handle;
    this.prototypes = new Set(
      ordered
        .filter((issue) => isPrototype(issue.labels))
        .map((issue) => issue.number),
    );
    this.states = new Map<number, RunState>(
      ordered.map((issue) => [
        issue.number,
        alreadyDone(issue) ? 'done' : 'pending',
      ]),
    );
    this.recorders = new Map(
      ordered.map((issue) => [issue.number, new StageRecorder()]),
    );
    [...this.states]
      .filter(([, state]) => state === 'done')
      .forEach(([issue]) =>
        this.stagesOf(issue).skip(STAGES, notRunReasons.alreadyDone),
      );
  }

  // A target skipped because the run stopped carries the stop's blocker.
  skip(issue: number, why: string, blocker?: Blocker): void {
    this.setState(issue, 'skipped');
    this.stagesOf(issue).skip(STAGES, targetSkipped(why));
    if (blocker) this.recordBlockerAndAnnounceFirst(issue, blocker);
  }

  // The blocker that stops the run — an outside cause, or a stage that could
  // not start — or null to go on. Any other error propagates unchanged.
  async track(target: Issue, stages: typeof runTarget): Promise<Blocker | null> {
    this.setState(target.number, 'running');
    const lane: TargetLane = {
      issue: target.number,
      tail: [],
      handle: this.handle,
      stages: this.stagesOf(target.number),
    };
    let succeeded = false;
    let notStarted = false;
    try {
      succeeded = await stages(target, lane);
    } catch (error) {
      if (!(error instanceof StageNotStarted)) throw error;
      notStarted = true;
    }
    lane.stages.finish(succeeded);
    this.setState(target.number, succeeded ? 'done' : 'failed');
    return this.runStop(target.number, succeeded, notStarted);
  }

  outcome(): RunOutcome {
    const progress = new Map(
      [...this.recorders].map(([issue, recorder]) => [
        issue,
        recorder.progress,
      ]),
    );
    const lastStages = new Map(
      [...this.recorders].flatMap(([issue, recorder]) =>
        recorder.stage === null ? [] : [[issue, recorder.stage] as const],
      ),
    );
    return {
      states: this.states,
      usage: this.handle.usage,
      progress,
      outOfIssue: this.handle.outOfIssue,
      yaawnDefects: this.handle.yaawnDefects,
      installedChanges: this.handle.installedChanges,
      blockers: this.blockers,
      prototypes: this.prototypes,
      lastStages,
    };
  }

  // A failed target ends with its blocker; an outside cause the handle met
  // wins over the failure line a stage recorded after it.
  private runStop(
    issue: number,
    succeeded: boolean,
    notStarted: boolean,
  ): Blocker | null {
    const { outsideCause } = this.handle;
    const outside: Blocker | null = outsideCause
      ? { kind: 'outside', cause: outsideCause }
      : null;
    if (succeeded) return outside;
    const fallback: Blocker = {
      kind: 'stage-failed',
      stage: this.failedStage(issue),
    };
    const blocker = outside ?? this.handle.blockers.get(issue) ?? fallback;
    this.recordBlockerAndAnnounceFirst(issue, blocker);
    return notStarted || isOutsideBlocker(blocker) ? blocker : null;
  }

  // Records the target's blocker and, for the lane's first blocker only,
  // prints the `yaawn-unblock:` marker. Targets run in order, so the first
  // blocker is the first To-unblock line of the lane's result: it names what
  // stopped the lane, long before the final result prints any agent text.
  private recordBlockerAndAnnounceFirst(issue: number, blocker: Blocker): void {
    const first = this.blockers.size === 0;
    this.blockers.set(issue, blocker);
    if (first) announceUnblock(this.handle, blocker);
  }

  private failedStage(issue: number): Stage {
    return this.stagesOf(issue).stage ?? 'implement';
  }

  private setState(issue: number, state: RunState): void {
    this.states.set(issue, state);
    console.log(`#${issue} ${state}`);
  }

  private stagesOf(issue: number): StageRecorder {
    return this.recorders.get(issue) ?? new StageRecorder();
  }
}

// One session at a time, in dependency order. A failed target skips its
// dependents; independent targets still run. A stage that could not start,
// or a cause outside the project, stops the run: every target still
// pending, or done but with its verification pending, is skipped and ends
// with the same To-unblock line. Stage markers carry the lane issue, which
// the parent matches exactly.
export async function runInOrder(
  ordered: Issue[],
  handle: SessionHandle,
): Promise<RunOutcome> {
  const runs = new TargetRuns(ordered, handle);
  const { states } = runs;
  let stop: Blocker | null = null;
  for (const target of ordered) {
    if (stop) {
      const state = states.get(target.number);
      if (state === 'pending' || (state === 'done' && verificationPending(target)))
        runs.skip(target.number, 'run stopped', stop);
      continue;
    }
    if (states.get(target.number) === 'done') {
      // Implemented and reviewed already: a failed, interrupted, or stale
      // verification reruns only the verify stage, from command 1 with a
      // fresh fix budget.
      if (verificationPending(target))
        stop = await runs.track(target, runVerify);
      continue;
    }
    // Only a blocker that is a target of this run gates it: pre-flight already
    // dropped every lane an open blocker outside the run holds back.
    const openBlockers = target.blockedBy.filter(
      (blocker) => states.has(blocker) && states.get(blocker) !== 'done',
    );
    if (openBlockers.length > 0) {
      runs.skip(target.number, `blocked by ${issueRefs(openBlockers)}`);
      continue;
    }
    stop = await runs.track(target, runTarget);
  }
  return runs.outcome();
}

// A merge a stopped lane left in progress in the lane's worktree (the
// working directory) is aborted before the first target runs. One the run
// cannot abort stops the lane: no session may start on a conflicted tree.
function abortMergeLeftInProgress(parent: number): boolean {
  const leftover = abortLeftoverMerge({
    worktree: process.cwd(),
    issue: parent,
  });
  if (leftover.kind === 'failed') {
    printFailures([
      `lane not started: a merge an earlier run left in progress could not be aborted: ${leftover.reason}`,
    ]);
    return false;
  }
  if (leftover.kind === 'aborted')
    console.log('WARN aborted a merge an earlier run of this lane left in progress');
  return true;
}

// An incomplete stage setup fails closed before any side effect, so no
// session starts on a guessed agent.
export async function run(parent: number): Promise<boolean> {
  const stageAgents = readStageAgents();
  if (!stageAgents.ok) {
    printFailures([stageAgents.failure]);
    return false;
  }
  const { agents } = stageAgents;
  if (!abortMergeLeftInProgress(parent)) return false;
  rmSync(laneResultPath(parent), { force: true });
  // A resumed run must not report an earlier run's usage.
  rmSync(laneMetricsPath(parent), { force: true });
  const ordered = await resolveTargets(parent);
  // Before any session: the review turns an earlier run stored stay out of
  // this run's metrics line.
  ordered.forEach(({ number }) => noteReviewAtLaunch(number));
  await keepAwakeWhileRunning();
  printWalkAwayBanner([...stagesByAgent(agents).keys()]);
  const { timeouts, warnings } = readLaneTimeouts();
  [...warnings, ...readReviewSettings().warnings].forEach((warning) =>
    console.log(`WARN ${warning}`),
  );
  const handle: SessionHandle = {
    laneAgent: agents.implement,
    laneIssue: parent,
    usage: new Map(),
    current: null,
    inFlight: null,
    timeouts,
    stop: new AbortController(),
    outOfIssue: new Map(),
    yaawnDefects: new Map(),
    installedChanges: new Map(),
    blockers: new Map(),
  };
  const releaseShutdownWatch = stopSessionOnShutdown(handle);
  let outcome: RunOutcome;
  try {
    outcome = await runInOrder(ordered, handle);
  } finally {
    releaseShutdownWatch();
  }
  reportFinalResult(parent, outcome, agents.implement);
  return [...outcome.states.values()].every((state) => state === 'done');
}
