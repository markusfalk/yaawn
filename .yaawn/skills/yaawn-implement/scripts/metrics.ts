import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeSync,
} from 'node:fs';
import path from 'node:path';
import { type AgentName, agentNames } from '../../../lib/yaawn-agents.js';
import { type RecordedCause, UNKNOWN_CAUSE, isFailureCause } from './failure-causes.js';
import type { PeakContext } from './peak.js';
import { type LaneOutcomeState, STAGES, type Stage, type StageLabel } from './stages.js';
import { valueLabelPrefix, yaawnLabelPrefix } from '../../../lib/yaawn-labels.js';
import { plansDir } from '../../../lib/yaawn-paths.js';
import { reviewPerspectives } from '../../../lib/yaawn-review-perspectives.js';
import type { TokenCount } from '../../../lib/yaawn-tokens.js';
import {
  type NamedSessionUsage,
  type SessionUsage,
  type Usage,
} from './usage.js';

// Long-term storage for run outcomes and token usage. The working files under
// .yaawn/plans/ may be deleted at any time, so every run and step record is
// appended to the issue's own JSONL log in its worktree, which is meant to be
// committed: token usage and failures can then be observed over time. Read
// the logs with `npx @yaawn/workflow metrics` or any tool, e.g. jq.

export const metricsDir = '.yaawn/metrics';
export const issueMetricsDir = `${metricsDir}/runs`;

// One log per issue, written in the issue's own worktree and committed on its
// branch, so parallel branches never conflict over one shared log.
export const issueMetricsLogPath = (issue: number): string =>
  `${issueMetricsDir}/yaawn-${issue}.jsonl`;

