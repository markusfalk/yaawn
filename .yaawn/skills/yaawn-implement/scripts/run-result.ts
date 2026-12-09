import { writeFileSync } from 'node:fs';
import type { AgentName } from '../../../lib/yaawn-agents.js';
import { DEFAULT_CONTEXT_LIMIT_TOKENS } from '../../../lib/yaawn-context-limit.js';
import { errorMessage } from '../../../lib/yaawn-errors.js';
import { type Issue, issueRefs } from '../../../lib/yaawn-issues.js';
import {
  type ContextLimitRead,
  failedStageFields,
  readContextLimit,
} from './agent.js';
import { type RecordedCause, UNKNOWN_CAUSE } from './failure-causes.js';
import { filesToChange } from './groups.js';
import type { InstalledCheck } from './installed-changes.js';
import { prototypeNote } from './lanes.js';
import { isInstalledPayloadPath } from '../../../lib/yaawn-paths.js';
import type { LaneFailure } from './metrics.js';
import { plainText } from './result-text.js';
import {
  type YaawnDefect,
  maxSessionFileBytes,
  readSessionFile,
  summaryPath,
} from './session-files.js';
import type { SessionHandle } from './session-specs.js';
import { reportLaneMetric } from './session-usage.js';
import {
  reviewPerspectivesOverview,
  type StageSession,
  stageOverview,
} from './stage-overview.js';
import type { StageProgress } from './stage-progress.js';
import type { RunOutcome, RunState } from './target-run.js';
import { laneResultPath } from './targets.js';
import { type Blocker, blockerCause, unblockLine } from './unblock.js';

// The lane's final result: one short block per target and the run result line.
// No yaawn-owned file path appears anywhere in it.

export type TargetResultOptions = {
  sessions?: StageSession[];
  // Every session of the lane, for the lane-total row; the target's sessions
  // when left out.
  laneSessions?: StageSession[];
  progress?: StageProgress;
  outOfIssue?: string[];
  // The defects in installed yaawn files the target's repairs reported.
  yaawnDefects?: readonly YaawnDefect[];
  // The installed yaawn files the target's sessions changed, and the
  // sessions whose check was skipped.
  installedChanges?: readonly InstalledCheck[];
  // A prototype target ends with the prototype note.
  prototype?: boolean;
  // What blocked a failed target, or skipped it after an outside cause.
  blocker?: Blocker;
  // The limit the Peak context cells measure against, and the note an
  // invalid or unreadable setting adds; the default limit when left out.
  contextLimit?: ContextLimitRead;
};

// --- out-of-issue lines

// What one repair session left behind that the result may name: the files
// the repair guard saw it change and its verdict's out-of-issue lines.
export interface RepairChanges {
  changed: string[];
  outOfIssue: string[];
}

const outOfIssueLead = 'Also repaired outside this issue: ';
const maxOutOfIssueLineLength = 200;
const maxListLength = maxOutOfIssueLineLength - outOfIssueLead.length;

const outOfIssueLine = (text: string): string =>
  plainText(`${outOfIssueLead}${text}`).slice(0, maxOutOfIssueLineLength);

// A Files to Change entry lists the file itself or a directory above it.
const isListed = (file: string, allowedFiles: string[]): boolean =>
  allowedFiles.some(
    (listed) => file === listed || file.startsWith(`${listed}/`),
  );

const pathCharacter = /[\p{L}\p{N}_./-]/u;
// A dot ends a sentence after a path; a dot followed by more of a path,
// as in lib/a.ts.backup, names another file.
const pathContinuation = /^\.?[\p{L}\p{N}_/-]/u;

// The name stands as a whole path in the text, not as part of a longer one.
function namesPath(text: string, name: string): boolean {
  const matchAt = (from: number): boolean => {
    const start = text.indexOf(name, from);
    if (start < 0) return false;
    const before = text.slice(0, start).at(-1) ?? '';
    const after = text.slice(start + name.length);
    const whole = !pathCharacter.test(before) && !pathContinuation.test(after);
    return whole || matchAt(start + 1);
  };
  return name !== '' && matchAt(0);
}

// A name longer than one line goes over several lines of its own.
const nameParts = (name: string): string[] =>
  Array.from({ length: Math.ceil(name.length / maxListLength) }, (_, index) =>
    name.slice(index * maxListLength, (index + 1) * maxListLength),
  );

// As many names per line as fit, so every name shows in full.
function fileLists(names: string[]): string[] {
  const short = names.filter((name) => name.length <= maxListLength);
  const long = names.filter((name) => name.length > maxListLength);
  const packed = short.reduce<string[]>((lists, name) => {
    const last = lists.at(-1);
    const joined = `${last}, ${name}`;
    return last !== undefined && joined.length <= maxListLength
      ? [...lists.slice(0, -1), joined]
      : [...lists, name];
  }, []);
  return [...packed, ...long.flatMap(nameParts)];
}

