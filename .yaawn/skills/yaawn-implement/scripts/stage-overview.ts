import {
  DEFAULT_CONTEXT_LIMIT_TOKENS,
  type PeakLevel,
  peakLevel,
} from '../../../lib/yaawn-context-limit.js';
import { alignTable } from '../../../lib/yaawn-markdown.js';
import { reviewPerspectives } from '../../../lib/yaawn-review-perspectives.js';
import {
  allPassed,
  parseStepStates,
  readVerifyOvernight,
  type StepState,
  type SuiteResult,
  stepName,
  stepStatesPath,
  suiteResults,
  type VerifyOvernightRecord,
} from '../../../lib/yaawn-verification.js';
import { readReviewSettings } from './agent.js';
import { isIsoTimestamp, type LaneSession } from './metrics.js';
import {
  checkedReviewCounts,
  type ReviewCounts,
  readReviewReport,
  type UnresolvedFinding,
  unresolvedFindings,
} from './review-report.js';
import { type ReviewState, readReviewState, type StoredTurn } from './review-state.js';
import { endingText } from './review-turns.js';
import {
  maxSessionFileBytes,
  perspectiveOfSession,
  readSessionFile,
  stageOfSession,
  summaryPath,
} from './session-files.js';
import type { StageProgress, StageStatus } from './stage-progress.js';
import { STAGES, type Stage } from './stages.js';
import type { RunState } from './target-run.js';
import { compactCount, usageLine } from './usage.js';

// The stage overview: one row per run stage with that stage's final state,
// appended to each per-issue result block.

// How many of a row's sessions reported no usage while others did, so its
// tokens cell sums only part of them.
export interface Unreported {
  missing: number;
  sessions: number;
}

// The agent, time, tokens, and peak context cells of a Stages table row; a
// missing cell shows a dash. unreported is set when the tokens cell is
// partial. sessionPeaks holds the peak entry of each session the row lists,
// which go on lines of their own under the table, so the peak cell stays one
// entry wide.
export interface UsageCells {
  agent: string;
  time: string;
  tokens: string;
  peak?: string;
  sessionPeaks?: string[];
  unreported?: Unreported;
}

export interface StageRow extends Partial<UsageCells> {
  stage: Stage;
  state: string;
}

// One session's usage record as the lane logged it.
export type StageSession = LaneSession;

const stageStates: Record<RunState, string> = {
  pending: 'not run',
  running: 'unresolved',
  done: 'passed',
  failed: 'failed',
  skipped: 'not run — target skipped',
};

// What a stage's artifact says about its final state.
interface ArtifactState {
  failed: boolean;
  detail?: string;
}

interface StageArtifact {
  name: string;
  // Throws when the artifact is missing or malformed.
  read: (issue: number) => ArtifactState;
}

function summaryState(issue: number): ArtifactState {
  readSessionFile(summaryPath(issue), maxSessionFileBytes);
  return { failed: false };
}

interface CheckedReview extends ReviewCounts {
  unresolved: UnresolvedFinding[];
}

// Throws when the report is missing, lacks a section, or its verdict counts
// disagree with the findings it lists.
function readCheckedReview(issue: number): CheckedReview {
  const report = readReviewReport(issue);
  return {
    ...checkedReviewCounts(report),
    unresolved: unresolvedFindings(report),
  };
}

// Final state only: findings a fix pass marked fixed are dropped, the open
// ones keep their final note.
function reviewState(issue: number): ArtifactState {
  const { blocking, findings, unresolved } = readCheckedReview(issue);
  if (findings === 0) return { failed: false, detail: 'no findings' };
  const counts = `${findings} finding(s), ${blocking} blocking`;
  if (unresolved.length === 0)
    return { failed: false, detail: `${counts}; all fixed` };
  const open = unresolved.map(({ title, note }) => `${title} (${note})`);
  return { failed: true, detail: `${counts}; unresolved: ${open.join('; ')}` };
}

