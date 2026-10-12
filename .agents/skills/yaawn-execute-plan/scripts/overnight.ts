/* eslint-disable no-console */
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";

interface Issue {
  number: number;
  title: string;
  dependsOn: number[];
  externalDependsOn: number[];
  body: string;
}

interface RawIssue {
  number: number;
  title: string;
  body: string | null;
}

type RunState = "pending" | "running" | "done" | "failed" | "skipped";

const plansDir = ".yaawn/plans";
const sessionPromptPath =
  ".agents/skills/yaawn-execute-plan/assets/session-prompt.md";
const parallelLabel = "parallel";
const model = "claude-opus-5.5";
const effort = "medium";
const maxParallelSessions = 10;
const maxSessionTitleLength = 50;
const exitCodeTerminated = 143;
const unreachableStates: RunState[] = ["failed", "skipped"];
const usage =
  "Usage: pnpm exec tsx .agents/skills/yaawn-execute-plan/scripts/overnight.ts <preflight|run> <issue> [--serial <earlier>,<later>[,...]]...";

const progressPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-progress.md`;

const summaryPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-summary.md`;

const issueRefs = (issues: (number | string)[], prefix = "#"): string =>
  issues.map((issue) => `${prefix}${issue}`).join(", ");

function gh(args: string[]): string {
  return execFileSync("gh", args, { encoding: "utf-8" });
}

