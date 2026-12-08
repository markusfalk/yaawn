import { existsSync, mkdirSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { agentNames } from '../../../lib/yaawn-agents.js';
import { errorMessage, firstLine } from '../../../lib/yaawn-errors.js';
import { succeeds } from '../../../lib/yaawn-gh.js';
import { git, gitErrorReason } from '../../../lib/yaawn-git.js';
import {
  type Issue,
  isDone,
  resolveTargets,
} from '../../../lib/yaawn-issues.js';
import { moveStateLabel, removeGroupLabels } from '../../../lib/yaawn-labels.js';
import {
  type MainMergeLane,
  filesInOneLine,
} from '../../../lib/yaawn-main-merge.js';
import { plansDir, progressPath } from '../../../lib/yaawn-paths.js';
import {
  type LeftoverSession,
  findLeftoverAgentSessions,
} from '../../../lib/yaawn-processes.js';
import {
  checkWorktree,
  type WorktreeCheck,
} from '../../../lib/yaawn-worktree-check.js';
import {
  classifyRemoval,
  readRemovalFacts,
  type RemovableWorktree,
  type RemovalEligibility,
  type RemovalFacts,
  removeIssueWorktree,
  type WorktreeRemoval,
} from '../../../lib/yaawn-worktree-removal.js';
import {
  allPassed,
  clearEarlierRun,
  loadSuites,
  logPath,
  oneLine,
  overnightRecordMatches,
  readStepStates,
  readVerifyOvernight,
  recordStep,
  runCommandToLog,
  type StepState,
  stepName,
  stepResultLine,
  type Suite,
  type SuiteResult,
  suiteResults,
  suitesPath,
  summaryPath,
  verifyOvernightPath,
  writeSummary,
} from '../../../lib/yaawn-verification.js';
import {
  type FoundBranch,
  currentToplevel,
  openIssueBranch,
  uncommittedChanges,
} from '../../../lib/yaawn-worktrees.js';
import { saveCriteriaTicks } from './criteria-ticks.js';
import {
  assignIfUnassigned,
  createPullRequest,
  currentBranch,
  defaultBranch,
  defaultBranchFailure,
  openPullRequestUrl,
  pushedStateFailures,
  readPushedState,
  readVerifyResult,
  recordPullRequestOutcome,
} from './pull-request.js';
import { issueMetricsLogPath } from '../../yaawn-implement/scripts/metrics.js';
import {
  type MetricsPush,
  recoverPendingMetrics,
} from '../../yaawn-implement/scripts/metrics-commit.js';
import {
  type MainResolution,
  type MainUpdate,
  abortMainConflict,
  resolveMainConflict,
  updateFromMain,
} from './main-update.js';
import { verificationOpensPullRequest } from './settings.js';

export type {
  StepState,
  Suite,
  SuiteResult,
  SuiteState,
} from '../../../lib/yaawn-verification.js';
export {
  parseCommand,
  parseStepStates,
  parseSuites,
  stepResultLine,
  stepStatesPath,
  suiteResults,
} from '../../../lib/yaawn-verification.js';

export interface WorktreeSwitch {
  check: (
    issue: number,
    labels: readonly string[],
    title: string,
  ) => WorktreeCheck;
  // Opens the issue's found branch at its path, from the remote it was found
  // on; throws when it cannot.
  open: (found: FoundBranch) => void;
  chdir: (directory: string) => void;
}

const gitWorktreeSwitch: WorktreeSwitch = {
  check: checkWorktree,
  open: openIssueBranch,
  chdir: (directory) => process.chdir(directory),
};

// What the removal offer reads: the session's own folder and the facts
// about the issue's worktree.
export interface RemovalProbe {
  toplevel: () => string;
  facts: (issue: number) => RemovalFacts;
}

export interface WorktreeRemover extends RemovalProbe {
  isRunActive: (issue: number) => Promise<boolean>;
  agentSessions: (worktree: string) => Promise<LeftoverSession[]>;
  remove: (issue: number, worktree: RemovableWorktree) => WorktreeRemoval;
}

const suitesSetupHint = `set them up with \`npx @yaawn/workflow\` or edit ${suitesPath}`;
const usage =
  'Usage: npx tsx .yaawn/skills/yaawn-verify/scripts/verify.ts <preflight|resolve-main|abort-main|step|summary|finish|clear-criteria|reset-group-labels|remove-worktree> <issue> [<step>]';
const removalLinePrefix = 'worktree removal:';
export const pullRequestNotEnabledNotice =
  'pull request creation is not enabled — enable it by re-running `npx @yaawn/workflow`';
const shellSafeArgument = /^[\w@%+=:,./-]+$/;
const positiveInteger = /^[1-9]\d*$/;

// The trailing space keeps issue 9 from matching a step of issue 94.
export const runActivePattern = (issue: number): string =>
  `yaawn-verify/scripts/verify.ts step ${issue} `;

function isRunActive(issue: number): Promise<boolean> {
  return succeeds('pgrep', ['-f', runActivePattern(issue)]);
}

const gitWorktreeRemover: WorktreeRemover = {
  toplevel: currentToplevel,
  facts: (issue) => readRemovalFacts(issue, git),
  isRunActive,
  agentSessions: (worktree) =>
    findLeftoverAgentSessions([worktree], agentNames),
  remove: (issue, worktree) => removeIssueWorktree(issue, worktree, git),
};

async function toolFailures(issue: number): Promise<string[]> {
  const [authenticated, runActive] = await Promise.all([
    succeeds('gh', ['auth', 'status']),
    isRunActive(issue),
  ]);
  const checks: [string, boolean][] = [
    ['gh not authenticated', authenticated],
    [`verification run already active for #${issue}`, !runActive],
  ];
  return checks.filter(([, ok]) => !ok).map(([failure]) => failure);
}

function executionFailures({ number }: Issue): string[] {
  if (!existsSync(progressPath(number))) {
    return [`#${number} has no progress log — run /yaawn-implement first`];
  }
  return isDone(number)
    ? []
    : [
        `#${number} plan is not fully executed — finish /yaawn-implement first`,
      ];
}

function printTargets(targets: Issue[]): void {
  console.log('targets:');
  targets.forEach(({ number, title }) =>
    console.log(`  #${number} ${title} — ${progressPath(number)}`),
  );
}

function printSuites(suites: Suite[]): void {
  if (suites.length === 0) {
    console.log(
      `no verification commands configured — verification skipped (${suitesSetupHint})`,
    );
    return;
  }
  console.log(`verification commands (${suitesPath}):`);
  suites.forEach((suite, index) =>
    console.log(`  ${index + 1}. ${suite.name}: ${suite.command}`),
  );
}

function printFailures(failures: string[]): void {
  failures.forEach((failure) => console.log(`FAIL ${failure}`));
}

async function printUncommittedChanges(): Promise<void> {
  const changes = await uncommittedChanges();
  console.log(`--- uncommitted changes (without ${plansDir}/)`);
  console.log(changes);
}

// Opens a found branch without a worktree under the branch's own name, so
// the verification runs on the issue's work. False when it cannot be opened.
function openedWorktree(
  issue: number,
  check: Extract<WorktreeCheck, { status: 'open' }>,
  worktreeSwitch: WorktreeSwitch,
): boolean {
  try {
    worktreeSwitch.open({ path: check.path, branch: check.branch, remote: check.remote });
    return true;
  } catch (error) {
    printFailures([
      `could not open #${issue}'s branch ${check.branch} at ${check.path}: ${firstLine(errorMessage(error))}`,
    ]);
    return false;
  }
}

// Moves into the issue's worktree, wherever the session runs. Returns false
// when it cannot be resolved or opened; a warning is printed and passes.
export function worktreeCheckPasses(
  { number, labels, title }: Issue,
  worktreeSwitch: WorktreeSwitch = gitWorktreeSwitch,
): boolean {
  const check = worktreeSwitch.check(number, labels, title);
  if (check.status === 'fail' || check.path === null) {
    printFailures([check.message]);
    return false;
  }
  if (check.status === 'open' && !openedWorktree(number, check, worktreeSwitch)) {
    return false;
  }
  console.log(`${check.status === 'warn' ? 'WARN' : 'worktree:'} ${check.message}`);
  worktreeSwitch.chdir(check.path);
  return true;
}

// A verification that no longer matches the code: step 1 of a live run
// replaces it, and so does a main merge in finish — never trusted again.
function forgetVerification(issue: number): void {
  mkdirSync(plansDir, { recursive: true });
  clearEarlierRun(issue);
  rmSync(verifyOvernightPath(issue), { force: true });
}

// The issue's worktree, once the worktree check moved the session there.
const laneOf = (issue: number): MainMergeLane => ({
  worktree: process.cwd(),
  issue,
});

type MainConflict = Extract<MainUpdate, { kind: 'conflict' }>;
type MainNotMerged = Extract<MainUpdate, { kind: 'not-merged' }>;
type MainGate = 'go' | 'stop';

const checksAgain = 'finish checks again before the pull request';

function mergeNote(merge: MainConflict['merge']): string {
  if (merge === 'waiting') return "; the merge waits in the issue's worktree";
  if (merge.kind === 'aborted') return '; the merge was aborted';
  return `; the merge could not be aborted: ${merge.reason}`;
}

function pushNote({ pushed, failure }: MetricsPush): string {
  if (pushed) return 'and pushed it';
  return failure === null ? 'but did not push it' : `but did not push it: ${failure}`;
}

const conflictLine = ({ main, files, merge }: MainConflict, hint: string): string =>
  `merging ${main} conflicts in ${filesInOneLine(files)}${mergeNote(merge)} — ${hint}`;

const notMerged = ({ main, reason }: MainNotMerged): string =>
  `${main} not merged: ${reason}`;

// Pre-flight merges the remote default branch first, so the commands run on
// the code the pull request will hold. A conflict stops it with the merge
// kept for the session to resolve; an operation in progress stops it too;
// anything else warns, and finish checks again.
function mainUpdateBeforeVerification(issue: number): MainGate {
  const update = updateFromMain(laneOf(issue), 'keep');
  switch (update.kind) {
    case 'up-to-date':
      return 'go';
    case 'merged':
      console.log(
        `main: merged ${update.main} into the issue's branch ${pushNote(update.push)} — the verification runs on the merged code`,
      );
      return 'go';
    case 'conflict':
      if (update.merge === 'waiting')
        console.log(
          `CONFLICT ${conflictLine(update, `resolve the conflicts, then run verify.ts resolve-main ${issue}`)}`,
        );
      else
        printFailures([
          conflictLine(
            update,
            `merge ${update.main} into the issue's branch by hand, resolve the conflicts, commit and push, then run /yaawn-verify ${issue} again`,
          ),
        ]);
      return 'stop';
    case 'not-checked':
      console.log(`WARN main not checked: ${update.reason} — ${checksAgain}`);
      return 'go';
    case 'not-merged':
      if (update.inProgress) {
        printFailures([
          `${notMerged(update)} — a merge, rebase, or cherry-pick is in progress in the issue's worktree; finish or abort it, then run again`,
        ]);
        return 'stop';
      }
      console.log(`WARN ${notMerged(update)} — ${checksAgain}`);
      return 'go';
  }
}

// The pull request never opens behind the remote default branch. A clean
// merge is pushed, but the verification ran on the code before it; a
// conflict is aborted for a fresh verification's pre-flight to resolve.
// Either way the verification no longer counts and finish stops. Fails
// closed.
function mainUpdateBeforePullRequest(issue: number): string[] {
  const update = updateFromMain(laneOf(issue), 'abort');
  switch (update.kind) {
    case 'up-to-date':
      return [];
    case 'not-checked':
      return [`main not checked: ${update.reason} — fix the cause, then run finish again`];
    case 'not-merged':
      return [`${notMerged(update)} — fix the cause, then run finish again`];
    case 'conflict':
      forgetVerification(issue);
      return [
        conflictLine(
          update,
          `run /yaawn-verify ${issue} again: its pre-flight merges ${update.main} again and resolves the conflicts`,
        ),
      ];
    case 'merged':
      forgetVerification(issue);
      return [
        `merged ${update.main} into the issue's branch ${pushNote(update.push)} — the verification ran on the code before the merge; run /yaawn-verify ${issue} again`,
      ];
  }
}

const overnightMismatchNotice =
  'overnight verification does not match this code — the commands run live';

// What the overnight record of the issue says about this code: skip the
// commands (passed), stop (failed), or run live (no record, a mismatch, or
// step states that do not back a pass). Fails closed: anything that cannot
// be trusted runs live, so a stale result is never reused.
function overnightVerificationFailures(
  issue: number,
  suites: Suite[],
): string[] {
  const record = readVerifyOvernight(issue);
  if (suites.length === 0 || record === null) return [];
  if (!overnightRecordMatches(record, suites)) {
    console.log(overnightMismatchNotice);
    return [];
  }
  if (record.outcome === 'failed') {
    return [
      `overnight verification failed — relaunch /yaawn-implement ${issue}`,
    ];
  }
  const results = suiteResults(suites, readStepStates(issue));
  if (!allPassed(results)) {
    console.log(overnightMismatchNotice);
    return [];
  }
  results.forEach(({ suite }, index) =>
    console.log(
      stepResultLine(
        index + 1,
        'passed',
        oneLine(suite.command),
        logPath(issue, suite.name),
      ),
    ),
  );
  console.log(
    'overnight verification passed on this code — no command runs; go straight to the manual checks',
  );
  return [];
}

export async function preflight(
  parent: number,
  worktreeSwitch: WorktreeSwitch = gitWorktreeSwitch,
): Promise<boolean> {
  const tools = await toolFailures(parent);
  if (tools.length > 0) {
    printFailures(tools);
    return false;
  }

  const targets = await resolveTargets(parent);
  if (!worktreeCheckPasses(targets[0], worktreeSwitch)) return false;
  const failures = targets.flatMap(executionFailures);
  printTargets(targets);
  const suites = loadSuites();
  printSuites(suites);
  const main = failures.length === 0 ? mainUpdateBeforeVerification(parent) : 'go';
  if (main === 'go') {
    const overnightFailures = overnightVerificationFailures(parent, suites);
    const onlyOvernightFailed =
      failures.length === 0 && overnightFailures.length > 0;
    if (onlyOvernightFailed) await clearCriteriaOrWarn(parent);
    failures.push(...overnightFailures);
  }
  printFailures(failures);
  await printUncommittedChanges();
  return failures.length === 0 && main === 'go';
}

export function stepRefusal(
  step: number,
  suiteCount: number,
  states: ReadonlyMap<number, StepState>,
): string | null {
  if (!Number.isSafeInteger(step) || step < 1 || step > suiteCount) {
    return `step ${step} is out of range — ${suitesPath} configures ${suiteCount} command(s)`;
  }
  const earlier = Array.from({ length: step - 1 }, (_, index) => index + 1);
  const notPassed = earlier.find((number) => states.get(number) !== 'passed');
  return notPassed === undefined
    ? null
    : `step ${step} refused — ${stepName(notPassed)} has not passed`;
}

// Runs the step-th configured command, read from the commands file by index
// only — never from the caller — once every earlier step has passed.
export async function step(
  issue: number,
  stepNumber: number,
  worktreeSwitch: WorktreeSwitch = gitWorktreeSwitch,
): Promise<boolean> {
  if (!worktreeCheckPasses((await resolveTargets(issue))[0], worktreeSwitch))
    return false;
  mkdirSync(plansDir, { recursive: true });
  const suites = loadSuites();
  if (stepNumber === 1) forgetVerification(issue);
  const refusal = stepRefusal(stepNumber, suites.length, readStepStates(issue));
  if (refusal !== null) {
    printFailures([refusal]);
    return false;
  }
  const { name, command } = suites[stepNumber - 1];
  const log = logPath(issue, name);
  const outcome = await runCommandToLog(command, log);
  if (outcome === 'interrupted') {
    printFailures([`${name} interrupted — nothing recorded`]);
    return false;
  }
  recordStep(issue, stepNumber, outcome);
  console.log(stepResultLine(stepNumber, outcome, command, log));
  return outcome === 'passed';
}

function printSummary(issue: number, results: SuiteResult[]): void {
  results.forEach(({ suite, state }) =>
    console.log(`${suite.name} ${state} — ${suite.command}`),
  );
  console.log(
    `Result: ${allPassed(results) ? 'passed' : 'failed'} — ${summaryPath(issue)}`,
  );
}

// Every command without a recorded state is skipped; only an all-passed run passes.
export async function summary(
  issue: number,
  worktreeSwitch: WorktreeSwitch = gitWorktreeSwitch,
): Promise<boolean> {
  const targets = await resolveTargets(issue);
  if (!worktreeCheckPasses(targets[0], worktreeSwitch)) return false;
  const suites = loadSuites();
  if (suites.length === 0) {
    console.log(
      `no verification commands configured — nothing to run (${suitesSetupHint})`,
    );
    return true;
  }
  const results = suiteResults(suites, readStepStates(issue));
  mkdirSync(plansDir, { recursive: true });
  writeSummary(issue, targets, results);
  printSummary(issue, results);
  const passed = allPassed(results);
  if (!passed) {
    await clearCriteriaOrWarn(issue);
    await moveStateLabel(issue, { back: 'implement' });
  }
  return passed;
}

export async function clearCriteriaOrWarn(issue: number): Promise<void> {
  const warning = await saveCriteriaTicks(issue, 'clear');
  if (warning !== null) console.log(warning);
}

function summaryGuardFailures(issue: number): string[] {
  if (loadSuites().length === 0) return [];
  return readVerifyResult(summaryPath(issue)) === 'passed'
    ? []
    : [
        `no passing verification for #${issue} in ${summaryPath(issue)} — run the verification first`,
      ];
}

// Metrics an earlier finish left uncommitted or unpushed are recovered first,
// so they never block the retry; the pushed-state check then reads the
// branch again and still refuses everything else.
async function branchFailures(issue: number): Promise<string[]> {
  const failure = defaultBranchFailure(currentBranch(), await defaultBranch());
  if (failure) return [failure];
  recoverPendingMetricsOrWarn(issue);
  return pushedStateFailures(readPushedState(await uncommittedChanges()));
}

function pendingMetricsFailure(issue: number): string | null {
  try {
    return recoverPendingMetrics(currentToplevel(), issue).failure;
  } catch (error) {
    return gitErrorReason(error);
  }
}

function recoverPendingMetricsOrWarn(issue: number): void {
  const failure = pendingMetricsFailure(issue);
  if (failure !== null) {
    console.log(`WARN pending metrics not committed and pushed: ${failure}`);
  }
}

async function openOrFindPullRequest(issue: number): Promise<void> {
  const branch = currentBranch();
  const existing = await openPullRequestUrl(branch);
  const url =
    existing ?? (await createPullRequest(issue, branch, await defaultBranch()));
  console.log(
    `${existing ? 'pull request already open' : 'pull request opened'}: ${url}`,
  );
  if (existing) await assignOrWarn(existing);
  await recordOutcomeOrWarn(issue, url, branch);
}

// Assigning never blocks finish: the pull request and labels are unaffected.
async function assignOrWarn(url: string): Promise<void> {
  try {
    if (await assignIfUnassigned(url)) console.log(`pull request assigned to you: ${url}`);
  } catch (error) {
    console.log(`WARN could not assign the pull request to you: ${firstLine(errorMessage(error))}`);
  }
}

// Recording never blocks finish: the pull request and labels are unaffected.
async function recordOutcomeOrWarn(issue: number, url: string, branch: string): Promise<void> {
  try {
    const recorded = await recordPullRequestOutcome({
      issue,
      url,
      branch,
      verifyResult: readVerifyResult(summaryPath(issue)),
      worktree: currentToplevel(),
    });
    printOutcomeCommit(issueMetricsLogPath(issue), recorded);
  } catch (error) {
    console.log(
      `WARN could not record the pull request outcome for #${issue}: ${firstLine(errorMessage(error))}`,
    );
  }
}

// The one warning for a failed commit or push names its redacted reason. An
// unpushed line keeps the removal offer blocked: the offer re-reads the
// worktree's git state and fails closed on anything not pushed.
function printOutcomeCommit(logPath: string, { pushed, failure }: MetricsPush): void {
  if (pushed) {
    console.log(`pull request outcome recorded, committed and pushed: ${logPath}`);
    return;
  }
  const reason = failure === null ? '' : ` — ${failure}`;
  console.log(
    `WARN pull request outcome not committed and pushed: ${logPath}${reason} — the worktree removal stays blocked until a finish run pushes it`,
  );
}

// Both only warn: the pull request is already open, so a label failure never
// fails the finish.
async function removeWorkflowLabels(issue: number): Promise<void> {
  await moveStateLabel(issue, { finished: 'verify' });
  await removeGroupLabels(issue);
}

const errorReason = (error: unknown): string => firstLine(errorMessage(error));

const staysBecause = (reason: string): RemovalEligibility => ({
  kind: 'stays',
  reason,
});

// Null when git cannot name the folder; the worktree then stays.
function sessionToplevel(probe: RemovalProbe): string | null {
  try {
    return probe.toplevel();
  } catch {
    return null;
  }
}

// Fails closed: an unknown session folder or any git error keeps the worktree.
export function removalEligibility(
  issue: number,
  toplevel: string | null,
  probe: RemovalProbe,
): RemovalEligibility {
  if (toplevel === null) {
    return staysBecause(
      `could not resolve this session's folder — #${issue}'s worktree stays`,
    );
  }
  try {
    return classifyRemoval({ ...probe.facts(issue), toplevel });
  } catch (error) {
    return staysBecause(
      `could not inspect #${issue}'s worktree: ${errorReason(error)}`,
    );
  }
}

function printRemovalOffer(eligibility: RemovalEligibility): void {
  if (eligibility.kind === 'stays') {
    console.log(`${removalLinePrefix} stays — ${eligibility.reason}`);
    return;
  }
  const { path: worktree, branch } = eligibility.worktree;
  console.log(
    `${removalLinePrefix} removable — ${worktree} (local branch ${branch})`,
  );
}

// Opens a pull request for the issue's branch only when setup enabled it,
// and never while the branch is behind the remote default branch: it merges
// it first and stops. Besides that merge, it commits and pushes only the
// metrics folder: leftover metrics before the branch checks, then the
// recorded outcome. The session's folder is read before the worktree check
// moves into the worktree.
export async function finish(
  issue: number,
  worktreeSwitch: WorktreeSwitch = gitWorktreeSwitch,
  probe: RemovalProbe = gitWorktreeRemover,
  opensPullRequest: () => boolean = verificationOpensPullRequest,
): Promise<boolean> {
  const toplevel = sessionToplevel(probe);
  const targets = await resolveTargets(issue);
  if (!worktreeCheckPasses(targets[0], worktreeSwitch)) return false;
  const failures = [...summaryGuardFailures(issue), ...(await branchFailures(issue))];
  if (failures.length === 0) failures.push(...mainUpdateBeforePullRequest(issue));
  if (failures.length > 0) {
    printFailures(failures);
    return false;
  }
  const tickWarning = await saveCriteriaTicks(issue, 'tick');
  if (tickWarning !== null) console.log(tickWarning);
  if (opensPullRequest()) await openOrFindPullRequest(issue);
  else console.log(pullRequestNotEnabledNotice);
  await removeWorkflowLabels(issue);
  printRemovalOffer(
    tickWarning === null
      ? removalEligibility(issue, toplevel, probe)
      : untickedCriteriaKeepWorktree(issue),
  );
  return true;
}

const untickedCriteriaKeepWorktree = (issue: number): RemovalEligibility =>
  staysBecause(
    `acceptance criteria not ticked — #${issue}'s worktree stays until the finish rerun sets the ticks`,
  );

function resolutionFailure(
  resolution: Exclude<MainResolution, { kind: 'resolved' }>,
): string {
  const stillWaits = 'the merge still waits';
  switch (resolution.kind) {
    case 'none':
      return 'no merge with main waits for its conflicts to be resolved — run pre-flight again';
    case 'markers-remain':
      return `conflict markers remain in ${filesInOneLine(resolution.files)} — ${stillWaits}`;
    case 'other-files-changed':
      return `the resolution changed other files: ${filesInOneLine(resolution.files)} — change only the conflicted files; ${stillWaits}`;
    case 'unreadable':
      return `could not read ${filesInOneLine(resolution.files)} — ${stillWaits}`;
    case 'failed':
      return `the merge commit failed: ${resolution.reason}`;
  }
}

// Commits the merge pre-flight kept, once the session resolved its
// conflicts, and pushes the branch; pre-flight then runs again.
export async function resolveMain(
  issue: number,
  worktreeSwitch: WorktreeSwitch = gitWorktreeSwitch,
): Promise<boolean> {
  if (!worktreeCheckPasses((await resolveTargets(issue))[0], worktreeSwitch))
    return false;
  const resolution = resolveMainConflict(laneOf(issue));
  if (resolution.kind !== 'resolved') {
    printFailures([resolutionFailure(resolution)]);
    return false;
  }
  console.log(
    `main: resolved the conflicts with ${resolution.main} in ${filesInOneLine(resolution.files)}, committed the merge ${pushNote(resolution.push)} — run pre-flight again`,
  );
  return true;
}

// Aborts the merge pre-flight kept — never one it did not start.
export async function abortMain(
  issue: number,
  worktreeSwitch: WorktreeSwitch = gitWorktreeSwitch,
): Promise<boolean> {
  if (!worktreeCheckPasses((await resolveTargets(issue))[0], worktreeSwitch))
    return false;
  const aborted = abortMainConflict(laneOf(issue));
  if (aborted.kind === 'aborted') {
    console.log('main: the merge was aborted — the worktree is back as it was');
    return true;
  }
  printFailures([
    aborted.kind === 'none'
      ? 'no merge with main to abort'
      : `the merge could not be aborted: ${aborted.reason}`,
  ]);
  return false;
}

const describeSession = ({ pid, agent }: LeftoverSession): string =>
  `pid ${pid} ${agent}`;

async function agentSessionBlocker(
  worktree: string,
  remover: WorktreeRemover,
): Promise<string | null> {
  try {
    const sessions = await remover.agentSessions(worktree);
    if (sessions.length === 0) return null;
    return `an agent session still runs in ${worktree} (${sessions.map(describeSession).join(', ')}) — the worktree stays`;
  } catch (error) {
    return `could not check for agent sessions in ${worktree}: ${errorReason(error)} — the worktree stays`;
  }
}

async function runActiveBlocker(
  issue: number,
  worktree: string,
  remover: WorktreeRemover,
): Promise<string | null> {
  return (await remover.isRunActive(issue))
    ? `a verification run is still active for #${issue} — the worktree ${worktree} stays`
    : null;
}

const shellArgument = (value: string): string =>
  shellSafeArgument.test(value) ? value : `'${value.replaceAll("'", '\'\\\'\'')}'`;

function reportRemoval(removal: WorktreeRemoval): boolean {
  const { worktree, branch } = removal;
  if (removal.kind === 'worktree-kept') {
    printFailures([`the worktree ${worktree} stays — ${removal.reason}`]);
    return false;
  }
  if (removal.kind === 'branch-kept') {
    printFailures([
      `the worktree ${worktree} was removed, but the local branch ${branch} stays — ${removal.reason}`,
    ]);
    return false;
  }
  console.log(`removed worktree: ${worktree}`);
  console.log(`deleted local branch: ${branch}`);
  console.log(
    `restore with: git worktree add ${shellArgument(worktree)} ${branch}`,
  );
  return true;
}

// Re-checks everything: the state may have changed since finish offered it.
export async function removeWorktree(
  issue: number,
  remover: WorktreeRemover = gitWorktreeRemover,
): Promise<boolean> {
  const eligibility = removalEligibility(
    issue,
    sessionToplevel(remover),
    remover,
  );
  if (eligibility.kind === 'stays') {
    printFailures([eligibility.reason]);
    return false;
  }
  const { worktree } = eligibility;
  const blocker =
    (await runActiveBlocker(issue, worktree.path, remover)) ??
    (await agentSessionBlocker(worktree.path, remover));
  if (blocker !== null) {
    printFailures([blocker]);
    return false;
  }
  return reportRemoval(remover.remove(issue, worktree));
}

interface Invocation {
  command: string;
  issue: number;
  stepNumber: number | null;
}

const isPositiveInteger = (value: string | undefined): value is string =>
  value !== undefined &&
  positiveInteger.test(value) &&
  Number.isSafeInteger(Number(value));

// Only `step` takes a second number; anything else is a usage error.
export function parseInvocation(args: string[]): Invocation {
  const [command, issueArg, ...extra] = args;
  const expectedExtra = command === 'step' ? 1 : 0;
  if (
    !isPositiveInteger(issueArg) ||
    extra.length !== expectedExtra ||
    !extra.every(isPositiveInteger)
  ) {
    throw new Error(usage);
  }
  return {
    command,
    issue: Number(issueArg),
    stepNumber: extra.length > 0 ? Number(extra[0]) : null,
  };
}

type CommandHandler = (invocation: Invocation) => Promise<void>;

// A command that passes or fails sets the exit code to 0 or 1.
const passOrFail =
  (run: (invocation: Invocation) => Promise<boolean>): CommandHandler =>
  async (invocation) => {
    process.exitCode = (await run(invocation)) ? 0 : 1;
  };

// A Map, so a command such as "constructor" finds no inherited handler.
const commandHandlers = new Map<string, CommandHandler>([
  ['preflight', passOrFail(({ issue }) => preflight(issue))],
  [
    'step',
    passOrFail(({ issue, stepNumber }) => {
      if (stepNumber === null) throw new Error(usage);
      return step(issue, stepNumber);
    }),
  ],
  ['summary', passOrFail(({ issue }) => summary(issue))],
  ['resolve-main', passOrFail(({ issue }) => resolveMain(issue))],
  ['abort-main', passOrFail(({ issue }) => abortMain(issue))],
  ['finish', passOrFail(({ issue }) => finish(issue))],
  ['clear-criteria', ({ issue }) => clearCriteriaOrWarn(issue)],
  ['reset-group-labels', ({ issue }) => removeGroupLabels(issue)],
  ['remove-worktree', passOrFail(({ issue }) => removeWorktree(issue))],
]);

async function main(): Promise<void> {
  const invocation = parseInvocation(process.argv.slice(2));
  const handler = commandHandlers.get(invocation.command);
  if (handler === undefined) throw new Error(usage);
  await handler(invocation);
}

const runsAsScript =
  process.argv[1] !== undefined &&
  existsSync(process.argv[1]) &&
  path.basename(realpathSync(process.argv[1])) === 'verify.ts';

if (runsAsScript) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