// The lane writes this into its worktree's plans dir; the parent run appends
// the record to the issue's metrics log in that worktree.
export const laneMetricsPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-overnight-metrics.json`;

export type RunMetricState = Exclude<LaneOutcomeState, 'started'>;

// The yaawn pipeline step a log line belongs to.
export const runSteps = ['refine', 'design', 'document', 'implement', 'verify'] as const;
export type RunStep = (typeof runSteps)[number];

// One session as logged: its token totals plus its peak context. A null
// peakContext means "not recorded"; log lines written before peaks existed
// have no peakContext key at all. durationMs is the session's wall-clock
// time; it is absent when not recorded, as on lines written before it existed.
// agent is the agent that ran the session, i.e. its stage's agent; it is
// absent on lines written before stages had their own agent, and on step lines.
// startedAt and endedAt are the session's wall-clock start and end
// (see SessionWindow); absent on lines written before they existed, and on
// step lines.
export interface LaneSession extends NamedSessionUsage, Partial<SessionWindow> {
  peakContext: PeakContext | null;
  durationMs?: number;
  agent?: AgentName;
}

// When a session ran, as ISO timestamps (Date#toISOString, UTC).
export interface SessionWindow {
  startedAt: string;
  endedAt: string;
}

// When a session ran and its wall-clock time in ms, read from one clock.
export interface SessionTiming extends SessionWindow {
  durationMs: number;
}

// Why a lane failed, recorded on failed lines only: the cause id its
// To-unblock line names ("unknown" when no path names one), the stage it
// failed in (absent when no stage started) and the agent the settings assign
// to that stage. Only ids and names from fixed lists: never message content.
export interface LaneFailure {
  cause: RecordedCause;
  stage?: Stage;
  stageAgent?: AgentName;
}

export const laneReviewTurnStates = ['reviewed', 'nothing to judge', 'sat out'] as const;
export type LaneReviewTurnState = (typeof laneReviewTurnStates)[number];
export const laneReviewEndings = [
  'clean',
  'configured',
  'unchanged',
  'nothing to review',
  'switched off',
] as const;
export type LaneReviewEnding = (typeof laneReviewEndings)[number];

// One finished review turn: its perspective id, the findings it raised by
// severity, and the ones its fix applied and rejected. Tokens and time come
// from the session labels, not from here.
export interface LaneReviewTurn {
  cycle: number;
  perspective: string;
  state: LaneReviewTurnState;
  blocking: number;
  nonBlocking: number;
  applied: number;
  rejected: number;
}

// The lane's review as its stored position left it: ending is absent while
// the review has not ended, so a lane that failed mid-review still records
// its finished turns.
export interface LaneReview {
  cycles: number;
  cyclesRun: number;
  ending?: LaneReviewEnding;
  parts: number;
  switchedOff: string[];
  turns: LaneReviewTurn[];
}

// What the lane writes into its own metrics file. A failed lane's final
// write adds its failure; the progress writes after each session never do.
// review is absent when the lane has no stored review position.
export interface LaneMetric extends Partial<LaneFailure> {
  issue: number;
  state: RunMetricState;
  agent: AgentName;
  review?: LaneReview;
  sessions: LaneSession[];
}

// One line of the metrics log: one lane of one run, at the moment it ended.
export interface RunMetric {
  timestamp: string;
  // Absent for a step that ended without an issue, e.g. a refine that
  // stopped without saving one.
  issue?: number;
  step: 'implement';
  state: RunMetricState;
  // Only for failed lanes: why the lane failed (see LaneFailure).
  cause?: RecordedCause;
  // For stopped lanes: the stage the lane was stopped in. For failed lanes:
  // the stage it failed in, absent when no stage started.
  stage?: StageLabel;
  // Only for failed lanes: the agent the settings assign to the failed stage.
  stageAgent?: AgentName;
  agent: AgentName;
  // Whether the lane ran with the retired --debug flag: lines written since
  // its removal record false; older lines keep their recorded value.
  debug: boolean;
  prototype: boolean;
  worktree: string;
  branch: string;
  // The lane's wall-clock time from start to end, whatever its state.
  durationMs?: number;
  // The lane's review, when it recorded one (see LaneReview).
  review?: LaneReview;
  sessions: LaneSession[];
}

// One line of a refine, design, document, or verify step: no worktree, branch,
// debug, or prototype, since the step runs in the developer's own session.
// unassigned is set when the session that ran the step could not be named
// with certainty: its usage is then not recorded, and agent is "unknown".
export interface StepMetric {
  timestamp: string;
  issue?: number;
  step: Exclude<RunStep, 'implement'>;
  state: 'done';
  agent: AgentName | 'unknown';
  durationMs?: number;
  unassigned?: true;
  sessions: LaneSession[];
}

// Outcome lines record what an issue's work produced, next to its run lines
// in the same log: the pull request, its deployment, the issue's value class
// and lifecycle. `npx @yaawn/workflow metrics` folds them per issue in log order, later
// recorded fields winning, so a line only carries the fields it knows.
export const outcomeKinds = ['pr', 'deploy', 'value-class', 'issue'] as const;
export type OutcomeKind = (typeof outcomeKinds)[number];
export const prStates = ['open', 'merged', 'closed'] as const;
export type PrState = (typeof prStates)[number];
export const outcomeVerifyResults = ['passed', 'failed', 'missing'] as const;
export type OutcomeVerifyResult = (typeof outcomeVerifyResults)[number];

export interface OutcomeBase {
  type: 'outcome';
  timestamp: string;
  issue: number;
}

export interface PrOutcomeMetric extends OutcomeBase {
  kind: 'pr';
  number: number;
  branch?: string;
  state?: PrState;
  openedAt?: string;
  mergedAt?: string;
  additions?: number;
  deletions?: number;
  reviewRounds?: number;
  comments?: number;
  verifyResult?: OutcomeVerifyResult;
}

export interface DeployOutcomeMetric extends OutcomeBase {
  kind: 'deploy';
  deployedAt: string;
  environment?: string;
  source?: string;
}

// label is the full label, e.g. "Yaawn: Value: Efficiency".
export interface ValueClassOutcomeMetric extends OutcomeBase {
  kind: 'value-class';
  label: string;
}

export interface IssueOutcomeMetric extends OutcomeBase {
  kind: 'issue';
  createdAt?: string;
  closedAt?: string;
  labels?: string[];
}

export type OutcomeMetric =
  | PrOutcomeMetric
  | DeployOutcomeMetric
  | ValueClassOutcomeMetric
  | IssueOutcomeMetric;

// One line of the issue's metrics log.
type MetricLine = RunMetric | StepMetric | OutcomeMetric;

// Outcome lines must read back in `npx @yaawn/workflow metrics`, so they are validated
// field by field before they are written, and bounded like the report reads
// them: a bogus field fails the append instead of landing in the log.
const maxBranchLength = 255;
const maxOutcomeNameLength = 100;
const maxOutcomeLabels = 20;
const maxTimestampLength = 64;
const controlCharacter = /\p{Cc}/u;

function positiveIntegerOf(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`outcome field ${label} is not a positive whole number`);
  }
  return value;
}

function countOf(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`outcome field ${label} is not a non-negative whole number`);
  }
  return value;
}

function timestampOf(value: unknown, label: string): string {
  const valid =
    typeof value === 'string' &&
    value.length <= maxTimestampLength &&
    !Number.isNaN(Date.parse(value));
  if (!valid) throw new Error(`outcome field ${label} is not a timestamp`);
  return value;
}

function textOf(value: unknown, label: string, maxLength: number): string {
  const valid =
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maxLength &&
    !controlCharacter.test(value);
  if (!valid) throw new Error(`outcome field ${label} is not one line of at most ${maxLength} characters`);
  return value;
}

const nameOf = (value: unknown, label: string): string =>
  textOf(value, label, maxOutcomeNameLength);

const branchOf = (value: unknown, label: string): string =>
  textOf(value, label, maxBranchLength);

function oneOf<T extends string>(known: readonly T[], value: unknown, label: string): T {
  const match = known.find((candidate) => candidate === value);
  if (match === undefined) throw new Error(`outcome field ${label} is not one of ${known.join(', ')}`);
  return match;
}

function yaawnLabelOf(value: unknown, label: string, prefix: string): string {
  const text = nameOf(value, label);
  if (!text.startsWith(prefix) || text.length === prefix.length) {
    throw new Error(`outcome field ${label} is not a "${prefix}" label`);
  }
  return text;
}

function yaawnLabelsOf(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || value.length > maxOutcomeLabels) {
    throw new Error(`outcome field ${label} is not a list of at most ${maxOutcomeLabels} labels`);
  }
  return value.map((entry, index) => yaawnLabelOf(entry, `${label}[${index}]`, yaawnLabelPrefix));
}

// An absent field stays absent, a present one must be valid.
function optionalField<K extends string, T>(
  fields: Fields,
  key: K,
  parse: (value: unknown, label: string) => T,
): Partial<Record<K, T>> {
  const value = fields[key];
  return value === undefined ? {} : ({ [key]: parse(value, key) } as Partial<Record<K, T>>);
}

function prOutcomeOf(fields: Fields, base: OutcomeBase): PrOutcomeMetric {
  return {
    ...base,
    kind: 'pr',
    number: positiveIntegerOf(fields.number, 'number'),
    ...optionalField(fields, 'branch', branchOf),
    ...optionalField(fields, 'state', (value, label) => oneOf(prStates, value, label)),
    ...optionalField(fields, 'openedAt', timestampOf),
    ...optionalField(fields, 'mergedAt', timestampOf),
    ...optionalField(fields, 'additions', countOf),
    ...optionalField(fields, 'deletions', countOf),
    ...optionalField(fields, 'reviewRounds', countOf),
    ...optionalField(fields, 'comments', countOf),
    ...optionalField(fields, 'verifyResult', (value, label) =>
      oneOf(outcomeVerifyResults, value, label),
    ),
  };
}

function deployOutcomeOf(fields: Fields, base: OutcomeBase): DeployOutcomeMetric {
  return {
    ...base,
    kind: 'deploy',
    deployedAt: timestampOf(fields.deployedAt, 'deployedAt'),
    ...optionalField(fields, 'environment', nameOf),
    ...optionalField(fields, 'source', nameOf),
  };
}

function valueClassOutcomeOf(fields: Fields, base: OutcomeBase): ValueClassOutcomeMetric {
  return {
    ...base,
    kind: 'value-class',
    label: yaawnLabelOf(fields.label, 'label', valueLabelPrefix),
  };
}

function issueOutcomeOf(fields: Fields, base: OutcomeBase): IssueOutcomeMetric {
  return {
    ...base,
    kind: 'issue',
    ...optionalField(fields, 'createdAt', timestampOf),
    ...optionalField(fields, 'closedAt', timestampOf),
    ...optionalField(fields, 'labels', yaawnLabelsOf),
  };
}

// A copy of the outcome holding only its kind's own fields, each validated;
// throws on anything else, so no stray field (or secret) reaches the log.
export function outcomeMetricOf(value: unknown): OutcomeMetric {
  const fields = fieldsOf(value, 'outcome');
  if (fields.type !== 'outcome') throw new Error('outcome field type is not "outcome"');
  const base: OutcomeBase = {
    type: 'outcome',
    timestamp: timestampOf(fields.timestamp, 'timestamp'),
    issue: positiveIntegerOf(fields.issue, 'issue'),
  };
  switch (oneOf(outcomeKinds, fields.kind, 'kind')) {
    case 'pr':
      return prOutcomeOf(fields, base);
    case 'deploy':
      return deployOutcomeOf(fields, base);
    case 'value-class':
      return valueClassOutcomeOf(fields, base);
    case 'issue':
      return issueOutcomeOf(fields, base);
  }
}

// The lane's sessions ran with all tools allowed, so its metrics file is
// untrusted: never follow a symlink, never read unbounded, never accept a
// file that did not parse and validate.
const maxLaneMetricBytes = 1024 * 1024;
// A retried Codex session runs as "<label> retry <n>" (sessions.ts), the
// name the metrics report folds back into the session it retried.
const sessionLabelPattern = /^[A-Za-z0-9._-]{1,100}(?: retry [1-9]\d{0,2})?$/;

type Fields = Record<string, unknown>;

function fieldsOf(value: unknown, label: string): Fields {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`metrics field ${label} is not an object`);
  }
  return value as Fields;
}

function nonNegative(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new Error(`metrics field ${label} is not a non-negative number`);
  }
  return value;
}

function tokenCountOf(value: unknown, label: string): TokenCount {
  const fields = fieldsOf(value, label);
  return {
    inputTokens: nonNegative(fields.inputTokens, `${label}.inputTokens`),
    cachedTokens: nonNegative(fields.cachedTokens, `${label}.cachedTokens`),
    outputTokens: nonNegative(fields.outputTokens, `${label}.outputTokens`),
  };
}

function usageOf(value: unknown, label: string): Usage {
  const fields = fieldsOf(value, label);
  if ('allAgents' in fields) {
    return { allAgents: tokenCountOf(fields.allAgents, `${label}.allAgents`) };
  }
  return {
    mainAgent: tokenCountOf(fields.mainAgent, `${label}.mainAgent`),
    subagents: tokenCountOf(fields.subagents, `${label}.subagents`),
  };
}

const peakKinds: readonly PeakContext['kind'][] = ['peak', 'lastTurn'];

// A malformed or missing peak only loses the peak, never the session's usage.
function peakContextOf(value: unknown): PeakContext | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const { tokens, kind } = value as Fields;
  if (typeof tokens !== 'number' || !Number.isSafeInteger(tokens) || tokens < 0) {
    return null;
  }
  const knownKind = peakKinds.find((peakKind) => peakKind === kind);
  return knownKind === undefined ? null : { tokens, kind: knownKind };
}

// A malformed duration is dropped, never trusted, and never loses the session.
function durationOf(value: unknown): { durationMs?: number } {
  const valid = typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
  return valid ? { durationMs: value } : {};
}

// Exactly what Date#toISOString writes: the shape first, then a round trip,
// so an impossible date such as February 30 never rolls over into March.
const isoTimestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export function isIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !isoTimestampPattern.test(value))
    return false;
  const time = Date.parse(value);
  return !Number.isNaN(time) && new Date(time).toISOString() === value;
}

// A malformed start or end is dropped, never trusted, and never loses the
// session: the run result shows a dash for what it cannot read.
function sessionWindowOf(
  startedAt: unknown,
  endedAt: unknown,
): Partial<SessionWindow> {
  return {
    ...(isIsoTimestamp(startedAt) ? { startedAt } : {}),
    ...(isIsoTimestamp(endedAt) ? { endedAt } : {}),
  };
}

// Only a known agent name is kept: anything else is dropped, never trusted,
// and never loses the session.
function sessionAgentOf(value: unknown): { agent?: AgentName } {
  const agent = agentNames.find((name) => name === value);
  return agent === undefined ? {} : { agent };
}

function sessionOf(value: unknown, label: string): LaneSession {
  const fields = fieldsOf(value, label);
  if (typeof fields.session !== 'string' || !sessionLabelPattern.test(fields.session)) {
    throw new Error(`metrics field ${label}.session is not a session label`);
  }
  const usage: SessionUsage =
    fields.usage === null ? null : usageOf(fields.usage, `${label}.usage`);
  return {
    session: fields.session,
    usage,
    peakContext: peakContextOf(fields.peakContext),
    ...durationOf(fields.durationMs),
    ...sessionWindowOf(fields.startedAt, fields.endedAt),
    ...sessionAgentOf(fields.agent),
  };
}

// The lane's own metrics file, written at its end into its worktree: the
// sessions that ran, under the names they ran as. Throws on anything else.
export function parseLaneSessions(value: unknown, issue: number): LaneSession[] {
  const fields = fieldsOf(value, 'lane metric');
  if (fields.issue !== issue) {
    throw new Error(`lane metric names #${String(fields.issue)}, expected #${issue}`);
  }
  if (!Array.isArray(fields.sessions)) {
    throw new Error('lane metric field sessions is not an array');
  }
  return fields.sessions.map((session, index) =>
    sessionOf(session, `sessions[${index}]`),
  );
}

