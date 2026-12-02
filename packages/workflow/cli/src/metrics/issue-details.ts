import { type CauseBucket, causeBucketOf, isFailedLane } from './failures.js';
import {
  type LaneStage,
  type LoggedOutcome,
  type LoggedRun,
  type LoggedSession,
  type RunState,
  type RunStep,
  RUN_STEPS,
} from './log-reader.js';
import { retriedLabelOf, type SessionName, sessionNameOf } from './names.js';
import {
  type PrOutcome,
  type TokenSplit,
  addSplits,
  firstDeployOf,
  issueOutcomeOf,
  prOutcomeOf,
  sessionSplit,
  totalDurationOf,
  workItemTypeOf,
} from './report.js';

/** The stages of an issue's details in the order they show. */
export const STAGE_ORDER = ['implement', 'summarize', 'review', 'fix', 'verify', 'other'] as const;

export type StageKind = (typeof STAGE_ORDER)[number];

/** The tokens of a row; share is the whole percent of the issue total. */
export interface RowTokens {
  readonly split: TokenSplit;
  readonly total: number;
  readonly share: number;
}

/** One session label merged over the issue's runs; tokens is undefined ("no data") when no run has usage for it. */
export interface SessionRow {
  readonly name: SessionName;
  /** Some sessions with this label have usage and some have none; tokens sum the ones with usage. */
  readonly partial: boolean;
  readonly tokens: RowTokens | undefined;
  /** The highest recorded peak context of this label over the runs; undefined when no run recorded one. */
  readonly peak: number | undefined;
  /** The summed duration of the sessions with this label; undefined when none of them logged one. */
  readonly durationMs: number | undefined;
}

/**
 * One stage with its session rows; subtotal is undefined when none of its rows has usage, durationMs when none
 * of its sessions logged a duration.
 */
export interface StageDetails {
  readonly stage: StageKind;
  readonly subtotal: RowTokens | undefined;
  readonly durationMs: number | undefined;
  /** The distinct agents that ran the stage's sessions in first-seen order; undefined for a session without one. */
  readonly agents: readonly (string | undefined)[];
  readonly sessions: readonly SessionRow[];
}

/**
 * One run of a step other than implement; tokens is undefined ("no data") when its sessions have no usage, and
 * unassigned is true when the session that ran it could not be named, so its usage was not assigned.
 */
export interface StepRunRow {
  readonly time: number;
  readonly tokens: RowTokens | undefined;
  readonly unassigned: boolean;
  /** The highest recorded peak context of the run's sessions; undefined when none recorded one. */
  readonly peak: number | undefined;
  /** The summed duration of the run's sessions; undefined when none of them logged one. */
  readonly durationMs: number | undefined;
}

/**
 * One workflow step with its subtotal, undefined when none of its runs has usage, and its summed session duration,
 * undefined when none logged one. The implement step holds its runs' sessions merged into stages; every other step
 * holds one row per run, oldest first.
 */
export type StepDetails =
  | {
      readonly kind: 'implement';
      readonly subtotal: RowTokens | undefined;
      readonly durationMs: number | undefined;
      readonly stages: readonly StageDetails[];
    }
  | {
      readonly kind: 'runs';
      readonly step: Exclude<RunStep, 'implement'>;
      readonly subtotal: RowTokens | undefined;
      readonly durationMs: number | undefined;
      readonly runs: readonly StepRunRow[];
    };

/**
 * The tokens of an issue per workflow step, all five in RUN_STEPS order; total is undefined when no session has
 * usage, durationMs when no session logged a duration. Shares are of the total over all five steps.
 */
export interface IssueDetails {
  readonly steps: readonly StepDetails[];
  readonly total: { readonly split: TokenSplit; readonly total: number } | undefined;
  readonly durationMs: number | undefined;
  /** The issue's linked pull request; undefined when no outcome line records one. */
  readonly pr: PrOutcome | undefined;
  /**
   * The outcome a missing pull request stands for: "noPr" for a spike, "notMerged" for a prototype; undefined when
   * a pr line is recorded or the issue is of neither type, so nothing is guessed.
   */
  readonly absentPr: AbsentPr | undefined;
  /** The issue's lifecycle milestones, oldest first. */
  readonly timeline: Timeline;
  /** The issue's failed implement runs (lanes), oldest first; failed runs of other steps are left out. */
  readonly failedRuns: readonly FailedRun[];
}

