import {
  type GaveUpWording,
  type RecordedCause,
  type UnblockCall,
  unblockNote,
  unblockText,
} from './failure-causes.js';
import { namedFiles, plainText } from './result-text.js';
import {
  type RepairReviewStage,
  type RepairStatus,
  type RepairVerdict,
  wholeChangePass,
} from './session-files.js';
import { type OutsideCause, outsideUnblockCall } from './session-retry.js';
import type { SessionHandle } from './session-specs.js';
import type { FailureNote, Stage, StageLabel } from './stages.js';

// What stopped a failed target, and the one run-written line that tells the
// Developer how to unblock it. Every agent- or command-derived part of the
// line is data: one plain line, capped, so the action at its end survives.

// Where a stage stuck.
export type StuckPoint =
  | { readonly kind: 'plan-step'; readonly step: number }
  // null: the fix pass names no step number.
  | { readonly kind: 'fix-step'; readonly step: number | null }
  | {
      readonly kind: 'verification-command';
      readonly step: number;
      readonly command: string;
    }
  | {
      readonly kind: 'review-chunk';
      // The perspective's name, from the shipped list.
      readonly perspective: string;
      readonly cycle: number;
      readonly part: ReviewStuckPart;
    }
  | { readonly kind: 'repair-review'; readonly stage: RepairReviewStage };

// A part of a perspective's review, or its whole-change pass.
export type ReviewStuckPart =
  | { readonly index: number; readonly count: number }
  | typeof wholeChangePass;

// A yaawn defect is no outside verdict: it fails only its own target.
type OutsideVerdict = Exclude<
  Extract<RepairStatus, { status: 'outside' }>,
  { cause: 'yaawn defect' }
>;

export type Blocker =
  | { readonly kind: 'outside'; readonly cause: OutsideCause; readonly subject?: string }
  | { readonly kind: 'outside-verdict'; readonly verdict: OutsideVerdict }
  | {
      readonly kind: 'conflict';
      readonly files: readonly string[];
      // The remote default branch the run merged.
      readonly ref: string;
      // Whether the run aborted the merge, so none is left to resolve.
      readonly aborted: boolean;
    }
  | {
      readonly kind: 'weakened-test';
      readonly stage: RepairReviewStage;
      readonly files: readonly string[];
    }
  // Changed files whose names fall outside the review's character set.
  | { readonly kind: 'unlistable-files'; readonly files: readonly string[] }
  // Any other failure of the review's change listing, by its error message.
  | { readonly kind: 'review-listing-failed'; readonly message: string }
  | { readonly kind: 'blocked'; readonly at: StuckPoint }
  | { readonly kind: 'gave-up'; readonly at: StuckPoint }
  // A repair found the cause in an installed yaawn file, which the project
  // cannot repair; the result lists the defects the handle recorded.
  | { readonly kind: 'yaawn-defect'; readonly at: StuckPoint }
  | { readonly kind: 'agent-not-ready'; readonly stage: Stage; readonly agent: string }
  | { readonly kind: 'stage-failed'; readonly stage: Stage }
  | { readonly kind: 'lane-ended'; readonly stage: StageLabel }
  | { readonly kind: 'lane-failed-after-result' };

const unblockLead = '**To unblock:** ';
const maxFieldLength = 150;

function field(text: string): string {
  const plain = plainText(text);
  return plain.length > maxFieldLength
    ? `${plain.slice(0, maxFieldLength)}…`
    : plain;
}

const filesField = (files: readonly string[]): string =>
  field(namedFiles(files.map(plainText)));

const reviewPartName = (part: ReviewStuckPart): string =>
  part === wholeChangePass ? 'whole-change pass' : `part ${part.index} of ${part.count}`;

// Design Decision 35: "the <perspective> review (cycle <c>, part <i> of <n>)".
const reviewStuckName = ({
  perspective,
  cycle,
  part,
}: Extract<StuckPoint, { kind: 'review-chunk' }>): string =>
  `the ${field(perspective)} review (cycle ${cycle}, ${reviewPartName(part)})`;

function stuckPointName(at: StuckPoint): string {
  switch (at.kind) {
    case 'plan-step':
      return `plan step ${at.step}`;
    case 'fix-step':
      return at.step === null ? 'the fix steps' : `fix step ${at.step}`;
    case 'verification-command':
      return `verification command ${at.step} (${field(at.command)})`;
    case 'review-chunk':
      return reviewStuckName(at);
    case 'repair-review':
      return `the ${at.stage} stage's repair review`;
  }
}

