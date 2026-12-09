import { createHash } from 'node:crypto';
import {
  type Dirent,
  type Stats,
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename } from 'node:path';
import type { AgentName } from '../../../lib/yaawn-agents.js';
import { errorMessage } from '../../../lib/yaawn-errors.js';
import type { ReviewPerspective } from '../../../lib/yaawn-review-perspectives.js';
import { isInstalledPayloadPath, plansDir } from '../../../lib/yaawn-paths.js';
import { transcriptExtension } from './agent.js';
import type { Stage } from './stages.js';

// Where every per-target session file lives, and the safe way to read or
// write a file a --yolo session may have touched.

// Reports, progress logs, and summaries are small markdown files; anything
// a --yolo session left at their paths is read only up to this cap.
export const maxSessionFileBytes = 256 * 1024;

export const summaryPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-summary.md`;
export const llmPlanPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-llm-plan.md`;
export const implementSessionLabel = (chunk: number): string =>
  `overnight-session-${chunk}`;

export const implementTranscriptPath = (
  issue: number,
  chunk: number,
  agent: AgentName,
): string =>
  `${plansDir}/yaawn-${issue}-${implementSessionLabel(chunk)}${transcriptExtension(agent)}`;

// A repair that reruns a session is recorded as "<label> retry <n>"; its
// files use a dash form of that name, so no path holds a space.
export const retryFileLabel = (label: string, retry: number): string =>
  `${label}-retry-${retry}`;

export const implementRetryFileLabel = (chunk: number, retry: number): string =>
  retryFileLabel(implementSessionLabel(chunk), retry);

export const implementRetryTranscriptPath = (
  issue: number,
  chunk: number,
  retry: number,
  agent: AgentName,
): string =>
  `${plansDir}/yaawn-${issue}-${implementRetryFileLabel(chunk, retry)}${transcriptExtension(agent)}`;

export const summarizeTranscriptPath = (issue: number, agent: AgentName): string =>
  `${plansDir}/yaawn-${issue}-summarize-session${transcriptExtension(agent)}`;
export const reviewReportPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-review.md`;

// One review turn: a perspective from the shipped list and the review cycle
// it runs in. Labels and paths are built only from the list's own ids.
export interface ReviewTurn {
  perspective: ReviewPerspective;
  cycle: number;
}

// A change too large for one session is reviewed in parts plus one
// whole-change pass per perspective, named "whole" where a part has its number.
export const wholeChangePass = 'whole';

// A part of a turn by its number, or the turn's whole-change pass.
export type ReviewPart = number | typeof wholeChangePass;

// <id>-c<cycle>-<part>: names a turn's part in its label and its files.
const reviewPartName = ({ perspective, cycle }: ReviewTurn, part: ReviewPart): string =>
  `${perspective.id}-c${cycle}-${part}`;

export const reviewSessionLabel = (turn: ReviewTurn, part: ReviewPart): string =>
  `review-${reviewPartName(turn, part)}`;

// A part's report, or with wholeChangePass the whole-change pass's report.
export const reviewPartReportPath = (
  issue: number,
  turn: ReviewTurn,
  part: ReviewPart,
): string => `${plansDir}/yaawn-${issue}-${reviewSessionLabel(turn, part)}.md`;

// The merged report, every part report, and every whole-change report — an
// earlier run's review-<i> chunk reports too.
export const reviewReportName = (issue: number): RegExp =>
  new RegExp(`^yaawn-${issue}-review(?:-\\d+|-[a-z]+-c\\d+-(?:\\d+|whole))?\\.md$`);

// The review's stored position; reviewReportName never matches it, so the
// stale-report cleanup of a fresh start leaves it to be overwritten.
export const reviewStatePath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-review-state.json`;

export const reviewTranscriptPath = (
  issue: number,
  turn: ReviewTurn,
  part: ReviewPart,
  agent: AgentName,
): string =>
  `${plansDir}/yaawn-${issue}-review-session-${reviewPartName(turn, part)}${transcriptExtension(agent)}`;

