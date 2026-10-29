import { type ChildProcess, spawn } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";
import { agentNames } from "../../yaawn-implement-plan/scripts/agent.js";
import {
  detectKeepAwakeTool,
  keepAwakeWhileRunning,
  noKeepAwakeToolMessage,
  printWalkAwayBanner,
} from "../../yaawn-implement-plan/scripts/keep-awake.js";
import {
  type LeftoverSession,
  findLeftoverAgentSessions,
} from "../../yaawn-implement-plan/scripts/processes.js";
import {
  type Issue,
  isDone,
  issueRefs,
  plansDir,
  progressPath,
  removeGroupLabels,
  resolveTargets,
  succeeds,
  uncommittedChanges,
} from "../../yaawn-implement-plan/scripts/targets.js";
import {
  type RemovableWorktree,
  type RemovalEligibility,
  type RemovalFacts,
  type WorktreeCheck,
  type WorktreeRemoval,
  checkWorktree,
  classifyRemoval,
  currentToplevel,
  git,
  readRemovalFacts,
  removeIssueWorktree,
} from "../../yaawn-implement-plan/scripts/worktrees.js";
import {
  createPullRequest,
  currentBranch,
  defaultBranch,
  defaultBranchFailure,
  openPullRequestUrl,
  pushedStateFailures,
  readPushedState,
  readVerifyResult,
  removeReadyLabel,
} from "./pull-request.js";

interface Suite {
  name: string;
  command: string;
}

type SuiteState = "passed" | "failed" | "skipped";

interface SuiteResult {
  suite: Suite;
  state: SuiteState;
}

interface SuiteHandle {
  current: ChildProcess | null;
}

export interface WorktreeSwitch {
  check: (
    issue: number,
    labels: readonly string[],
    title: string,
  ) => WorktreeCheck;
  chdir: (directory: string) => void;
}

const gitWorktreeSwitch: WorktreeSwitch = {
  check: checkWorktree,
  chdir: (directory) => process.chdir(directory),
};

// What the removal offer reads: the session's own folder and the facts
// about the issue's worktree.
export interface RemovalProbe {
  toplevel: () => string;
  facts: (issue: number) => RemovalFacts;
}

export interface WorktreeRemover extends RemovalProbe {
  isRunActive: (issue: number) => boolean;
  agentSessions: (worktree: string) => Promise<LeftoverSession[]>;
  remove: (issue: number, worktree: RemovableWorktree) => WorktreeRemoval;
}

const suitesPath = ".yaawn/yaawn-verification-commands.md";
const suitesSetupHint = `set them up with \`npx @yaawn/workflow\` or edit ${suitesPath}`;
const exitCodeTerminated = 143;
const failureTailLines = 40;
const usage =
  "Usage: npx tsx .agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts <preflight|run|finish|reset-group-labels|remove-worktree> <issue>";
const removalLinePrefix = "worktree removal:";
const shellSafeArgument = /^[\w@%+=:,./-]+$/;

const logPath = (issue: number, suite: string): string =>
  `${plansDir}/yaawn-${issue}-verify-${suite}.log`;

const summaryPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-verify-summary.md`;

function isRunActive(issue: number): boolean {
  return succeeds("pgrep", [
    "-f",
    `yaawn-verify-executed-plan/scripts/overnight.ts run ${issue}( |$)`,
  ]);
}

const gitWorktreeRemover: WorktreeRemover = {
  toplevel: currentToplevel,
  facts: (issue) => readRemovalFacts(issue, git),
  isRunActive,
  agentSessions: (worktree) => findLeftoverAgentSessions([worktree], agentNames),
  remove: (issue, worktree) => removeIssueWorktree(issue, worktree, git),
};

function toolFailures(issue: number): string[] {
  const checks: [string, boolean][] = [
    ["gh not authenticated", succeeds("gh", ["auth", "status"])],
    [noKeepAwakeToolMessage, detectKeepAwakeTool() !== undefined],
    [`verification run already active for #${issue}`, !isRunActive(issue)],
  ];
  return checks.filter(([, ok]) => !ok).map(([failure]) => failure);
}

