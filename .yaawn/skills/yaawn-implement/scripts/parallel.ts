import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { errorMessage } from '../../../lib/yaawn-errors.js';
import { moveStateLabel } from '../../../lib/yaawn-labels.js';
import { syncMainCopy } from '../../../lib/yaawn-main-copy-sync.js';
import {
  drainOutput,
  isProcessAlive,
  killProcessGroup,
} from '../../../lib/yaawn-processes.js';
import { commitAndPushStep } from '../../../lib/yaawn-step-push.js';
import { ensureWorktree, mainCopy, openIssueBranch } from '../../../lib/yaawn-worktrees.js';
import { type StageAgents, agentTag, readStageAgents, stagesByAgent } from './agent.js';
import { keepAwakeWhileRunning, printWalkAwayBanner } from './keep-awake.js';
import { recordRunMetric } from './lane-metric.js';
import { commitFailedStepMetrics } from './metrics-commit.js';
import {
  type LanePrinter,
  createLanePrinter,
  exitCodeTerminated,
  failureLines,
  keepTail,
  notLaunchedLine,
  printFailures,
  printLines,
} from './lane-output.js';
import {
  combinedResult,
  failedLaneCause,
  failureNote,
  isLaneDone,
  laneReport,
  laneResult,
  printSummary,
  readWorktreeResult,
  removeEarlierResult,
  saveLaneResult,
  saveRunningResult,
  writeLiveResult,
} from './lane-results.js';
import { unsettledExitCode } from './issue-worktree.js';
import {
  type LaneUpdate,
  isStillBehindLine,
  laneUpdateLines,
  leadsProcessGroup,
  updateLane,
  updatedRunOf,
} from './lane-update.js';
import type { ResolvedLane, TitledLane } from './lanes.js';
import { type LaunchRequest } from './launch-request.js';
import { checkedLanes } from './preflight.js';
import {
  type FailureNote,
  type FindingMark,
  type FixMark,
  type LaneOutcomeState,
  type ReviewTurnMark,
  type Stage,
  type StageLabel,
  type StepMark,
  type WaitMark,
  failedLine,
  findingBullet,
  fixLine,
  laneStartedLabel,
  parseFindingMarker,
  parseFixMarker,
  parseReviewTurnMarker,
  parseStageMarker,
  parseStepMarker,
  parseUnblockMarker,
  parseWaitMarker,
  stageWithTurn,
  stepBullet,
  stoppedResult,
  waitLine,
  withAgentTag,
} from './stages.js';

// Every launch: one lane per issue, each in its own git worktree, each
// running `overnight.ts lane <issue>` there. Every stage of a lane reads its
// own saved agent from the main copy's settings file.

type LaneState = LaneOutcomeState;

export interface LaneRun {
  lane: TitledLane;
  // Every stage's agent from the run-start settings read: the agent tag on
  // the stage lines, and the implement stage's is the lane's agent in its
  // metric record. A stage line stays untagged only when the tag's settings
  // read fails.
  agents: StageAgents;
  worktree: string;
  branch: string;
  // Where pre-flight found the lane's branch without a worktree; unset for
  // a checkout or a new branch.
  foundBranch?: ResolvedLane['foundBranch'];
  state: LaneState;
  stage: StageLabel;
  // The review turn the lane announced in its current review or fix stage;
  // unset in every other stage and for a lane that announces none.
  turn?: ReviewTurnMark;
  // The counts the lane announced for the fix stage it enters next.
  nextFix?: FixMark;
  // Set while the lane's fix stage shows its counts on the nested fix line.
  fix?: NestedFix;
  // The lane's last top-level stage line: the parent its nested lines print
  // under again once another lane's line came between.
  stageLineShown?: string;
  // Shared by every lane of the run, so it sees whose line came last.
  printer: LanePrinter;
  // The cause and the hint of the run's own To-unblock text the lane
  // announced for the blocker that stopped it; the first marker wins.
  unblock?: FailureNote;
  tail: string[];
  result: string;
  // Epoch ms when the lane started; null while it waits in the pool.
  startedAt: number | null;
  // The `main:` lines of the pre-launch and lane-start updates, appended to
  // every result.
  mainLines: string[];
  // Set when the stop path had to kill the lane's update: its worktree may
  // hold the update's open merge, so its metrics are never committed.
  worktreeNotRestored?: true;
}

