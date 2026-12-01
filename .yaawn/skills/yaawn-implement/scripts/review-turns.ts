import type { ReviewPerspective } from '../../../lib/yaawn-review-perspectives.js';
import type { FixCounts } from './review-report.js';
import type { ReviewEnd, ReviewState, StoredTurn } from './review-state.js';
import type { ReviewTurn } from './session-files.js';
import type { FixTurn, ReviewedTurn } from './session-specs.js';
import { notRunReasons } from './stage-progress.js';

// The review's cycles: per cycle every switched-on perspective takes its
// turn in list order — its review, then the fix of what it raised — until a
// cycle raises nothing, the configured cycles ran, or nothing changed since
// every perspective last reviewed (Design Decisions 43–47). The position is
// stored after every step, so a relaunch continues at the first turn that
// is not finished (Design Decision 48).

export type ChangeFound = 'change' | 'no change' | 'failed';

// What a turn needs from the lane; null, false, or "failed" means the lane
// stopped and recorded why.
export interface ReviewTurnSteps {
  findChange(): Promise<ChangeFound>;
  // The fingerprint of the reviewed files as they are now.
  snapshot(): string | null;
  review(turn: ReviewTurn): Promise<ReviewedTurn | null>;
  fix(turn: FixTurn): Promise<FixCounts | null>;
  save(state: ReviewState): boolean;
}

// The settings as they are when the review starts or continues.
export interface ReviewSettings {
  perspectives: ReviewPerspective[];
  cycles: number;
}

export type ReviewEnding =
  | { kind: 'clean' }
  | { kind: 'configured' }
  | { kind: 'unchanged'; rejected: number }
  | { kind: 'nothing to review' }
  | { kind: 'switched off' };

export type ReviewRun = { kind: 'failed' } | ({ kind: 'ended' } & ReviewEnd);

interface TurnOutcome {
  raised: boolean;
  rejected: number;
}

const failed: ReviewRun = { kind: 'failed' };

const ended = (end: ReviewEnd): ReviewRun => ({ kind: 'ended', ...end });

// Run-written only: the rejected count is the run's own number, so no
// session text reaches the ending.
export function endingText(ending: ReviewEnding): string {
  switch (ending.kind) {
    case 'clean':
      return 'clean';
    case 'configured':
      return 'at the configured number';
    case 'unchanged':
      return `nothing changed since the last review, ${ending.rejected} findings rejected`;
    case 'nothing to review':
      return notRunReasons.nothingToReview;
    case 'switched off':
      return notRunReasons.switchedOff;
  }
}

// A turn's outcome as the cycle ending needs it.
const outcomeOf = ({ numbers, rejected }: StoredTurn): TurnOutcome => ({
  raised: numbers.length > 0,
  rejected,
});

const sumOutcomes = (outcomes: TurnOutcome[]): TurnOutcome => ({
  raised: outcomes.some(({ raised }) => raised),
  rejected: outcomes.reduce((sum, { rejected }) => sum + rejected, 0),
});

const freshState = (cycles: number): ReviewState => ({
  version: 1,
  cycles,
  cycle: 1,
  turns: [],
  end: null,
});

// The highest cycle in which a turn finished: the cycles a review run ran
// before it ends outside a cycle.
const finishedCycles = ({ turns }: ReviewState): number =>
  Math.max(0, ...turns.filter(({ finished }) => finished).map(({ cycle }) => cycle));

const sameTurn = (left: StoredTurn, right: StoredTurn): boolean =>
  left.perspective === right.perspective && left.cycle === right.cycle;

// A turn replaces its own earlier step in place, or joins the end.
const withTurn = (turns: StoredTurn[], turn: StoredTurn): StoredTurn[] =>
  turns.some((stored) => sameTurn(stored, turn))
    ? turns.map((stored) => (sameTurn(stored, turn) ? turn : stored))
    : [...turns, turn];

