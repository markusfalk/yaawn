import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";
import { finished } from "node:stream/promises";
import { setTimeout as delay } from "node:timers/promises";
import {
  keepMacAwakeWhileRunning,
  printWalkAwayBanner,
} from "./caffeinate.js";
import {
  type Issue,
  executionOrder,
  fetchIssue,
  isDone,
  isOpen,
  isSingleIssue,
  issueRefs,
  plansDir,
  resolveTargets,
  succeeds,
  uncommittedChanges,
} from "./targets.js";

type RunState = "pending" | "running" | "done" | "failed" | "skipped";

interface RunOutcome {
  states: Map<number, RunState>;
  tails: Map<number, string[]>;
}

interface SessionHandle {
  current: ChildProcess | null;
}

const sessionPromptPath =
  ".agents/skills/yaawn-implement-plan/assets/session-prompt.md";
const implementationPlanHeading = "## Implementation Plan";
const model = "claude-opus-5.5";
const effort = "medium";
const maxSessionTitleLength = 50;
const exitCodeTerminated = 143;
const failureTailLines = 20;
const outputDrainTimeoutMs = 5000;
const usage =
  "Usage: npx tsx .agents/skills/yaawn-implement-plan/scripts/overnight.ts <preflight|run> <issue>";

const summaryPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-summary.md`;

const llmPlanPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-llm-plan.md`;

const resultPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-overnight-result.md`;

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

// Cells may contain escaped pipes ("\|"); only unescaped pipes separate cells.
function tableBodyRows(markdown: string): string[][] {
  const headerAndSeparator = 2;
  return markdown
    .split("\n")
    .filter((line) => line.trim().startsWith("|"))
    .slice(headerAndSeparator)
    .map((line) =>
      line
        .split(/(?<!\\)\|/)
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );
}

function unansweredQuestions(body: string): string[] {
  return tableBodyRows(sectionContent(body, "Open Questions"))
    .filter(([, question, , answer]) => Boolean(question) && !answer)
    .map(([id, question]) => id || question);
}

function implementationPlanSection(body: string): string {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const start = lines.findIndex(
    (line) => line.trim() === implementationPlanHeading,
  );
  if (start === -1) return "";
  let inFence = false;
  const end = lines.findIndex((line, index) => {
    if (/^ {0,3}(```|~~~)/.test(line)) inFence = !inFence;
    return index > start && !inFence && /^## /.test(line);
  });
  return lines
    .slice(start, end === -1 ? lines.length : end)
    .join("\n")
    .trim();
}

// Fetched fresh right before the session starts, so answers written after
// the pre-flight are included.
function writeLlmPlan(issue: number): void {
  const { title, body } = fetchIssue(issue);
  writeFileSync(
    llmPlanPath(issue),
    `# #${issue} — ${title}\n\n${implementationPlanSection(body)}\n`,
  );
}

function isRunActive(parent: number): boolean {
  return succeeds("pgrep", [
    "-f",
    `yaawn-implement-plan/scripts/overnight.ts run ${parent}( |$)`,
  ]);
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

function describeTarget(issue: Issue, position: number): string {
  const doneMarker = isDone(issue.number) ? " (done)" : "";
  const after =
    issue.dependsOn.length > 0 ? ` — after ${issueRefs(issue.dependsOn)}` : "";
  return `  ${position}. #${issue.number}${doneMarker} ${issue.title}${after}`;
}

function printOrder(targets: Issue[], parent: number): void {
  console.log(`mode: ${isSingleIssue(targets, parent) ? "single issue" : "sub-issues"}`);
  console.log("order (one session at a time):");
  executionOrder(targets).forEach((issue, index) =>
    console.log(describeTarget(issue, index + 1)),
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
  const failures = targets.flatMap(issueFailures);
  printOrder(targets, parent);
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

function runSession(
  target: Issue,
  tail: string[],
  handle: SessionHandle,
): Promise<number | null> {
  return new Promise((resolve) => {
    const session = startSession(target, tail);
    handle.current = session;
    let settled = false;
    const settle = (code: number | null): void => {
      if (settled) return;
      settled = true;
      handle.current = null;
      resolve(code);
    };
    session.on("error", (error) => {
      tail.push(`failed to start: ${error.message}`);
      settle(null);
    });
    session.on("exit", (code) => {
      void drainOutput(session).then(() => settle(code));
    });
  });
}

function stopSessionOnSignal(handle: SessionHandle): void {
  const stop = (): void => {
    handle.current?.kill("SIGTERM");
    process.exit(exitCodeTerminated);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

async function runTarget(
  target: Issue,
  tail: string[],
  handle: SessionHandle,
): Promise<boolean> {
  try {
    writeLlmPlan(target.number);
  } catch (error) {
    tail.push(
      `could not write ${llmPlanPath(target.number)}: ${error instanceof Error ? error.message : String(error)}`,
    );
    return false;
  }
  const code = await runSession(target, tail, handle);
  // The copilot CLI can exit non-zero after a session that finished normally
  // (a shutdown race: ~/.copilot/logs shows "Cannot invoke native session
  // after disposal has started" after a graceful shutdown). The progress log,
  // not the exit code, decides whether the target is done — a session that
  // really stopped early leaves unchecked steps. Keep the exit code in the
  // failure output for diagnosis.
  if (code !== 0) {
    tail.push(
      code === null
        ? "copilot was killed by a signal"
        : `copilot exited with code ${code}`,
    );
  }
  return isDone(target.number);
}

// One session at a time, in dependency order. A failed target skips its
// dependents; independent targets still run.
async function runInOrder(ordered: Issue[]): Promise<RunOutcome> {
  const states = new Map<number, RunState>(
    ordered.map((issue) => [
      issue.number,
      isDone(issue.number) ? "done" : "pending",
    ]),
  );
  const tails = new Map<number, string[]>();
  const handle: SessionHandle = { current: null };
  stopSessionOnSignal(handle);

  const setState = (issue: number, state: RunState): void => {
    states.set(issue, state);
    console.log(`${new Date().toISOString()} #${issue} ${state}`);
  };

  for (const target of ordered) {
    if (states.get(target.number) === "done") continue;
    if (target.dependsOn.some((dep) => states.get(dep) !== "done")) {
      setState(target.number, "skipped");
      continue;
    }
    setState(target.number, "running");
    const tail: string[] = [];
    tails.set(target.number, tail);
    const succeeded = await runTarget(target, tail, handle);
    setState(target.number, succeeded ? "done" : "failed");
  }
  return { states, tails };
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

async function run(parent: number): Promise<boolean> {
  rmSync(resultPath(parent), { force: true });
  const ordered = executionOrder(resolveTargets(parent));
  await keepMacAwakeWhileRunning();
  printWalkAwayBanner();
  const outcome = await runInOrder(ordered);
  reportFinalResult(parent, outcome);
  return [...outcome.states.values()].every((state) => state === "done");
}

async function main(): Promise<void> {
  const [command, issueArg, ...extra] = process.argv.slice(2);
  if (!/^\d+$/.test(issueArg ?? "") || extra.length > 0) throw new Error(usage);
  const parent = Number(issueArg);
  mkdirSync(plansDir, { recursive: true });

  if (command === "preflight") process.exitCode = preflight(parent) ? 0 : 1;
  else if (command === "run") process.exitCode = (await run(parent)) ? 0 : 1;
  else throw new Error(usage);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