// The fix line's counts and how many finding bullets it shows so far.
interface NestedFix {
  mark: FixMark;
  bullets: number;
}

const overnightScript =
  '.yaawn/skills/yaawn-implement/scripts/overnight.ts';

// The lane must run the orchestrator code of its own worktree — never the
// main copy's — so the script is resolved against the worktree and handed to
// the child as an absolute path, whatever npx/tsx do with relative paths.
export function laneScriptPath(worktree: string): string {
  return path.resolve(worktree, overnightScript);
}

function printLaneLine(run: LaneRun, line: string): void {
  run.printer.line(run.lane.issue, line);
}

// Every parent is a line the lane printed before, rebuilt from its own parsed
// state, never from lane text.
function printNestedLine(run: LaneRun, parents: string[], line: string): void {
  run.printer.nested(run.lane.issue, parents, line);
}

const stageParents = (run: LaneRun): string[] =>
  run.stageLineShown === undefined ? [] : [run.stageLineShown];

function logState(run: LaneRun, label: string): void {
  printLaneLine(run, `#${run.lane.issue} ${label}`);
}

function setState(run: LaneRun, state: LaneState): void {
  run.state = state;
  logState(run, state);
}

const turnStages: StageLabel[] = ['review', 'fix'];

// The tag of the current stage's session; the lane's states stay bare.
function stageTag(run: LaneRun): string | undefined {
  if (run.stage === laneStartedLabel) return undefined;
  return agentTag(run.agents[run.stage], run.stage);
}

const topStageLine = (run: LaneRun): string =>
  `#${run.lane.issue} ${withAgentTag(stageWithTurn(run.stage, run.turn), stageTag(run))}`;

// The fix line nests under the review line above it, whose issue and
// perspective it does not repeat.
const nestedFixLine = (run: LaneRun, fix: NestedFix): string =>
  fixLine(run.lane.issue, fix.mark, stageTag(run));

// A fix stage with counts prints the nested fix line; every other stage its
// top-level line.
function printStageLine(run: LaneRun): void {
  if (run.fix !== undefined)
    return printNestedLine(run, stageParents(run), nestedFixLine(run, run.fix));
  run.stageLineShown = topStageLine(run);
  printLaneLine(run, run.stageLineShown);
}

function showStage(run: LaneRun): void {
  printStageLine(run);
  saveRunningResult(run);
}

// A new stage drops the turn: each review and fix announces its own. The
// counts the lane announced count only for the fix stage right after them.
function enterStage(run: LaneRun, stage: Stage): void {
  run.stage = stage;
  run.turn = undefined;
  run.fix =
    stage === 'fix' && run.nextFix !== undefined ? { mark: run.nextFix, bullets: 0 } : undefined;
  run.nextFix = undefined;
  showStage(run);
}

// The nested fix line already sits under the turn's review line, so its
// turn only reaches the running result.
function enterTurn(run: LaneRun, turn: ReviewTurnMark | undefined): void {
  if (turn === undefined || !turnStages.includes(run.stage)) return;
  run.turn = turn;
  if (run.fix === undefined) showStage(run);
  else saveRunningResult(run);
}

// Only the bullet rebuilt from a parsed mark reaches the terminal, never the
// lane's raw line, and only under the stage the mark belongs to.
function showStep(run: LaneRun, mark: StepMark): void {
  if (mark.stage !== run.stage) return;
  printNestedLine(run, stageParents(run), stepBullet(mark));
}

// Finding bullets show only under a nested fix line, and no more of them
// than the findings its counts announced.
function showFinding(run: LaneRun, mark: FindingMark): void {
  const { fix } = run;
  if (fix === undefined || fix.bullets >= fix.mark.findings) return;
  fix.bullets += 1;
  const parents = [...stageParents(run), nestedFixLine(run, fix)];
  printNestedLine(run, parents, findingBullet(run.lane.issue, mark));
}

// The lane announces its blocker before its final result prints the
// agent-written summaries, so a marker forged inside one comes too late.
function readUnblock(run: LaneRun, note: FailureNote): void {
  if (run.unblock === undefined) run.unblock = note;
}