function fixState(issue: number): ArtifactState {
  const { unresolved } = readCheckedReview(issue);
  return unresolved.length === 0
    ? { failed: false, detail: 'all fixed' }
    : { failed: true, detail: `${unresolved.length} unresolved` };
}

// Bounded and symlink-refusing. Only a failed run may lack the file: it can
// stop before its first command records a state.
function stepStatesText(issue: number, outcome: StepState): string {
  try {
    return readSessionFile(stepStatesPath(issue), maxSessionFileBytes);
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === 'ENOENT';
    if (outcome === 'failed' && missing) return '';
    throw error;
  }
}

// Throws unless every line is a step state, each step recorded once and
// within the record's commands. Steps left unrecorded count as skipped.
function checkedStepStates(
  text: string,
  commands: number,
): Map<number, StepState> {
  const lines = text.split('\n').filter((line) => line.trim() !== '');
  const states = new Map(lines.flatMap((line) => [...parseStepStates(line)]));
  const inRange = [...states.keys()].every((step) => step <= commands);
  if (states.size !== lines.length || !inRange)
    throw new Error('malformed step states');
  return states;
}

// A passed record counts only with a passed state for each of its commands.
function stepResults(
  issue: number,
  record: VerifyOvernightRecord,
): SuiteResult[] {
  const suites = record.commands.map((command, index) => ({
    name: stepName(index + 1),
    command,
  }));
  const text = stepStatesText(issue, record.outcome);
  const states = checkedStepStates(text, suites.length);
  const results = suiteResults(suites, states);
  const passed = record.outcome === 'passed';
  if (passed && (record.failure !== undefined || !allPassed(results)))
    throw new Error('passed record without passing steps');
  return results;
}

function verifyState(issue: number): ArtifactState {
  const record = readVerifyOvernight(issue);
  if (record === null) throw new Error('no valid verification record');
  const results = stepResults(issue, record);
  const passed = results.filter(({ state }) => state === 'passed').length;
  const counts = `${passed}/${results.length} commands passed`;
  const { failure } = record;
  if (!failure) return { failed: record.outcome === 'failed', detail: counts };
  return {
    failed: true,
    detail: `${counts}; ${stepName(failure.step)} failed: ${failure.command}`,
  };
}

const artifacts: Partial<Record<Stage, StageArtifact>> = {
  summarize: { name: 'summary file', read: summaryState },
  review: { name: 'review report', read: reviewState },
  fix: { name: 'review report', read: fixState },
  verify: { name: 'verification record', read: verifyState },
};

// A stage that ran is described by its artifact. Fails closed per row: a
// passed stage whose artifact is missing or malformed is unreadable, while a
// failed stage may never have written one. The message stays generic, so no
// file path or parser detail reaches the result.
function ranText(issue: number, stage: Stage, outcome: string): string {
  const artifact = artifacts[stage];
  if (outcome === 'unresolved' || artifact === undefined) return outcome;
  let state: ArtifactState;
  try {
    state = artifact.read(issue);
  } catch {
    return outcome === 'failed'
      ? 'failed'
      : `unreadable — ${artifact.name} missing or malformed`;
  }
  const word = outcome === 'failed' || state.failed ? 'failed' : 'passed';
  return state.detail ? `${word} — ${state.detail}` : word;
}

const maxNoteLength = 200;

// Capped, so a note can never bloat the table; tableCell sanitizes it with
// the rest of the cell.
function withNote(text: string, note: string | undefined): string {
  if (!note) return text;
  const short =
    note.length > maxNoteLength ? `${note.slice(0, maxNoteLength)}…` : note;
  return text.includes(' — ') ? `${text}; ${short}` : `${text} — ${short}`;
}

function statusText(
  issue: number,
  stage: Stage,
  status: StageStatus | undefined,
): string {
  // A stage the run never recorded fails closed: its end is unknown.
  if (status === undefined) return 'unresolved';
  if (!status.ran) return `not run — ${status.reason}`;
  return withNote(ranText(issue, stage, status.outcome), status.note);
}