function gaveUpWording(at: StuckPoint): GaveUpWording {
  switch (at.kind) {
    case 'plan-step':
      return 'unchecked';
    case 'fix-step':
      return at.step === null ? 'all-unchecked' : 'unchecked';
    case 'verification-command':
      return 'still-fails';
    case 'review-chunk':
    case 'repair-review':
      return 'no-report';
  }
}

// The tool an outside cause names is plain too: a verdict's comes from an
// agent.
function outsideCall(cause: OutsideCause, subject: string | undefined): UnblockCall {
  const plainCause =
    cause.kind === 'undeclared-tool' ? { ...cause, tool: field(cause.tool) } : cause;
  return outsideUnblockCall(plainCause, subject === undefined ? undefined : field(subject));
}

function outsideVerdictCall(verdict: OutsideVerdict): UnblockCall {
  switch (verdict.cause) {
    case 'undeclared tool':
      return outsideCall({ kind: 'undeclared-tool', tool: verdict.tool }, 'a repair');
    case 'full disk':
      return outsideUnblockCall({ kind: 'full-disk' });
    case 'expired login':
      return { cause: 'agent-login', params: { agent: null } };
  }
}

// Every agent- or command-derived part is sanitized here, before it reaches
// a template.
function blockerCall(blocker: Blocker): UnblockCall {
  switch (blocker.kind) {
    case 'outside':
      return outsideCall(blocker.cause, blocker.subject);
    case 'outside-verdict':
      return outsideVerdictCall(blocker.verdict);
    case 'conflict':
      return {
        cause: 'main-conflict',
        params: {
          files: filesField(blocker.files),
          ref: field(blocker.ref),
          aborted: blocker.aborted,
        },
      };
    case 'weakened-test':
      return {
        cause: 'weakened-test',
        params: { files: filesField(blocker.files), stage: blocker.stage },
      };
    case 'unlistable-files':
      return { cause: 'unlistable-files', params: { files: filesField(blocker.files) } };
    case 'review-listing-failed':
      return { cause: 'review-listing-failed', params: { message: field(blocker.message) } };
    case 'blocked':
      return { cause: 'blocked-step', params: { point: stuckPointName(blocker.at) } };
    case 'gave-up':
      return {
        cause: 'gave-up',
        params: { point: stuckPointName(blocker.at), wording: gaveUpWording(blocker.at) },
      };
    case 'yaawn-defect':
      return { cause: 'yaawn-defect', params: { point: stuckPointName(blocker.at) } };
    case 'agent-not-ready':
      return {
        cause: 'agent-not-ready',
        params: { stage: blocker.stage, agent: field(blocker.agent) },
      };
    case 'stage-failed':
      return { cause: 'unknown', params: { where: 'stage-failed', stage: blocker.stage } };
    case 'lane-ended':
      return { cause: 'unknown', params: { where: 'lane-ended', stage: blocker.stage } };
    case 'lane-failed-after-result':
      return { cause: 'unknown', params: { where: 'after-result' } };
  }
}

// The cause id a failure path hands on: the same one its To-unblock line
// names.
export const blockerCause = (blocker: Blocker): RecordedCause =>
  blockerCall(blocker).cause;

// The To-unblock text as its two parts, the cause and the hint, for the
// launcher's failed line: built apart, never split out of the joined text.
export const unblockLineNote = (blocker: Blocker): FailureNote =>
  unblockNote(blockerCall(blocker));

export const unblockLine = (blocker: Blocker): string =>
  `${unblockLead}${unblockText(blockerCall(blocker))}`;

// A cause outside the project: the lane's remaining targets would meet it
// too, so they are not run. A yaawn defect is tied to its target's path, so
// the remaining targets still run.
export const isOutsideBlocker = (blocker: Blocker): boolean =>
  blocker.kind === 'outside' || blocker.kind === 'outside-verdict';

// The blocker a repair verdict that ends the stage names, or null.
export function verdictBlocker(
  verdict: RepairVerdict,
  at: StuckPoint,
): Blocker | null {
  if (verdict.status === 'blocked') return { kind: 'blocked', at };
  if (verdict.status === 'outside' && verdict.cause === 'yaawn defect')
    return { kind: 'yaawn-defect', at };
  if (verdict.status === 'outside') return { kind: 'outside-verdict', verdict };
  return null;
}

// Called where a stage fails, next to its failure line. The first blocker a
// target records is what stopped it; a later one is a consequence.
export function recordBlocker(
  handle: SessionHandle,
  issue: number,
  blocker: Blocker | null,
): void {
  if (blocker === null || handle.blockers.has(issue)) return;
  handle.blockers.set(issue, blocker);
}