// A wait line is top-level: it names its own session label, so it never nests
// under the stage line, and it does not move the lane's stage.
function showWait(run: LaneRun, mark: WaitMark): void {
  printLaneLine(run, waitLine(run.lane.issue, mark));
}

function readFixCounts(run: LaneRun, mark: FixMark): void {
  run.nextFix = mark;
}

// Only the exact markers of the lane's own issue are read: stage, review
// turn, step, finding, fix counts, unblock, and wait. Every other line of
// lane output is never interpreted, and only text rebuilt from a parsed mark —
// with the run's own stage and perspective names — reaches the terminal,
// never text from the line.
export function watchStages(run: LaneRun, stream: Readable | null): void {
  if (!stream) return;
  createInterface({ input: stream }).on('line', (line) => {
    if (run.state !== 'started') return;
    const { issue } = run.lane;
    const stage = parseStageMarker(line, issue);
    if (stage !== undefined) return enterStage(run, stage);
    const turn = parseReviewTurnMarker(line, issue);
    if (turn !== undefined) return enterTurn(run, turn);
    const step = parseStepMarker(line, issue);
    if (step !== undefined) return showStep(run, step);
    const finding = parseFindingMarker(line, issue);
    if (finding !== undefined) return showFinding(run, finding);
    const fixCounts = parseFixMarker(line, issue);
    if (fixCounts !== undefined) return readFixCounts(run, fixCounts);
    const unblock = parseUnblockMarker(line, issue);
    if (unblock !== undefined) return readUnblock(run, unblock);
    const wait = parseWaitMarker(line, issue);
    if (wait !== undefined) return showWait(run, wait);
  });
}

// The pipe stays open for the lane's life: the lane stops itself when its
// stdin ends, so it never outlives this process.
function keepStdinOpen(child: ChildProcess, run: LaneRun): void {
  child.stdin?.on('error', (error) => {
    run.tail.push(`lane stdin closed: ${error.message}`);
  });
}

// No agent goes along: each stage reads its own from the main copy's settings.
export function laneProcessArgs(run: LaneRun): string[] {
  return [
    'tsx',
    laneScriptPath(run.worktree),
    'lane',
    String(run.lane.issue),
  ];
}

function startLaneProcess(run: LaneRun): ChildProcess {
  const child = spawn('npx', laneProcessArgs(run), {
    cwd: run.worktree,
    env: { ...process.env, NO_COLOR: '1' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  keepStdinOpen(child, run);
  watchStages(run, child.stdout);
  keepTail(child.stdout, run.tail);
  keepTail(child.stderr, run.tail);
  return child;
}

function runLaneProcess(
  run: LaneRun,
  children: Set<ChildProcess>,
): Promise<number | null> {
  return new Promise((resolve) => {
    const child = startLaneProcess(run);
    children.add(child);
    let settled = false;
    const settle = (code: number | null): void => {
      if (settled) return;
      settled = true;
      children.delete(child);
      resolve(code);
    };
    child.on('error', (error) => {
      run.tail.push(`failed to start: ${error.message}`);
      settle(null);
    });
    child.on('exit', (code) => {
      void drainOutput(child).then(() => settle(code));
    });
  });
}

// An update child gets the signal on its whole process group, so neither tsx
// nor its conflict session outlives the npx wrapper; a lane gets it itself.
function terminateChild(child: ChildProcess): void {
  try {
    if (leadsProcessGroup(child)) killProcessGroup(child, 'SIGTERM');
    else child.kill('SIGTERM');
  } catch (error) {
    console.error(`could not stop lane process: ${errorMessage(error)}`);
  }
}

function killUpdateGroup(child: ChildProcess): void {
  try {
    killProcessGroup(child, 'SIGKILL');
  } catch (error) {
    console.error(`could not kill the main update: ${errorMessage(error)}`);
  }
}

const isUnfinished = (run: LaneRun): boolean =>
  run.state !== 'done' && run.state !== 'failed';

function stopLane(run: LaneRun): void {
  run.state = 'stopped';
  run.result = laneReport(
    run,
    `${stoppedResult(run.lane.issue, run.stage)}\n${failureLines(run.tail)}`,
  );
  writeLiveResult(run);
  recordRunMetric(run);
}

// Set once a shutdown signal arrives: from then on the stop path owns every
// unfinished lane, so no update or lane starts and none finishes as done or
// failed.
export interface Shutdown {
  stopping: boolean;
}

const laneExitWaitMs = 5000;
// An update stops its conflict session's group within sessionStopWaitMs
// (main-update-conflict.ts), then undoes its merge, so it gets longer.
const updateExitWaitMs = 15_000;

const groupProbeMs = 100;

const exitWaitMs = (child: ChildProcess): number =>
  leadsProcessGroup(child) ? updateExitWaitMs : laneExitWaitMs;

const abortedBy = (signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) resolve();
    else signal.addEventListener('abort', () => resolve(), { once: true });
  });

function laneExited(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve();
  }
  return new Promise((resolve) => child.once('exit', () => resolve()));
}

