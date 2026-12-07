import type { ReviewPerspective } from '../config/index.js';
import {
  type AgentUsage,
  type DeployOutcomeLine,
  type IssueOutcomeLine,
  type LoggedOutcome,
  type LoggedRun,
  type LoggedSession,
  type MetricsLog,
  type PrOutcomeLine,
  type RecordedPeak,
  type RunState,
  type UnreadableLine,
  YAAWN_LABEL_PREFIX,
} from './log-reader.js';
import { type AgentShare, agentSharesOf, type FailureCauses, failureCausesOf } from './failures.js';
import { type PerspectiveStats, perspectiveStatsOf } from './perspectives.js';

/** A pull request with every field its outcome lines recorded, folded in log order; undefined is not recorded. */
export type PrOutcome = Omit<PrOutcomeLine, 'kind' | 'time' | 'issue'>;

const EMPTY_PR: PrOutcome = {
  number: 0,
  branch: undefined,
  state: undefined,
  openedAt: undefined,
  mergedAt: undefined,
  additions: undefined,
  deletions: undefined,
  reviewRounds: undefined,
  comments: undefined,
  verifyResult: undefined,
};

/**
 * An issue's lifecycle and labels as its issue outcome lines recorded them; undefined is not recorded, a null
 * closedAt records the issue as open.
 */
export type IssueOutcome = Omit<IssueOutcomeLine, 'kind' | 'time' | 'issue'>;

const EMPTY_ISSUE: IssueOutcome = { createdAt: undefined, closedAt: undefined, labels: undefined };

/**
 * The issue's lifecycle and labels, its issue outcome lines folded in log order, a later recorded field winning;
 * a recorded null closedAt wins too, so an issue reopened after its close reads as open again.
 */
export function issueOutcomeOf(outcomes: readonly LoggedOutcome[]): IssueOutcome {
  return outcomes
    .filter((outcome): outcome is IssueOutcomeLine => outcome.kind === 'issue')
    .reduce<IssueOutcome>(
      (folded, line) => ({
        createdAt: line.createdAt ?? folded.createdAt,
        closedAt: line.closedAt === undefined ? folded.closedAt : line.closedAt,
        labels: line.labels ?? folded.labels,
      }),
      EMPTY_ISSUE,
    );
}

export const VALUE_LABEL_PREFIX = `${YAAWN_LABEL_PREFIX}Value: `;

/** The value label among the labels; undefined when they carry none. */
export function valueLabelAmong(labels: readonly string[]): string | undefined {
  return labels.find((label) => label.startsWith(VALUE_LABEL_PREFIX));
}

/**
 * The issue's value label, its value-class lines and its issue lines recording labels folded in log order: a
 * value-class line sets it, an issue line's labels set it to their value label or clear it when they carry none.
 * undefined when none is recorded or the latest recorded labels carry no value label.
 */
export function valueLabelOf(outcomes: readonly LoggedOutcome[]): string | undefined {
  return outcomes.reduce<string | undefined>((folded, outcome) => {
    if (outcome.kind === 'value-class') {
      return outcome.label;
    }
    return outcome.kind === 'issue' && outcome.labels !== undefined ? valueLabelAmong(outcome.labels) : folded;
  }, undefined);
}

/** The work-item types of the yaawn issue templates, each labelled "Yaawn: <type>", in report order. */
export const WORK_ITEM_TYPES = ['Story', 'Bug', 'Refactor', 'Spike', 'Prototype', 'Other'] as const;

export type WorkItemType = (typeof WORK_ITEM_TYPES)[number];

/** The first work-item type among the issue's recorded labels; undefined when it carries none or none is recorded. */
export function workItemTypeOf(issue: IssueOutcome): WorkItemType | undefined {
  return WORK_ITEM_TYPES.find((type) => issue.labels?.includes(`${YAAWN_LABEL_PREFIX}${type}`));
}

/** A deployment of the issue's change as its deploy outcome line recorded it. */
export type DeployOutcome = Omit<DeployOutcomeLine, 'kind' | 'time' | 'issue'>;

/** The issue's first deployment, the earliest deployedAt of its deploy lines; undefined when none is recorded. */
export function firstDeployOf(outcomes: readonly LoggedOutcome[]): DeployOutcome | undefined {
  const first = outcomes
    .filter((outcome): outcome is DeployOutcomeLine => outcome.kind === 'deploy')
    .reduce<DeployOutcomeLine | undefined>(
      (earliest, line) => (earliest === undefined || line.deployedAt < earliest.deployedAt ? line : earliest),
      undefined,
    );
  return first === undefined
    ? undefined
    : { deployedAt: first.deployedAt, environment: first.environment, source: first.source };
}