// The failure a lane's final write recorded, read as untrusted data: a
// listed cause id is kept, any other cause becomes "unknown"; an unknown
// stage or agent is dropped. null when the lane recorded no failure — a
// done lane, a lane that died before its final write, or a malformed file.
export function parseLaneFailure(value: unknown, issue: number): LaneFailure | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const fields = value as Fields;
  if (fields.issue !== issue || fields.state !== 'failed') return null;
  if (!Object.hasOwn(fields, 'cause')) return null;
  const stage = STAGES.find((known) => known === fields.stage);
  const stageAgent = agentNames.find((name) => name === fields.stageAgent);
  return {
    cause: isFailureCause(fields.cause) ? fields.cause : UNKNOWN_CAUSE,
    ...(stage === undefined ? {} : { stage }),
    ...(stageAgent === undefined ? {} : { stageAgent }),
  };
}

// The lane's review holds only whole numbers, ids from the shipped
// perspective list, known states and endings, and at most as many turns as
// a stored review position holds. Errors name the field, never its value.
const maxLaneReviewTurns = 600;

const isWholeAtLeast = (value: unknown, least: number): value is number =>
  Number.isSafeInteger(value) && (value as number) >= least;

function wholeOf(value: unknown, label: string, least: number): number {
  if (!isWholeAtLeast(value, least)) {
    throw new Error(`metrics field ${label} is not a whole number of at least ${least}`);
  }
  return value;
}

