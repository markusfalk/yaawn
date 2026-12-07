import { existsSync } from 'node:fs';
import { createInterface as createPrompt } from 'node:readline/promises';
import type { AgentName } from '../../../lib/yaawn-agents.js';
import { succeeds } from '../../../lib/yaawn-gh.js';
import { type Issue } from '../../../lib/yaawn-issues.js';
import { stateLabelFor } from '../../../lib/yaawn-labels.js';
import {
  blockedUpdateReason,
  describeMainCopyState,
  fetchMainCopy,
  type MainCopyCheck,
} from '../../../lib/yaawn-main-copy-sync.js';
import { isBareLayout } from '../../../lib/yaawn-porcelain.js';
import { isPrototype } from '../../../lib/yaawn-worktree-names.js';
import {
  bareLayoutRequired,
  registeredWorktrees,
  uncommittedChanges,
} from '../../../lib/yaawn-worktrees.js';
import { activeRunFailures, otherActiveRuns, output } from './active-runs.js';
import {
  type SessionKind,
  type StageAgentsRead,
  agentToolFailure,
  readStageAgents,
  stagesByAgent,
} from './agent.js';
import {
  antigravityEffortWarnings,
  antigravityWarnings,
} from './antigravity-warnings.js';
import { codexQuotaWarnings } from './codex-quota.js';
import { implementationGroups } from './group-labels.js';
import { filesToChange, filesToChangeHeading } from './groups.js';
import { keepAwakeToolFailure } from './keep-awake.js';
import {
  crossLaneConflicts,
  printCompatibleSuggestion,
} from './lane-conflicts.js';
import { printBlocked, printFailures } from './lane-output.js';
import {
  type TitledLane,
  laneWorktreeAndBranchFor,
  lookup,
  resolveLanes,
} from './lanes.js';
import type { LaunchRequest } from './launch-request.js';
import { leftoverSessionsCleared } from './leftover-sessions.js';
import { issueFailures } from './targets.js';

// The pre-flight: every check a launch must pass before a lane starts.

// The lanes that passed every pre-flight check, and the main copy's
// uncommitted changes (without the plans directory).
interface CheckedLaunch {
  lanes: TitledLane[];
  changes: string;
}

async function toolFailure(
  failure: string,
  command: string,
  args: string[],
): Promise<string | null> {
  return (await succeeds(command, args)) ? null : failure;
}

const isFailure = (failure: string | null): failure is string => failure !== null;

const stagesLabel = (stages: SessionKind[]): string =>
  `${stages.join(', ')} stage${stages.length === 1 ? '' : 's'}`;

// One check per distinct agent, with the auth smoke the stage starts skip; a
// failure names every stage saved for it.
async function stageAgentFailures(stageAgents: StageAgentsRead): Promise<string[]> {
  if (!stageAgents.ok) return [stageAgents.failure];
  const failures = await Promise.all(
    [...stagesByAgent(stageAgents.agents)].map(async ([agent, stages]) => {
      const failure = await agentToolFailure(agent, { authSmoke: true });
      return failure === null ? null : `${stagesLabel(stages)}: agent ${agent} — ${failure}`;
    }),
  );
  return failures.filter(isFailure);
}

async function toolFailures(stageAgents: StageAgentsRead): Promise<string[]> {
  // In WSL2 the keep-awake check starts the holder and waits until Windows
  // holds the wake request; the launch reuses that holder.
  const [gh, agents, keepAwake, worktree] = await Promise.all([
    toolFailure('gh not authenticated', 'gh', ['auth', 'status']),
    stageAgentFailures(stageAgents),
    keepAwakeToolFailure(),
    toolFailure('git worktree not available', 'git', ['worktree', 'list']),
  ]);
  return [gh, ...agents, keepAwake, worktree].filter(isFailure);
}