// Rows come from the run's stage list, so a stage added there later appears
// as a row without touching this module. Without recorded progress, every
// row follows the target's run state.
export function stageRows(
  issue: number,
  state: RunState,
  progress?: StageProgress,
): StageRow[] {
  return STAGES.map((stage) => ({
    stage,
    state: progress
      ? statusText(issue, stage, progress.get(stage))
      : stageStates[state],
  }));
}

// Cells carry untrusted artifact text: each run of C0 or C1 control
// characters collapses to one space, and every backslash and pipe is
// escaped, so no cell can end early or open a row of its own.
export function tableCell(text: string): string {
  return text
    // eslint-disable-next-line no-control-regex -- matches the C0/C1 control characters an artifact could use to break the table or drive the terminal
    .replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ')
    .trim()
    .replace(/[\\|]/g, (char) => `\\${char}`);
}

const noData = '—';
const laneTotalLabel = 'lane total';
const usageHeader = ['Agent', 'Time', 'Tokens processed'];

const rowCells = (
  stage: string,
  state: string,
  { agent = noData, time = noData, tokens = noData, peak = noData }: Partial<UsageCells>,
): string[] => [stage, state, agent, time, tokens, peak].map(tableCell);

// The peak context column's header names the limit the shares refer to.
const peakHeader = (limit: number): string => `Peak context (limit ${compactCount(limit)})`;

interface LabeledUsage {
  label: string;
  unreported?: Unreported;
}

// One plain-text line naming every row whose tokens cell is partial, so the
// cells stay narrow; null when none is. It goes under its table after a
// blank line, outside the table, and each row label passes tableCell like
// the cells.
function partialTokensNote(rows: LabeledUsage[]): string | null {
  const named = rows.flatMap(({ label, unreported }) =>
    unreported === undefined
      ? []
      : [`${tableCell(label)} (${unreported.missing} of ${unreported.sessions} sessions)`],
  );
  return named.length === 0
    ? null
    : `Partial token counts leave out the sessions that reported no usage: ${named.join(', ')}`;
}

const noteLines = (note: string | null): string[] =>
  note === null ? [] : ['', note];

interface LabeledPeaks {
  label: string;
  sessionPeaks?: string[];
}

// One plain-text line per session, labelled with its row, in row order, so
// every session's peak stays readable without widening the table; none when
// no row lists a session. It goes under its table and its partial tokens
// note, and each label and entry passes tableCell like the cells.
function sessionPeakLines(rows: LabeledPeaks[]): string[] {
  const lines = rows.flatMap(({ label, sessionPeaks = [] }) =>
    sessionPeaks.map((entry) => `- ${tableCell(label)}: ${tableCell(entry)}`),
  );
  return lines.length === 0 ? [] : ['', 'Peak context per session:', ...lines];
}

// One row per stage plus the lane-total row; every cell passes tableCell.
// Cells are padded to their column's width, so the table source itself is
// aligned in a raw file or a terminal wide enough for it; renderers still
// see a normal GFM table. limit is the context limit the peak shares refer to.
// Each stage row's session peaks follow the table; the lane total's are not
// repeated there.
export function stageTable(rows: StageRow[], limit: number, total?: UsageCells): string {
  const header = ['Stage', 'State', ...usageHeader, peakHeader(limit)];
  const body = [
    ...rows.map(({ stage, state, ...cells }) => rowCells(stage, state, cells)),
    rowCells(laneTotalLabel, noData, total ?? {}),
  ];
  const note = partialTokensNote([
    ...rows.map(({ stage, unreported }) => ({ label: stage, unreported })),
    { label: laneTotalLabel, unreported: total?.unreported },
  ]);
  const peakLines = sessionPeakLines(
    rows.map(({ stage, sessionPeaks }) => ({ label: stage, sessionPeaks })),
  );
  return [
    '## Stages',
    '',
    ...alignTable(header, body),
    ...noteLines(note),
    ...peakLines,
  ].join('\n');
}