export const reviewRetryTranscriptPath = (
  issue: number,
  turn: ReviewTurn,
  part: ReviewPart,
  { retry, agent }: { retry: number; agent: AgentName },
): string =>
  `${plansDir}/yaawn-${issue}-review-session-${reviewPartName(turn, part)}-retry-${retry}${transcriptExtension(agent)}`;

export type FixPass = 'blocking' | 'non-blocking';

export const otherFixPass: Record<FixPass, FixPass> = {
  blocking: 'non-blocking',
  'non-blocking': 'blocking',
};

// fix-<id>-c<cycle>: names a perspective's fix turn in its labels and files.
const fixTurnName = ({ perspective, cycle }: ReviewTurn): string =>
  `fix-${perspective.id}-c${cycle}`;

export const fixSessionLabel = (turn: ReviewTurn, pass: FixPass): string =>
  `${fixTurnName(turn)}-${pass}`;

export const fixTranscriptPath = (
  issue: number,
  turn: ReviewTurn,
  pass: FixPass,
  agent: AgentName,
): string =>
  `${plansDir}/yaawn-${issue}-${fixSessionLabel(turn, pass)}${transcriptExtension(agent)}`;

export const fixRetryTranscriptPath = (
  issue: number,
  turn: ReviewTurn,
  pass: FixPass,
  { retry, agent }: { retry: number; agent: AgentName },
): string =>
  `${plansDir}/yaawn-${issue}-${retryFileLabel(fixSessionLabel(turn, pass), retry)}${transcriptExtension(agent)}`;

export const verifyFixSessionLabel = (fix: number): string =>
  `verify-fix-${fix}`;

export const verifyFixTranscriptPath = (
  issue: number,
  fix: number,
  agent: AgentName,
): string =>
  `${plansDir}/yaawn-${issue}-${verifyFixSessionLabel(fix)}${transcriptExtension(agent)}`;

// The stages whose failures bring main in, and so may start a conflict
// session; the review never does.
export type ConflictStage = Extract<Stage, 'implement' | 'fix' | 'verify'>;

// Conflict session <index> of <stage>: the index counts that stage's conflict
// sessions, each of which also counts as one of its repair sessions.
export const conflictSessionLabel = (
  stage: ConflictStage,
  index: number,
): string => `${stage}-conflict-${index}`;

export const conflictTranscriptPath = (
  issue: number,
  stage: ConflictStage,
  index: number,
  agent: AgentName,
): string =>
  `${plansDir}/yaawn-${issue}-${conflictSessionLabel(stage, index)}${transcriptExtension(agent)}`;

// The conflict session of a main update outside a lane (design, document,
// the launcher): one per update, on the fix stage's agent.
export const mainUpdateConflictLabel = 'main-update-conflict';

export const mainUpdateConflictTranscriptPath = (
  issue: number,
  agent: AgentName,
): string =>
  `${plansDir}/yaawn-${issue}-${mainUpdateConflictLabel}${transcriptExtension(agent)}`;

export const repairVerdictPath = (
  issue: number,
  stage: Stage,
  repair: number,
): string => `${plansDir}/yaawn-${issue}-${stage}-repair-${repair}-verdict.md`;

// The diff a repair session left, saved by the run's repair guard for the
// repair review; never written for a session the guard undid.
export const repairDiffPath = (
  issue: number,
  stage: Stage,
  repair: number,
): string => `${plansDir}/yaawn-${issue}-${stage}-repair-${repair}.diff`;

// The stages whose saved repair diffs the repair review reads; implement's
// repairs are covered by the review stage that follows it.
export type RepairReviewStage = Extract<Stage, 'fix' | 'verify'>;

// Whose repairs a repair review checks: the verify stage's, or one fix
// turn's — each fix turn reviews its own repairs (Design Decision 41).
export type RepairReviewScope = 'verify' | ReviewTurn;

export const repairReviewStage = (scope: RepairReviewScope): RepairReviewStage =>
  scope === 'verify' ? 'verify' : 'fix';

export const repairReviewSessionLabel = (scope: RepairReviewScope): string =>
  `${scope === 'verify' ? 'verify' : fixTurnName(scope)}-repair-review`;