const groupAlive = (child: ChildProcess): boolean =>
  leadsProcessGroup(child) &&
  child.pid !== undefined &&
  child.pid > 1 &&
  isProcessAlive(-child.pid);

// An update child is gone only once every process of its group is; a lane
// once it exited. Each child is waited for its own exit wait at most, and
// never past the whole wait.
async function childGone(child: ChildProcess, waitEnded: AbortSignal): Promise<void> {
  const bound = AbortSignal.any([waitEnded, AbortSignal.timeout(exitWaitMs(child))]);
  await Promise.race([laneExited(child), abortedBy(bound)]);
  while (groupAlive(child) && !bound.aborted) {
    await delay(groupProbeMs);
  }
}

const updateKilledLine =
  "the main update did not stop in time and was killed — worktree NOT restored — check the issue's worktree (merge or partial edits may remain)";

function markNotRestored(run: LaneRun): void {
  run.worktreeNotRestored = true;
  run.tail.push(updateKilledLine);
}

// Fails closed: an update group still running once the wait ended gets
// SIGKILL, so it never outlives the launcher; its undo may not have run,
// so its lane's worktree counts as not restored.
function killUnstoppedUpdates(children: ChildProcess[]): LaneRun[] {
  const unstopped = children.filter(groupAlive);
  unstopped.forEach(killUpdateGroup);
  const runs = unstopped
    .map(updatedRunOf)
    .filter((run): run is LaneRun => run !== undefined);
  runs.forEach(markNotRestored);
  return runs;
}

const isDone = (run: LaneRun): boolean => run.state === 'done';

// Commits the metrics of each lane that did not end done — failed or stopped —
// on its own issue branch at the implement step's end; its other changes stay
// uncommitted, and a commit its agent made locally is never pushed with the
// metrics. A lane without a worktree recorded nothing, so it is skipped
// quietly; so is a lane whose killed update may have left a merge open, which
// a commit would complete. A failed commit only warns and never keeps the
// other lanes or the exit.
export function commitLaneMetrics(
  runs: LaneRun[],
  mainCopyOf: () => string = mainCopy,
): void {
  runs
    .filter((run) => !isDone(run) && !run.worktreeNotRestored && existsSync(run.worktree))
    .forEach((run) =>
      commitFailedStepMetrics(run.worktree, 'implement', run.lane.issue, mainCopyOf),
    );
}

// A done lane's implement step ended green: all its changes, its result
// included, are committed and pushed to its issue branch, so its worktree
// ends clean. The one step-push line joins the result before the commit —
// without the commit id, which only the commit makes — so the pushed result
// names where it went. A failure rewrites that line to its cause: the one
// change it adds to what the failure kept. With nothing to push, the branch
// already holds this very result, line included, and it stays.
// commitAndPushStep never throws, so one lane's failed push never keeps the
// other lanes or the exit.
function pushDoneLane(run: LaneRun, mainCopyOf: () => string): void {
  const resultBeforePush = run.result;
  const recordPushLine = (line: string): void => {
    run.result = `${resultBeforePush}\n\n${line}`;
    writeLiveResult(run);
  };
  const outcome = commitAndPushStep({
    worktree: run.worktree,
    step: 'implement',
    issue: run.lane.issue,
    mainCopyOf,
    beforeCommit: recordPushLine,
  });
  if (outcome.result === 'failed') recordPushLine(outcome.line);
}

function pushDoneLanes(runs: LaneRun[], mainCopyOf: () => string): void {
  runs
    .filter((run) => isDone(run) && existsSync(run.worktree))
    .forEach((run) => pushDoneLane(run, mainCopyOf));
}