/**
 * The pull request of the issue's latest pr outcome line, its fields folded over all pr lines of that number in log
 * order, a later recorded field replacing an earlier one; undefined when the outcomes record no pull request.
 */
export function prOutcomeOf(outcomes: readonly LoggedOutcome[]): PrOutcome | undefined {
  const prLines = outcomes.filter((outcome): outcome is PrOutcomeLine => outcome.kind === 'pr');
  const latest = prLines.at(-1);
  if (latest === undefined) {
    return undefined;
  }
  return prLines
    .filter((line) => line.number === latest.number)
    .reduce<PrOutcome>(
      (folded, line) => ({
        number: line.number,
        branch: line.branch ?? folded.branch,
        state: line.state ?? folded.state,
        openedAt: line.openedAt ?? folded.openedAt,
        mergedAt: line.mergedAt ?? folded.mergedAt,
        additions: line.additions ?? folded.additions,
        deletions: line.deletions ?? folded.deletions,
        reviewRounds: line.reviewRounds ?? folded.reviewRounds,
        comments: line.comments ?? folded.comments,
        verifyResult: line.verifyResult ?? folded.verifyResult,
      }),
      { ...EMPTY_PR, number: latest.number },
    );
}

/** The tokens of a run split into freshly read input, cached input and output. */
export interface TokenSplit {
  readonly fresh: number;
  readonly cached: number;
  readonly output: number;
}

/**
 * One issue of a trend line: the UTC date of its latest run, its token split, its sessions without usage and the
 * summed duration of its runs, undefined when none of them logged one.
 */
export interface TrendRow {
  readonly date: string;
  readonly issue: number | undefined;
  readonly split: TokenSplit;
  readonly total: number;
  readonly sessions: number;
  readonly sessionsWithoutUsage: number;
  readonly durationMs: number | undefined;
}

/** How the latest row compares to the average of the earlier ones; change is a signed whole percent. */
export type Verdict =
  | { readonly kind: 'none' }
  | { readonly kind: 'up' | 'down' | 'flat'; readonly change: number };

/** One trend line, such as the total tokens per issue. */
export interface TrendLine {
  readonly rows: readonly TrendRow[];
  readonly verdict: Verdict;
}

/** One run of the run statistics: its time, issue, state and duration, undefined when it logged none. */
export interface RunEntry {
  readonly time: number;
  readonly issue: number | undefined;
  readonly state: RunState;
  readonly durationMs: number | undefined;
}

/**
 * How many runs the log holds by state, with token data and with peaks, its unreadable line numbers, why its failed
 * lanes failed, how the agents' stages failed, and every run, the newest first.
 */
export interface RunStatistics {
  readonly runs: number;
  readonly byState: Readonly<Record<RunState, number>>;
  readonly withTokenData: number;
  readonly withPeaks: number;
  readonly unreadableLines: readonly UnreadableLine[];
  readonly failureCauses: FailureCauses;
  readonly agentShares: readonly AgentShare[];
  readonly runList: readonly RunEntry[];
}

/** How close a peak is to the limit: over it, at or above NEAR_LIMIT_PERCENT of it, or below. */
export type PeakLevel = 'over' | 'near' | 'ok';

/** A session whose recorded peak is near or over the limit, with the issue and time of its run. */
export interface FlaggedSession {
  readonly issue: number | undefined;
  readonly time: number;
  readonly label: string | undefined;
  readonly peak: RecordedPeak;
}

/**
 * The limit check: only the sessions whose recorded peak is near or over the limit, the newest run first and
 * each run's sessions in their order; runsWithPeaks counts the runs checked, runsWithoutPeaks the runs that
 * predate recorded peaks.
 */
export interface LimitCheck {
  readonly limit: number;
  readonly flagged: readonly FlaggedSession[];
  readonly runsWithPeaks: number;
  readonly runsWithoutPeaks: number;
}

export interface MetricsReport {
  readonly statistics: RunStatistics;
  readonly perspectives: PerspectiveStats;
  readonly totalPerRun: TrendLine;
  readonly totalPerPlanStep: TrendLine;
  readonly limitCheck: LimitCheck;
}

const FLAT_PERCENT = 10;
// A peak at 90 % of the limit or more is marked as near it.
const NEAR_LIMIT_PERCENT = 90;
// The implement sessions of an overnight run, one per plan step.
const PLAN_STEP_SESSION = /^overnight-session-\d+$/;
const DATE_LENGTH = 'YYYY-MM-DD'.length;
const EMPTY_SPLIT: TokenSplit = { fresh: 0, cached: 0, output: 0 };