function knownOf<T extends string>(
  known: readonly T[],
  value: unknown,
  label: string,
  kind: string,
): T {
  const match = known.find((candidate) => candidate === value);
  if (match === undefined) throw new Error(`metrics field ${label} is not ${kind}`);
  return match;
}

const reviewPerspectiveIds = (): string[] => reviewPerspectives().map(({ id }) => id);

function laneReviewTurnOf(value: unknown, label: string, ids: string[]): LaneReviewTurn {
  const fields = fieldsOf(value, label);
  return {
    cycle: wholeOf(fields.cycle, `${label}.cycle`, 1),
    perspective: knownOf(ids, fields.perspective, `${label}.perspective`, 'a review perspective'),
    state: knownOf(laneReviewTurnStates, fields.state, `${label}.state`, 'a review turn state'),
    blocking: wholeOf(fields.blocking, `${label}.blocking`, 0),
    nonBlocking: wholeOf(fields.nonBlocking, `${label}.nonBlocking`, 0),
    applied: wholeOf(fields.applied, `${label}.applied`, 0),
    rejected: wholeOf(fields.rejected, `${label}.rejected`, 0),
  };
}

function laneReviewTurnsOf(value: unknown): unknown[] {
  if (!Array.isArray(value) || value.length > maxLaneReviewTurns) {
    throw new Error(`metrics field review.turns is not a list of at most ${maxLaneReviewTurns} turns`);
  }
  return value;
}

