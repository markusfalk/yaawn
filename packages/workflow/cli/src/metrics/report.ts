import type {
  AgentUsage,
  LoggedRun,
  LoggedSession,
  MetricsLog,
  RecordedPeak,
  RunState,
  UnreadableLine,
} from "./log-reader.js";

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
  | { readonly kind: "none" }
  | { readonly kind: "up" | "down" | "flat"; readonly change: number };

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
 * How many runs the log holds by state, with token data and with peaks, its unreadable line numbers, and every
 * run, the newest first.
 */
export interface RunStatistics {
  readonly runs: number;
  readonly byState: Readonly<Record<RunState, number>>;
  readonly withTokenData: number;
  readonly withPeaks: number;
  readonly unreadableLines: readonly UnreadableLine[];
  readonly runList: readonly RunEntry[];
}

/** How close a peak is to the limit: over it, at or above NEAR_LIMIT_PERCENT of it, or below. */
export type PeakLevel = "over" | "near" | "ok";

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
  readonly totalPerRun: TrendLine;
  readonly totalPerPlanStep: TrendLine;
  readonly limitCheck: LimitCheck;
}

const FLAT_PERCENT = 10;
// A peak at 90 % of the limit or more is marked as near it.
const NEAR_LIMIT_PERCENT = 90;
// The implement sessions of an overnight run, one per plan step.
const PLAN_STEP_SESSION = /^overnight-session-\d+$/;
const DATE_LENGTH = "YYYY-MM-DD".length;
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
 * the newest run first.
 */
export function buildReport(log: MetricsLog, limit: number): MetricsReport {
  const byTime = [...log.runs].sort((a, b) => a.time - b.time);
  const trendIssues = issueRunsOf(byTime).filter(isTrendIssue);
  const perPlanStep = trendIssues.flatMap((issue) => {
    const implement = implementRunsOf(issue);
    const steps = planStepsOf(implement);
    return steps === 0 ? [] : [perStepRow(totalRow(implement), steps)];
  });
  return {
    statistics: statisticsOf(log),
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
  return runs.some((run) => run.state === "done" && run.step === "implement") && runs.some(hasTokenData);
}

/** The issue's implement runs only, keeping its latest run's date. */
function implementRunsOf(issue: IssueRuns): IssueRuns {
  return { latest: issue.latest, runs: issue.runs.filter((run) => run.step === "implement") };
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
        peak === undefined || peakLevel(peak.tokens, limit) === "ok"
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
    return "over";
  }
  if (tokens * 100 >= limit * NEAR_LIMIT_PERCENT) {
    return "near";
  }
  return "ok";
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
    byState: { done: countState("done"), failed: countState("failed"), stopped: countState("stopped") },
    withTokenData: log.runs.filter(hasTokenData).length,
    withPeaks: log.runs.filter(hasPeaks).length,
    unreadableLines: log.unreadableLines,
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
  const split = sessions.map(sessionSplit).reduce(addSplits, EMPTY_SPLIT);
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
  return (session.usage ?? []).map(agentSplit).reduce(addSplits, EMPTY_SPLIT);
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
    return { kind: "none" };
  }
  const average = earlier.reduce((sum, value) => sum + value, 0) / earlier.length;
  if (average === 0) {
    return { kind: "none" };
  }
  const change = Math.round(((latest - average) / average) * 100);
  if (Math.abs(change) <= FLAT_PERCENT) {
    return { kind: "flat", change };
  }
  return { kind: change > 0 ? "up" : "down", change };
}