const namesAnyPath = (text: string, names: string[]): boolean =>
  names.some((name) => namesPath(plainText(text), name));

// One line per out-of-issue line of the repair's verdict, plus lines naming
// the files it changed outside the plan's Files to Change that no shown
// verdict line names — nothing out of scope goes unnamed. An installed yaawn
// file is no repair outside the issue: the result lists it on its own, so a
// verdict line naming an installed file the repair changed is left out too.
export function outOfIssueLines(
  { changed, outOfIssue }: RepairChanges,
  allowedFiles: string[],
): string[] {
  const changedInstalledNames = changed
    .filter(isInstalledPayloadPath)
    .map(plainText);
  const verdictLines = outOfIssue
    .filter((text) => plainText(text) !== '')
    .filter((text) => !namesAnyPath(text, changedInstalledNames))
    .map(outOfIssueLine);
  const shownTexts = verdictLines.map((line) =>
    line.slice(outOfIssueLead.length),
  );
  const unnamed = changed
    .filter((file) => !isListed(file, allowedFiles))
    .filter((file) => !isInstalledPayloadPath(file))
    .map(plainText)
    .filter(
      (name) =>
        name !== '' && !shownTexts.some((text) => namesPath(text, name)),
    );
  const fileLines = fileLists(unnamed).map(
    (list) => `${outOfIssueLead}${list}`,
  );
  return [...verdictLines, ...fileLines];
}

// Adds one kept repair's lines to its target's lines for the result.
export function recordOutOfIssue(
  handle: SessionHandle,
  target: Issue,
  repair: RepairChanges,
): void {
  const lines = outOfIssueLines(repair, filesToChange(target).files);
  if (lines.length === 0) return;
  const recorded = handle.outOfIssue.get(target.number) ?? [];
  handle.outOfIssue.set(target.number, [...recorded, ...lines]);
}

// Each distinct line once: every repair stays named.
function outOfIssueBlock(lines: string[]): string | null {
  const distinct = [...new Set(lines)];
  if (distinct.length === 0) return null;
  return distinct.map((line) => `- ${line}`).join('\n');
}

// Adds one repair's counted yaawn defects to its target's defects for the
// result.
export function recordYaawnDefects(
  handle: SessionHandle,
  target: Issue,
  defects: readonly YaawnDefect[],
): void {
  if (defects.length === 0) return;
  const recorded = handle.yaawnDefects.get(target.number) ?? [];
  handle.yaawnDefects.set(target.number, [...recorded, ...defects]);
}

// File and symptom are agent text: plain text keeps a backtick or a line
// break from breaking out of the code span or the bullet.
const yaawnDefectBullet = ({ file, symptom }: YaawnDefect): string =>
  `- \`${plainText(file)}\` — ${plainText(symptom)}`;

// Each distinct defect once, one bullet each — on a done target too, since a
// non-blocking defect still needs reporting to yaawn.
function yaawnDefectsBlock(defects: readonly YaawnDefect[]): string | null {
  const bullets = [...new Set(defects.map(yaawnDefectBullet))];
  if (bullets.length === 0) return null;
  return ['**yaawn defects:**', ...bullets].join('\n');
}

const maxUncheckedReasonLength = 200;

// File and reason are agent or git text: shown as plain text.
function installedCheckBullet(check: InstalledCheck): string {
  if (check.kind === 'changed')
    return `- \`${plainText(check.file)}\` — ${check.stage}`;
  const reason = plainText(check.reason).slice(0, maxUncheckedReasonLength);
  return `- ${check.stage} session not checked for installed yaawn file changes: ${reason}`;
}

// Each file once per stage that changed it, and each skipped check once —
// on a done target too: the rule block failed to hold in that stage.
function installedChangesBlock(checks: readonly InstalledCheck[]): string | null {
  const bullets = [...new Set(checks.map(installedCheckBullet))];
  if (bullets.length === 0) return null;
  return ['**Installed yaawn files changed:**', ...bullets].join('\n');
}

// A done target shows no To-unblock line, so it hands on no cause either.
const shownBlocker = (state: RunState, blocker: Blocker | undefined): Blocker | null =>
  blocker !== undefined && state !== 'done' ? blocker : null;

// The cause id a target hands on: the one its To-unblock line names, or null
// when the result shows no such line.
export function targetCause(
  state: RunState,
  blocker: Blocker | undefined,
): RecordedCause | null {
  const shown = shownBlocker(state, blocker);
  return shown === null ? null : blockerCause(shown);
}

// What the lane's metric records when its issue did not end done: the cause
// its To-unblock line names ("unknown" when it shows none), the stage it
// failed in and that stage's agent. null for a done issue.
export function laneFailure(parent: number, outcome: RunOutcome): LaneFailure | null {
  const state = outcome.states.get(parent) ?? 'failed';
  if (state === 'done') return null;
  return {
    cause: targetCause(state, outcome.blockers.get(parent)) ?? UNKNOWN_CAUSE,
    ...failedStageFields(outcome.lastStages.get(parent)),
  };
}