function laneReviewCountsOf(fields: Fields): Pick<LaneReview, 'cycles' | 'cyclesRun' | 'parts'> {
  return {
    cycles: wholeOf(fields.cycles, 'review.cycles', 1),
    cyclesRun: wholeOf(fields.cyclesRun, 'review.cyclesRun', 0),
    parts: wholeOf(fields.parts, 'review.parts', 0),
  };
}

function switchedOffOf(value: unknown, ids: string[]): string[] {
  if (!Array.isArray(value) || new Set(value).size !== value.length) {
    throw new Error('metrics field review.switchedOff is not a list of distinct ids');
  }
  value.forEach((id, index) =>
    knownOf(ids, id, `review.switchedOff[${index}]`, 'a review perspective'),
  );
  return ids.filter((id) => value.includes(id));
}

// A copy of the lane's review holding only its own fields, each validated;
// throws on anything else, so an invalid review never reaches the file.
export function checkedLaneReview(value: unknown): LaneReview {
  const fields = fieldsOf(value, 'review');
  const ids = reviewPerspectiveIds();
  return {
    ...laneReviewCountsOf(fields),
    ...optionalField(fields, 'ending', (ending) =>
      knownOf(laneReviewEndings, ending, 'review.ending', 'a review ending'),
    ),
    switchedOff: switchedOffOf(fields.switchedOff, ids),
    turns: laneReviewTurnsOf(fields.turns).map((turn, index) =>
      laneReviewTurnOf(turn, `review.turns[${index}]`, ids),
    ),
  };
}

