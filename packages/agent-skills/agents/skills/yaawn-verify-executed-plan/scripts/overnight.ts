import { type ChildProcess, spawn } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";
import {
  keepMacAwakeWhileRunning,
  printWalkAwayBanner,
} from "../../yaawn-implement-plan/scripts/caffeinate.js";
import {
  type Issue,
  isDone,
  isSingleIssue,
  issueRefs,
  plansDir,
  progressPath,
  resolveTargets,
  succeeds,
  uncommittedChanges,
} from "../../yaawn-implement-plan/scripts/targets.js";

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

const suitesPath = ".yaawn/yaawn-verification-commands.md";
const suitesSetupHint = `set them up with \`npx @yaawn/agent-skills\` or edit ${suitesPath}`;
const exitCodeTerminated = 143;
const failureTailLines = 40;
const usage =
  "Usage: npx tsx .agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts <preflight|run> <issue>";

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

function toolFailures(issue: number): string[] {
  const checks: [string, boolean][] = [
    ["gh not authenticated", succeeds("gh", ["auth", "status"])],
    ["caffeinate not installed", succeeds("which", ["caffeinate"])],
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

function printTargets(targets: Issue[], parent: number): void {
  console.log(
    `mode: ${isSingleIssue(targets, parent) ? "single issue" : "sub-issues"}`,
  );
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

function preflight(parent: number): boolean {
  const tools = toolFailures(parent);
  if (tools.length > 0) {
    printFailures(tools);
    return false;
  }

  const targets = resolveTargets(parent);
  const failures = targets.flatMap(executionFailures);
  printTargets(targets, parent);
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
  rmSync(summaryPath(issue), { force: true });
  const suites = loadSuites();
  if (suites.length === 0) {
    console.log(
      `no verification commands configured — nothing to run (${suitesSetupHint})`,
    );
    return true;
  }
  const targets = resolveTargets(issue);
  await keepMacAwakeWhileRunning();
  printWalkAwayBanner();
  const results = await runSuites(issue, suites);

  writeSummary(issue, targets, results);
  const passed = results.every(({ state }) => state === "passed");
  console.log("\n--- summary");
  console.log(`#${issue} ${passed ? "passed" : "failed"}`);
  console.log(readFileSync(summaryPath(issue), "utf-8").trim());
  return passed;
}

async function main(): Promise<void> {
  const [command, issueArg, ...extra] = process.argv.slice(2);
  if (!/^\d+$/.test(issueArg ?? "") || extra.length > 0) throw new Error(usage);
  const issue = Number(issueArg);
  mkdirSync(plansDir, { recursive: true });

  if (command === "preflight") process.exitCode = preflight(issue) ? 0 : 1;
  else if (command === "run") process.exitCode = (await run(issue)) ? 0 : 1;
  else throw new Error(usage);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