// Ends the implement step of every lane: done lanes are committed and pushed,
// the others commit only their metrics.
export function closeLanes(
  runs: LaneRun[],
  mainCopyOf: () => string = mainCopy,
): void {
  pushDoneLanes(runs, mainCopyOf);
  commitLaneMetrics(runs, mainCopyOf);
}

// The stop path: every unfinished lane is stopped, then the lanes are closed —
// done lanes get the full commit and push on a signal too.
export function stopRun(
  runs: LaneRun[],
  mainCopyOf: () => string = mainCopy,
): void {
  runs.filter(isUnfinished).forEach(stopLane);
  closeLanes(runs, mainCopyOf);
}

interface LaneExitWait {
  ended: Promise<void>;
  endEarly: () => void;
}

// Ends once every lane and update child is gone or ran past its own exit
// wait, or as soon as endEarly is called.
function waitForLaneExits(lanes: ChildProcess[]): LaneExitWait {
  let endEarly = (): void => {};
  const waitEnded = new AbortController();
  const waits = [
    Promise.all(lanes.map((child) => childGone(child, waitEnded.signal))),
    new Promise<void>((resolve) => {
      endEarly = resolve;
    }),
  ];
  const ended = Promise.race(waits).then(() => waitEnded.abort());
  return { ended, endEarly };
}

// Writes synchronously and exits: one lane's failed write never keeps the
// others, the summary, or the exit from happening. Stopped before any lane
// launched, there is no lane to close and no summary to print. A lane whose
// update was killed is named, launched or not.
function finishShutdown(runs: LaneRun[], unrestored: LaneRun[]): void {
  unrestored.forEach((run) => console.log(`#${run.lane.issue} ${updateKilledLine}`));
  if (runs.length === 0) {
    console.log('\nrun stopped before any lane launched');
  } else {
    stopRun(runs);
    printSummary(runs);
  }
  process.exit(exitCodeTerminated);
}