// An invalid turn is dropped on its own, never the review.
function validTurnOrNone(value: unknown, label: string, ids: string[]): LaneReviewTurn[] {
  try {
    return [laneReviewTurnOf(value, label, ids)];
  } catch {
    return [];
  }
}

function knownEndingOf(value: unknown): { ending?: LaneReviewEnding } {
  const ending = laneReviewEndings.find((known) => known === value);
  return ending === undefined ? {} : { ending };
}

// The review the lane recorded, read as untrusted data: an unknown ending is
// left out, switched-off ids keep only known ones, once each, in list order,
// and a turn that does not validate is dropped. null when the lane recorded
// no review, names another issue, or the review's own counts or turn list
// are malformed.
export function parseLaneReview(value: unknown, issue: number): LaneReview | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const record = value as Fields;
  if (record.issue !== issue) return null;
  try {
    const fields = fieldsOf(record.review, 'review');
    const ids = reviewPerspectiveIds();
    const switchedOff: unknown[] = Array.isArray(fields.switchedOff) ? fields.switchedOff : [];
    return {
      ...laneReviewCountsOf(fields),
      ...knownEndingOf(fields.ending),
      switchedOff: ids.filter((id) => switchedOff.includes(id)),
      turns: laneReviewTurnsOf(fields.turns).flatMap((turn, index) =>
        validTurnOrNone(turn, `review.turns[${index}]`, ids),
      ),
    };
  } catch {
    return null;
  }
}

