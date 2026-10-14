/* eslint-disable no-console */
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";
import { finished } from "node:stream/promises";
import { setTimeout as delay } from "node:timers/promises";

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

interface RunOutcome {
  states: Map<number, RunState>;
  tails: Map<number, string[]>;
}

const plansDir = ".yaawn/plans";
const sessionPromptPath =
  ".agents/skills/yaawn-implement-plan/assets/session-prompt.md";
const parallelLabel = "parallel";
const model = "claude-opus-5.5";
const effort = "medium";
const maxParallelSessions = 10;
const maxSessionTitleLength = 50;
const exitCodeTerminated = 143;
const failureTailLines = 20;
const outputDrainTimeoutMs = 5000;
const unreachableStates: RunState[] = ["failed", "skipped"];
const usage =
  "Usage: npx tsx .agents/skills/yaawn-implement-plan/scripts/overnight.ts <preflight|run> <issue> [--serial <earlier>,<later>[,...]]...";

const progressPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-progress.md`;

const summaryPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-summary.md`;

const resultPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-overnight-result.md`;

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

function keepTail(stream: Readable | null, tail: string[]): void {
  if (!stream) return;
  createInterface({ input: stream }).on("line", (line) => {
    tail.push(line);
    if (tail.length > failureTailLines) tail.shift();
  });
}

function sessionStreams(session: ChildProcess): Readable[] {
  return [session.stdout, session.stderr].filter(
    (stream): stream is Readable => stream !== null,
  );
}

// 'exit' can fire before the last output lines are read. Wait for the pipes
// to close, but not forever: a background process the session left running
// may hold them open, which would also keep this orchestrator from exiting.
async function drainOutput(session: ChildProcess): Promise<void> {
  const streams = sessionStreams(session);
  const allClosed = Promise.all(
    streams.map((stream) => finished(stream).catch(() => undefined)),
  );
  await Promise.race([allClosed, delay(outputDrainTimeoutMs)]);
  streams.forEach((stream) => stream.destroy());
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

function startSession(target: Issue, tail: string[]): ChildProcess {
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
  keepTail(session.stdout, tail);
  keepTail(session.stderr, tail);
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

function runGraph(issues: Issue[]): Promise<RunOutcome> {
  const states = initialStates(issues);
  const tails = new Map<number, string[]>();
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
      const tail: string[] = [];
      tails.set(issue.number, tail);
      const session = startSession(issue, tail);
      sessions.add(session);
      session.on("exit", (code) => {
        void drainOutput(session).then(() => {
          sessions.delete(session);
          const succeeded = code === 0 && isDone(issue.number);
          setState(issue.number, succeeded ? "done" : "failed");
          schedule();
        });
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

      if (!hasOpenWork()) resolve({ states, tails });
    };

    schedule();
  });
}

function assertNoCircularDependencies(issues: Issue[]): void {
  toLayers(issues);
}

function keepMacAwakeWhileRunning(): Promise<void> {
  return new Promise((resolve, reject) => {
    const caffeinate = spawn(
      "caffeinate",
      ["-ims", "-w", String(process.pid)],
      { stdio: "ignore" },
    );
    // caffeinate -w waits for this process to exit; a ref'd handle would make
    // this process wait for caffeinate in turn, so the run would never exit.
    caffeinate.unref();
    caffeinate.once("spawn", resolve).once("error", reject);
  });
}

function shouldUseColor(): boolean {
  const { NO_COLOR, FORCE_COLOR, TERM } = process.env;
  if (NO_COLOR) return false;
  if (FORCE_COLOR && FORCE_COLOR !== "0") return true;
  return Boolean(process.stdout.isTTY) && TERM !== "dumb";
}

function printWalkAwayBanner(): void {
  const useColor = shouldUseColor();
  const ansi = (code: string): string => (useColor ? `\x1b[${code}m` : "");
  const skyBlue = ansi("38;5;117");
  const red = ansi("31");
  const yellow = ansi("33");
  const green = ansi("32");
  const dim = ansi("2");
  const reset = ansi("0");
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

function codeBlock(lines: string[]): string {
  const longestBacktickRun = Math.max(
    0,
    ...lines
      .flatMap((line) => line.match(/`+/g) ?? [])
      .map((run) => run.length),
  );
  const fence = "`".repeat(Math.max(3, longestBacktickRun + 1));
  return [fence, ...lines, fence].join("\n");
}

function failureLines(tail: string[]): string {
  return tail.length === 0
    ? "no output captured"
    : `last ${tail.length} output lines:\n${codeBlock(tail)}`;
}

function targetResult(
  issue: number,
  state: RunState,
  tail: string[] = [],
): string {
  const parts = [`#${issue} ${state}`];
  if (existsSync(summaryPath(issue))) {
    parts.push(readFileSync(summaryPath(issue), "utf-8").trim());
  }
  if (state === "failed") parts.push(failureLines(tail));
  return parts.join("\n");
}

function targetsIn(states: Map<number, RunState>, state: RunState): number[] {
  return [...states]
    .filter(([, targetState]) => targetState === state)
    .map(([issue]) => issue);
}

function countWithRefs(issues: number[], label: string): string {
  const refs = issues.length > 0 ? ` (${issueRefs(issues)})` : "";
  return `${issues.length} ${label}${refs}`;
}

function runResultLine(states: Map<number, RunState>): string {
  const done = targetsIn(states, "done");
  if (done.length === states.size) {
    return `run result: all ${states.size} targets done`;
  }
  const failed = countWithRefs(targetsIn(states, "failed"), "failed");
  const skipped = countWithRefs(targetsIn(states, "skipped"), "skipped");
  return `run result: ${done.length} done, ${failed}, ${skipped}`;
}

function finalResult({ states, tails }: RunOutcome): string {
  const targets = [...states].map(([issue, state]) =>
    targetResult(issue, state, tails.get(issue)),
  );
  return ["--- summary", ...targets, runResultLine(states)].join("\n\n");
}

function reportFinalResult(parent: number, outcome: RunOutcome): void {
  const result = finalResult(outcome);
  console.log(`\n${result}`);
  writeFileSync(resultPath(parent), `${result}\n`);
}

async function run(parent: number, serialChains: number[][]): Promise<boolean> {
  rmSync(resultPath(parent), { force: true });
  const issues = resolveTargets(parent, serialChains);
  assertNoCircularDependencies(issues);
  await keepMacAwakeWhileRunning();
  printWalkAwayBanner();
  const outcome = await runGraph(issues);
  reportFinalResult(parent, outcome);
  return [...outcome.states.values()].every((state) => state === "done");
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