// "-session" like a review session's transcript: an agent whose transcript
// ends in .md would otherwise write it to the report's own path.
export const repairReviewTranscriptPath = (
  issue: number,
  scope: RepairReviewScope,
  agent: AgentName,
): string =>
  `${plansDir}/yaawn-${issue}-${repairReviewSessionLabel(scope)}-session${transcriptExtension(agent)}`;

export const repairReviewRetryTranscriptPath = (
  issue: number,
  scope: RepairReviewScope,
  retry: number,
  agent: AgentName,
): string =>
  `${plansDir}/yaawn-${issue}-${retryFileLabel(repairReviewSessionLabel(scope), retry)}${transcriptExtension(agent)}`;

export const repairReviewReportPath = (
  issue: number,
  scope: RepairReviewScope,
): string => `${plansDir}/yaawn-${issue}-${repairReviewSessionLabel(scope)}.md`;

// Every fix turn's repair review report — and the one report of the fix
// stage before fix turns — so an earlier run's never stands in for this one's.
export const fixRepairReviewReportName = (issue: number): RegExp =>
  new RegExp(`^yaawn-${issue}-fix(?:-[a-z]+-c\\d+)?-repair-review\\.md$`);

// A relaunch keeps the stage's repair diffs an earlier run left unreviewed
// in this one file, which the repair review reads first.
export const earlierRepairDiffPath = (
  issue: number,
  stage: RepairReviewStage,
): string => `${plansDir}/yaawn-${issue}-${stage}-earlier-repairs.diff`;

// Saved diffs hold whole binary patches; anything larger fails the review.
const maxRepairDiffBytes = 64 * 1024 * 1024;

// The sha256 of every repair diff this run saved, by path. No repair
// snapshot covers .yaawn/plans/, so a later session may delete, replace, or
// rewrite a saved diff; the repair review checks each against its digest.
const savedDiffDigests = new Map<string, string>();

const sha256 = (content: string): string =>
  createHash('sha256').update(content).digest('hex');

export function saveRepairDiff(path: string, diff: string): void {
  writeReportFile(path, diff);
  savedDiffDigests.set(path, sha256(diff));
}

export function removeRepairDiff(path: string): void {
  rmSync(path, { force: true });
  savedDiffDigests.delete(path);
}

interface RepairDiffEntry {
  path: string;
  // 0 for the earlier run's diff, else the repair number.
  order: number;
  isFile: boolean;
}

const repairDiffName = (issue: number, stage: RepairReviewStage): RegExp =>
  new RegExp(
    `^yaawn-${issue}-${stage}-(?:repair-(\\d{1,9})|earlier-repairs)\\.diff$`,
  );

function repairDiffOrder(name: RegExp, fileName: string): number | null {
  const match = name.exec(fileName);
  return match === null ? null : Number(match[1] ?? 0);
}

const byOrder = (left: { order: number }, right: { order: number }): number =>
  left.order - right.order;

// Every entry in the plans directory named like one of the stage's repair
// diffs, in review order; a missing plans directory holds none.
function repairDiffEntries(
  issue: number,
  stage: RepairReviewStage,
): RepairDiffEntry[] {
  const name = repairDiffName(issue, stage);
  return plansDirEntries()
    .flatMap((entry) => {
      const order = repairDiffOrder(name, entry.name);
      return order === null
        ? []
        : [{ path: `${plansDir}/${entry.name}`, order, isFile: entry.isFile() }];
    })
    .sort(byOrder);
}

