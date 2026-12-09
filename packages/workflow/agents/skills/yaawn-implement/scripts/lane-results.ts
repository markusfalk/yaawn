import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  rmSync,
  writeSync,
} from 'node:fs';
import path from 'node:path';
import { errorMessage } from '../../../lib/yaawn-errors.js';
import { plansDir } from '../../../lib/yaawn-paths.js';
import { isPrototype } from '../../../lib/yaawn-worktree-names.js';
import { readContextLimit } from './agent.js';
import type { RecordedCause } from './failure-causes.js';
import { prototypeNote } from './lanes.js';
import { realDirBelow } from './metrics.js';
import type { LaneRun } from './parallel.js';
import { plainText } from './result-text.js';
import { type StageRow, stageTable } from './stage-overview.js';
import { laneFailedIn, notRunReasons } from './stage-progress.js';
import {
  type FailureNote,
  laneStartedLabel,
  runningResult,
  runResultLine as outcomeResultLine,
  STAGES,
  type Stage,
  type StageLabel,
} from './stages.js';
import { laneResultPath, resultPath } from './targets.js';
import { type Blocker, blockerCause, unblockLine, unblockLineNote } from './unblock.js';

// Each lane's result file in its worktree, and the combined summary.

const maxResultBytes = 1024 * 1024;

// O_NOFOLLOW: the lane's sessions run with all tools allowed, so the result
// file could be a symlink to a secret — never follow it into the main copy.
function readBoundedFile(file: string): string {
  const descriptor = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const { size } = fstatSync(descriptor);
    if (size > maxResultBytes)
      throw new Error(`${file} is ${size} bytes (limit ${maxResultBytes})`);
    return readFileSync(descriptor, 'utf-8');
  } finally {
    closeSync(descriptor);
  }
}

export function readWorktreeResult(run: LaneRun): string | null {
  const file = path.join(run.worktree, laneResultPath(run.lane.issue));
  try {
    return readBoundedFile(file).trim();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.error(`could not read the lane result file: ${errorMessage(error)}`);
    }
    return null;
  }
}

// Mirrors the single-issue run: exit code 0 only when every target is done,
// and its result ends with "run result: all N targets done".
const reportsAllDone = (result: string): boolean =>
  /^run result: all \d+ targets done$/m.test(result);

export function isLaneDone(code: number | null, result: string | null): boolean {
  return code === 0 && result !== null && reportsAllDone(result);
}

const prototypeNotes = (run: LaneRun): string[] =>
  isPrototype(run.lane.labels) ? [prototypeNote(run.lane.issue)] : [];

// The lane-start update's `main:` lines, as one block of their own.
const mainBlock = (run: LaneRun): string[] =>
  run.mainLines.length > 0 ? [run.mainLines.join('\n')] : [];

export function laneReport(run: LaneRun, body: string): string {
  return [body, ...prototypeNotes(run), ...mainBlock(run)].join('\n\n');
}

// A lane that wrote no result file still shows its stages from its last
// stage marker: that stage is unresolved, the lane moved past the stages
// before it, and the stages after it never ran.
function failedLaneState(stage: Stage, failedIn: StageLabel): string {
  if (failedIn === laneStartedLabel)
    return `not run — ${notRunReasons.laneFailedBeforeStages}`;
  const position = STAGES.indexOf(stage) - STAGES.indexOf(failedIn);
  if (position < 0) return 'passed';
  if (position === 0) return 'unresolved';
  return `not run — ${laneFailedIn(failedIn)}`;
}

const laneEnded = (run: LaneRun): Blocker => ({ kind: 'lane-ended', stage: run.stage });
const failedAfterResult: Blocker = { kind: 'lane-failed-after-result' };

const failsAfterAllDone = (run: LaneRun, worktreeResult: string): boolean =>
  run.state === 'failed' && reportsAllDone(worktreeResult);

// Blank lines keep the table a markdown block of its own. The To-unblock
// line comes last, after the prototype note. The parent holds no session
// data for a lane without a result, so the table keeps the Agent, Time,
// Tokens processed, and Peak context columns and the lane-total row of every Stages
// table, all dashes, under the context limit of the main copy's settings.
// Right under the table, like a target's result: one note naming the setting
// when an invalid or unreadable one falls back to the default limit.
function failedLaneResult(run: LaneRun): string {
  const rows: StageRow[] = STAGES.map((stage) => ({
    stage,
    state: failedLaneState(stage, run.stage),
  }));
  const { limit, warning } = readContextLimit();
  return [
    `#${run.lane.issue} ${run.state}`,
    stageTable(rows, limit),
    ...(warning ? [plainText(warning)] : []),
    ...prototypeNotes(run),
    ...mainBlock(run),
    unblockLine(laneEnded(run)),
  ].join('\n\n');
}