// Lanes get up to laneExitWaitMs to record their in-flight session and exit,
// updates up to updateExitWaitMs to undo their merge; a second signal cuts
// the wait short and records what is on disk. An update still running then
// is killed. runsToStop is read once the wait ends: the launched lanes, none
// before.
function stopLanesOnSignal(
  runsToStop: () => LaneRun[],
  children: Set<ChildProcess>,
  shutdown: Shutdown,
): void {
  let endWait = (): void => {};
  const stop = (): void => {
    if (shutdown.stopping) {
      endWait();
      return;
    }
    shutdown.stopping = true;
    const lanes = [...children];
    lanes.forEach(terminateChild);
    const wait = waitForLaneExits(lanes);
    endWait = wait.endEarly;
    void wait.ended.then(() => finishShutdown(runsToStop(), killUnstoppedUpdates(lanes)));
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  process.on('SIGHUP', stop);
}

// A failed lane's terminal line names the cause and the unblock hint of its
// run-authored To-unblock line; a result without one keeps the bare line.
function showFinish(run: LaneRun, worktreeResult: string | null): void {
  if (run.state === 'failed')
    printLaneLine(run, failedLine(run.lane.issue, failureNote(run, worktreeResult)));
  else logState(run, run.state);
}

// The run metric of a failed lane names the cause of the To-unblock line the
// parent added to its result, if any.
export function finishLane(run: LaneRun, code: number | null): void {
  const worktreeResult = readWorktreeResult(run);
  run.state = isLaneDone(code, worktreeResult) ? 'done' : 'failed';
  run.result = laneResult(run, worktreeResult);
  saveLaneResult(run);
  showFinish(run, worktreeResult);
  recordRunMetric(run, failedLaneCause(run, worktreeResult));
}

// A lane that finished as done moves its issue on from To Be Implemented; a
// failed or stopped lane keeps it there. The move only warns, never fails: a
// warning, with its rerun command, joins the lane's saved result and summary,
// and the lane stays done.
export async function moveLaneStateLabel(run: LaneRun): Promise<void> {
  if (run.state !== 'done') return;
  const warning = await moveStateLabel(run.lane.issue, { finished: 'implement' });
  if (warning === null) return;
  run.result = `${run.result}\n\n${warning}`;
  writeLiveResult(run);
}

export interface LaneStartDeps {
  updateLane: (run: LaneRun, children: Set<ChildProcess>) => Promise<LaneUpdate>;
  startLane: (run: LaneRun, children: Set<ChildProcess>) => Promise<number | null>;
}

const laneStartDeps: LaneStartDeps = { updateLane, startLane: runLaneProcess };

// Before the lane is spawned, so the lane runs the updated worktree's own
// orchestrator. The lane starts whatever the update returns: a main it could
// not bring in shows as a still-behind line, and the run brings main in again
// before verification.
async function bringMainIn(
  run: LaneRun,
  children: Set<ChildProcess>,
  updateLaneOf: LaneStartDeps['updateLane'],
): Promise<void> {
  const update = await updateSafely(run, children, updateLaneOf);
  addMainLines(run, laneUpdateLines(update));
}

// A rejected update counts as one that could not start: it never crashes
// the launcher.
function updateSafely(
  run: LaneRun,
  children: Set<ChildProcess>,
  updateLaneOf: LaneStartDeps['updateLane'],
): Promise<LaneUpdate> {
  return updateLaneOf(run, children).catch(
    (error: unknown): LaneUpdate => ({ code: null, stdout: '', stderr: '', failure: errorMessage(error) }),
  );
}

// Printed as they come and kept for the lane's result, after any lines an
// earlier update of the same run kept.
function addMainLines(run: LaneRun, lines: string[]): void {
  run.mainLines = [...run.mainLines, ...lines];
  lines.forEach((line) => printLaneLine(run, `#${run.lane.issue} ${line}`));
}

export interface PreLaunch {
  launched: LaneRun[];
  // One `#<n> not launched — <why>` line per dropped lane.
  notLaunched: string[];
}

const stillBehindSuffix = '; the run brings main in again before verification';

// The why of a still-behind line; a line capped before its end keeps all it has.
function stillBehindWhy(line: string): string | undefined {
  const why = /^main: still behind \S+ — (.+)$/.exec(line)?.[1];
  return why?.endsWith(stillBehindSuffix) ? why.slice(0, -stillBehindSuffix.length) : why;
}

// The lines are laneUpdateLines', already cleaned: the child's raw output is
// never printed.
function unsettledLine(issue: number, lines: string[]): string {
  const why =
    lines.map(stillBehindWhy).find((reason) => reason !== undefined) ??
    `pre-launch update exited with code ${unsettledExitCode}`;
  return notLaunchedLine(issue, why);
}

// The not-launched line of a lane whose clash stayed unsettled, or null for a
// lane that launches. A settled clash's lines join the lane's result; an
// unreachable main or a failed update drops nothing and keeps nothing — the
// lane start reports its own.
async function preLaunchUpdate(
  run: LaneRun,
  children: Set<ChildProcess>,
  updateLaneOf: LaneStartDeps['updateLane'],
): Promise<string | null> {
  const update = await updateSafely(run, children, updateLaneOf);
  const lines = laneUpdateLines(update);
  if (update.code === unsettledExitCode) return unsettledLine(run.lane.issue, lines);
  if (update.code === 0) addMainLines(run, lines.filter((line) => !isStillBehindLine(line)));
  return null;
}

const hasWorktree = (run: LaneRun): boolean => existsSync(run.worktree);

// Before any lane launches, every lane whose worktree already exists is
// brought up to date with the remote main, one at a time. A lane whose clash
// cannot be settled is not launched; a lane without a worktree is left to its
// own lane start, which creates it. Once the run is stopping, no further
// update starts.
export async function updateBeforeLaunch(
  runs: LaneRun[],
  children: Set<ChildProcess>,
  shutdown: Shutdown,
  updateLaneOf: LaneStartDeps['updateLane'] = updateLane,
): Promise<PreLaunch> {
  const notLaunched = new Map<LaneRun, string>();
  for (const run of runs.filter(hasWorktree)) {
    if (shutdown.stopping) break;
    const line = await preLaunchUpdate(run, children, updateLaneOf);
    if (line !== null) notLaunched.set(run, line);
  }
  return {
    launched: runs.filter((run) => !notLaunched.has(run)),
    notLaunched: [...notLaunched.values()],
  };
}

// A branch pre-flight found opens exactly as found, from the main copy's
// upstream it was found on; a checkout or a new branch is ensured.
const openLaneWorktree = ({ worktree, branch, foundBranch }: LaneRun): void =>
  foundBranch === undefined
    ? ensureWorktree(worktree, branch)
    : openIssueBranch({ path: worktree, branch, remote: foundBranch.remote });

// A lane that cannot get its worktree fails alone; the other lanes go on.
export async function runLane(
  run: LaneRun,
  children: Set<ChildProcess>,
  shutdown: Shutdown,
  deps: LaneStartDeps = laneStartDeps,
): Promise<void> {
  if (shutdown.stopping) return;
  run.startedAt = Date.now();
  setState(run, 'started');
  try {
    openLaneWorktree(run);
  } catch (error) {
    run.tail.push(
      `could not create worktree ${run.worktree}: ${errorMessage(error)}`,
    );
    finishLane(run, null);
    return;
  }
  await bringMainIn(run, children, deps.updateLane);
  if (shutdown.stopping) return;
  saveRunningResult(run);
  const code = await deps.startLane(run, children);
  if (shutdown.stopping) return;
  finishLane(run, code);
  await moveLaneStateLabel(run);
}

// A waiting lane starts as soon as a running one ends.
export async function runPool(
  runs: LaneRun[],
  maxParallel: number,
  runOne: (run: LaneRun) => Promise<void>,
): Promise<void> {
  const waiting = [...runs];
  const worker = async (): Promise<void> => {
    for (let run = waiting.shift(); run !== undefined; run = waiting.shift()) {
      await runOne(run);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(maxParallel, runs.length) }, worker),
  );
}

