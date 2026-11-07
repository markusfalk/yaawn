import { existsSync } from "node:fs";
import { createInterface as createPrompt } from "node:readline/promises";
import { succeeds } from "../../../lib/yaawn-gh.js";
import { type Issue, issueRefs } from "../../../lib/yaawn-issues.js";
import { readyLabel } from "../../../lib/yaawn-labels.js";
import {
  blockedUpdateReason,
  describeMainCopyState,
  fetchMainCopy,
  type MainCopyCheck,
} from "../../../lib/yaawn-main-copy-sync.js";
import { plansDir } from "../../../lib/yaawn-paths.js";
import { isBareLayout } from "../../../lib/yaawn-porcelain.js";
import { isPrototype } from "../../../lib/yaawn-worktree-names.js";
import {
  registeredWorktrees,
  uncommittedChanges,
} from "../../../lib/yaawn-worktrees.js";
import { activeRunFailures, otherActiveRuns, output } from "./active-runs.js";
import { type AgentChoice, agentToolFailure, readAgent } from "./agent.js";
import {
  implementationGroups,
  printImplementationGroups,
} from "./group-labels.js";
import { filesToChange, filesToChangeHeading } from "./groups.js";
import { detectKeepAwakeTool, noKeepAwakeToolMessage } from "./keep-awake.js";
import {
  crossLaneConflicts,
  printCompatibleSuggestion,
} from "./lane-conflicts.js";
import { printFailures } from "./lane-output.js";
import {
  type TitledLane,
  laneWorktreeAndBranchFor,
  lookup,
  prototypeNote,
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

function filesFailures(issue: Issue): string[] {
  const { files, invalid } = filesToChange(issue);
  const failures: string[] = [];
  if (files.length === 0) {
    failures.push(
      `#${issue.number} lists no files under ### ${filesToChangeHeading} (run yaawn-create-plan)`,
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

function printMainCopyState(check: MainCopyCheck): void {
  if (check.ok && check.state.kind !== "diverged") {
    console.log(describeMainCopyState(check.state));
  }
}

function worktreeFailures(lane: TitledLane): string[] {
  const { path: worktree } = laneWorktreeAndBranchFor(lane);
  return existsSync(worktree) && !registeredWorktrees().has(worktree)
    ? [
        `lane #${lane.issue}: ${worktree} exists but is not a git worktree of this repository`,
      ]
    : [];
}

async function targetFailures(target: Issue): Promise<string[]> {
  return [...(await issueFailures(target)), ...filesFailures(target)];
}

async function laneFailures(lane: TitledLane): Promise<string[]> {
  const targets = await Promise.all(lane.targets.map(targetFailures));
  return [...targets.flat(), ...worktreeFailures(lane)];
}

function describeLane(lane: TitledLane): string[] {
  const prototype = isPrototype(lane.labels) ? ` (${prototypeNote(lane.issue)})` : "";
  const { path: worktree, branch } = laneWorktreeAndBranchFor(lane);
  const header = `  #${lane.issue} — worktree ${worktree}, branch ${branch}${prototype}`;
  const targets = lane.targets.map((target, index) => {
    const after =
      target.dependsOn.length > 0
        ? ` — after ${issueRefs(target.dependsOn)}`
        : "";
    return `    ${index + 1}. #${target.number} ${target.title}${after}`;
  });
  return [header, ...targets];
}

function printLanes(lanes: TitledLane[], maxParallel: number | null): void {
  const limit =
    maxParallel === null ? "all at once" : `at most ${maxParallel} at once`;
  console.log(`mode: parallel lanes (${limit}, one worktree each)`);
  console.log("lanes (targets of a lane run one at a time):");
  lanes.flatMap(describeLane).forEach((line) => console.log(line));
}

function printUncommittedChanges(changes: string): void {
  console.log(
    `--- uncommitted changes in the main copy (without ${plansDir}/) — they stay in the main copy and never enter the worktrees; they block the update when the main copy is behind`,
  );
  console.log(changes);
}

// Prints the pre-flight and returns the lanes only when every check passes.
// Independent checks run in parallel; results print in a fixed order.
export async function checkedLanes(
  request: LaunchRequest,
  choice: AgentChoice,
): Promise<CheckedLaunch | null> {
  const [tools, layout, mainCopy, activeRuns, changes] = await Promise.all([
    toolFailures(choice),
    bareLayoutFailures(),
    fetchMainCopy(),
    lookup(otherActiveRuns(), [], "could not check for active overnight runs"),
    lookup(uncommittedChanges(), "", "could not list uncommitted changes"),
  ]);
  if (tools.length > 0) {
    printFailures(tools);
    return null;
  }
  if (layout.length > 0) {
    printFailures(layout);
    return null;
  }
  const resolved = await resolveLanes(request);
  if (resolved.failures.length > 0) {
    printFailures(resolved.failures);
    return null;
  }
  const lanes = resolved.value;
  if (lanes.length === 0) {
    printFailures([
      `nothing to implement: no open issue is labelled "${readyLabel}"`,
    ]);
    return null;
  }
  const conflicts = crossLaneConflicts(lanes);
  const failures = [
    ...activeRuns.failures,
    ...activeRunFailures(lanes, activeRuns.value),
    ...(await Promise.all(lanes.map(laneFailures))).flat(),
    ...changes.failures,
    ...mainCopyFailures(mainCopy, changes.value),
    ...conflicts,
  ];
  const leftoversCleared =
    failures.length === 0 && (await leftoverSessionsCleared(lanes));
  printLanes(lanes, request.maxParallel);
  printFailures(failures);
  printMainCopyState(mainCopy);
  printUncommittedChanges(changes.value);
  const groups = await implementationGroups(request, lanes);
  if (groups) printImplementationGroups(groups);
  if (failures.length > 0) {
    if (!groups) printCompatibleSuggestion(lanes, conflicts);
    return null;
  }
  if (!leftoversCleared) return null;
  return { lanes, changes: changes.value };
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