// Appends one line. O_NOFOLLOW: never append through a symlink planted at
// the log path; the whole line goes out in one write.
export function appendRunMetric(
  record: RunMetric | StepMetric,
  logPath: string,
): void {
  appendLine(record, logPath);
}

function appendLine(line: MetricLine, logPath: string): void {
  mkdirSync(path.dirname(logPath), { recursive: true });
  const descriptor = openSync(
    logPath,
    constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND | constants.O_NOFOLLOW,
  );
  try {
    writeSync(descriptor, `${JSON.stringify(line)}\n`);
  } finally {
    closeSync(descriptor);
  }
}

// Creates `relativeDir` below `root` one folder at a time and refuses any
// folder that is a symlink or no directory: agent sessions with all tools
// allowed write in the worktree, so a planted link must never redirect a
// write out of it.
export function realDirBelow(root: string, relativeDir: string): string {
  let dir = root;
  for (const segment of relativeDir.split('/')) {
    dir = path.join(dir, segment);
    mkdirSync(dir, { recursive: true });
    if (!lstatSync(dir).isDirectory()) {
      throw new Error(`${dir} is not a real directory`);
    }
  }
  return dir;
}

// Appends the record to the issue's own log in its worktree.
export function appendIssueRunMetric(
  worktree: string,
  issue: number,
  record: RunMetric | StepMetric,
): string {
  return appendIssueLine(worktree, issue, record);
}

// Appends one outcome line to the issue's own log in its worktree. Only the
// outcome's own validated fields are written; an invalid outcome, or one
// that names another issue, throws before the log is touched.
export function appendIssueOutcome(
  worktree: string,
  issue: number,
  record: OutcomeMetric,
): string {
  const outcome = outcomeMetricOf(record);
  if (outcome.issue !== issue) {
    throw new Error(`outcome names #${outcome.issue}, expected #${issue}`);
  }
  return appendIssueLine(worktree, issue, outcome);
}

function appendIssueLine(worktree: string, issue: number, line: MetricLine): string {
  realDirBelow(worktree, issueMetricsDir);
  const logPath = path.join(worktree, issueMetricsLogPath(issue));
  appendLine(line, logPath);
  return logPath;
}

// Replaces the lane's metrics file with one JSON line, after every session
// and at the lane's end. O_NOFOLLOW: never write through a planted symlink.
// An invalid review throws before the file is touched.
export function writeLaneMetric(file: string, record: LaneMetric): void {
  const line =
    record.review === undefined ? record : { ...record, review: checkedLaneReview(record.review) };
  const descriptor = openSync(
    file,
    constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW,
  );
  try {
    writeSync(descriptor, `${JSON.stringify(line)}\n`);
  } finally {
    closeSync(descriptor);
  }
}

function readBoundedJson(file: string, maxBytes: number): unknown {
  const descriptor = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stats = fstatSync(descriptor);
    if (!stats.isFile()) throw new Error(`${file} is not a regular file`);
    if (stats.size > maxBytes) {
      throw new Error(`${file} is ${stats.size} bytes (limit ${maxBytes})`);
    }
    return JSON.parse(readFileSync(descriptor, 'utf-8'));
  } finally {
    closeSync(descriptor);
  }
}

export interface LaneRecord {
  sessions: LaneSession[];
  failure: LaneFailure | null;
  review: LaneReview | null;
}

// Reads the lane's metrics file from its worktree, once. Anything unreadable
// or malformed yields no sessions, no failure and no review, never a failed
// append: the log records the run either way.
export function readLaneRecord(file: string, issue: number): LaneRecord {
  let value: unknown;
  try {
    value = readBoundedJson(file, maxLaneMetricBytes);
  } catch {
    return { sessions: [], failure: null, review: null };
  }
  let sessions: LaneSession[];
  try {
    sessions = parseLaneSessions(value, issue);
  } catch {
    sessions = [];
  }
  return {
    sessions,
    failure: parseLaneFailure(value, issue),
    review: parseLaneReview(value, issue),
  };
}

export const readLaneSessions = (file: string, issue: number): LaneSession[] =>
  readLaneRecord(file, issue).sessions;

