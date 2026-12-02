import { compareStrings } from '../compare-strings.js';
import { type LoggedSession, type MetricsLog, isIssueNumber } from './log-reader.js';
import {
  type IssueOutcome,
  type PrOutcome,
  type WorkItemType,
  VALUE_LABEL_PREFIX,
  WORK_ITEM_TYPES,
  firstDeployOf,
  issueOutcomeOf,
  prOutcomeOf,
  sessionSplit,
  valueLabelOf,
  workItemTypeOf,
} from './report.js';

/** The five value classes in report order; any other recorded class follows them alphabetically. */
const KNOWN_VALUE_CLASSES = ['Commercial', 'Efficiency', 'Market', 'Customer', 'Future'] as const;

/** Where a pull request stands for an issue; none when no pr line is recorded, unknown when its state is not. */
export type PrStanding = 'merged' | 'open' | 'closed' | 'unknown' | 'none';

/** One value class: its open issues, the tokens spent on its issues and the cycle times of its resolved ones. */
export interface ValueClassRow {
  /** The class without the label prefix; undefined collects the issues without a value class. */
  readonly valueClass: string | undefined;
  readonly openIssues: number;
  readonly tokens: number;
  /** The median time from issue created to PR merged; undefined when no issue of the class has both recorded. */
  readonly medianCycleMs: number | undefined;
}

/** One work-item type: its issues, how their pull requests stand, how many were deployed and the tokens spent. */
export interface WorkItemTypeRow {
  /** undefined collects the issues without a type label. */
  readonly type: WorkItemType | undefined;
  readonly issues: number;
  readonly byStanding: Readonly<Record<PrStanding, number>>;
  readonly deployed: number;
  readonly tokens: number;
}

/**
 * The outcomes over all issues: the open backlog from GitHub when it listed the open issues, else the logged
 * issues recorded as open; the token cost per resolved issue, and the rows per value class and per work-item type.
 * The cost counts only the measured resolved issues, so missing usage never passes for zero tokens.
 */
export interface Aggregates {
  readonly backlogFromGitHub: boolean;
  readonly resolvedIssues: number;
  /** The resolved issues whose every session logged valid usage. */
  readonly measuredResolvedIssues: number;
  readonly measuredResolvedTokens: number;
  readonly openIssues: number;
  readonly tokens: number;
  readonly valueClasses: readonly ValueClassRow[];
  readonly workItemTypes: readonly WorkItemTypeRow[];
}

/** What one issue contributes to the aggregates. */
interface IssueFacts {
  readonly tokens: number;
  /** Whether the issue has sessions and every one of them logged valid usage, so its tokens are its full cost. */
  readonly measured: boolean;
  readonly open: boolean;
  readonly standing: PrStanding;
  readonly deployed: boolean;
  readonly cycleMs: number | undefined;
  readonly valueClass: string | undefined;
  readonly type: WorkItemType | undefined;
}

/**
 * Aggregates the outcomes of every issue of the log's runs and outcomes and of openIssues. A merged pull request
 * resolves its issue; an issue is open when GitHub listed it among openIssues, or, without that list, when its
 * issue lines record a creation and no close. Nothing is guessed: a missing time leaves the issue out of the
 * cycle times, a missing state counts as unknown.
 */
export function aggregatesOf(log: MetricsLog, openIssues: readonly number[] | undefined): Aggregates {
  const facts = issueNumbersOf(log, openIssues).map((issue) => issueFactsOf(issue, log, openIssues));
  const resolved = facts.filter((fact) => fact.standing === 'merged');
  const measuredResolved = resolved.filter((fact) => fact.measured);
  return {
    backlogFromGitHub: openIssues !== undefined,
    resolvedIssues: resolved.length,
    measuredResolvedIssues: measuredResolved.length,
    measuredResolvedTokens: sumOf(measuredResolved.map((fact) => fact.tokens)),
    openIssues: facts.filter((fact) => fact.open).length,
    tokens: sumOf(facts.map((fact) => fact.tokens)),
    valueClasses: valueClassRowsOf(facts),
    workItemTypes: workItemTypeRowsOf(facts),
  };
}

function issueNumbersOf(log: MetricsLog, openIssues: readonly number[] | undefined): readonly number[] {
  const runIssues = log.runs.flatMap((run) => (isIssueNumber(run.issue) ? [run.issue] : []));
  return [...new Set([...runIssues, ...log.outcomes.map((outcome) => outcome.issue), ...(openIssues ?? [])])];
}