function plansDirEntries(): Dirent[] {
  try {
    return readdirSync(plansDir, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

// The paths of the stage's diffs this run saved, in review order.
function savedDiffPaths(issue: number, stage: RepairReviewStage): string[] {
  const name = repairDiffName(issue, stage);
  return [...savedDiffDigests.keys()]
    .flatMap((path) => {
      const order = repairDiffOrder(name, basename(path));
      return order === null ? [] : [{ path, order }];
    })
    .sort(byOrder)
    .map(({ path }) => path);
}

// Never through a symlink, and only up to the size cap.
function readRepairDiff(path: string): string {
  try {
    return readSessionFile(path, maxRepairDiffBytes);
  } catch (error) {
    throw new Error(
      `the saved repair diff ${path} is gone or no regular file: ${errorMessage(error)}`,
    );
  }
}

function checkSavedDiff(path: string): void {
  if (sha256(readRepairDiff(path)) !== savedDiffDigests.get(path))
    throw new Error(`the saved repair diff ${path} changed after the run saved it`);
}

// The diffs the stage's repair and conflict sessions saved this run, and
// the earlier run's, by repair number. Throws when one is gone, no longer a
// regular file, or changed since the run saved it, so a session can never
// hide a repair from the review (fail closed).
export function savedRepairDiffs(
  issue: number,
  stage: RepairReviewStage,
): string[] {
  const paths = savedDiffPaths(issue, stage);
  paths.forEach(checkSavedDiff);
  return paths;
}

// At the stage start: an earlier run's repairs whose changes the repair
// review never passed stay in the worktree, so their diffs are merged into
// the earlier-repairs diff and reviewed with this run's. An entry that is no
// regular file fails the stage; nothing is removed before every diff is read.
export function keepEarlierRepairDiffs(
  issue: number,
  stage: RepairReviewStage,
): void {
  savedDiffPaths(issue, stage).forEach((path) => savedDiffDigests.delete(path));
  const entries = repairDiffEntries(issue, stage);
  const notFile = entries.find(({ isFile }) => !isFile);
  if (notFile !== undefined)
    throw new Error(
      `the saved repair diff ${notFile.path} is no regular file — remove it, then relaunch the lane`,
    );
  const earlier = entries.map(({ path }) => readRepairDiff(path)).join('');
  const earlierPath = earlierRepairDiffPath(issue, stage);
  if (earlier !== '') saveRepairDiff(earlierPath, earlier);
  entries
    .filter(({ path }) => earlier === '' || path !== earlierPath)
    .forEach(({ path }) => rmSync(path, { force: true }));
}

// Once the repair review passed them: the stage's diffs are reviewed.
export function removeSavedRepairDiffs(
  issue: number,
  stage: RepairReviewStage,
): void {
  repairDiffEntries(issue, stage).forEach(({ path }) =>
    rmSync(path, { force: true }),
  );
  savedDiffPaths(issue, stage).forEach(removeRepairDiff);
}

// A perspective's turn sessions, its id captured: review-<id>-c<cycle>-<part>
// (reviewSessionLabel), and fix-<id>-c<cycle>- with a fix pass
// (fixSessionLabel) or the fix turn's repair review (repairReviewSessionLabel).
// The one grammar both stageOfSession and perspectiveOfSession read.
const reviewTurnLabel = /^review-([a-z]+)-c\d+-(?:\d+|whole)$/;
const fixTurnLabel = /^fix-([a-z]+)-c\d+-(?:blocking|non-blocking|repair-review)$/;

// The stage each session label above belongs to; a label of no stage
// matches none.
const sessionStages: [RegExp, Stage][] = [
  [/^overnight-session-\d+$/, 'implement'],
  [/^summarize$/, 'summarize'],
  [/^review-\d+$/, 'review'],
  [reviewTurnLabel, 'review'],
  [/^fix-session-(blocking|non-blocking)$/, 'fix'],
  [fixTurnLabel, 'fix'],
  [/^verify-fix-\d+$/, 'verify'],
];

// Labels that name their stage first: a conflict session
// (conflictSessionLabel) and the verify stage's or the pre-turn fix stage's
// repair review (repairReviewSessionLabel).
const stagePrefixedSessions: RegExp[] = [
  /^(implement|fix|verify)-conflict-\d+$/,
  /^(fix|verify)-repair-review$/,
];

// A retried session is recorded as "<label> retry <n>" (see runSession).
const retrySuffix = / retry [1-9]\d*$/;

export function stageOfSession(label: string): Stage | undefined {
  const baseLabel = label.replace(retrySuffix, '');
  const fixedStage = sessionStages.find(([pattern]) => pattern.test(baseLabel))?.[1];
  const prefixedStage = stagePrefixedSessions
    .map((pattern) => pattern.exec(baseLabel)?.[1])
    .find(Boolean) as Stage | undefined;
  return fixedStage ?? prefixedStage;
}

// The perspective of a review or fix turn session; a label of no perspective
// turn matches none.
const perspectiveSessions: RegExp[] = [reviewTurnLabel, fixTurnLabel];

export function perspectiveOfSession(label: string): string | undefined {
  const baseLabel = label.replace(retrySuffix, '');
  return perspectiveSessions
    .map((pattern) => pattern.exec(baseLabel)?.[1])
    .find((id) => id !== undefined);
}

export const usageReportPath = (issue: number, session: string): string =>
  `${plansDir}/yaawn-${issue}-${session}-usage`;

// Reads a file a --yolo session may have written (chunk report, merged
// report, progress log, summary). lstat first: a symlink is not a regular
// file. Then open with O_NOFOLLOW and cap the size on the opened descriptor,
// so a symlink swapped in between is never followed. ENOENT keeps its code,
// so callers can treat a missing file as "none".
export function readSessionFile(path: string, limitBytes: number): string {
  const stats: Stats = lstatSync(path);
  if (!stats.isFile()) throw new Error(`${path} is not a regular file`);
  const descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const { size } = fstatSync(descriptor);
    if (size > limitBytes) {
      throw new Error(`${path} is ${size} bytes (limit ${limitBytes})`);
    }
    return readFileSync(descriptor, 'utf-8');
  } finally {
    closeSync(descriptor);
  }
}

// The stale file is removed first and "wx" refuses to create through anything
// that reappears at the path, so a report is always re-created by this run and
// never written through a symlink a session left behind.
export function writeReportFile(path: string, report: string): void {
  rmSync(path, { force: true });
  writeFileSync(path, report, { flag: 'wx' });
}

// A verdict is one status line plus a few out-of-issue and yaawn-defect
// lines; anything a --yolo session left at its path is read only up to this
// cap, and at most maxVerdictListLines lines of each kind count.
const maxVerdictBytes = 16 * 1024;
const maxVerdictTextLength = 200;
const maxVerdictListLines = 20;
const toolNamePattern = /^[A-Za-z0-9._+@/-]{1,64}$/;
const outOfIssuePrefix = 'out-of-issue:';
const yaawnDefectPrefix = 'yaawn-defect:';
const yaawnDefectSeparator = ' — ';
const noVerdict = { status: 'none' } as const;

// What a repair session says about its own work. The run reads it as data:
// progress — not the verdict — decides whether the stage goes on.
export type RepairStatus =
  | { status: 'repaired' }
  | { status: 'outside'; cause: 'expired login' | 'full disk' }
  | { status: 'outside'; cause: 'undeclared tool'; tool: string }
  // A cause in an installed yaawn file: the project cannot repair it.
  | { status: 'outside'; cause: 'yaawn defect' }
  | { status: 'blocked'; reason: string }
  | { status: 'none' };

// One installed yaawn file a repair session names as the cause, and what
// goes wrong in it.
export interface YaawnDefect {
  file: string;
  symptom: string;
}

export type RepairVerdict = RepairStatus & {
  outOfIssue: string[];
  yaawnDefects: YaawnDefect[];
};

export function isControlCharacter(character: string): boolean {
  const code = character.codePointAt(0) ?? 0;
  return code < 0x20 || (code >= 0x7f && code <= 0x9f);
}

// Agent text is embedded as data only: one line, no control, bidi, or
// zero-width characters, capped in length.
function verdictText(text: string): string {
  return [...text]
    .map((character) => (isControlCharacter(character) ? ' ' : character))
    .join('')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxVerdictTextLength);
}

const afterPrefix = (line: string, prefix: string): string | null =>
  line.toLowerCase().startsWith(prefix) ? line.slice(prefix.length) : null;

function outsideStatus(cause: string): RepairStatus {
  const normalized = cause.trim().replace(/\s+/g, ' ');
  const lowerCause = normalized.toLowerCase();
  if (
    lowerCause === 'expired login' ||
    lowerCause === 'full disk' ||
    lowerCause === 'yaawn defect'
  )
    return { status: 'outside', cause: lowerCause };
  const tool = afterPrefix(normalized, 'undeclared tool ');
  return tool !== null && toolNamePattern.test(tool)
    ? { status: 'outside', cause: 'undeclared tool', tool }
    : noVerdict;
}

function blockedStatus(reason: string): RepairStatus {
  const text = verdictText(reason);
  return text === '' ? noVerdict : { status: 'blocked', reason: text };
}

function parseStatus(line: string): RepairStatus {
  if (line.toLowerCase() === 'repaired') return { status: 'repaired' };
  const outside = afterPrefix(line, 'outside:');
  if (outside !== null) return outsideStatus(outside);
  const blocked = afterPrefix(line, 'blocked:');
  return blocked === null ? noVerdict : blockedStatus(blocked);
}

// The sanitized text of every line that starts with the prefix; empty ones
// are dropped.
function prefixedTexts(lines: string[], prefix: string): string[] {
  return lines
    .map((line) => afterPrefix(line, prefix))
    .filter((text): text is string => text !== null)
    .map(verdictText)
    .filter((text) => text !== '');
}

const outOfIssueLines = (lines: string[]): string[] =>
  prefixedTexts(lines, outOfIssuePrefix).slice(0, maxVerdictListLines);

// "<file> — <symptom>"; a text that lacks either part names no defect, and
// a file off the installed payload list names none either: a session cannot
// blame yaawn for a project problem.
function yaawnDefect(text: string): YaawnDefect[] {
  const separator = text.indexOf(yaawnDefectSeparator);
  if (separator < 0) return [];
  const file = text.slice(0, separator).trim();
  const symptom = text.slice(separator + yaawnDefectSeparator.length).trim();
  return file === '' || symptom === '' || !isInstalledPayloadPath(file)
    ? []
    : [{ file, symptom }];
}

const yaawnDefectLines = (lines: string[]): YaawnDefect[] =>
  prefixedTexts(lines, yaawnDefectPrefix)
    .flatMap(yaawnDefect)
    .slice(0, maxVerdictListLines);

// Null when the file is missing, a symlink, oversized, or unreadable.
function readVerdictLines(path: string): string[] | null {
  try {
    return readSessionFile(path, maxVerdictBytes)
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '');
  } catch {
    return null;
  }
}

