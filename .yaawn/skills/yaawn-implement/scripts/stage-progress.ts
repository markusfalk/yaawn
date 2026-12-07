import { STAGES, type Stage } from './stages.js';

// One target's stage progress, recorded as its stages run: how each stage
// that ran ended, or why a stage never ran. A stage the run deliberately
// stopped in keeps a short final note.

export type StageStatus =
  | { ran: true; outcome: 'unresolved' | 'passed' | 'failed'; note?: string }
  | { ran: false; reason: string };

export type StageProgress = Map<Stage, StageStatus>;

export const notRunReasons = {
  prototype: 'prototypes skip review, fix, and verify',
  noVerification: 'no verification commands configured',
  noFindings: 'no findings',
  nothingToReview: 'nothing to review',
  switchedOff: 'every perspective is switched off',
  alreadyDone: 'already done at launch',
  agentNotReady: 'stage agent not ready',
  laneFailedBeforeStages: 'lane failed before its first stage',
} as const;

// Run-authored only, so no agent-written text or error message reaches a
// stage row; the result's To-unblock line names what to do.
export const stopNotes = {
  noReviewReport: 'stopped: the review wrote no valid report',
  unlistableFiles: 'stopped: changed file names the review cannot list',
  changeNotListed: 'stopped: the review could not list the change',
  progressLogUnreadable: 'stopped: progress log unreadable',
  seeUnblockLine: 'stopped: see the To-unblock line',
} as const;

export function openStepsNote(open: number): string {
  return `stopped with ${open} unchecked progress-log step(s)`;
}

export function targetSkipped(why: string): string {
  return `target skipped: ${why}`;
}

export function laneFailedIn(stage: Stage): string {
  return `lane failed in ${stage}`;
}

export class StageRecorder {
  readonly progress: StageProgress = new Map();
  private current: Stage | null = null;

  // The stage the target is in, or last was.
  get stage(): Stage | null {
    return this.current;
  }

  start(stage: Stage): void {
    this.current = stage;
    this.progress.set(stage, { ran: true, outcome: 'unresolved' });
  }

  notStarted(stage: Stage): void {
    this.current = stage;
    this.progress.set(stage, { ran: false, reason: notRunReasons.agentNotReady });
  }

  skip(stages: readonly Stage[], reason: string): void {
    stages.forEach((stage) => this.progress.set(stage, { ran: false, reason }));
  }

  // Stages an earlier run of the lane ran and this run did not start, such
  // as the turns of a continued review: their rows read from their
  // artifacts like those of a stage this run ran.
  ranInEarlierRun(stages: readonly Stage[]): void {
    stages
      .filter((stage) => !this.progress.has(stage))
      .forEach((stage) => this.progress.set(stage, { ran: true, outcome: 'unresolved' }));
  }

  // A deliberate stop: the note stays on the stage the target stopped in.
  stop(note: string): void {
    if (this.current === null) return;
    const status = this.progress.get(this.current);
    if (status?.ran) this.progress.set(this.current, { ...status, note });
  }

  // A failed target fails in the stage it stopped in; every stage it started
  // before passed, and the stages after it never ran.
  finish(succeeded: boolean): void {
    STAGES.forEach((stage) => {
      const status = this.progress.get(stage);
      if (status === undefined) {
        if (!succeeded && this.current !== null)
          this.progress.set(stage, { ran: false, reason: laneFailedIn(this.current) });
        return;
      }
      if (status.ran && status.outcome === 'unresolved') {
        const failed = !succeeded && stage === this.current;
        this.progress.set(stage, { ...status, outcome: failed ? 'failed' : 'passed' });
      }
    });
  }
}