function issueFactsOf(issue: number, log: MetricsLog, openIssues: readonly number[] | undefined): IssueFacts {
  const outcomes = log.outcomes.filter((outcome) => outcome.issue === issue);
  const info = issueOutcomeOf(outcomes);
  const pr = prOutcomeOf(outcomes);
  const standing = standingOf(pr);
  const mergedAt = standing === 'merged' ? pr?.mergedAt : undefined;
  const sessions = log.runs.filter((run) => run.issue === issue).flatMap((run) => run.sessions);
  return {
    tokens: sumOf(sessions.map(sessionTokens)),
    measured: sessions.length > 0 && sessions.every((session) => session.usage !== undefined),
    open: openIssues === undefined ? isRecordedOpen(info) : openIssues.includes(issue),
    standing,
    deployed: firstDeployOf(outcomes) !== undefined,
    cycleMs: cycleTimeOf(info.createdAt, mergedAt),
    valueClass: valueClassOf(valueLabelOf(outcomes)),
    type: workItemTypeOf(info),
  };
}

function standingOf(pr: PrOutcome | undefined): PrStanding {
  if (pr === undefined) {
    return 'none';
  }
  if (pr.state === 'merged' || pr.mergedAt !== undefined) {
    return 'merged';
  }
  return pr.state ?? 'unknown';
}

function sessionTokens(session: LoggedSession): number {
  const split = sessionSplit(session);
  return split.fresh + split.cached + split.output;
}

/**
 * Without GitHub's list, an issue is known to be open when its lines record it as open (null closedAt, e.g.
 * reopened) or record its creation and no close.
 */
function isRecordedOpen(info: IssueOutcome): boolean {
  return info.closedAt === null || (info.createdAt !== undefined && info.closedAt === undefined);
}

/** From issue created to PR merged; undefined when either is not recorded or the merge would come first. */
function cycleTimeOf(createdAt: number | undefined, mergedAt: number | undefined): number | undefined {
  return createdAt === undefined || mergedAt === undefined || mergedAt < createdAt ? undefined : mergedAt - createdAt;
}

/** The issue's folded value label without the prefix; undefined when none or a blank one is recorded. */
function valueClassOf(label: string | undefined): string | undefined {
  if (label === undefined) {
    return undefined;
  }
  const valueClass = label.startsWith(VALUE_LABEL_PREFIX) ? label.slice(VALUE_LABEL_PREFIX.length) : label;
  return valueClass.trim() === '' ? undefined : valueClass;
}

/** The value classes with an open issue or spent tokens, the five known ones first, the unclassified last. */
function valueClassRowsOf(facts: readonly IssueFacts[]): readonly ValueClassRow[] {
  const recorded = [...new Set(facts.flatMap((fact) => (fact.valueClass === undefined ? [] : [fact.valueClass])))];
  const known: readonly string[] = KNOWN_VALUE_CLASSES;
  const others = recorded.filter((valueClass) => !known.includes(valueClass)).sort(compareStrings);
  const classes = [...KNOWN_VALUE_CLASSES.filter((valueClass) => recorded.includes(valueClass)), ...others, undefined];
  return classes
    .map((valueClass) => valueClassRow(valueClass, facts.filter((fact) => fact.valueClass === valueClass)))
    .filter((row) => row.openIssues > 0 || row.tokens > 0 || row.medianCycleMs !== undefined);
}

function valueClassRow(valueClass: string | undefined, facts: readonly IssueFacts[]): ValueClassRow {
  return {
    valueClass,
    openIssues: facts.filter((fact) => fact.open).length,
    tokens: sumOf(facts.map((fact) => fact.tokens)),
    medianCycleMs: medianOf(facts.flatMap((fact) => (fact.cycleMs === undefined ? [] : [fact.cycleMs]))),
  };
}

/** The work-item types with at least one issue, in template order, the issues without a type last. */
function workItemTypeRowsOf(facts: readonly IssueFacts[]): readonly WorkItemTypeRow[] {
  return [...WORK_ITEM_TYPES, undefined]
    .map((type) => workItemTypeRow(type, facts.filter((fact) => fact.type === type)))
    .filter((row) => row.issues > 0);
}

function workItemTypeRow(type: WorkItemType | undefined, facts: readonly IssueFacts[]): WorkItemTypeRow {
  const count = (standing: PrStanding): number => facts.filter((fact) => fact.standing === standing).length;
  return {
    type,
    issues: facts.length,
    byStanding: {
      merged: count('merged'),
      open: count('open'),
      closed: count('closed'),
      unknown: count('unknown'),
      none: count('none'),
    },
    deployed: facts.filter((fact) => fact.deployed).length,
    tokens: sumOf(facts.map((fact) => fact.tokens)),
  };
}

function medianOf(values: readonly number[]): number | undefined {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length === 0) {
    return undefined;
  }
  return sorted.length % 2 === 1 ? sorted[middle] : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

function sumOf(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0);
}