const unnamedYaawnDefect: RepairStatus = {
  status: 'blocked',
  reason: 'the yaawn defect it reported names no installed yaawn file',
};

// "outside: yaawn defect" stands only with a counted defect line; without
// one the step is blocked like any step the session could not do.
const gatedStatus = (
  status: RepairStatus,
  yaawnDefects: YaawnDefect[],
): RepairStatus =>
  status.status === 'outside' &&
  status.cause === 'yaawn defect' &&
  yaawnDefects.length === 0
    ? unnamedYaawnDefect
    : status;

// The outside cause a verdict names, as one line for the tail.
export function outsideCauseText(
  status: Extract<RepairStatus, { status: 'outside' }>,
): string {
  return status.cause === 'undeclared tool'
    ? `${status.cause} ${status.tool}`
    : status.cause;
}

// The status is the first non-empty line; every later out-of-issue: line
// names one repair outside the issue. A file that cannot be read or has an
// invalid status line yields "none" with no out-of-issue lines — never throws.
// Every yaawn-defect: line names one defect, whatever the status; a line
// that does not parse or names a file off the installed payload list is
// dropped.
export function readRepairVerdict(path: string): RepairVerdict {
  const lines = readVerdictLines(path) ?? [];
  const [statusLine = '', ...rest] = lines;
  const yaawnDefects = yaawnDefectLines(lines);
  const status = gatedStatus(parseStatus(statusLine), yaawnDefects);
  return status.status === 'none'
    ? { ...status, outOfIssue: [], yaawnDefects }
    : { ...status, outOfIssue: outOfIssueLines(rest), yaawnDefects };
}