function executionFailures({ number }: Issue): string[] {
  if (!existsSync(progressPath(number))) {
    return [`#${number} has no progress log — run /yaawn-implement-plan first`];
  }
  return isDone(number)
    ? []
    : [
        `#${number} plan is not fully executed — finish /yaawn-implement-plan first`,
      ];
}

// Mirrors the bullet format the install script writes: "- `command`".
function parseCommand(line: string): string | null {
  if (!line.startsWith("- ")) return null;
  const item = line.slice("- ".length).trim();
  const wrapped = /^`([^`]+)`$/.exec(item);
  return wrapped ? wrapped[1] : item || null;
}

function loadSuites(): Suite[] {
  if (!existsSync(suitesPath)) return [];
  const commands = readFileSync(suitesPath, "utf-8")
    .split("\n")
    .map(parseCommand)
    .filter((command): command is string => command !== null);
  return commands.map((command, index) => ({
    name: `step-${index + 1}`,
    command,
  }));
}

function printTargets(targets: Issue[]): void {
  console.log("targets:");
  targets.forEach(({ number, title }) =>
    console.log(`  #${number} ${title} — ${progressPath(number)}`),
  );
}

function printSuites(suites: Suite[]): void {
  if (suites.length === 0) {
    console.log(
      `no verification commands configured — overnight verification skipped (${suitesSetupHint})`,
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

function printUncommittedChanges(): void {
  console.log(`--- uncommitted changes (without ${plansDir}/)`);
  console.log(uncommittedChanges());
}

// Moves into the issue's worktree, wherever the session runs. Returns false
// when it cannot be resolved; a warning is printed and passes.
export function worktreeCheckPasses(
  { number, labels, title }: Issue,
  worktreeSwitch: WorktreeSwitch = gitWorktreeSwitch,
): boolean {
  const { status, path: target, message } = worktreeSwitch.check(number, labels, title);
  if (status === "fail" || target === null) {
    printFailures([message]);
    return false;
  }
  console.log(`${status === "warn" ? "WARN" : "worktree:"} ${message}`);
  worktreeSwitch.chdir(target);
  return true;
}

export function preflight(parent: number): boolean {
  const tools = toolFailures(parent);
  if (tools.length > 0) {
    printFailures(tools);
    return false;
  }

  const targets = resolveTargets(parent);
  if (!worktreeCheckPasses(targets[0])) return false;
  const failures = targets.flatMap(executionFailures);
  printTargets(targets);
  printSuites(loadSuites());
  printFailures(failures);
  printUncommittedChanges();
  return failures.length === 0;
}

function streamLines(
  stream: Readable | null,
  issue: number,
  log: string,
): void {
  if (!stream) return;
  createInterface({ input: stream }).on("line", (line) => {
    console.log(`[#${issue}] ${line}`);
    appendFileSync(log, `${line}\n`);
  });
}

function runSuite(
  issue: number,
  suite: Suite,
  handle: SuiteHandle,
): Promise<SuiteState> {
  const log = logPath(issue, suite.name);
  appendFileSync(log, `# ${new Date().toISOString()} ${suite.command}\n\n`);
  return new Promise((resolve) => {
    const suiteProcess = spawn(suite.command, {
      shell: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    handle.current = suiteProcess;
    streamLines(suiteProcess.stdout, issue, log);
    streamLines(suiteProcess.stderr, issue, log);
    let settled = false;
    const settle = (state: SuiteState): void => {
      if (settled) return;
      settled = true;
      handle.current = null;
      resolve(state);
    };
    suiteProcess.on("error", (error) => {
      console.log(`[#${issue}] failed to start: ${error.message}`);
      appendFileSync(log, `failed to start: ${error.message}\n`);
      settle("failed");
    });
    suiteProcess.on("exit", (code) => settle(code === 0 ? "passed" : "failed"));
  });
}

function stopSuiteOnSignal(handle: SuiteHandle): void {
  const stop = (): void => {
    handle.current?.kill("SIGTERM");
    process.exit(exitCodeTerminated);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

function tailLines(path: string, count: number): string[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf-8").trimEnd().split("\n").slice(-count);
}

function writeSummary(
  issue: number,
  targets: Issue[],
  results: SuiteResult[],
): void {
  const lines = [
    `# Verification: #${issue}`,
    "",
    `Targets: ${issueRefs(targets.map(({ number }) => number))}`,
    "",
    `Finished: ${new Date().toISOString()}`,
    "",
    `Result: ${results.every(({ state }) => state === "passed") ? "passed" : "failed"}`,
    "",
    "| Suite | Result | Log |",
    "| --- | --- | --- |",
    ...results.map(
      ({ suite, state }) =>
        `| ${suite.command} | ${state} | ${logPath(issue, suite.name)} |`,
    ),
    "",
  ];
  results
    .filter(({ state }) => state === "failed")
    .forEach(({ suite }) => {
      lines.push(
        `## ${suite.name} — failing output (last ${failureTailLines} lines)`,
        "",
        "```",
        ...tailLines(logPath(issue, suite.name), failureTailLines),
        "```",
        "",
      );
    });
  writeFileSync(summaryPath(issue), `${lines.join("\n")}\n`);
}

async function runSuites(
  issue: number,
  suites: Suite[],
): Promise<SuiteResult[]> {
  const handle: SuiteHandle = { current: null };
  stopSuiteOnSignal(handle);
  const results: SuiteResult[] = [];
  for (const suite of suites) {
    const alreadyFailed = results.some(({ state }) => state === "failed");
    if (alreadyFailed) {
      results.push({ suite, state: "skipped" });
      console.log(`[#${issue}] ${suite.name} skipped`);
      continue;
    }
    console.log(`\n--- ${suite.name}: ${suite.command}`);
    const state = await runSuite(issue, suite, handle);
    results.push({ suite, state });
    console.log(`[#${issue}] ${suite.name} ${state}`);
  }
  return results;
}

async function run(issue: number): Promise<boolean> {
  const targets = resolveTargets(issue);
  if (!worktreeCheckPasses(targets[0])) return false;
  mkdirSync(plansDir, { recursive: true });
  rmSync(summaryPath(issue), { force: true });
  const suites = loadSuites();
  if (suites.length === 0) {
    console.log(
      `no verification commands configured — nothing to run (${suitesSetupHint})`,
    );
    return true;
  }
  await keepAwakeWhileRunning();
  printWalkAwayBanner();
  const results = await runSuites(issue, suites);

  writeSummary(issue, targets, results);
  const passed = results.every(({ state }) => state === "passed");
  console.log("\n--- summary");
  console.log(`#${issue} ${passed ? "passed" : "failed"}`);
  console.log(readFileSync(summaryPath(issue), "utf-8").trim());
  return passed;
}

function summaryGuardFailures(issue: number): string[] {
  if (loadSuites().length === 0) return [];
  return readVerifyResult(summaryPath(issue)) === "passed"
    ? []
    : [`no passing verification for #${issue} in ${summaryPath(issue)} — run the verification first`];
}

function branchFailures(): string[] {
  const failure = defaultBranchFailure(currentBranch(), defaultBranch());
  if (failure) return [failure];
  return pushedStateFailures(readPushedState(uncommittedChanges()));
}

function openOrFindPullRequest(issue: number): void {
  const branch = currentBranch();
  const existing = openPullRequestUrl(branch);
  const url = existing ?? createPullRequest(issue, branch, defaultBranch());
  removeReadyLabel(issue);
  removeGroupLabels(issue);
  console.log(`${existing ? "pull request already open" : "pull request opened"}: ${url}`);
}

const errorReason = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).split("\n")[0];

const staysBecause = (reason: string): RemovalEligibility => ({ kind: "stays", reason });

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
    return staysBecause(`could not resolve this session's folder — #${issue}'s worktree stays`);
  }
  try {
    return classifyRemoval({ ...probe.facts(issue), toplevel });
  } catch (error) {
    return staysBecause(`could not inspect #${issue}'s worktree: ${errorReason(error)}`);
  }
}

function printRemovalOffer(eligibility: RemovalEligibility): void {
  if (eligibility.kind === "stays") {
    console.log(`${removalLinePrefix} stays — ${eligibility.reason}`);
    return;
  }
  const { path: worktree, branch } = eligibility.worktree;
  console.log(`${removalLinePrefix} removable — ${worktree} (local branch ${branch})`);
}

// Opens a pull request for the issue's branch; never commits or pushes. The
// session's folder is read before the worktree check moves into the worktree.
export function finish(
  issue: number,
  worktreeSwitch: WorktreeSwitch = gitWorktreeSwitch,
  probe: RemovalProbe = gitWorktreeRemover,
): boolean {
  const toplevel = sessionToplevel(probe);
  const targets = resolveTargets(issue);
  if (!worktreeCheckPasses(targets[0], worktreeSwitch)) return false;
  const failures = [...summaryGuardFailures(issue), ...branchFailures()];
  if (failures.length > 0) {
    printFailures(failures);
    return false;
  }
  openOrFindPullRequest(issue);
  printRemovalOffer(removalEligibility(issue, toplevel, probe));
  return true;
}

const describeSession = ({ pid, agent }: LeftoverSession): string => `pid ${pid} ${agent}`;

async function agentSessionBlocker(
  worktree: string,
  remover: WorktreeRemover,
): Promise<string | null> {
  try {
    const sessions = await remover.agentSessions(worktree);
    if (sessions.length === 0) return null;
    return `an agent session still runs in ${worktree} (${sessions.map(describeSession).join(", ")}) — the worktree stays`;
  } catch (error) {
    return `could not check for agent sessions in ${worktree}: ${errorReason(error)} — the worktree stays`;
  }
}

function runActiveBlocker(
  issue: number,
  worktree: string,
  remover: WorktreeRemover,
): string | null {
  return remover.isRunActive(issue)
    ? `a verification run is still active for #${issue} — the worktree ${worktree} stays`
    : null;
}

const shellArgument = (value: string): string =>
  shellSafeArgument.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`;

function reportRemoval(removal: WorktreeRemoval): boolean {
  const { worktree, branch } = removal;
  if (removal.kind === "worktree-kept") {
    printFailures([`the worktree ${worktree} stays — ${removal.reason}`]);
    return false;
  }
  if (removal.kind === "branch-kept") {
    printFailures([`the worktree ${worktree} was removed, but the local branch ${branch} stays — ${removal.reason}`]);
    return false;
  }
  console.log(`removed worktree: ${worktree}`);
  console.log(`deleted local branch: ${branch}`);
  console.log(`restore with: git worktree add ${shellArgument(worktree)} ${branch}`);
  return true;
}

// Re-checks everything: the state may have changed since finish offered it.
export async function removeWorktree(
  issue: number,
  remover: WorktreeRemover = gitWorktreeRemover,
): Promise<boolean> {
  const eligibility = removalEligibility(issue, sessionToplevel(remover), remover);
  if (eligibility.kind === "stays") {
    printFailures([eligibility.reason]);
    return false;
  }
  const { worktree } = eligibility;
  const blocker =
    runActiveBlocker(issue, worktree.path, remover) ??
    (await agentSessionBlocker(worktree.path, remover));
  if (blocker !== null) {
    printFailures([blocker]);
    return false;
  }
  return reportRemoval(remover.remove(issue, worktree));
}

async function main(): Promise<void> {
  const [command, issueArg, ...extra] = process.argv.slice(2);
  if (!/^[1-9]\d*$/.test(issueArg ?? "") || extra.length > 0) throw new Error(usage);
  const issue = Number(issueArg);

  if (command === "preflight") process.exitCode = preflight(issue) ? 0 : 1;
  else if (command === "run") process.exitCode = (await run(issue)) ? 0 : 1;
  else if (command === "finish") process.exitCode = finish(issue) ? 0 : 1;
  else if (command === "reset-group-labels") removeGroupLabels(issue);
  else if (command === "remove-worktree") process.exitCode = (await removeWorktree(issue)) ? 0 : 1;
  else throw new Error(usage);
}

const runsAsScript =
  process.argv[1] !== undefined &&
  existsSync(process.argv[1]) &&
  path.basename(realpathSync(process.argv[1])) === "overnight.ts";

if (runsAsScript) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
