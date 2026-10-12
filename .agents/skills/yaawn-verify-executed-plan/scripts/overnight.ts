/* eslint-disable no-console */
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";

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

const plansDir = ".yaawn/plans";
const exitCodeTerminated = 143;
const failureTailLines = 40;
const suiteNamePattern = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const usage =
  "Usage: pnpm exec tsx .agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts <preflight|run> <issue>";

const progressPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-progress.md`;

const suitesPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-verify-suites.json`;

const logPath = (issue: number, suite: string): string =>
  `${plansDir}/yaawn-${issue}-verify-${suite}.log`;

const summaryPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-verify-summary.md`;

function succeeds(command: string, args: string[]): boolean {
  try {
    execFileSync(command, args, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function isRunActive(issue: number): boolean {
  return succeeds("pgrep", [
    "-f",
    `yaawn-verify-executed-plan/scripts/overnight.ts run ${issue}( |$)`,
  ]);
}

function toolFailures(issue: number): string[] {
  const checks: [string, boolean][] = [
    ["caffeinate not installed", succeeds("which", ["caffeinate"])],
    [`verification run already active for #${issue}`, !isRunActive(issue)],
  ];
  return checks.filter(([, ok]) => !ok).map(([failure]) => failure);
}

function planFullyExecuted(issue: number): boolean {
  if (!existsSync(progressPath(issue))) return false;
  const progress = readFileSync(progressPath(issue), "utf-8");
  return progress.includes("- [x]") && !progress.includes("- [ ]");
}

function isValidSuite(entry: unknown): entry is Suite {
  if (typeof entry !== "object" || entry === null) return false;
  const { name, command } = entry as Record<string, unknown>;
  return (
    typeof name === "string" &&
    suiteNamePattern.test(name) &&
    typeof command === "string" &&
    command.trim().length > 0
  );
}

function loadSuites(issue: number): Suite[] {
  const path = suitesPath(issue);
  if (!existsSync(path)) {
    throw new Error(
      `#${issue} has no confirmed verification commands — confirm them first (expected ${path})`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf-8"));
  } catch {
    throw new Error(`${path} is not valid JSON`);
  }
  if (
    !Array.isArray(parsed) ||
    parsed.length === 0 ||
    !parsed.every(isValidSuite)
  ) {
    throw new Error(
      `${path} must be a non-empty JSON array of { "name": "<kebab-case>", "command": "<shell command>" }`,
    );
  }
  return parsed;
}

function printFailures(failures: string[]): void {
  failures.forEach((failure) => console.log(`FAIL ${failure}`));
}

function printUncommittedChanges(): void {
  console.log("--- uncommitted changes");
  console.log(
    execFileSync("git", ["status", "--short"], { encoding: "utf-8" }),
  );
}

function preflight(issue: number): boolean {
  const failures = toolFailures(issue);
  if (!existsSync(progressPath(issue))) {
    failures.push(
      `#${issue} has no progress log — run /yaawn-execute-plan first`,
    );
  } else if (!planFullyExecuted(issue)) {
    failures.push(
      `#${issue} plan is not fully executed — finish /yaawn-execute-plan first`,
    );
  }
  let suites: Suite[] = [];
  try {
    suites = loadSuites(issue);
  } catch (error) {
    failures.push(error instanceof Error ? error.message : String(error));
  }
  if (suites.length > 0) {
    console.log("confirmed suites:");
    suites.forEach((suite, index) =>
      console.log(`  ${index + 1}. ${suite.name}: ${suite.command}`),
    );
  }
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

function keepMacAwakeWhileRunning(): Promise<void> {
  return new Promise((resolve, reject) => {
    const caffeinate = spawn(
      "caffeinate",
      ["-ims", "-w", String(process.pid)],
      { stdio: "ignore" },
    );
    caffeinate.unref();
    caffeinate.once("spawn", resolve).once("error", reject);
  });
}

function printWalkAwayBanner(): void {
  const skyBlue = "\x1b[38;5;117m";
  const red = "\x1b[31m";
  const yellow = "\x1b[33m";
  const green = "\x1b[32m";
  const dim = "\x1b[2m";
  const reset = "\x1b[0m";
  console.log(String.raw`
     z Z     .------------.
    z        | [x] ${green}step 1${reset} |
 ${skyBlue}      __${reset}    | [ ] step 2 |
 ${skyBlue}(___()'${"`"};${reset}   '-----..-----'
 ${skyBlue}/,    /${"`"}${reset}          ||
 ${skyBlue}\\"--\\${reset}___________||________

 ╭────────────────────────────────────────────────────────╮
 │ ${red}●${reset} ${yellow}●${reset} ${green}●${reset}           ${dim}overnight — caffeinate${reset}                 │
 ├────────────────────────────────────────────────────────┤
 │  caffeinate is active - you can walk away now.         │
 │  The Mac stays awake until the run ends.               │
 │                                                        │
 │  Plug it in so the battery lasts the night.            │
 │  Keep the lid open - closing it puts the Mac to sleep. │
 │  Leave this terminal and the editor open.              │
 │                                                        │
 │  ${green}~ $${reset} █                                                 │
 ╰────────────────────────────────────────────────────────╯
`);
}

function tailLines(path: string, count: number): string[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf-8").trimEnd().split("\n").slice(-count);
}

function writeSummary(issue: number, results: SuiteResult[]): void {
  const lines = [
    `# Verification: #${issue}`,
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

async function run(issue: number): Promise<boolean> {
  const suites = loadSuites(issue);
  await keepMacAwakeWhileRunning();
  printWalkAwayBanner();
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

  writeSummary(issue, results);
  const passed = results.every(({ state }) => state === "passed");
  console.log("\n--- summary");
  console.log(`#${issue} ${passed ? "passed" : "failed"}`);
  console.log(readFileSync(summaryPath(issue), "utf-8").trim());
  return passed;
}

async function main(): Promise<void> {
  const [command, issueArg] = process.argv.slice(2);
  if (!/^\d+$/.test(issueArg ?? "")) throw new Error(usage);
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
