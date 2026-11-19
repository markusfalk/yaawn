import { existsSync } from "node:fs";
import { createInterface as createPrompt } from "node:readline/promises";
import { succeeds } from "../../../lib/yaawn-gh.js";
import { type Issue } from "../../../lib/yaawn-issues.js";
import { readyLabel } from "../../../lib/yaawn-labels.js";
import {
  blockedUpdateReason,
  describeMainCopyState,
  fetchMainCopy,
  type MainCopyCheck,
} from "../../../lib/yaawn-main-copy-sync.js";
import { isBareLayout } from "../../../lib/yaawn-porcelain.js";
import { isPrototype } from "../../../lib/yaawn-worktree-names.js";
import {
  registeredWorktrees,
  uncommittedChanges,
} from "../../../lib/yaawn-worktrees.js";
import { activeRunFailures, otherActiveRuns, output } from "./active-runs.js";
import { type AgentChoice, agentToolFailure, readAgent } from "./agent.js";
import { codexQuotaWarnings } from "./codex-quota.js";
import { implementationGroups } from "./group-labels.js";
import { filesToChange, filesToChangeHeading } from "./groups.js";
import { detectKeepAwakeTool, noKeepAwakeToolMessage } from "./keep-awake.js";
import {
  crossLaneConflicts,
  printCompatibleSuggestion,
} from "./lane-conflicts.js";
import { printBlocked, printFailures } from "./lane-output.js";
import {
  type TitledLane,
  laneWorktreeAndBranchFor,
  lookup,
  resolveLanes,
} from "./lanes.js";
import type { LaunchRequest } from "./launch-request.js";
import { leftoverSessionsCleared } from "./leftover-sessions.js";
import { issueFailures } from "./targets.js";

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

async function toolFailures(choice: AgentChoice): Promise<string[]> {
  const failures = await Promise.all([
    toolFailure("gh not authenticated", "gh", ["auth", "status"]),
    agentToolFailure(choice),
    detectKeepAwakeTool() === undefined ? noKeepAwakeToolMessage : null,
    toolFailure("git worktree not available", "git", ["worktree", "list"]),
  ]);
  return failures.filter((failure): failure is string => failure !== null);
}

// Advisory: a quota close to its cap warns but never blocks the launch.
function printQuotaWarnings(choice: AgentChoice): void {
  const warnings = choice.ok && choice.agent === "codex" ? codexQuotaWarnings() : [];
  warnings.forEach((warning) => console.log(`WARN ${warning}`));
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
      `#${issue.number} ### ${filesToChangeHeading} entries that are not repo-relative paths: ${invalid.join(", ")}`,
    );
  }
  return failures;
}

// Worktrees live inside the project only in the bare-repo layout, so a repo
// that has not adopted it fails before any worktree is created.
async function bareLayoutFailures(): Promise<string[]> {
  const layout = await lookup(
    output("git", ["worktree", "list", "--porcelain"]).then(isBareLayout),
    false,
    "could not read the git worktree layout",
  );
  if (layout.failures.length > 0) return layout.failures;
  return layout.value
    ? []
    : [
        "this repository does not use the bare-repo layout (project root = bare .git, main copy in <project>/main) — set it up as described in .yaawn/yaawn-worktrees.md, or stay on the previous @yaawn/workflow version",
      ];
}

// Reporting only: pre-flight fetches to count commits but never merges.
function mainCopyFailures(check: MainCopyCheck, changes: string): string[] {
  if (!check.ok) return [check.reason];
  const { state } = check;
  if (state.kind === "diverged") return [describeMainCopyState(state)];
  return state.kind === "behind" && changes.trim()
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
  const prototype = isPrototype(lane.labels) ? " (prototype)" : "";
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
    maxParallel === null ? "all at once" : `at most ${maxParallel} at once`;
  console.log(`mode: parallel lanes (${limit}, one worktree each)`);
  lanes.forEach((lane) => console.log(laneLine(lane, failed)));
}

// Independent checks run in parallel; results print in a fixed order.
async function parallelChecks(choice: AgentChoice) {
  const [tools, layout, mainCopy, activeRuns, changes] = await Promise.all([
    toolFailures(choice),
    bareLayoutFailures(),
    fetchMainCopy(),
    lookup(otherActiveRuns(), [], "could not check for active overnight runs"),
    lookup(uncommittedChanges(), "", "could not list uncommitted changes"),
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
      ? "nothing to launch: every issue is blocked by an open issue"
      : `nothing to implement: no open issue is labelled "${readyLabel}" and assigned to you`,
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

function printPreflight(
  lanes: TitledLane[],
  request: LaunchRequest,
  choice: AgentChoice,
  failures: string[],
): void {
  printLanes(lanes, request.maxParallel, failures.length > 0);
  printQuotaWarnings(choice);
  printFailures(failures);
}

// Prints the pre-flight and returns the lanes only when every check passes.
export async function checkedLanes(
  request: LaunchRequest,
  choice: AgentChoice,
): Promise<CheckedLaunch | null> {
  const checks = await parallelChecks(choice);
  const lanes = await launchableLanes(request, checks);
  if (lanes === null) return null;
  const conflicts = crossLaneConflicts(lanes);
  const failures = launchFailures(lanes, checks, conflicts);
  const leftoversCleared =
    failures.length === 0 && (await leftoverSessionsCleared(lanes));
  printPreflight(lanes, request, choice, failures);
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
      "uncommitted changes in the main copy — no terminal to confirm; not continuing. Confirm with the human (or commit the changes) before launching",
    );
    return false;
  }
  const prompt = createPrompt({ input: process.stdin, output: process.stdout });
  try {
    const answer = await prompt.question("continue anyway? [y/N] ");
    return /^y(es)?$/i.test(answer.trim());
  } finally {
    prompt.close();
  }
}

// The agent is read in the main copy: a lane worktree branches from HEAD and
// may lack an uncommitted settings file, so each lane gets it as --agent.
export async function preflightMany(
  request: LaunchRequest,
  agentOption: string | null,
): Promise<boolean> {
  const checked = await checkedLanes(request, readAgent(agentOption));
  if (checked === null) return false;
  return checked.changes.trim() ? confirmedUncommittedChanges() : true;
}
