import { fill, type Messages, type ReviewPerspective } from '../config/index.js';
import { sanitize } from '../display/index.js';
import type { RunStep } from './log-reader.js';

/** The issue of a logged run; undefined groups the runs without an issue. */
export type IssueKey = number | undefined;

/** "#<issue>", or the "no issue" text for the runs without one. */
export function issueName(issue: IssueKey, messages: Messages): string {
  return issue === undefined ? sanitize(messages.metricsNoIssue) : `#${issue}`;
}

/** The local date and time as YYYY-MM-DD HH:MM. */
export function localMinute(time: number): string {
  const date = new Date(time);
  return `${localDate(time)} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** The local date as YYYY-MM-DD. */
export function localDate(time: number): string {
  const date = new Date(time);
  return `${String(date.getFullYear())}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** A number as at least two digits, zero-padded. */
export function two(value: number): string {
  return String(value).padStart(2, '0');
}

/** The plain-word name of a yaawn pipeline step. */
export function stepNameOf(step: RunStep, messages: Messages): string {
  const names: Readonly<Record<RunStep, string>> = {
    refine: messages.metricsStepRefine,
    design: messages.metricsStepDesign,
    document: messages.metricsStepDocument,
    implement: messages.metricsStepImplement,
    verify: messages.metricsStepVerify,
  };
  return names[step];
}

/** The name of one run of a step: the step's name and the run's local date and time, e.g. "design 2026-11-02 13:00". */
export function stepRunName(
  step: RunStep,
  time: number,
  messages: Messages,
): string {
  return fill(messages.metricsStepRun, {
    step: stepNameOf(step, messages),
    time: localMinute(time),
  });
}

/** What a session label names; label is the raw label made safe for one terminal line. */
export type SessionName =
  | { readonly kind: 'planStep'; readonly step: number }
  | { readonly kind: 'summary' }
  | { readonly kind: 'review'; readonly round: number }
  | { readonly kind: 'fixBlocking' }
  | { readonly kind: 'fixNonBlocking' }
  | { readonly kind: 'verifyFix'; readonly attempt: number }
  | {
      readonly kind: 'perspectiveReview';
      readonly perspective: string;
      readonly cycle: number;
      /** The part of the change it reviewed; undefined for the whole-change pass. */
      readonly part: number | undefined;
    }
  | {
      readonly kind: 'perspectiveFix';
      readonly perspective: string;
      readonly cycle: number;
      readonly fix: PerspectiveFix;
    }
  | { readonly kind: 'other'; readonly label: string }
  | { readonly kind: 'unnamed' };

/** What a perspective's fix session fixed, or the repair review that checked its fix. */
export type PerspectiveFix = 'blocking' | 'nonBlocking' | 'repairReview';

const PERSPECTIVE_FIXES: Readonly<Record<string, PerspectiveFix>> = {
  blocking: 'blocking',
  'non-blocking': 'nonBlocking',
  'repair-review': 'repairReview',
};

const RETRY_SUFFIX = / retry [1-9]\d*$/;
const PLAN_STEP_LABEL = /^overnight-session-(\d+)$/;
const REVIEW_LABEL = /^review-(\d+)$/;
const VERIFY_FIX_LABEL = /^verify-fix-(\d+)$/;
const PERSPECTIVE_REVIEW_LABEL = /^review-([a-z]{1,32})-c(\d+)-(\d+|whole)$/;
const PERSPECTIVE_FIX_LABEL = /^fix-([a-z]{1,32})-c(\d+)-(blocking|non-blocking|repair-review)$/;
const FIXED_LABELS: Readonly<Record<string, SessionName>> = {
  summarize: { kind: 'summary' },
  'fix-session-blocking': { kind: 'fixBlocking' },
  'fix-session-non-blocking': { kind: 'fixNonBlocking' },
};

/**
 * The label of the session a retry attempt ran again: a retried Codex session logs each attempt as
 * "<label> retry <n>", which counts as the session it retried.
 */
export function retriedLabelOf(label: string | undefined): string | undefined {
  return label?.replace(RETRY_SUFFIX, '');
}

/**
 * What a raw session label names; a number beyond the safe integers keeps the label as an other session, and a
 * label that is empty once made safe is unnamed.
 */
export function sessionNameOf(label: string | undefined): SessionName {
  if (label === undefined) {
    return { kind: 'unnamed' };
  }
  const fixed = Object.hasOwn(FIXED_LABELS, label)
    ? FIXED_LABELS[label]
    : undefined;
  const step = numberIn(label, PLAN_STEP_LABEL);
  const round = numberIn(label, REVIEW_LABEL);
  const attempt = numberIn(label, VERIFY_FIX_LABEL);
  if (fixed !== undefined) {
    return fixed;
  }
  if (step !== undefined) {
    return { kind: 'planStep', step };
  }
  if (round !== undefined) {
    return { kind: 'review', round };
  }
  if (attempt !== undefined) {
    return { kind: 'verifyFix', attempt };
  }
  const perspectiveSession = perspectiveReviewOf(label) ?? perspectiveFixOf(label);
  if (perspectiveSession !== undefined) {
    return perspectiveSession;
  }
  const safeLabel = oneLine(label);
  return safeLabel === ''
    ? { kind: 'unnamed' }
    : { kind: 'other', label: safeLabel };
}

/** A perspective's review of one part or of the whole change: "review-<id>-c<cycle>-<part|whole>". */
function perspectiveReviewOf(label: string): SessionName | undefined {
  const [, perspective, cycleDigits, part] = PERSPECTIVE_REVIEW_LABEL.exec(label) ?? [];
  const cycle = safeNumber(cycleDigits);
  const partNumber = part === 'whole' ? undefined : safeNumber(part);
  if (perspective === undefined || cycle === undefined || (part !== 'whole' && partNumber === undefined)) {
    return undefined;
  }
  return { kind: 'perspectiveReview', perspective, cycle, part: partNumber };
}

/** A perspective's fix or repair review: "fix-<id>-c<cycle>-<blocking|non-blocking|repair-review>". */
function perspectiveFixOf(label: string): SessionName | undefined {
  const [, perspective, cycleDigits, fix] = PERSPECTIVE_FIX_LABEL.exec(label) ?? [];
  const cycle = safeNumber(cycleDigits);
  const fixKind = fix === undefined ? undefined : PERSPECTIVE_FIXES[fix];
  if (perspective === undefined || cycle === undefined || fixKind === undefined) {
    return undefined;
  }
  return { kind: 'perspectiveFix', perspective, cycle, fix: fixKind };
}

function numberIn(label: string, pattern: RegExp): number | undefined {
  return safeNumber(pattern.exec(label)?.[1]);
}

function safeNumber(digits: string | undefined): number | undefined {
  const value = digits === undefined ? Number.NaN : Number(digits);
  return Number.isSafeInteger(value) ? value : undefined;
}

/**
 * The plain-word name of a session, e.g. "plan step 2" or "fix blocking findings"; a perspective's session is named
 * by the perspective's name from perspectives, or by its id when the list does not hold it.
 */
export function sessionNameText(
  name: SessionName,
  messages: Messages,
  perspectives: readonly ReviewPerspective[],
): string {
  switch (name.kind) {
    case 'perspectiveReview':
    case 'perspectiveFix':
      return perspectiveSessionText(name, messages, perspectives);
    case 'planStep':
      return fill(messages.metricsSessionPlanStep, { step: String(name.step) });
    case 'summary':
      return messages.metricsSessionSummary;
    case 'review':
      return fill(messages.metricsSessionReview, { round: String(name.round) });
    case 'fixBlocking':
      return messages.metricsSessionFixBlocking;
    case 'fixNonBlocking':
      return messages.metricsSessionFixNonBlocking;
    case 'verifyFix':
      return fill(messages.metricsSessionVerifyFix, { attempt: String(name.attempt) });
    case 'other':
      return name.label;
    case 'unnamed':
      return messages.metricsSessionUnnamed;
  }
}

function perspectiveSessionText(
  name: Extract<SessionName, { readonly kind: 'perspectiveReview' | 'perspectiveFix' }>,
  messages: Messages,
  perspectives: readonly ReviewPerspective[],
): string {
  const values = {
    perspective: perspectives.find(({ id }) => id === name.perspective)?.name ?? name.perspective,
    cycle: String(name.cycle),
  };
  if (name.kind === 'perspectiveReview') {
    return name.part === undefined
      ? fill(messages.metricsSessionPerspectiveWhole, values)
      : fill(messages.metricsSessionPerspectivePart, { ...values, part: String(name.part) });
  }
  const templates: Readonly<Record<PerspectiveFix, string>> = {
    blocking: messages.metricsSessionPerspectiveFixBlocking,
    nonBlocking: messages.metricsSessionPerspectiveFixNonBlocking,
    repairReview: messages.metricsSessionPerspectiveRepairReview,
  };
  return fill(templates[name.fix], values);
}

/** Keeps a label from the log on one line and free of terminal escape sequences. */
function oneLine(text: string): string {
  return sanitize(text).replace(/\s+/g, ' ').trim();
}