/** One failed lane of an issue: when it failed, the stage it failed in (undefined for none) and its cause. */
export interface FailedRun {
  readonly time: number;
  readonly stage: LaneStage | undefined;
  readonly cause: CauseBucket;
}

/** What a missing pull request means for an issue whose type expects that. */
export type AbsentPr = 'noPr' | 'notMerged';

/** One milestone of an issue's lifecycle. */
export type Milestone =
  | { readonly kind: 'issueCreated' }
  | { readonly kind: 'step'; readonly step: RunStep; readonly state: RunState }
  | { readonly kind: 'prOpened'; readonly number: number }
  | { readonly kind: 'prMerged'; readonly number: number }
  | { readonly kind: 'deployed'; readonly environment: string | undefined }
  | { readonly kind: 'issueClosed' };

/** A milestone at its time; durationMs is the stage up to it from the milestone before, undefined for the first. */
export interface TimelineStage {
  readonly milestone: Milestone;
  readonly time: number;
  readonly durationMs: number | undefined;
}

/**
 * The milestones of an issue that have a recorded time, oldest first; totalMs runs from the first to the last
 * and is undefined with fewer than two. waiting is set for a pull request that is still open: how long it has
 * been waiting for review and merge since its recorded openedAt.
 */
export interface Timeline {
  readonly stages: readonly TimelineStage[];
  readonly totalMs: number | undefined;
  readonly waiting: { readonly number: number; readonly openedAt: number; readonly durationMs: number } | undefined;
}

/** A milestone at its recorded time, before its stage duration is known. */
type DatedMilestone = Omit<TimelineStage, 'durationMs'>;

/** A session label merged over runs before the shares are known. */
interface MergedSession {
  readonly name: SessionName;
  readonly split: TokenSplit | undefined;
  readonly partial: boolean;
  readonly peak: number | undefined;
  readonly durationMs: number | undefined;
  readonly agents: readonly (string | undefined)[];
}

/**
 * Lists all five workflow steps in RUN_STEPS order: the implement step merges the sessions of its runs by label
 * into stages (implementStepOf); every other step lists its runs oldest first. No session is dropped. outcomes are
 * the issue's own outcome lines in log order; now is the report time an open pull request's waiting time runs to.
 */
export function issueDetailsOf(
  runs: readonly LoggedRun[],
  outcomes: readonly LoggedOutcome[] = [],
  now: number = Date.now(),
): IssueDetails {
  const sessions = runs.flatMap((run) => run.sessions);
  const totalSplit = usageSplit(sessions);
  const issueTotal = totalSplit === undefined ? 0 : tokensOf(totalSplit);
  const steps = RUN_STEPS.map((step) => {
    const stepRuns = runs.filter((run) => run.step === step);
    return step === 'implement' ? implementStepOf(stepRuns, issueTotal) : runsStepOf(step, stepRuns, issueTotal);
  });
  const pr = prOutcomeOf(outcomes);
  return {
    steps,
    total: totalSplit === undefined ? undefined : { split: totalSplit, total: issueTotal },
    durationMs: totalDurationOf(sessions),
    pr,
    absentPr: pr === undefined ? absentPrOf(outcomes) : undefined,
    timeline: timelineOf(runs, outcomes, pr, now),
    failedRuns: failedRunsOf(runs),
  };
}

/** The failed lanes oldest first (ties: file order), each with its stage and the cause it counts under. */
function failedRunsOf(runs: readonly LoggedRun[]): readonly FailedRun[] {
  return runs
    .filter(isFailedLane)
    .sort((a, b) => a.time - b.time)
    .map((run) => ({ time: run.time, stage: run.stage, cause: causeBucketOf(run) }));
}

