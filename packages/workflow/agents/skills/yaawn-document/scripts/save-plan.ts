import { execFileSync } from "node:child_process";
import {
  existsSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { errorMessage, firstLine } from "../../../lib/yaawn-errors.js";
import { gh } from "../../../lib/yaawn-gh.js";
import { fetchBlockedBy } from "../../../lib/yaawn-issues.js";
import {
  addLabel,
  applyValueLabel,
  ensureLabel,
  issueLabels,
  readyLabel,
  removeGroupLabels,
  removeLabel,
  valueLabel,
  valueTypes,
} from "../../../lib/yaawn-labels.js";
import {
  type Section,
  findSection,
  openQuestions,
  toLines,
} from "../../../lib/yaawn-markdown.js";
import { plansDir } from "../../../lib/yaawn-paths.js";
import {
  anyIssueWorktreeFromPorcelain,
  entriesFromPorcelain,
  mainCopyFromPorcelain,
} from "../../../lib/yaawn-porcelain.js";
import {
  currentToplevel,
  defaultBranches,
  listPorcelain,
} from "../../../lib/yaawn-worktrees.js";
import {
  type RecordedOutcome,
  recordIssueOutcome,
} from "../../yaawn-implement/scripts/metrics-commit.js";
import {
  answerOpenQuestions,
  buildBody,
  filesToChangeContent,
  headingList,
  humanReadableTitle,
  openQuestionsTitle,
  ownLlmPlanContent,
  planSubsections,
  readyBlocker,
  savedValueType,
} from "./plan-body.js";

const refinementLabel = "Yaawn: To Be Refined";
const readyLabelColor = "0E8A16";
const readyLabelDescription =
  "Plan saved, no open questions — ready for /yaawn-implement";
const usage =
  "Usage: npx tsx .yaawn/skills/yaawn-document/scripts/save-plan.ts <find [issue]|open-questions <issue>|answer <issue>|preview <issue>|save <issue>>";

const issuePattern = /^[1-9]\d*$/;
const planFilePattern = /^yaawn-([1-9]\d*)-plan\.md$/;
const issueBranchPattern = /^(yaawn\/[1-9]\d*(?:-.+)?|prototype\/yaawn-[1-9]\d*-.+)$/;

export type Resolution<T> =
  { ok: true; value: T } | { ok: false; reason: string };

export interface WorktreeSearch {
  porcelain: string;
  currentToplevel: string;
  defaultBranches: string[];
}

export interface PlanFiles {
  // The worktree holding the plan; every file this script writes goes there.
  worktree: string;
  plan: string;
  humanReadable: string;
}

export interface PlanCandidate {
  issue: number;
  worktree: string;
}

export const planPath = (worktree: string, issue: number): string =>
  path.join(worktree, plansDir, `yaawn-${issue}-plan.md`);

const humanReadablePath = (worktree: string, issue: number): string =>
  path.join(worktree, plansDir, `yaawn-${issue}-human-readable.md`);

// The issue body snapshots stay next to the plan, in the plan's worktree —
// never in the main copy unless the plan itself lives there.
const currentBodyPath = (files: PlanFiles, issue: number): string =>
  path.join(files.worktree, plansDir, `yaawn-${issue}-body-current.md`);

const newBodyPath = (files: PlanFiles, issue: number): string =>
  path.join(files.worktree, plansDir, `yaawn-${issue}-body.md`);

// The issue's native blockedBy set as preview saw it, compared on save.
const currentBlockedByPath = (files: PlanFiles, issue: number): string =>
  path.join(files.worktree, plansDir, `yaawn-${issue}-blocked-by-current.json`);

// The user's answers to the plan's open questions — written by the agent,
// consumed and deleted by the answer command. Like the body snapshots, it
// lives next to the plan.
const answersPath = (files: PlanFiles, issue: number): string =>
  path.join(files.worktree, plansDir, `yaawn-${issue}-answers.json`);

// The issue number ends up in file paths and branch names, so only a
// positive integer is accepted.
export function parseIssue(argument: string | undefined): number | null {
  if (!issuePattern.test(argument ?? "")) return null;
  const issue = Number(argument);
  return Number.isSafeInteger(issue) ? issue : null;
}

const uniquePaths = (worktrees: (string | null)[]): string[] => [
  ...new Set(
    worktrees
      .filter((worktree): worktree is string => worktree !== null)
      .map((worktree) => path.resolve(worktree)),
  ),
];

// --- plan file resolution

// Order matters: the issue's own worktree first — where /yaawn-design
// writes the plan — then the current worktree, then the main copy.
export function planCandidates(
  issue: number,
  search: WorktreeSearch,
): string[] {
  return uniquePaths([
    anyIssueWorktreeFromPorcelain(search.porcelain, issue),
    search.currentToplevel,
    mainCopyFromPorcelain(search.porcelain, search.defaultBranches),
  ]);
}

const listedWorktrees = (worktrees: string[]): string =>
  worktrees.map((worktree) => `  - ${worktree}`).join("\n");

// The first candidate wins; elsewhere exactly one holder is required — a
// guess between several could save the wrong plan.
export function resolvePlanDir(
  issue: number,
  candidates: string[],
  hasFile: (file: string) => boolean,
): Resolution<string> {
  const [current, ...others] = candidates;
  if (current !== undefined && hasFile(planPath(current, issue))) {
    return { ok: true, value: current };
  }
  const holders = others.filter((worktree) =>
    hasFile(planPath(worktree, issue)),
  );
  if (holders.length === 1) return { ok: true, value: holders[0] as string };
  if (holders.length > 1) {
    return {
      ok: false,
      reason: `several worktrees hold yaawn-${issue}-plan.md — run this skill in the one whose plan you want to save:\n${listedWorktrees(holders)}`,
    };
  }
  return {
    ok: false,
    reason: `no worktree holds yaawn-${issue}-plan.md — start a new session and run /yaawn-design ${issue} first; searched:\n${listedWorktrees(candidates)}`,
  };
}

// --- issue inference

export function inferenceCandidates(search: WorktreeSearch): string[] {
  const issueWorktrees = entriesFromPorcelain(search.porcelain)
    .filter(
      (entry) => !entry.bare && issueBranchPattern.test(entry.branch ?? ""),
    )
    .map((entry) => entry.path);
  return uniquePaths([
    search.currentToplevel,
    ...issueWorktrees,
    mainCopyFromPorcelain(search.porcelain, search.defaultBranches),
  ]);
}

const plansIn = (
  worktree: string,
  planFiles: (worktree: string) => string[],
): PlanCandidate[] =>
  planFiles(worktree)
    .map((file) => planFilePattern.exec(file)?.[1])
    .filter((issue): issue is string => issue !== undefined)
    .map((issue) => ({ issue: Number(issue), worktree }));

const listedPlans = (plans: PlanCandidate[]): string =>
  plans.map(({ issue, worktree }) => `  - #${issue} in ${worktree}`).join("\n");

export function inferIssue(
  candidates: string[],
  planFiles: (worktree: string) => string[],
): Resolution<number> {
  const plans = candidates.flatMap((worktree) => plansIn(worktree, planFiles));
  const issues = new Set(plans.map(({ issue }) => issue));
  if (issues.size === 1) return { ok: true, value: [...issues][0] as number };
  if (issues.size > 1) {
    return {
      ok: false,
      reason: `several plan files found — which issue should be saved?\n${listedPlans(plans)}`,
    };
  }
  return {
    ok: false,
    reason: "no plan file found — which issue number should be saved?",
  };
}

// --- git and file system

// Without git worktrees (no git, no repository) only the current directory
// is searched — the behavior before worktree support.
function worktreeSearch(): WorktreeSearch | null {
  try {
    return {
      porcelain: listPorcelain(),
      currentToplevel: currentToplevel(),
      defaultBranches: defaultBranches(),
    };
  } catch {
    return null;
  }
}

function planFilesOf(worktree: string): string[] {
  try {
    return readdirSync(path.join(worktree, plansDir));
  } catch {
    return [];
  }
}

const unwrap = <T>(resolution: Resolution<T>): T => {
  if (!resolution.ok) throw new Error(resolution.reason);
  return resolution.value;
};

function findPlanFiles(
  issue: number,
  search: WorktreeSearch | null,
): PlanFiles {
  const candidates = search ? planCandidates(issue, search) : [process.cwd()];
  const worktree = unwrap(resolvePlanDir(issue, candidates, existsSync));
  return {
    worktree,
    plan: planPath(worktree, issue),
    humanReadable: humanReadablePath(worktree, issue),
  };
}

function findIssue(search: WorktreeSearch | null): number {
  const candidates = search ? inferenceCandidates(search) : [process.cwd()];
  return unwrap(inferIssue(candidates, planFilesOf));
}

function readRequiredFile(file: string, hint: string): string {
  if (!existsSync(file)) throw new Error(`${file} not found — ${hint}`);
  const content = readFileSync(file, "utf-8").trim();
  if (!content) throw new Error(`${file} is empty — ${hint}`);
  return content;
}

function readAnswers(file: string): Map<string, string> {
  if (!existsSync(file)) {
    throw new Error(`${file} not found — write the user's answers there first`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf-8"));
  } catch (error) {
    throw new Error(`${file} is not valid JSON — ${errorMessage(error)}`);
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(
      `${file} must hold a JSON object mapping question numbers to answers`,
    );
  }
  const answers = new Map<string, string>();
  Object.entries(parsed).forEach(([number, answer]) => {
    if (typeof answer !== "string" || answer.trim() === "") {
      throw new Error(
        `${file}: the answer for #${number} must be a non-empty string`,
      );
    }
    answers.set(number, answer);
  });
  if (answers.size === 0) throw new Error(`${file} holds no answers`);
  return answers;
}

function readPlanSubsections(planFile: string): Map<string, string> {
  const lines = toLines(
    readRequiredFile(planFile, "run /yaawn-design first"),
  );
  const sections = planSubsections.map((title) => ({
    title,
    section: findSection(lines, 3, title),
  }));
  const missing = sections.filter(({ section }) => section === null);
  if (missing.length > 0) {
    throw new Error(
      `${planFile} lacks: ${headingList(missing.map(({ title }) => title))}`,
    );
  }
  return new Map(
    sections.map(({ title, section }) => [
      title,
      lines
        .slice(
          (section as Section).contentStart,
          (section as Section).contentEnd,
        )
        .join("\n")
        .trim(),
    ]),
  );
}

function readNewContent(files: PlanFiles): Map<string, string> {
  const content = readPlanSubsections(files.plan);
  content.set(
    humanReadableTitle,
    readRequiredFile(
      files.humanReadable,
      "write the Human Readable summary first",
    ),
  );
  return content;
}

async function fetchBody(issue: number): Promise<string> {
  return (await gh(["issue", "view", String(issue), "--json", "body", "--jq", ".body"]))
    .replace(/\r\n/g, "\n")
    .trimEnd();
}

// diff exits 1 when the files differ; its output is the result, not an error.
function diffOf(currentPath: string, newPath: string): string {
  try {
    execFileSync("diff", ["-u", currentPath, newPath], { encoding: "utf-8" });
    return "no changes";
  } catch (error) {
    const { stdout } = error as { stdout?: string };
    if (stdout) return stdout;
    throw error;
  }
}

async function preview(issue: number, files: PlanFiles): Promise<void> {
  const content = readNewContent(files);
  const body = await fetchBody(issue);
  writeFileSync(currentBodyPath(files, issue), `${body}\n`);
  writeFileSync(newBodyPath(files, issue), buildBody(body, content));
  const blockedBy = await readBlockedBy(issue);
  if (blockedBy === null) rmSync(currentBlockedByPath(files, issue), { force: true });
  else writeFileSync(currentBlockedByPath(files, issue), `${JSON.stringify(blockedBy)}\n`);
  console.log(`existing plan: ${ownLlmPlanContent(body) ? "yes" : "no"}`);
  console.log("--- diff of the issue body");
  console.log(diffOf(currentBodyPath(files, issue), newBodyPath(files, issue)));
}

async function removeRefinementLabel(issue: number): Promise<void> {
  if (!(await issueLabels(issue)).includes(refinementLabel)) {
    console.log(`label "${refinementLabel}" not present`);
    return;
  }
  await removeLabel(issue, refinementLabel);
  console.log(`removed label "${refinementLabel}"`);
}

// Runs after the body is saved: a label failure must not fail the save.
async function markReady(issue: number, content: Map<string, string>): Promise<void> {
  const blocker = readyBlocker(content);
  if (blocker) {
    console.log(`not marked ready: ${blocker}`);
    return;
  }
  try {
    await ensureLabel(readyLabel, readyLabelColor, readyLabelDescription);
    await addLabel(issue, readyLabel);
    console.log(`added label "${readyLabel}"`);
  } catch (error) {
    console.warn(
      `warning: could not add label "${readyLabel}" — add it manually: ${errorMessage(error).trim()}`,
    );
  }
}

export interface GroupingInputs {
  body: string;
  blockedBy: number[] | null;
}

const sameBlockers = (before: number[], after: number[]): boolean =>
  new Set(before).size === new Set(after).size && before.every((issue) => after.includes(issue));

// The Files to Change and the native blockedBy set feed the implementation
// grouping, so a change to either invalidates the issue's group labels. An
// unreadable blockedBy set counts as changed: a needless reset only regroups.
export function groupingInputsChanged(before: GroupingInputs, after: GroupingInputs): boolean {
  if (filesToChangeContent(before.body) !== filesToChangeContent(after.body)) return true;
  if (before.blockedBy === null || after.blockedBy === null) return true;
  return !sameBlockers(before.blockedBy, after.blockedBy);
}

async function readBlockedBy(issue: number): Promise<number[] | null> {
  try {
    return await fetchBlockedBy(issue);
  } catch (error) {
    console.log(`WARN cannot read the blocking links of #${issue}: ${firstLine(errorMessage(error))}`);
    return null;
  }
}

const isIssueNumber = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) > 0;

function recordedBlockedBy(file: string): number[] | null {
  if (!existsSync(file)) return null;
  try {
    const recorded = JSON.parse(readFileSync(file, "utf-8")) as unknown;
    return Array.isArray(recorded) && recorded.every(isIssueNumber) ? recorded : null;
  } catch {
    return null;
  }
}

// One line per recording: a failed commit or push is the one warning and
// names its redacted reason; the main copy is skipped quietly.
function valueClassCommitLine({ logPath, pushed, failure }: RecordedOutcome): string {
  if (pushed) return `value class recorded, committed and pushed: ${logPath}`;
  if (failure === null) return `value class recorded, not committed and pushed: ${logPath}`;
  return `WARN value class recorded, not committed and pushed: ${logPath} — ${failure}`;
}

// Runs after the body is saved: labels the issue with the value type its
// plan decided — carried forward from the body before the save when the new
// plan has no "Value type" row — and appends a value-class line to the
// issue's log in the plan's worktree, then commits and pushes it. Neither
// failure fails the save, and one never skips the other. The label comes from the fixed list of value types,
// never from the body's text.
export async function recordValueClass(
  issue: number,
  bodies: { before: string; after: string },
  worktree: string,
  now: Date = new Date(),
): Promise<void> {
  const type = savedValueType(bodies.before, bodies.after);
  if (type === null) {
    console.log(
      `no value class: ### Design Decisions has no "Value type" row naming exactly one of ${valueTypes.join(", ")}`,
    );
    return;
  }
  const label = valueLabel(type);
  try {
    for (const change of await applyValueLabel(issue, type)) {
      console.log(`${change.kind === "add" ? "added" : "removed"} label "${change.label}"`);
    }
  } catch (error) {
    console.warn(`warning: could not add label "${label}" — add it manually: ${firstLine(errorMessage(error))}`);
  }
  try {
    const recorded = recordIssueOutcome(worktree, issue, {
      type: "outcome",
      timestamp: now.toISOString(),
      issue,
      kind: "value-class",
      label,
    });
    console.log(valueClassCommitLine(recorded));
  } catch (error) {
    console.log(`WARN could not record the value class of #${issue}: ${firstLine(errorMessage(error))}`);
  }
}

async function save(issue: number, files: PlanFiles): Promise<void> {
  const content = readNewContent(files);
  const oldBody = await fetchBody(issue);
  const newBody = buildBody(oldBody, content);
  writeFileSync(newBodyPath(files, issue), newBody);
  await gh(["issue", "edit", String(issue), "--body-file", newBodyPath(files, issue)]);
  console.log(`saved the plan to #${issue}`);
  await removeRefinementLabel(issue);
  const before = { body: oldBody, blockedBy: recordedBlockedBy(currentBlockedByPath(files, issue)) };
  const after = { body: newBody, blockedBy: await readBlockedBy(issue) };
  if (groupingInputsChanged(before, after)) await removeGroupLabels(issue);
  await markReady(issue, content);
  await recordValueClass(issue, { before: oldBody, after: newBody }, files.worktree);
}

function find(issueArgument: string | undefined): void {
  const search = worktreeSearch();
  const issue =
    issueArgument === undefined ? findIssue(search) : parseIssue(issueArgument);
  if (issue === null) throw new Error(usage);
  const files = findPlanFiles(issue, search);
  console.log(`issue: ${issue}`);
  console.log(`plan: ${files.plan}`);
  console.log(`summary: ${files.humanReadable}`);
}

function openQuestionsCommand(issueArgument: string | undefined): void {
  const issue = parseIssue(issueArgument);
  if (issue === null) throw new Error(usage);
  const files = findPlanFiles(issue, worktreeSearch());
  const content = readPlanSubsections(files.plan);
  const questions = openQuestions(content.get(openQuestionsTitle) ?? "");
  console.log(`plan: ${files.plan}`);
  console.log(`answers: ${answersPath(files, issue)}`);
  console.log(`open questions: ${questions.length}`);
  questions.forEach(({ number, question, owner }) => {
    console.log(
      `#${number} ${question}${owner === "" ? "" : ` (owner: ${owner})`}`,
    );
  });
}

function answerCommand(issueArgument: string | undefined): void {
  const issue = parseIssue(issueArgument);
  if (issue === null) throw new Error(usage);
  const files = findPlanFiles(issue, worktreeSearch());
  const answers = readAnswers(answersPath(files, issue));
  const plan = readRequiredFile(files.plan, "run /yaawn-design first");
  const lines = toLines(plan);
  const section = findSection(lines, 3, openQuestionsTitle);
  if (!section) {
    throw new Error(`${files.plan} lacks: ### ${openQuestionsTitle}`);
  }
  const result = answerOpenQuestions(
    lines.slice(section.contentStart, section.contentEnd).join("\n"),
    answers,
  );
  if (result.unknown.length > 0) {
    throw new Error(
      `no open question(s) ${result.unknown.map((number) => `#${number}`).join(", ")} in ${files.plan} — the plan changed since the questions were listed; run open-questions again`,
    );
  }
  if (result.answered.length === 0) {
    throw new Error(
      `no answers applied — ${answersPath(files, issue)} holds ${answers.size} answer(s), none matched an open question`,
    );
  }
  writeFileSync(
    files.plan,
    `${[
      ...lines.slice(0, section.contentStart),
      ...toLines(result.section),
      ...lines.slice(section.contentEnd),
    ]
      .join("\n")
      .trimEnd()}\n`,
  );
  unlinkSync(answersPath(files, issue));
  console.log(
    `answered ${result.answered.length} open question(s) in ${files.plan}: ${result.answered.map((number) => `#${number}`).join(", ")}`,
  );
}

async function saveCommand(
  command: string,
  issueArgument: string | undefined,
): Promise<void> {
  const issue = parseIssue(issueArgument);
  if (issue === null) throw new Error(usage);
  const files = findPlanFiles(issue, worktreeSearch());
  if (command === "preview") await preview(issue, files);
  else await save(issue, files);
}

async function main(): Promise<void> {
  const [command, issueArgument] = process.argv.slice(2);
  if (command === "find") find(issueArgument);
  else if (command === "open-questions") openQuestionsCommand(issueArgument);
  else if (command === "answer") answerCommand(issueArgument);
  else if (command === "preview" || command === "save")
    await saveCommand(command, issueArgument);
  else throw new Error(usage);
}

const runsAsScript =
  process.argv[1] !== undefined &&
  existsSync(process.argv[1]) &&
  path.basename(realpathSync(process.argv[1])) === "save-plan.ts";

if (runsAsScript) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