// Advisory: a quota close to its cap, an agent's shared quota or old version,
// or a model slug that overrides a saved effort warns but never blocks.
async function printAgentWarnings(stageAgents: StageAgentsRead): Promise<void> {
  const agents = stageAgents.ok
    ? stagesByAgent(stageAgents.agents)
    : new Map<AgentName, SessionKind[]>();
  const codex = agents.has('codex') ? codexQuotaWarnings() : [];
  const antigravityStages = agents.get('antigravity');
  const antigravity =
    antigravityStages === undefined
      ? []
      : [...(await antigravityWarnings()), ...antigravityEffortWarnings(antigravityStages)];
  [...codex, ...antigravity].forEach((warning) => console.log(`WARN ${warning}`));
}

function filesFailures(issue: Issue): string[] {
  const { files, invalid } = filesToChange(issue);
  const failures: string[] = [];
  if (files.length === 0) {
    failures.push(
      `#${issue.number} lists no files under ### ${filesToChangeHeading} (run yaawn-design)`,
    );
  }
  if (invalid.length > 0) {
    failures.push(
      `#${issue.number} ### ${filesToChangeHeading} entries that are not repo-relative paths: ${invalid.join(', ')}`,
    );
  }
  return failures;
}

// Worktrees live inside the project only in the bare-repo layout, so a repo
// that has not adopted it fails before any worktree is created.
async function bareLayoutFailures(): Promise<string[]> {
  const layout = await lookup(
    output('git', ['worktree', 'list', '--porcelain']).then(isBareLayout),
    false,
    'could not read the git worktree layout',
  );
  if (layout.failures.length > 0) return layout.failures;
  return layout.value
    ? []
    : [bareLayoutRequired];
}

// Reporting only: pre-flight fetches to count commits but never merges.
function mainCopyFailures(check: MainCopyCheck, changes: string): string[] {
  if (!check.ok) return [check.reason];
  const { state } = check;
  if (state.kind === 'diverged') return [describeMainCopyState(state)];
  return state.kind === 'behind' && changes.trim()
    ? [blockedUpdateReason(state.behind)]
    : [];
}

function worktreeFailures(lane: TitledLane): string[] {
  const { path: worktree } = laneWorktreeAndBranchFor(lane);
  return existsSync(worktree) && !registeredWorktrees().has(worktree)
    ? [
        `lane #${lane.issue}: ${worktree} exists but is not a git worktree of this repository`,
      ]
    : [];
}

function targetFailures(target: Issue): string[] {
  return [...issueFailures(target), ...filesFailures(target)];
}

function laneFailures(lane: TitledLane): string[] {
  return [...lane.targets.flatMap(targetFailures), ...worktreeFailures(lane)];
}

// One line per lane; the worktree path and branch print only when something
// fails, so a clean launch stays at one short line per lane.
function laneLine(lane: TitledLane, failed: boolean): string {
  const prototype = isPrototype(lane.labels) ? ' (prototype)' : '';
  if (!failed) return `#${lane.issue} — ${lane.title}${prototype}`;
  const { path: worktree, branch } = laneWorktreeAndBranchFor(lane);
  return `#${lane.issue} — ${lane.title}${prototype} — worktree ${worktree}, branch ${branch}`;
}

// The launch output is the mode line, one line per lane, and the FAIL lines.
function printLanes(
  lanes: TitledLane[],
  maxParallel: number | null,
  failed: boolean,
): void {
  const limit =
    maxParallel === null ? 'all at once' : `at most ${maxParallel} at once`;
  console.log(`mode: parallel lanes (${limit}, one worktree each)`);
  lanes.forEach((lane) => console.log(laneLine(lane, failed)));
}

// Independent checks run in parallel; results print in a fixed order.
async function parallelChecks(stageAgents: StageAgentsRead) {
  const [tools, layout, mainCopy, activeRuns, changes] = await Promise.all([
    toolFailures(stageAgents),
    bareLayoutFailures(),
    fetchMainCopy(),
    lookup(otherActiveRuns(), [], 'could not check for active overnight runs'),
    lookup(uncommittedChanges(), '', 'could not list uncommitted changes'),
  ]);
  return { tools, layout, mainCopy, activeRuns, changes };
}