const emptyTurn = (
  { perspective, cycle }: ReviewTurn,
  snapshot: string,
): Omit<StoredTurn, 'state' | 'finished'> => ({
  perspective: perspective.id,
  cycle,
  parts: 0,
  blocking: 0,
  nonBlocking: 0,
  applied: 0,
  rejected: 0,
  numbers: [],
  blockingNumbers: [],
  fixLinesBefore: [],
  snapshot,
});

const startedTurn = (turn: ReviewTurn, snapshot: string): StoredTurn => ({
  ...emptyTurn(turn, snapshot),
  state: 'started',
  finished: false,
});

const satOutTurn = (turn: ReviewTurn, snapshot: string): StoredTurn => ({
  ...emptyTurn(turn, snapshot),
  state: 'sat out',
  finished: true,
});

// A review that raised nothing finishes its turn; one with findings waits
// for its fix.
const reviewedTurn = (reviewed: ReviewedTurn, snapshot: string): StoredTurn => ({
  ...emptyTurn(reviewed, snapshot),
  state: reviewed.nothingToJudge ? 'nothing to judge' : 'reviewed',
  parts: reviewed.parts,
  blocking: reviewed.raised.blocking,
  nonBlocking: reviewed.raised.nonBlocking,
  numbers: reviewed.numbers,
  blockingNumbers: reviewed.blockingNumbers,
  fixLinesBefore: reviewed.fixLinesBefore,
  finished: reviewed.numbers.length === 0,
});

const lookedAtFiles = ({ state }: StoredTurn): boolean =>
  state === 'reviewed' || state === 'nothing to judge';

// Stores the review's end with its turns; failed when it cannot be stored.
function endWith(
  state: ReviewState,
  steps: ReviewTurnSteps,
  ending: ReviewEnding,
  cyclesRun: number,
): ReviewRun {
  const findingsRaised = state.turns.some(({ numbers }) => numbers.length > 0);
  const end: ReviewEnd = { ending, cyclesRun, findingsRaised };
  return steps.save({ ...state, end }) ? ended(end) : failed;
}

// One review's cycles from a stored position. A perspective's snapshot is
// taken when it starts a review, so it sits out only while the reviewed
// files are as it saw them; a relaunch restores each perspective's latest.
class ReviewCycles {
  private readonly lastReviewed = new Map<string, string>();
  private readonly perspectives: ReviewPerspective[];
  private readonly cycles: number;
  private readonly steps: ReviewTurnSteps;
  private state: ReviewState;

  constructor({ perspectives, cycles }: ReviewSettings, steps: ReviewTurnSteps, state: ReviewState) {
    this.perspectives = perspectives;
    this.cycles = cycles;
    this.steps = steps;
    this.state = state;
    state.turns
      .filter(lookedAtFiles)
      .forEach(({ perspective, snapshot }) => this.lastReviewed.set(perspective, snapshot));
  }

  // A session may write over the stored position while its turn runs, so
  // a stopped review stores the run's own position once more.
  async run(): Promise<ReviewRun> {
    const run = await this.runCycles();
    if (run.kind === 'failed') this.steps.save(this.state);
    return run;
  }

  private async runCycles(): Promise<ReviewRun> {
    for (let cycle = this.state.cycle; ; cycle += 1) {
      this.state = { ...this.state, cycle };
      if (!(await this.runCycle(cycle))) return failed;
      const ending = this.cycleEnding(cycle);
      if (ending === 'failed') return failed;
      if (ending !== 'next cycle') return endWith(this.state, this.steps, ending, cycle);
    }
  }

  // False when a turn stopped the lane. A turn the cycle finished before a
  // relaunch is not run again.
  private async runCycle(cycle: number): Promise<boolean> {
    for (const perspective of this.perspectives) {
      const stored = this.storedTurn(perspective, cycle);
      if (stored?.finished) continue;
      if (!(await this.runTurn({ perspective, cycle }, stored))) return false;
    }
    return true;
  }