/** The runs of one issue on one branch, oldest first: its first run and every relaunch that resumed it. */
interface IssueRuns {
  readonly latest: LoggedRun;
  readonly runs: readonly LoggedRun[];
}

/**
 * Builds the report from the log. The trend holds one row per issue with a done implement run and token data,
 * merging the sessions of all its runs of all five steps, ordered by its latest run, ties in file order (the sort
 * is stable); the per-plan-step line counts only the implement runs and leaves out issues without plan-step
 * sessions. The limit check holds the sessions of runs of every state whose recorded peak is near or over limit,
 * the newest run first. The review perspectives are summed over every run that recorded its review, in the order
 * of perspectives.
 */
export function buildReport(
  log: MetricsLog,
  limit: number,
  perspectives: readonly ReviewPerspective[],
): MetricsReport {
  const byTime = [...log.runs].sort((a, b) => a.time - b.time);
  const trendIssues = issueRunsOf(byTime).filter(isTrendIssue);
  const perPlanStep = trendIssues.flatMap((issue) => {
    const implement = implementRunsOf(issue);
    const steps = planStepsOf(implement);
    return steps === 0 ? [] : [perStepRow(totalRow(implement), steps)];
  });
  return {
    statistics: statisticsOf(log),
    perspectives: perspectiveStatsOf(log.runs, perspectives),
    totalPerRun: trendLine(trendIssues.map(totalRow)),
    totalPerPlanStep: trendLine(perPlanStep),
    limitCheck: limitCheckOf(byTime, limit),
  };
}

/**
 * Groups the runs by issue and branch, ordered by each group's latest run, ties in file order; a run without issue
 * stands alone. Every run lands in at least one group.
 */
function issueRunsOf(byTime: readonly LoggedRun[]): readonly IssueRuns[] {
  const loneRuns = byTime.filter((run) => run.issue === undefined).map((run) => [run]);
  const issues = new Set(byTime.flatMap((run) => (run.issue === undefined ? [] : [run.issue])));
  const issueGroups = [...issues].flatMap((issue) => branchGroupsOf(byTime.filter((run) => run.issue === issue)));
  return [...loneRuns, ...issueGroups]
    .map((runs) => ({ latest: runs[runs.length - 1], runs }))
    .sort((a, b) => byTime.indexOf(a.latest) - byTime.indexOf(b.latest));
}

/**
 * A relaunch resumes the same issue on the same branch, so each branch forms its own group; a step line has no
 * branch, so it joins every branch group of its issue. An issue without any branch forms one group.
 */
function branchGroupsOf(issueRuns: readonly LoggedRun[]): readonly (readonly LoggedRun[])[] {
  const branches = new Set(issueRuns.flatMap((run) => (run.branch === undefined ? [] : [run.branch])));
  return branches.size === 0
    ? [issueRuns]
    : [...branches].map((branch) => issueRuns.filter((run) => run.branch === branch || run.branch === undefined));
}

/**
 * An issue enters the trend only through a finished implement run; every run of it spent tokens on it, so its
 * failed and stopped runs and its other steps count as well.
 */
function isTrendIssue({ runs }: IssueRuns): boolean {
  return runs.some((run) => run.state === 'done' && run.step === 'implement') && runs.some(hasTokenData);
}

/** The issue's implement runs only, keeping its latest run's date. */
function implementRunsOf(issue: IssueRuns): IssueRuns {
  return { latest: issue.latest, runs: issue.runs.filter((run) => run.step === 'implement') };
}

function sessionsOf({ runs }: IssueRuns): readonly LoggedSession[] {
  return runs.flatMap((run) => run.sessions);
}

/** A retried plan step reuses its session name, so it counts once. */
function planStepsOf(issue: IssueRuns): number {
  return new Set(sessionsOf(issue).filter(isPlanStepSession).map((session) => session.label)).size;
}

/** A run has peaks when some session has a peakContext key; older runs predate recorded peaks. */
function hasPeaks(run: LoggedRun): boolean {
  return run.sessions.some((session) => session.hasPeakContext);
}

/** Only recorded peaks are checked; a session's token totals never stand in for one. */
function limitCheckOf(runs: readonly LoggedRun[], limit: number): LimitCheck {
  const withPeaks = runs.filter(hasPeaks);
  return {
    limit,
    flagged: [...withPeaks].reverse().flatMap((run) =>
      run.sessions.flatMap(({ label, peak }) =>
        peak === undefined || peakLevel(peak.tokens, limit) === 'ok'
          ? []
          : [{ issue: run.issue, time: run.time, label, peak }],
      ),
    ),
    runsWithPeaks: withPeaks.length,
    runsWithoutPeaks: runs.length - withPeaks.length,
  };
}