/** A spike's missing pull request is its expected outcome, a prototype's means it was never merged. */
function absentPrOf(outcomes: readonly LoggedOutcome[]): AbsentPr | undefined {
  switch (workItemTypeOf(issueOutcomeOf(outcomes))) {
    case 'Spike':
      return 'noPr';
    case 'Prototype':
      return 'notMerged';
    default:
      return undefined;
  }
}

/**
 * The milestones with a recorded time: issue created, each run by its log time, PR opened and merged, the first
 * deployment and issue closed, sorted by time; milestones at the same time keep that order. A milestone without a
 * recorded time is left out, never guessed.
 */
function timelineOf(
  runs: readonly LoggedRun[],
  outcomes: readonly LoggedOutcome[],
  pr: PrOutcome | undefined,
  now: number,
): Timeline {
  const stages = stagesOf(recordedMilestonesOf(runs, outcomes, pr));
  const first = stages[0];
  const last = stages.at(-1);
  return {
    stages,
    totalMs: first === undefined || last === undefined || stages.length < 2 ? undefined : last.time - first.time,
    waiting: waitingOf(pr, now),
  };
}

/** The milestones with a recorded time, in lifecycle order; runs keep their file order among themselves. */
function recordedMilestonesOf(
  runs: readonly LoggedRun[],
  outcomes: readonly LoggedOutcome[],
  pr: PrOutcome | undefined,
): DatedMilestone[] {
  const issue = issueOutcomeOf(outcomes);
  const deploy = firstDeployOf(outcomes);
  const dated: { readonly milestone: Milestone; readonly time: number | undefined }[] = [
    { milestone: { kind: 'issueCreated' }, time: issue.createdAt },
    ...runs.map((run) => ({ milestone: { kind: 'step', step: run.step, state: run.state } as const, time: run.time })),
    ...(pr === undefined
      ? []
      : [
          { milestone: { kind: 'prOpened', number: pr.number } as const, time: pr.openedAt },
          { milestone: { kind: 'prMerged', number: pr.number } as const, time: pr.mergedAt },
        ]),
    { milestone: { kind: 'deployed', environment: deploy?.environment }, time: deploy?.deployedAt },
    { milestone: { kind: 'issueClosed' }, time: issue.closedAt ?? undefined },
  ];
  return dated.flatMap(({ milestone, time }) => (time === undefined ? [] : [{ milestone, time }]));
}

/** Sorts the milestones by time once (stable, so ties keep lifecycle order) and adds each one's gap to the previous. */
function stagesOf(milestones: readonly DatedMilestone[]): Timeline['stages'] {
  const sorted = [...milestones].sort((a, b) => a.time - b.time);
  return sorted.map((stage, index) => ({
    ...stage,
    durationMs: index === 0 ? undefined : stage.time - (sorted[index - 1]?.time ?? stage.time),
  }));
}

/** How long a pull request recorded as open and not merged has been waiting since its openedAt; else undefined. */
function waitingOf(pr: PrOutcome | undefined, now: number): Timeline['waiting'] {
  if (pr?.state !== 'open' || pr.openedAt === undefined || pr.mergedAt !== undefined) {
    return undefined;
  }
  return { number: pr.number, openedAt: pr.openedAt, durationMs: now - pr.openedAt };
}

/** The summed split of the sessions with usage; undefined when none has usage. */
function usageSplit(sessions: readonly LoggedSession[]): TokenSplit | undefined {
  return sumSplits(sessions.filter((session) => session.usage !== undefined).map(sessionSplit));
}

/**
 * Merges the sessions of the implement runs by label, one row per label in order of first appearance with the
 * usage added, and sorts the rows into the stages of STAGE_ORDER, empty stages left out.
 */
function implementStepOf(runs: readonly LoggedRun[], issueTotal: number): StepDetails {
  const merged = mergeSessions(runs.flatMap((run) => run.sessions));
  return {
    kind: 'implement',
    subtotal: rowTokens(sumSplits(merged.map((session) => session.split)), issueTotal),
    durationMs: totalDurationOf(merged),
    stages: STAGE_ORDER.map((stage) => stageDetails(stage, merged, issueTotal)).filter(
      (stage) => stage.sessions.length > 0,
    ),
  };
}

