import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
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

interface SessionSpec {
  target: Issue;
  promptPath: string;
  model: string;
  nameSuffix: string;
  sharePath: string;
}

interface TreeSnapshot {
  head: string;
  status: string;
  trackedDiffHash: string;
  untrackedHash: string;
}

const sessionPromptPath =
  ".agents/skills/yaawn-implement-plan/assets/session-prompt.md";
const reviewPromptPath =
  ".agents/skills/yaawn-implement-plan/assets/review-prompt.md";
const fixPromptPath = ".agents/skills/yaawn-implement-plan/assets/fix-prompt.md";
const implementationPlanHeading = "## Implementation Plan";
const model = "claude-opus-5.5";
const reviewModel = "gpt-5.5";
const effort = "medium";
const maxSessionTitleLength = 50;
const exitCodeTerminated = 143;
const failureTailLines = 20;
const outputDrainTimeoutMs = 5000;
const maxReviewReportBytes = 256 * 1024;
const gitOutputMaxBuffer = 512 * 1024 * 1024;
const outsidePlansDir = ["--", ".", `:!${plansDir}`];
const usage =
  "Usage: npx tsx .agents/skills/yaawn-implement-plan/scripts/overnight.ts <preflight|run> <issue>";

const summaryPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-summary.md`;

const llmPlanPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-llm-plan.md`;

const resultPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-overnight-result.md`;

const implementTranscriptPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-overnight-session.md`;

const reviewReportPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-review.md`;

const reviewTranscriptPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-review-session.md`;

const fixTranscriptPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-fix-session.md`;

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

function buildPrompt(promptPath: string, issue: number): string {
  return readFileSync(promptPath, "utf-8").replaceAll(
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

function implementSession(target: Issue): SessionSpec {
  return {
    target,
    promptPath: sessionPromptPath,
    model,
    nameSuffix: "",
    sharePath: implementTranscriptPath(target.number),
  };
}

// Arguments are passed as an array (no shell), so prompt text and issue
// titles can never be interpreted as shell syntax.
function reviewSession(target: Issue): SessionSpec {
  return {
    target,
    promptPath: reviewPromptPath,
    model: reviewModel,
    nameSuffix: "-review",
    sharePath: reviewTranscriptPath(target.number),
  };
}

function fixSession(target: Issue): SessionSpec {
  return {
    target,
    promptPath: fixPromptPath,
    model,
    nameSuffix: "-fix",
    sharePath: fixTranscriptPath(target.number),
  };
}

function startSession(spec: SessionSpec, tail: string[]): ChildProcess {
  const session = spawn(
    "copilot",
    [
      "-p",
      buildPrompt(spec.promptPath, spec.target.number),
      "--model",
      spec.model,
      "--effort",
      effort,
      "--yolo",
      "--no-ask-user",
      "--experimental",
      "--name",
      `${sessionName(spec.target)}${spec.nameSuffix}`,
      "--share",
      spec.sharePath,
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  keepTail(session.stdout, tail);
  keepTail(session.stderr, tail);
  return session;
}

function runSession(
  spec: SessionSpec,
  tail: string[],
  handle: SessionHandle,
): Promise<number | null> {
  return new Promise((resolve) => {
    const session = startSession(spec, tail);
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

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function recordExitCode(code: number | null, label: string, tail: string[]): void {
  if (code === 0) return;
  tail.push(
    code === null
      ? `${label} was killed by a signal`
      : `${label} exited with code ${code}`,
  );
}

function git(args: string[]): string {
  return execFileSync("git", args, {
    encoding: "utf-8",
    maxBuffer: gitOutputMaxBuffer,
  });
}

function sha256(content: string | Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

// Symlinks are hashed by target path, never followed (e.g. to /dev/zero).
function untrackedFileContent(file: string): string | Buffer {
  return lstatSync(file).isSymbolicLink() ? readlinkSync(file) : readFileSync(file);
}

function untrackedFilesHash(): string {
  const hash = createHash("sha256");
  git(["ls-files", "--others", "--exclude-standard", "-z", ...outsidePlansDir])
    .split("\0")
    .filter(Boolean)
    .forEach((file) =>
      hash.update(file).update("\0").update(untrackedFileContent(file)),
    );
  return hash.digest("hex");
}

// Status alone misses further edits to an already-modified file, so the
// tracked diff and the untracked files' contents are hashed as well.
function treeSnapshot(): TreeSnapshot {
  return {
    head: git(["rev-parse", "HEAD"]).trim(),
    status: git(["status", "--porcelain", "--untracked-files=all", ...outsidePlansDir]),
    trackedDiffHash: sha256(git(["diff", "HEAD", "--binary", ...outsidePlansDir])),
    untrackedHash: untrackedFilesHash(),
  };
}

function snapshotsMatch(before: TreeSnapshot, after: TreeSnapshot): boolean {
  return (
    before.head === after.head &&
    before.status === after.status &&
    before.trackedDiffHash === after.trackedDiffHash &&
    before.untrackedHash === after.untrackedHash
  );
}

function removeStaleReviewReport(issue: number): void {
  try {
    rmSync(reviewReportPath(issue));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

function readReviewReport(issue: number): string {
  const path = reviewReportPath(issue);
  const { size } = statSync(path);
  if (size > maxReviewReportBytes) {
    throw new Error(`${path} is ${size} bytes (limit ${maxReviewReportBytes})`);
  }
  return readFileSync(path, "utf-8");
}

function verdictSection(report: string): string {
  const lines = report.replace(/\r\n/g, "\n").split("\n");
  const start = lines.findIndex((line) => line.trim() === "## Verdict");
  if (start === -1) throw new Error("review report has no ## Verdict section");
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^#{1,2} /.test(line));
  return (end === -1 ? rest : rest.slice(0, end)).join("\n");
}

function blockingCount(report: string): number {
  const matches = [...verdictSection(report).matchAll(/^blocking:[ \t]*(\d+)[ \t]*$/gm)];
  if (matches.length !== 1) {
    throw new Error(
      `review verdict needs exactly one "blocking: N" line, found ${matches.length}`,
    );
  }
  const count = Number(matches[0][1]);
  if (!Number.isSafeInteger(count)) throw new Error("review blocking count is not an integer");
  return count;
}

// The review runs --yolo over untrusted code, so the orchestrator — not the
// prompt — enforces that it leaves HEAD and the working tree untouched.
// Every error path fails the target (returns null). As with the implement
// session, a non-zero exit alone is not a failure: the report decides.
async function reviewTarget(
  target: Issue,
  tail: string[],
  handle: SessionHandle,
): Promise<number | null> {
  try {
    removeStaleReviewReport(target.number);
    const before = treeSnapshot();
    const code = await runSession(reviewSession(target), tail, handle);
    recordExitCode(code, "review session", tail);
    if (!snapshotsMatch(before, treeSnapshot())) {
      tail.push(
        "review failed: the review session changed HEAD or the working tree (it must be read-only)",
      );
      return null;
    }
    if (code === null) {
      tail.push("review failed: the review session did not run to completion");
      return null;
    }
    const blocking = blockingCount(readReviewReport(target.number));
    tail.push(`review: ${blocking} blocking finding(s)`);
    return blocking;
  } catch (error) {
    tail.push(`review failed: ${errorMessage(error)}`);
    return null;
  }
}

async function fixTarget(
  target: Issue,
  tail: string[],
  handle: SessionHandle,
): Promise<void> {
  const code = await runSession(fixSession(target), tail, handle);
  recordExitCode(code, "fix session", tail);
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
  const code = await runSession(implementSession(target), tail, handle);
  // The copilot CLI can exit non-zero after a session that finished normally
  // (a shutdown race: ~/.copilot/logs shows "Cannot invoke native session
  // after disposal has started" after a graceful shutdown). The progress log,
  // not the exit code, decides whether the target is done — a session that
  // really stopped early leaves unchecked steps. Keep the exit code in the
  // failure output for diagnosis.
  recordExitCode(code, "copilot", tail);
  if (!isDone(target.number)) return false;
  const blocking = await reviewTarget(target, tail, handle);
  if (blocking === null) return false;
  if (blocking > 0) await fixTarget(target, tail, handle);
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

function reviewResult(issue: number): string {
  try {
    return `### Review\n\n${readReviewReport(issue).trim()}`;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
    return `### Review\n\ncould not read ${reviewReportPath(issue)}: ${errorMessage(error)}`;
  }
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
  const review = reviewResult(issue);
  if (review) parts.push(review);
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