type ParallelChecks = Awaited<ReturnType<typeof parallelChecks>>;

// Missing tools or layout stop the launch before any lane resolves; prints
// the blocked issues and returns the lanes, or null when none can launch.
async function launchableLanes(
  request: LaunchRequest,
  checks: ParallelChecks,
): Promise<TitledLane[] | null> {
  if (checks.tools.length > 0) {
    printFailures(checks.tools);
    return null;
  }
  if (checks.layout.length > 0) {
    printFailures(checks.layout);
    return null;
  }
  const resolved = await resolveLanes(request);
  if (resolved.failures.length > 0) {
    printFailures(resolved.failures);
    return null;
  }
  const { blocked, chains } = resolved.blocking;
  printBlocked(blocked, chains);
  if (resolved.value.length > 0) return resolved.value;
  printFailures([
    blocked.length > 0
      ? 'nothing to launch: every issue is blocked by an open issue'
      : `nothing to implement: no open issue is labelled "${stateLabelFor('implement')}" and assigned to you`,
  ]);
  return null;
}

function launchFailures(
  lanes: TitledLane[],
  checks: ParallelChecks,
  conflicts: string[],
): string[] {
  const { activeRuns, changes, mainCopy } = checks;
  return [
    ...activeRuns.failures,
    ...activeRunFailures(lanes, activeRuns.value),
    ...lanes.flatMap(laneFailures),
    ...changes.failures,
    ...mainCopyFailures(mainCopy, changes.value),
    ...conflicts,
  ];
}

async function printPreflight(
  lanes: TitledLane[],
  request: LaunchRequest,
  stageAgents: StageAgentsRead,
  failures: string[],
): Promise<void> {
  printLanes(lanes, request.maxParallel, failures.length > 0);
  await printAgentWarnings(stageAgents);
  printFailures(failures);
}

// Prints the pre-flight and returns the lanes only when every check passes.
export async function checkedLanes(
  request: LaunchRequest,
  stageAgents: StageAgentsRead,
): Promise<CheckedLaunch | null> {
  const checks = await parallelChecks(stageAgents);
  const lanes = await launchableLanes(request, checks);
  if (lanes === null) return null;
  const conflicts = crossLaneConflicts(lanes);
  const failures = launchFailures(lanes, checks, conflicts);
  const leftoversCleared =
    failures.length === 0 && (await leftoverSessionsCleared(lanes));
  await printPreflight(lanes, request, stageAgents, failures);
  // Labeling the implementation groups is a GitHub side effect, not output.
  const groups = await implementationGroups(request, lanes);
  if (failures.length > 0) {
    if (!groups) printCompatibleSuggestion(lanes, conflicts);
    return null;
  }
  return leftoversCleared ? { lanes, changes: checks.changes.value } : null;
}

// Without a terminal nobody can answer: fail closed so preflight never
// passes without a confirmation, and the caller asks the human instead.
async function confirmedUncommittedChanges(): Promise<boolean> {
  if (!process.stdin.isTTY) {
    console.log(
      'uncommitted changes in the main copy — no terminal to confirm; not continuing. Confirm with the human (or commit the changes) before launching',
    );
    return false;
  }
  const prompt = createPrompt({ input: process.stdin, output: process.stdout });
  try {
    const answer = await prompt.question('continue anyway? [y/N] ');
    return /^y(es)?$/i.test(answer.trim());
  } finally {
    prompt.close();
  }
}

// The stage agents are read from the main copy's settings file — the same
// file every lane reads, as a lane's worktree has no copy of the gitignored
// file.
export async function preflightMany(request: LaunchRequest): Promise<boolean> {
  const checked = await checkedLanes(request, readStageAgents());
  if (checked === null) return false;
  return checked.changes.trim() ? confirmedUncommittedChanges() : true;
}