/** A step other than implement with one row per run, oldest first (ties: file order). */
function runsStepOf(step: Exclude<RunStep, 'implement'>, runs: readonly LoggedRun[], issueTotal: number): StepDetails {
  const sessions = runs.flatMap((run) => run.sessions);
  return {
    kind: 'runs',
    step,
    subtotal: rowTokens(usageSplit(sessions), issueTotal),
    durationMs: totalDurationOf(sessions),
    runs: [...runs].sort((a, b) => a.time - b.time).map((run) => stepRunRow(run, issueTotal)),
  };
}

function stepRunRow(run: LoggedRun, issueTotal: number): StepRunRow {
  return {
    time: run.time,
    tokens: rowTokens(usageSplit(run.sessions), issueTotal),
    unassigned: run.unassigned,
    peak: highestPeak(run.sessions),
    durationMs: totalDurationOf(run.sessions),
  };
}

/**
 * Groups the sessions by label in order of first appearance, a retry attempt under the session it retried; labels
 * that are missing or not text form one group.
 */
function mergeSessions(sessions: readonly LoggedSession[]): MergedSession[] {
  const groups = new Map<string | undefined, LoggedSession[]>();
  for (const session of sessions) {
    const label = retriedLabelOf(session.label);
    const group = groups.get(label);
    if (group === undefined) {
      groups.set(label, [session]);
    } else {
      group.push(session);
    }
  }
  return [...groups.entries()].map(([label, group]) => mergedSession(label, group));
}

function mergedSession(label: string | undefined, sessions: readonly LoggedSession[]): MergedSession {
  const withUsage = sessions.filter((session) => session.usage !== undefined);
  return {
    name: sessionNameOf(label),
    split: sumSplits(withUsage.map(sessionSplit)),
    partial: withUsage.length > 0 && withUsage.length < sessions.length,
    peak: highestPeak(sessions),
    durationMs: totalDurationOf(sessions),
    agents: distinct(sessions.map((session) => session.agent)),
  };
}

function distinct<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

function highestPeak(sessions: readonly LoggedSession[]): number | undefined {
  const peaks = sessions.flatMap((session) => (session.peak === undefined ? [] : [session.peak.tokens]));
  return peaks.length === 0 ? undefined : Math.max(...peaks);
}

const STAGE_OF: Readonly<Record<SessionName['kind'], StageKind>> = {
  planStep: 'implement',
  summary: 'summarize',
  review: 'review',
  fixBlocking: 'fix',
  fixNonBlocking: 'fix',
  verifyFix: 'verify',
  perspectiveReview: 'review',
  perspectiveFix: 'fix',
  other: 'other',
  unnamed: 'other',
};

function stageDetails(stage: StageKind, merged: readonly MergedSession[], issueTotal: number): StageDetails {
  const members = merged.filter((session) => STAGE_OF[session.name.kind] === stage);
  return {
    stage,
    subtotal: rowTokens(sumSplits(members.map((session) => session.split)), issueTotal),
    durationMs: totalDurationOf(members),
    agents: distinct(members.flatMap((session) => session.agents)),
    sessions: members.map((session) => ({
      name: session.name,
      partial: session.partial,
      tokens: rowTokens(session.split, issueTotal),
      peak: session.peak,
      durationMs: session.durationMs,
    })),
  };
}

function rowTokens(split: TokenSplit | undefined, issueTotal: number): RowTokens | undefined {
  if (split === undefined) {
    return undefined;
  }
  const total = tokensOf(split);
  return { split, total, share: issueTotal === 0 ? 0 : Math.round((total * 100) / issueTotal) };
}

/** The sum of the splits with usage; undefined when there is none. */
function sumSplits(splits: readonly (TokenSplit | undefined)[]): TokenSplit | undefined {
  const known = splits.filter((split): split is TokenSplit => split !== undefined);
  return known.length === 0 ? undefined : known.reduce((total, part) => addSplits(total, part));
}

export function tokensOf(split: TokenSplit): number {
  return split.fresh + split.cached + split.output;
}