export function targetResult(
  issue: number,
  state: RunState,
  options: TargetResultOptions = {},
): string {
  const {
    sessions = [],
    laneSessions = sessions,
    progress,
    outOfIssue = [],
    yaawnDefects = [],
    installedChanges = [],
    prototype = false,
    blocker,
    contextLimit: { limit, warning } = {
      limit: DEFAULT_CONTEXT_LIMIT_TOKENS,
    },
  } = options;
  const parts = [`#${issue} ${state}`];
  // The console prints the summary file verbatim: console and file stay the
  // same short text.
  try {
    parts.push(readSessionFile(summaryPath(issue), maxSessionFileBytes).trim());
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      parts.push(`could not read the summary: ${errorMessage(error)}`);
    }
  }
  // Per perspective and cycle what the review did, with each perspective's
  // agent, time, and tokens; none when no turn ran. Read first, so the
  // stage rows leave out only the turn sessions its table lists.
  const perspectives = reviewPerspectivesOverview(issue, sessions, limit);
  // The blank line keeps the table a markdown block of its own. The stage
  // rows carry the review and verification results and each stage's agent,
  // time, and tokens; the lane-total row sums every session of the lane.
  const stages = stageOverview(issue, state, {
    progress,
    sessions,
    laneSessions,
    contextLimit: limit,
    tabledPerspectives: perspectives.tabledPerspectives,
  });
  parts.push(`\n${stages}`);
  if (perspectives.section) parts.push(`\n${perspectives.section}`);
  // Right under the last table: why its limit is the default.
  if (warning) parts.push(`\n${plainText(warning)}`);
  // Repairs outside the issue go into its branch: each is named once.
  const repairs = outOfIssueBlock(outOfIssue);
  if (repairs) parts.push(`\n${repairs}`);
  const defects = yaawnDefectsBlock(yaawnDefects);
  if (defects) parts.push(`\n${defects}`);
  const installed = installedChangesBlock(installedChanges);
  if (installed) parts.push(`\n${installed}`);
  if (prototype) parts.push(`\n${prototypeNote(issue)}`);
  // Last: what the Developer must do. A done target shows no repair details.
  const shown = shownBlocker(state, blocker);
  if (shown) parts.push(`\n${unblockLine(shown)}`);
  return parts.join('\n');
}

function targetsIn(states: Map<number, RunState>, state: RunState): number[] {
  return [...states]
    .filter(([, targetState]) => targetState === state)
    .map(([issue]) => issue);
}

function countWithRefs(issues: number[], label: string): string {
  const refs = issues.length > 0 ? ` (${issueRefs(issues)})` : '';
  return `${issues.length} ${label}${refs}`;
}

function runResultLine(states: Map<number, RunState>): string {
  const done = targetsIn(states, 'done');
  if (done.length === states.size) {
    return `run result: all ${states.size} targets done`;
  }
  const failed = countWithRefs(targetsIn(states, 'failed'), 'failed');
  const skipped = countWithRefs(targetsIn(states, 'skipped'), 'skipped');
  return `run result: ${done.length} done, ${failed}, ${skipped}`;
}

// Every session of the lane: the lane-total row sums it.
const laneSessionsOf = (outcome: RunOutcome): StageSession[] =>
  [...outcome.usage.values()].flat();

// The lane total sits right under the run result line, so the parent's
// summary shows it per lane. No run-wide token list: usage stays in the
// metrics log.
export function runLines(outcome: RunOutcome): string {
  return runResultLine(outcome.states);
}

function finalResult(outcome: RunOutcome): string {
  const laneSessions = laneSessionsOf(outcome);
  // Read once, so every target measures against the same limit.
  const contextLimit = readContextLimit();
  const targets = [...outcome.states].map(([issue, state]) =>
    targetResult(issue, state, {
      sessions: outcome.usage.get(issue),
      laneSessions,
      progress: outcome.progress.get(issue),
      outOfIssue: outcome.outOfIssue.get(issue),
      yaawnDefects: outcome.yaawnDefects.get(issue),
      installedChanges: outcome.installedChanges.get(issue),
      prototype: outcome.prototypes.has(issue),
      blocker: outcome.blockers.get(issue),
      contextLimit,
    }),
  );
  return ['--- summary', ...targets, runLines(outcome)].join('\n\n');
}

export function reportFinalResult(
  parent: number,
  outcome: RunOutcome,
  agent: AgentName,
): void {
  const result = finalResult(outcome);
  console.log(`\n${result}`);
  writeFileSync(laneResultPath(parent), `${result}\n`);
  reportLaneMetric(parent, outcome, agent, laneFailure(parent, outcome));
}