function newLaneRun(lane: ResolvedLane, agents: StageAgents, printer: LanePrinter): LaneRun {
  const { worktree, branch, foundBranch, ...titled } = lane;
  return {
    lane: titled,
    agents,
    worktree,
    branch,
    foundBranch,
    state: 'started',
    stage: laneStartedLabel,
    printer,
    tail: [],
    result: '',
    startedAt: null,
    mainLines: [],
  };
}

// The stage agents are read once here for the pre-flight; the pre-flight
// prints an incomplete setup as a failure.
export async function runMany(
  request: LaunchRequest,
  deps: LaneStartDeps = laneStartDeps,
): Promise<boolean> {
  const stageAgents = readStageAgents();
  const checked = await checkedLanes(request, stageAgents);
  if (checked === null || !stageAgents.ok) return false;
  // Once, before any lane's worktree exists, so every lane starts from it.
  const sync = await syncMainCopy();
  if (!sync.ok) {
    printFailures([sync.reason]);
    return false;
  }
  const { lanes } = checked;
  const { agents } = stageAgents;
  const children = new Set<ChildProcess>();
  const shutdown: Shutdown = { stopping: false };
  const printer = createLanePrinter();
  // Before the pre-launch update, so a signal also stops and awaits an
  // update in flight. The lanes become the stop path's once they can start.
  let runsToStop: LaneRun[] = [];
  stopLanesOnSignal(() => runsToStop, children, shutdown);
  // Before the banner, so settled clashes and dropped lanes show while the
  // user is still there.
  const { launched: runs, notLaunched: unsettled } = await updateBeforeLaunch(
    lanes.map((lane) => newLaneRun(lane, agents, printer)),
    children,
    shutdown,
    deps.updateLane,
  );
  // The issues the pre-flight skipped for their worktree come first.
  const notLaunched = [...checked.notLaunched, ...unsettled];
  // The stop path awaits the stopped update and exits.
  if (shutdown.stopping) return false;
  printLines(notLaunched);
  if (runs.length === 0) return false;
  runs.forEach(removeEarlierResult);
  await keepAwakeWhileRunning();
  if (shutdown.stopping) return false;
  printWalkAwayBanner([...stagesByAgent(agents).keys()]);
  runsToStop = runs;
  await runPool(runs, request.maxParallel ?? runs.length, (run) =>
    runLane(run, children, shutdown, deps),
  );
  // The stop path closes the lanes, prints the summary, and exits.
  if (shutdown.stopping) return false;
  closeLanes(runs);
  console.log(`\n${combinedResult(runs)}`);
  // Again at the end of the step, so the dropped lanes are named there too.
  printLines(notLaunched);
  return notLaunched.length === 0 && runs.every(isDone);
}