function parseDependsOn(body: string): number[] {
  const line = /\*\*Depends on:\*\*\s*(.+)/.exec(body)?.[1] ?? "";
  return [...line.matchAll(/#(\d+)/g)].map((match) => Number(match[1]));
}

function toIssue({ number, title, body }: RawIssue): Issue {
  return {
    number,
    title,
    body: body ?? "",
    dependsOn: parseDependsOn(body ?? ""),
    externalDependsOn: [],
  };
}

function fetchIssue(issue: number): Issue {
  const raw = JSON.parse(
    gh(["issue", "view", String(issue), "--json", "number,title,body"]),
  ) as RawIssue;
  return toIssue(raw);
}

function fetchParallelSubIssues(parent: number): Issue[] {
  return gh([
    "api",
    "--paginate",
    `repos/{owner}/{repo}/issues/${parent}/sub_issues`,
    "--jq",
    `.[] | select(.state == "open" and any(.labels[]; .name == "${parallelLabel}")) | {number, title, body}`,
  ])
    .split("\n")
    .filter(Boolean)
    .map((line) => toIssue(JSON.parse(line) as RawIssue));
}

function serialDependencies(chains: number[][], issue: number): number[] {
  return chains.flatMap((chain) => {
    const position = chain.indexOf(issue);
    return position > 0 ? [chain[position - 1]] : [];
  });
}

function assertSerialTargetsExist(chains: number[][], targets: Issue[]): void {
  const targetNumbers = new Set(targets.map((issue) => issue.number));
  const unknown = chains.flat().filter((issue) => !targetNumbers.has(issue));
  if (unknown.length > 0) {
    throw new Error(
      `--serial names issues that are not targets: ${issueRefs(unknown)}`,
    );
  }
}

function resolveTargets(parent: number, serialChains: number[][]): Issue[] {
  const subIssues = fetchParallelSubIssues(parent);
  const targets = subIssues.length > 0 ? subIssues : [fetchIssue(parent)];
  assertSerialTargetsExist(serialChains, targets);
  const targetNumbers = new Set(targets.map((issue) => issue.number));
  return targets.map((issue) => ({
    ...issue,
    dependsOn: [
      ...issue.dependsOn.filter((dep) => targetNumbers.has(dep)),
      ...serialDependencies(serialChains, issue.number),
    ],
    externalDependsOn: issue.dependsOn.filter((dep) => !targetNumbers.has(dep)),
  }));
}

function isOpen(issue: number): boolean {
  return (
    gh([
      "api",
      `repos/{owner}/{repo}/issues/${issue}`,
      "--jq",
      ".state",
    ]).trim() === "open"
  );
}

function sectionContent(body: string, heading: string): string {
  const marker = `### ${heading}`;
  const start = body.indexOf(marker);
  if (start === -1) return "";
  const rest = body.slice(start + marker.length);
  const end = rest.search(/\n#{2,4} /);
  return (end === -1 ? rest : rest.slice(0, end))
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim();
}

function tableBodyRows(markdown: string): string[][] {
  const headerAndSeparator = 2;
  return markdown
    .split("\n")
    .filter((line) => line.trim().startsWith("|"))
    .slice(headerAndSeparator)
    .map((line) =>
      line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );
}

function unansweredQuestions(body: string): string[] {
  return tableBodyRows(sectionContent(body, "Open Questions"))
    .filter(([, question, , answer]) => Boolean(question) && !answer)
    .map(([id, question]) => id || question);
}

function readProgress(issue: number): string {
  return existsSync(progressPath(issue))
    ? readFileSync(progressPath(issue), "utf-8")
    : "";
}

function isDone(issue: number): boolean {
  const progress = readProgress(issue);
  return progress.includes("- [x]") && !progress.includes("- [ ]");
}

function toLayers(issues: Issue[]): Issue[][] {
  const placed = new Set<number>();
  const layers: Issue[][] = [];
  let remaining = issues;
  while (remaining.length > 0) {
    const layer = remaining.filter((issue) =>
      issue.dependsOn.every((dep) => placed.has(dep)),
    );
    if (layer.length === 0) {
      throw new Error(
        `Circular dependency among ${issueRefs(remaining.map((issue) => issue.number))}`,
      );
    }
    layer.forEach((issue) => placed.add(issue.number));
    remaining = remaining.filter((issue) => !placed.has(issue.number));
    layers.push(layer);
  }
  return layers;
}

function succeeds(command: string, args: string[]): boolean {
  try {
    execFileSync(command, args, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function isRunActive(parent: number): boolean {
  return succeeds("pgrep", ["-f", `overnight.ts run ${parent}( |$)`]);
}

function toolFailures(parent: number): string[] {
  const checks: [string, boolean][] = [
    ["gh not authenticated", succeeds("gh", ["auth", "status"])],
    ["copilot not installed", succeeds("which", ["copilot"])],
    ["caffeinate not installed", succeeds("which", ["caffeinate"])],
    [`overnight run already active for #${parent}`, !isRunActive(parent)],
  ];
  return checks.filter(([, ok]) => !ok).map(([failure]) => failure);
}

function missingPlanFailures(issue: Issue): string[] {
  return sectionContent(issue.body, "LLM Plan")
    ? []
    : [`#${issue.number} has no saved plan (run yaawn-save-plan)`];
}

function unansweredQuestionFailures(issue: Issue): string[] {
  const missing = unansweredQuestions(issue.body);
  return missing.length === 0
    ? []
    : [`#${issue.number} unanswered questions: ${issueRefs(missing, "Q#")}`];
}

function openExternalDependencyFailures(issue: Issue): string[] {
  const openExternal = issue.externalDependsOn.filter(isOpen);
  return openExternal.length === 0
    ? []
    : [
        `#${issue.number} depends on open issues outside this run: ${issueRefs(openExternal)}`,
      ];
}

function issueFailures(issue: Issue): string[] {
  return [
    ...missingPlanFailures(issue),
    ...unansweredQuestionFailures(issue),
    ...openExternalDependencyFailures(issue),
  ];
}

function printMode(targets: Issue[], parent: number): void {
  const isSingleIssue = targets.length === 1 && targets[0].number === parent;
  console.log(`mode: ${isSingleIssue ? "single issue" : "sub-issues"}`);
}

function describeTarget(issue: Issue): string {
  const doneMarker = isDone(issue.number) ? " (done)" : "";
  return `#${issue.number}${doneMarker} ${issue.title}`;
}

function printLayers(targets: Issue[]): void {
  toLayers(targets).forEach((layer, index) =>
    console.log(`layer ${index}: ${layer.map(describeTarget).join(" | ")}`),
  );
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

function preflight(parent: number, serialChains: number[][]): boolean {
  const tools = toolFailures(parent);
  if (tools.length > 0) {
    printFailures(tools);
    return false;
  }

  const targets = resolveTargets(parent, serialChains);
  const failures = targets.flatMap(issueFailures);
  printMode(targets, parent);
  printLayers(targets);
  printFailures(failures);
  printUncommittedChanges();
  return failures.length === 0;
}

function buildPrompt(issue: number): string {
  return readFileSync(sessionPromptPath, "utf-8").replaceAll(
    "<target>",
    String(issue),
  );
}

function prefixLines(stream: Readable | null, issue: number): void {
  if (!stream) return;
  createInterface({ input: stream }).on("line", (line) =>
    console.log(`[#${issue}] ${line}`),
  );
}

function slugify(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function truncateAtWord(slug: string, maxLength: number): string {
  if (slug.length <= maxLength) return slug;
  const words = slug.slice(0, maxLength + 1).split("-");
  return words.length > 1
    ? words.slice(0, -1).join("-")
    : slug.slice(0, maxLength);
}

function sessionName({ number, title }: Issue): string {
  const shortTitle = truncateAtWord(slugify(title), maxSessionTitleLength);
  return shortTitle ? `${number}-${shortTitle}` : String(number);
}

function startSession(target: Issue): ChildProcess {
  const issue = target.number;
  const session = spawn(
    "copilot",
    [
      "-p",
      buildPrompt(issue),
      "--model",
      model,
      "--effort",
      effort,
      "--yolo",
      "--no-ask-user",
      "--experimental",
      "--name",
      sessionName(target),
      "--share",
      `${plansDir}/yaawn-${issue}-overnight-session.md`,
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  prefixLines(session.stdout, issue);
  prefixLines(session.stderr, issue);
  return session;
}

function stopSessionsOnSignal(sessions: Set<ChildProcess>): void {
  const stopAll = (): void => {
    sessions.forEach((session) => session.kill("SIGTERM"));
    process.exit(exitCodeTerminated);
  };
  process.on("SIGTERM", stopAll);
  process.on("SIGINT", stopAll);
}

function initialStates(issues: Issue[]): Map<number, RunState> {
  return new Map(
    issues.map((issue) => [
      issue.number,
      isDone(issue.number) ? "done" : "pending",
    ]),
  );
}

function runGraph(issues: Issue[]): Promise<Map<number, RunState>> {
  const states = initialStates(issues);
  const sessions = new Set<ChildProcess>();
  stopSessionsOnSignal(sessions);

  const setState = (issue: number, state: RunState): void => {
    states.set(issue, state);
    console.log(`${new Date().toISOString()} #${issue} ${state}`);
  };
  const isPending = (issue: Issue): boolean =>
    states.get(issue.number) === "pending";
  const isUnreachable = (issue: Issue): boolean =>
    issue.dependsOn.some((dep) =>
      unreachableStates.includes(states.get(dep) ?? "pending"),
    );
  const isReady = (issue: Issue): boolean =>
    issue.dependsOn.every((dep) => states.get(dep) === "done");
  const hasOpenWork = (): boolean =>
    [...states.values()].some(
      (state) => state === "pending" || state === "running",
    );

  return new Promise((resolve) => {
    const launch = (issue: Issue): void => {
      setState(issue.number, "running");
      const session = startSession(issue);
      sessions.add(session);
      session.on("exit", (code) => {
        sessions.delete(session);
        const succeeded = code === 0 && isDone(issue.number);
        setState(issue.number, succeeded ? "done" : "failed");
        schedule();
      });
    };

    const schedule = (): void => {
      const unreachable = issues.filter(isPending).filter(isUnreachable);
      unreachable.forEach((issue) => setState(issue.number, "skipped"));
      if (unreachable.length > 0) return schedule();

      issues
        .filter(isPending)
        .filter(isReady)
        .slice(0, maxParallelSessions - sessions.size)
        .forEach(launch);

      if (!hasOpenWork()) resolve(states);
    };

    schedule();
  });
}

function assertNoCircularDependencies(issues: Issue[]): void {
  toLayers(issues);
}

function keepMacAwakeWhileRunning(): Promise<void> {
  return new Promise((resolve, reject) => {
    spawn("caffeinate", ["-ims", "-w", String(process.pid)], {
      stdio: "ignore",
    })
      .once("spawn", resolve)
      .once("error", reject);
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

function printTargetSummary(state: RunState, issue: number): void {
  console.log(`\n#${issue} ${state}`);
  if (existsSync(summaryPath(issue))) {
    console.log(readFileSync(summaryPath(issue), "utf-8").trim());
  }
}

async function run(parent: number, serialChains: number[][]): Promise<boolean> {
  const issues = resolveTargets(parent, serialChains);
  assertNoCircularDependencies(issues);
  await keepMacAwakeWhileRunning();
  printWalkAwayBanner();
  const states = await runGraph(issues);
  console.log("--- summary");
  states.forEach(printTargetSummary);
  return [...states.values()].every((state) => state === "done");
}

function parseSerialChains(options: string[]): number[][] {
  if (options.length % 2 !== 0) throw new Error(usage);
  return Array.from({ length: options.length / 2 }, (_, index) => {
    const [flag, chain] = options.slice(index * 2, index * 2 + 2);
    if (flag !== "--serial" || !/^\d+(,\d+)+$/.test(chain)) {
      throw new Error(usage);
    }
    return chain.split(",").map(Number);
  });
}

async function main(): Promise<void> {
  const [command, issueArg, ...options] = process.argv.slice(2);
  if (!/^\d+$/.test(issueArg ?? "")) throw new Error(usage);
  const parent = Number(issueArg);
  const serialChains = parseSerialChains(options);
  mkdirSync(plansDir, { recursive: true });

  if (command === "preflight")
    process.exitCode = preflight(parent, serialChains) ? 0 : 1;
  else if (command === "run")
    process.exitCode = (await run(parent, serialChains)) ? 0 : 1;
  else throw new Error(usage);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