// Compact wall-clock time, e.g. "45s", "2m 5s", "1h 2m".
function durationText(ms: number): string {
  const seconds = Math.round(ms / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
  return `${seconds}s`;
}

const isDuration = (ms: unknown): ms is number =>
  typeof ms === 'number' && Number.isFinite(ms) && ms >= 0;

// A session's duration counts only when it is a real, non-negative time.
function totalDuration(sessions: StageSession[]): number | null {
  const durations = sessions.map(({ durationMs }) => durationMs).filter(isDuration);
  return durations.length > 0
    ? durations.reduce((total, ms) => total + ms, 0)
    : null;
}

interface Span {
  start: number;
  end: number;
}

// A session's span counts only when both ends are ISO timestamps the lane
// log accepts and the end does not come before the start: malformed timing
// fails closed.
function spanOf({ startedAt, endedAt }: StageSession): Span | null {
  if (!isIsoTimestamp(startedAt) || !isIsoTimestamp(endedAt)) return null;
  const start = Date.parse(startedAt);
  const end = Date.parse(endedAt);
  return start <= end ? { start, end } : null;
}

const twoDigits = (value: number): string => String(value).padStart(2, '0');

// The machine's local wall-clock time, e.g. "02:14:05".
function clockText(ms: number): string {
  const date = new Date(ms);
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map(twoDigits)
    .join(':');
}

// Earliest start → latest end of the sessions that record both, with the
// summed durations in parentheses, e.g. "02:14:05 → 03:01:47 (47m 42s
// summed)". The sum is labeled, since overlapping sessions, gaps, and older
// records make it differ from the range. Each part is computed over the
// sessions that carry its data: older records without start and end show
// the summed time alone, a dash when none of the sessions carry timing.
function timeText(sessions: StageSession[]): string {
  const spans = sessions.map(spanOf).filter((span): span is Span => span !== null);
  const duration = totalDuration(sessions);
  const total = duration === null ? null : `${durationText(duration)} summed`;
  if (spans.length === 0) return total ?? noData;
  const start = Math.min(...spans.map((span) => span.start));
  const end = Math.max(...spans.map((span) => span.end));
  const range = `${clockText(start)} → ${clockText(end)}`;
  return total === null ? range : `${range} (${total})`;
}

// Every agent of the sessions once, in run order.
function agentText(sessions: StageSession[]): string {
  const agents = new Set(
    sessions.flatMap(({ agent }) =>
      typeof agent === 'string' && agent !== '' ? [agent] : [],
    ),
  );
  return agents.size > 0 ? [...agents].join(', ') : noData;
}

// The summed token counts only, so the cell stays narrow; a sum that leaves
// out sessions without usage reads "(partial)", and the table's note names
// how many it leaves out.
function tokensCells(sessions: StageSession[]): Pick<UsageCells, 'tokens' | 'unreported'> {
  const tokens = usageLine(sessions.map(({ usage }) => usage));
  if (tokens === null) return { tokens: noData };
  const missing = sessions.filter(({ usage }) => usage === null).length;
  if (missing === 0 || missing === sessions.length) return { tokens };
  return {
    tokens: `${tokens} (partial)`,
    unreported: { missing, sessions: sessions.length },
  };
}

// The mark a peak's level adds; an ok peak adds none.
const levelMarks: Record<PeakLevel, string[]> = {
  ok: [],
  near: ['near limit'],
  over: ['over limit'],
};

type PeakedSession = StageSession & {
  peakContext: NonNullable<StageSession['peakContext']>;
};

const hasPeak = (session: StageSession): session is PeakedSession =>
  session.peakContext !== null;

// One session's peak with its share of the limit and its marks, e.g.
// "fix-correctness-c1-blocking 110K (92% of limit) · near limit". The share
// is rounded; the marks follow the exact rule, so 89.6 % reads "90% of
// limit" without a near mark.
function peakEntry(
  { session, peakContext }: PeakedSession,
  limit: number,
): string {
  const share = Math.round((peakContext.tokens * 100) / limit);
  const marks = [
    ...levelMarks[peakLevel(peakContext.tokens, limit)],
    ...(peakContext.kind === 'lastTurn' ? ['last turn'] : []),
  ];
  const entry = `${session} ${compactCount(peakContext.tokens)} (${share}% of limit)`;
  return [entry, ...marks].join(' · ');
}

// Every session's peak, highest first, then the sessions without a peak as
// "<label> not recorded" in run order — whether they reported usage or not.
function peakEntries(sessions: StageSession[], limit: number): string[] {
  const peaked = sessions
    .filter(hasPeak)
    .sort((a, b) => b.peakContext.tokens - a.peakContext.tokens);
  const unrecorded = sessions.filter((session) => !hasPeak(session));
  return [
    ...peaked.map((session) => peakEntry(session, limit)),
    ...unrecorded.map(({ session }) => `${session} not recorded`),
  ];
}

const perPerspective = 'per perspective below';

// tabled: the perspectives whose turn sessions the Review perspectives table
// lists.
const isTabled = (
  { session }: StageSession,
  tabled: ReadonlySet<string>,
): boolean => tabled.has(perspectiveOfSession(session) ?? '');

// The one highest peak of the sessions — a stage's own, a perspective's, or
// every session of the lane, perspective turns included; the first in run
// order wins a tie. A dash stands for no sessions.
function highestPeakText(sessions: StageSession[], limit: number): string {
  if (sessions.length === 0) return noData;
  const highest = sessions
    .filter(hasPeak)
    .reduce<PeakedSession | null>(
      (top, session) =>
        top === null || session.peakContext.tokens > top.peakContext.tokens ? session : top,
      null,
    );
  return highest === null ? 'not recorded' : `highest: ${peakEntry(highest, limit)}`;
}

// own: the stage's sessions the Review perspectives table does not list. A
// row whose sessions all sit there points to it.
function stagePeakText(own: StageSession[], all: StageSession[], limit: number): string {
  if (own.length === all.length) return highestPeakText(own, limit);
  if (own.length === 0) return perPerspective;
  return `${highestPeakText(own, limit)}; others ${perPerspective}`;
}

// A stage row lists only its sessions the Review perspectives table does
// not, so every session is listed once.
function stagePeakCells(
  sessions: StageSession[],
  limit: number,
  tabled: ReadonlySet<string>,
): Pick<UsageCells, 'peak' | 'sessionPeaks'> {
  const own = sessions.filter((session) => !isTabled(session, tabled));
  return {
    peak: stagePeakText(own, sessions, limit),
    sessionPeaks: peakEntries(own, limit),
  };
}

function usageCells(sessions: StageSession[]): UsageCells {
  return {
    agent: agentText(sessions),
    time: timeText(sessions),
    ...tokensCells(sessions),
  };
}

// A stage that did not run keeps dashes, whatever session names it.
function stageRan(
  stage: Stage,
  state: RunState,
  progress: StageProgress | undefined,
): boolean {
  if (progress === undefined) return state !== 'pending' && state !== 'skipped';
  return progress.get(stage)?.ran !== false;
}

export interface StageOverviewOptions {
  progress?: StageProgress;
  // The target's per-session usage records in run order, which fill the
  // stage rows; a session whose label names no stage counts only in the
  // lane total.
  sessions?: StageSession[];
  // Every session of the lane, which fills the lane-total row, so it matches
  // the lane's run-tokens line when the lane ran several targets; the
  // target's sessions when left out.
  laneSessions?: StageSession[];
  // The context limit the peak shares refer to.
  contextLimit?: number;
  // The perspectives whose turn sessions the Review perspectives table
  // lists (reviewPerspectivesOverview); those sessions leave the stage rows.
  // None when left out, so every session stays in its stage row.
  tabledPerspectives?: ReadonlySet<string>;
}

export function stageOverview(
  issue: number,
  state: RunState,
  {
    progress,
    sessions = [],
    laneSessions = sessions,
    contextLimit = DEFAULT_CONTEXT_LIMIT_TOKENS,
    tabledPerspectives = new Set<string>(),
  }: StageOverviewOptions = {},
): string {
  const rows = stageRows(issue, state, progress).map((row) => {
    if (!stageRan(row.stage, state, progress)) return row;
    const stageSessions = sessions.filter(
      ({ session }) => stageOfSession(session) === row.stage,
    );
    return {
      ...row,
      ...usageCells(stageSessions),
      ...stagePeakCells(stageSessions, contextLimit, tabledPerspectives),
    };
  });
  return stageTable(rows, contextLimit, {
    ...usageCells(laneSessions),
    peak: highestPeakText(laneSessions, contextLimit),
  });
}

// --- the review perspectives section (Design Decision 52)

const perspectivesHeading = '## Review perspectives';
// Fixed text: an invalid position is untrusted data and never echoed.
const unreadablePosition = 'unreadable — stored review position malformed';

const countOf = (count: number, noun: string): string =>
  `${count} ${noun}${count === 1 ? '' : 's'}`;

// What a reviewed turn raised, and once its fix finished, what that fix
// applied and rejected.
function reviewedText({ blocking, nonBlocking, applied, rejected, finished }: StoredTurn): string {
  const raised = blocking + nonBlocking;
  if (raised === 0) return 'no findings';
  const findings = `${countOf(raised, 'finding')} (${blocking} blocking)`;
  return finished
    ? `${findings}; ${applied} applied, ${rejected} rejected`
    : `${findings}; fix not finished`;
}

function turnText(turn: StoredTurn): string {
  switch (turn.state) {
    case 'started':
      return 'review not finished';
    case 'reviewed':
      return reviewedText(turn);
    case 'nothing to judge':
    case 'sat out':
      return turn.state;
  }
}

function endLine({ end, cycle, cycles }: ReviewState): string {
  return end === null
    ? `Review stopped in cycle ${cycle} of ${cycles}`
    : `Review ended: ${endingText(end.ending)} (${end.cyclesRun} of ${cycles} cycle(s) run)`;
}

// The table's body rows, the note naming its partial tokens cells, and the
// session peak lines that follow it.
interface PerspectivesBody {
  rows: string[][];
  note: string | null;
  peakLines: string[];
}

// One row per perspective of the list, one column per cycle that ran. A
// perspective without a turn in such a cycle was switched off — the review
// ended so, or the settings switch it off now — or else simply not run: a
// stopped review did not reach it, or the review ended before its turn.
class PerspectivesTable {
  private readonly perspectives = reviewPerspectives();
  private readonly switchedOn = new Set(readReviewSettings().perspectives.map(({ id }) => id));

  constructor(
    private readonly state: ReviewState,
    private readonly sessions: StageSession[],
    private readonly contextLimit: number,
  ) {}

  // Every perspective with a row, whose turn sessions the table lists.
  perspectiveIds(): ReadonlySet<string> {
    return new Set(this.perspectives.map(({ id }) => id));
  }

  section(): string {
    const cycles = this.cyclesRun();
    const { rows, note, peakLines } = this.body(cycles);
    const parts = this.partsLine();
    return [
      perspectivesHeading,
      '',
      ...alignTable(this.header(cycles), rows),
      ...noteLines(note),
      ...peakLines,
      '',
      endLine(this.state),
      ...(parts === null ? [] : [parts]),
    ].join('\n');
  }

  private header(cycles: number[]): string[] {
    return [
      'Perspective',
      ...cycles.map((cycle) => `Cycle ${cycle}`),
      ...usageHeader,
      peakHeader(this.contextLimit),
    ];
  }

  private body(cycles: number[]): PerspectivesBody {
    const perspectives = this.perspectives.map(({ id, name }) => ({
      id,
      name,
      usage: this.usageCellsOf(id),
    }));
    const rows = perspectives.map(
      ({ id, name, usage: { agent, time, tokens, peak = noData } }) =>
        [
          name,
          ...cycles.map((cycle) => this.cell(id, cycle)),
          agent,
          time,
          tokens,
          peak,
        ].map(tableCell),
    );
    const note = partialTokensNote(
      perspectives.map(({ name, usage }) => ({
        label: name,
        unreported: usage.unreported,
      })),
    );
    const peakLines = sessionPeakLines(
      perspectives.map(({ name, usage }) => ({
        label: name,
        sessionPeaks: usage.sessionPeaks,
      })),
    );
    return { rows, note, peakLines };
  }

  private cyclesRun(): number[] {
    const { turns, cycle, end } = this.state;
    const last = Math.max(end?.cyclesRun ?? cycle, ...turns.map((turn) => turn.cycle));
    return Array.from({ length: last }, (_, index) => index + 1);
  }

  private cell(id: string, cycle: number): string {
    const turn = this.state.turns.find(
      (stored) => stored.perspective === id && stored.cycle === cycle,
    );
    if (turn !== undefined) return turnText(turn);
    return this.isSwitchedOff(id) ? 'switched off' : 'not run';
  }

  // The agent, time, tokens, and highest peak context of the perspective's
  // review and fix turn sessions, and each session's peak; dashes when none
  // ran.
  private usageCellsOf(id: string): UsageCells {
    const sessions = this.sessions.filter(
      ({ session }) => perspectiveOfSession(session) === id,
    );
    return {
      ...usageCells(sessions),
      peak: highestPeakText(sessions, this.contextLimit),
      sessionPeaks: peakEntries(sessions, this.contextLimit),
    };
  }

  private isSwitchedOff(id: string): boolean {
    return this.state.end?.ending.kind === 'switched off' || !this.switchedOn.has(id);
  }

  // Only a reviewed turn of more than one part ran a whole-change pass; part
  // counts can differ between cycles, so each distinct one is named.
  private partsLine(): string | null {
    const counts = [
      ...new Set(
        this.state.turns
          .filter(({ state, parts }) => state === 'reviewed' && parts > 1)
          .map(({ parts }) => parts),
      ),
    ].sort((a, b) => a - b);
    return counts.length === 0
      ? null
      : `Reviewed in ${counts.join(' or ')} parts plus a whole-change pass`;
  }
}

// The section after ## Stages and the perspectives its table lists, from
// one read of the stored review position through its strict reader.
export interface ReviewPerspectivesOverview {
  section: string | null;
  // Empty unless the section holds the table, so no stage row points to a
  // table that is not there.
  tabledPerspectives: ReadonlySet<string>;
}

const withoutTable = (section: string | null): ReviewPerspectivesOverview => ({
  section,
  tabledPerspectives: new Set(),
});

// A review without a turn shows only its ending when there was nothing to
// review (Design Decision 49); otherwise — no position, or every
// perspective switched off — there is no section, since the stage rows
// already say why.
// sessions: the lane's per-session usage records in run order; each
// perspective row sums its own review and fix turn sessions, and their peaks
// against contextLimit follow the table.
export function reviewPerspectivesOverview(
  issue: number,
  sessions: StageSession[] = [],
  contextLimit: number = DEFAULT_CONTEXT_LIMIT_TOKENS,
): ReviewPerspectivesOverview {
  const stored = readReviewState(issue);
  if (stored.kind === 'missing') return withoutTable(null);
  if (stored.kind === 'invalid')
    return withoutTable([perspectivesHeading, '', unreadablePosition].join('\n'));
  const { state } = stored;
  if (state.turns.length > 0) {
    const table = new PerspectivesTable(state, sessions, contextLimit);
    return { section: table.section(), tabledPerspectives: table.perspectiveIds() };
  }
  return withoutTable(
    state.end?.ending.kind === 'nothing to review'
      ? [perspectivesHeading, '', endLine(state)].join('\n')
      : null,
  );
}