/** The one classification of a peak against the limit, shared by the limit check, the bar colours and the picker. */
export function peakLevel(tokens: number, limit: number): PeakLevel {
  if (tokens > limit) {
    return 'over';
  }
  if (tokens * 100 >= limit * NEAR_LIMIT_PERCENT) {
    return 'near';
  }
  return 'ok';
}

function dateOf(run: LoggedRun): string {
  return new Date(run.time).toISOString().slice(0, DATE_LENGTH);
}

/** A run has token data when at least one of its sessions logged valid usage. */
export function hasTokenData(run: LoggedRun): boolean {
  return run.sessions.some((session) => session.usage !== undefined);
}

function statisticsOf(log: MetricsLog): RunStatistics {
  const countState = (state: RunState): number =>
    log.runs.filter((run) => run.state === state).length;
  return {
    runs: log.runs.length,
    byState: { done: countState('done'), failed: countState('failed'), stopped: countState('stopped') },
    withTokenData: log.runs.filter(hasTokenData).length,
    withPeaks: log.runs.filter(hasPeaks).length,
    unreadableLines: log.unreadableLines,
    failureCauses: failureCausesOf(log.runs),
    agentShares: agentSharesOf(log.runs),
    runList: [...log.runs]
      .sort((a, b) => b.time - a.time)
      .map(({ time, issue, state, durationMs }) => ({ time, issue, state, durationMs })),
  };
}

function isPlanStepSession(session: LoggedSession): boolean {
  return session.label !== undefined && PLAN_STEP_SESSION.test(session.label);
}

function perStepRow(row: TrendRow, steps: number): TrendRow {
  return {
    ...row,
    split: {
      fresh: row.split.fresh / steps,
      cached: row.split.cached / steps,
      output: row.split.output / steps,
    },
    total: row.total / steps,
    durationMs: row.durationMs === undefined ? undefined : row.durationMs / steps,
  };
}

function trendLine(rows: readonly TrendRow[]): TrendLine {
  return { rows, verdict: verdictOf(rows.map((row) => row.total)) };
}

function totalRow(issue: IssueRuns): TrendRow {
  const sessions = sessionsOf(issue);
  const split = sumSessionSplits(sessions);
  return {
    date: dateOf(issue.latest),
    issue: issue.latest.issue,
    split,
    total: split.fresh + split.cached + split.output,
    sessions: sessions.length,
    sessionsWithoutUsage: sessions.filter((session) => session.usage === undefined).length,
    durationMs: totalDurationOf(issue.runs),
  };
}

/**
 * The summed duration of runs of every state, or of sessions; items without one add nothing, none at all is
 * undefined.
 */
export function totalDurationOf(items: readonly { readonly durationMs: number | undefined }[]): number | undefined {
  const durations = items.flatMap((item) => (item.durationMs === undefined ? [] : [item.durationMs]));
  return durations.length === 0 ? undefined : durations.reduce((sum, durationMs) => sum + durationMs, 0);
}

/** The fresh, cached and output tokens of a session, main agent and subagents added; zero without usage. */
export function sessionSplit(session: LoggedSession): TokenSplit {
  return (session.usage ?? []).map((usage) => agentSplit(usage)).reduce((total, part) => addSplits(total, part), EMPTY_SPLIT);
}

/** The fresh, cached and output tokens of the sessions added up; zero for no sessions. */
export function sumSessionSplits(sessions: readonly LoggedSession[]): TokenSplit {
  return sessions
    .map((session) => sessionSplit(session))
    .reduce((total, part) => addSplits(total, part), EMPTY_SPLIT);
}

function agentSplit(usage: AgentUsage): TokenSplit {
  return {
    fresh: Math.max(0, usage.inputTokens - usage.cachedTokens),
    cached: usage.cachedTokens,
    output: usage.outputTokens,
  };
}

export function addSplits(a: TokenSplit, b: TokenSplit): TokenSplit {
  return {
    fresh: a.fresh + b.fresh,
    cached: a.cached + b.cached,
    output: a.output + b.output,
  };
}

/** Compares the latest value to the average of the earlier ones; within ±10 % it is flat. */
function verdictOf(values: readonly number[]): Verdict {
  const earlier = values.slice(0, -1);
  const latest = values.at(-1);
  if (latest === undefined || earlier.length === 0) {
    return { kind: 'none' };
  }
  const average = earlier.reduce((sum, value) => sum + value, 0) / earlier.length;
  if (average === 0) {
    return { kind: 'none' };
  }
  const change = Math.round(((latest - average) / average) * 100);
  if (Math.abs(change) <= FLAT_PERCENT) {
    return { kind: 'flat', change };
  }
  return { kind: change > 0 ? 'up' : 'down', change };
}