  // A turn stored as reviewed but not finished goes on at its fix with its
  // stored findings; a started one reviews again.
  private async runTurn(turn: ReviewTurn, stored: StoredTurn | undefined): Promise<boolean> {
    if (stored?.state === 'reviewed') return this.fixTurn(turn, stored);
    const snapshot = this.steps.snapshot();
    if (snapshot === null) return false;
    if (this.unchangedSinceReview(turn.perspective, snapshot))
      return this.record(satOutTurn(turn, snapshot));
    this.lastReviewed.set(turn.perspective.id, snapshot);
    if (!this.record(startedTurn(turn, snapshot))) return false;
    const reviewed = await this.steps.review(turn);
    if (reviewed === null) return false;
    const reviewedStep = reviewedTurn(reviewed, snapshot);
    if (!this.record(reviewedStep)) return false;
    return reviewedStep.finished || this.fixTurn(turn, reviewedStep);
  }

  private async fixTurn(turn: ReviewTurn, stored: StoredTurn): Promise<boolean> {
    const { numbers, blockingNumbers, fixLinesBefore } = stored;
    const counts = await this.steps.fix({ ...turn, numbers, blockingNumbers, fixLinesBefore });
    if (counts === null) return false;
    const { applied, rejected } = counts;
    return this.record({ ...stored, applied, rejected, finished: true });
  }

  // Every step of a turn is stored before the next starts; a position that
  // cannot be stored stops the review rather than pretend progress.
  private record(turn: StoredTurn): boolean {
    this.state = { ...this.state, turns: withTurn(this.state.turns, turn) };
    return this.steps.save(this.state);
  }

  private storedTurn({ id }: ReviewPerspective, cycle: number): StoredTurn | undefined {
    return this.state.turns.find((turn) => turn.perspective === id && turn.cycle === cycle);
  }

  // Every stored turn of the cycle counts, those of an earlier run too.
  private cycleOutcome(cycle: number): TurnOutcome {
    return sumOutcomes(this.state.turns.filter((turn) => turn.cycle === cycle).map(outcomeOf));
  }

  // A cycle that raised findings, but whose fixes changed nothing any
  // perspective reviewed, ends the review rather than starting a cycle in
  // which every perspective would sit out (Design Decision 45).
  private cycleEnding(cycle: number): ReviewEnding | 'next cycle' | 'failed' {
    const outcome = this.cycleOutcome(cycle);
    if (!outcome.raised) return { kind: 'clean' };
    if (cycle >= this.cycles) return { kind: 'configured' };
    const snapshot = this.steps.snapshot();
    if (snapshot === null) return 'failed';
    const everyoneSitsOut = this.perspectives.every((perspective) =>
      this.unchangedSinceReview(perspective, snapshot),
    );
    return everyoneSitsOut ? { kind: 'unchanged', rejected: outcome.rejected } : 'next cycle';
  }

  private unchangedSinceReview({ id }: ReviewPerspective, snapshot: string): boolean {
    return this.lastReviewed.get(id) === snapshot;
  }
}

// With every perspective switched off, or no changed file, no session runs.
// A stored ending is the review's result as it stands; a stored cycle past
// the cycles configured now ends the review at the configured number. A
// fresh review stores its position before the first session.
export async function runReviewCycles(
  settings: ReviewSettings,
  steps: ReviewTurnSteps,
  stored: ReviewState | null = null,
): Promise<ReviewRun> {
  if (stored?.end) return ended(stored.end);
  const state =
    stored === null ? freshState(settings.cycles) : { ...stored, cycles: settings.cycles };
  if (settings.perspectives.length === 0)
    return endWith(state, steps, { kind: 'switched off' }, finishedCycles(state));
  if (state.cycle > settings.cycles)
    return endWith(state, steps, { kind: 'configured' }, finishedCycles(state));
  const change = await steps.findChange();
  if (change === 'failed') return failed;
  if (change === 'no change')
    return endWith(state, steps, { kind: 'nothing to review' }, finishedCycles(state));
  if (!steps.save(state)) return failed;
  return new ReviewCycles(settings, steps, state).run();
}