// The lane's own result already carries each target's prototype note. A
// lane that failed after it wrote an all-done result keeps that result but
// ends with a To-unblock line, so it never reads as done. The lane-start
// update's lines follow the lane's own result, before any To-unblock line.
export function laneResult(run: LaneRun, worktreeResult: string | null): string {
  if (worktreeResult === null) return failedLaneResult(run);
  if (failsAfterAllDone(run, worktreeResult))
    return [worktreeResult, ...mainBlock(run), unblockLine(failedAfterResult)].join('\n\n');
  return [worktreeResult, ...mainBlock(run)].join('\n\n');
}

// What the To-unblock line laneResult adds names, or null when the lane's own
// result stands: its targets name their own causes.
function addedBlocker(run: LaneRun, worktreeResult: string | null): Blocker | null {
  if (worktreeResult === null) return laneEnded(run);
  return failsAfterAllDone(run, worktreeResult) ? failedAfterResult : null;
}

// The cause id the To-unblock line laneResult adds names, or null when the
// lane's own result stands.
export function failedLaneCause(
  run: LaneRun,
  worktreeResult: string | null,
): RecordedCause | null {
  const blocker = addedBlocker(run, worktreeResult);
  return blocker === null ? null : blockerCause(blocker);
}

// A failed lane's run-authored To-unblock text as its cause and its unblock
// hint: the one the parent added, else the one the lane announced for the
// blocker that stopped it; undefined when the run authored none. Never a line
// of the lane's result: an agent-written summary there can forge any layout.
export function failureNote(
  run: LaneRun,
  worktreeResult: string | null,
): FailureNote | undefined {
  const added = addedBlocker(run, worktreeResult);
  return added === null ? run.unblock : unblockLineNote(added);
}

const resultFileOf = (run: LaneRun): string =>
  path.join(run.worktree, resultPath(run.lane.issue));

// The result goes into the lane's worktree, never the main copy. A lane whose
// worktree could not be created has no file: its result is in the summary
// printed at the end. O_NOFOLLOW and real folders only: the lane's sessions
// run with all tools allowed and could plant a symlink there.
function writeResultFile(run: LaneRun): void {
  if (!existsSync(run.worktree)) return;
  realDirBelow(run.worktree, plansDir);
  const descriptor = openSync(
    resultFileOf(run),
    constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW,
  );
  try {
    writeSync(descriptor, `${run.result}\n`);
  } finally {
    closeSync(descriptor);
  }
}

// A live result that cannot be written leaves the lane's state untouched.
export function writeLiveResult(run: LaneRun): void {
  try {
    writeResultFile(run);
  } catch (error) {
    console.error(`could not write the lane result file: ${errorMessage(error)}`);
  }
}

export function saveRunningResult(run: LaneRun): void {
  run.result = laneReport(run, runningResult(run.lane.issue, run.stage, run.turn));
  writeLiveResult(run);
}

// Fails the lane when its main result file cannot be written.
export function saveLaneResult(run: LaneRun): void {
  try {
    writeResultFile(run);
  } catch (error) {
    const failure = `could not write the lane result file: ${errorMessage(error)}`;
    console.error(failure);
    run.state = 'failed';
    run.result = `${run.result}\n\n${failure}`;
  }
}

function runResultLine(runs: LaneRun[]): string {
  return outcomeResultLine(
    runs.map((run) => ({
      issue: run.lane.issue,
      state: run.state,
      stage: run.stage,
    })),
  );
}

export function combinedResult(runs: LaneRun[]): string {
  return [
    '--- summary',
    ...runs.map((run) => run.result),
    runResultLine(runs),
  ].join('\n\n');
}

export function printSummary(runs: LaneRun[]): void {
  try {
    console.log(`\n${combinedResult(runs)}`);
  } catch (error) {
    console.error(`could not print the summary: ${errorMessage(error)}`);
  }
}

// Only a regular file in a real plans folder: never follow a planted link.
export function removeEarlierResult(run: LaneRun): void {
  try {
    const plans = path.join(run.worktree, plansDir);
    if (!lstatSync(plans).isDirectory()) return;
    if (lstatSync(resultFileOf(run)).isFile()) rmSync(resultFileOf(run));
  } catch {
    // No worktree, no plans folder or no earlier result: nothing to remove.
  }
}
