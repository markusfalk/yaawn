import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

interface Heading {
  level: number;
  title: string;
  line: number;
}

interface LineRange {
  start: number;
  end: number;
}

interface Section {
  headingLine: number;
  contentStart: number;
  contentEnd: number;
}

const plansDir = ".yaawn/plans";
const implementationPlanTitle = "Implementation Plan";
const humanReadableTitle = "Human Readable";
const openQuestionsTitle = "Open Questions";
const filesToChangeTitle = "Files to Change";
const llmPlanTitle = "LLM Plan";
const refinementLabel = "Yaawn: To Be Refined";
const readyLabel = "Yaawn: Ready To Implement";
const readyLabelColor = "0E8A16";
const implementationGroupLabel = /^Yaawn: implementation-group-\d+$/;
const readyLabelDescription =
  "Plan saved, no open questions — ready for /yaawn-implement-plan";
const planSubsections = [
  openQuestionsTitle,
  "Design Decisions",
  filesToChangeTitle,
  llmPlanTitle,
];
const issueSubsections = [humanReadableTitle, ...planSubsections];
const usage =
  "Usage: npx tsx .agents/skills/yaawn-save-plan/scripts/save-plan.ts <preview|save> <issue>";

const planPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-plan.md`;

const humanReadablePath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-human-readable.md`;

const currentBodyPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-body-current.md`;

const newBodyPath = (issue: number): string =>
  `${plansDir}/yaawn-${issue}-body.md`;

const headingList = (titles: string[]): string =>
  titles.map((title) => `### ${title}`).join(", ");

function gh(args: string[]): string {
  return execFileSync("gh", args, { encoding: "utf-8" });
}

function toLines(markdown: string): string[] {
  return markdown.split(/\r?\n/);
}

function fenceOpening(line: string): string | null {
  return /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1] ?? null;
}

function closesFence(line: string, fence: string): boolean {
  const closing = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line)?.[1];
  return (
    closing !== undefined &&
    closing[0] === fence[0] &&
    closing.length >= fence.length
  );
}

// Headings inside fenced code blocks (e.g. a "# comment" in a shell snippet)
// are not section boundaries.
function headingsOf(lines: string[]): Heading[] {
  const headings: Heading[] = [];
  let fence: string | null = null;
  lines.forEach((line, index) => {
    if (fence !== null) {
      if (closesFence(line, fence)) fence = null;
      return;
    }
    fence = fenceOpening(line);
    if (fence !== null) return;
    const match = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (match) {
      headings.push({ level: match[1].length, title: match[2], line: index });
    }
  });
  return headings;
}

function findSection(
  lines: string[],
  level: number,
  title: string,
  within: LineRange = { start: 0, end: lines.length },
): Section | null {
  const inRange = headingsOf(lines).filter(
    (heading) => heading.line >= within.start && heading.line < within.end,
  );
  const heading = inRange.find(
    (candidate) => candidate.level === level && candidate.title === title,
  );
  if (!heading) return null;
  const next = inRange.find(
    (candidate) => candidate.line > heading.line && candidate.level <= level,
  );
  return {
    headingLine: heading.line,
    contentStart: heading.line + 1,
    contentEnd: next?.line ?? within.end,
  };
}

function contentRange(section: Section): LineRange {
  return { start: section.contentStart, end: section.contentEnd };
}

function readRequiredFile(path: string, hint: string): string {
  if (!existsSync(path)) throw new Error(`${path} not found — ${hint}`);
  const content = readFileSync(path, "utf-8").trim();
  if (!content) throw new Error(`${path} is empty — ${hint}`);
  return content;
}

function readPlanSubsections(issue: number): Map<string, string> {
  const lines = toLines(
    readRequiredFile(planPath(issue), "run /yaawn-create-plan first"),
  );
  const sections = planSubsections.map((title) => ({
    title,
    section: findSection(lines, 3, title),
  }));
  const missing = sections.filter(({ section }) => section === null);
  if (missing.length > 0) {
    throw new Error(
      `${planPath(issue)} lacks: ${headingList(missing.map(({ title }) => title))}`,
    );
  }
  return new Map(
    sections.map(({ title, section }) => [
      title,
      lines
        .slice((section as Section).contentStart, (section as Section).contentEnd)
        .join("\n")
        .trim(),
    ]),
  );
}

function readNewContent(issue: number): Map<string, string> {
  const content = readPlanSubsections(issue);
  content.set(
    humanReadableTitle,
    readRequiredFile(
      humanReadablePath(issue),
      "write the Human Readable summary first",
    ),
  );
  return content;
}

function fetchBody(issue: number): string {
  return gh(["issue", "view", String(issue), "--json", "body", "--jq", ".body"])
    .replace(/\r\n/g, "\n")
    .trimEnd();
}

function appendImplementationPlan(
  body: string,
  content: Map<string, string>,
): string {
  const subsections = issueSubsections.map(
    (title) => `### ${title}\n\n${content.get(title)}`,
  );
  return [body, `## ${implementationPlanTitle}`, ...subsections].join("\n\n");
}

function findIssueSubsections(
  lines: string[],
  plan: Section,
): { title: string; section: Section }[] {
  const found = issueSubsections.map((title) => ({
    title,
    section: findSection(lines, 3, title, contentRange(plan)),
  }));
  const missing = found.filter(({ section }) => section === null);
  if (missing.length > 0) {
    throw new Error(
      `the issue's "## ${implementationPlanTitle}" lacks: ${headingList(missing.map(({ title }) => title))} — add the heading to the issue, then run again`,
    );
  }
  return found as { title: string; section: Section }[];
}

function replaceSubsections(
  lines: string[],
  plan: Section,
  content: Map<string, string>,
): string[] {
  const bottomUp = findIssueSubsections(lines, plan).sort(
    (a, b) => b.section.headingLine - a.section.headingLine,
  );
  return bottomUp.reduce((result, { title, section }) => {
    const replacement = ["", ...toLines(content.get(title) ?? ""), ""];
    return [
      ...result.slice(0, section.contentStart),
      ...replacement,
      ...result.slice(section.contentEnd),
    ];
  }, lines);
}

// Issues created before "### Files to Change" existed get the heading
// inserted right before "### LLM Plan".
function withFilesToChangeHeading(lines: string[], plan: Section): string[] {
  const within = contentRange(plan);
  if (findSection(lines, 3, filesToChangeTitle, within)) return lines;
  const llmPlan = findSection(lines, 3, llmPlanTitle, within);
  if (!llmPlan) return lines;
  return [
    ...lines.slice(0, llmPlan.headingLine),
    `### ${filesToChangeTitle}`,
    "",
    ...lines.slice(llmPlan.headingLine),
  ];
}

function buildBody(body: string, content: Map<string, string>): string {
  const originalLines = toLines(body);
  const originalPlan = findSection(originalLines, 2, implementationPlanTitle);
  if (!originalPlan) {
    return `${appendImplementationPlan(body, content).trimEnd()}\n`;
  }
  const lines = withFilesToChangeHeading(originalLines, originalPlan);
  const plan = findSection(lines, 2, implementationPlanTitle) as Section;
  const newBody = replaceSubsections(lines, plan, content).join("\n");
  return `${newBody.trimEnd()}\n`;
}

function ownLlmPlanContent(body: string): string {
  const lines = toLines(body);
  const plan = findSection(lines, 2, implementationPlanTitle);
  const llmPlan = plan && findSection(lines, 3, llmPlanTitle, contentRange(plan));
  if (!llmPlan) return "";
  const firstSubheading = headingsOf(lines).find(
    (heading) =>
      heading.line > llmPlan.headingLine && heading.line < llmPlan.contentEnd,
  );
  return lines
    .slice(llmPlan.contentStart, firstSubheading?.line ?? llmPlan.contentEnd)
    .join("\n")
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim();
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

function preview(issue: number): void {
  const content = readNewContent(issue);
  const body = fetchBody(issue);
  writeFileSync(currentBodyPath(issue), `${body}\n`);
  writeFileSync(newBodyPath(issue), buildBody(body, content));
  console.log(`existing plan: ${ownLlmPlanContent(body) ? "yes" : "no"}`);
  console.log("--- diff of the issue body");
  console.log(diffOf(currentBodyPath(issue), newBodyPath(issue)));
}

function issueLabels(issue: number): string[] {
  return gh([
    "issue",
    "view",
    String(issue),
    "--json",
    "labels",
    "--jq",
    ".labels[].name",
  ])
    .split("\n")
    .filter((label) => label !== "");
}

function hasLabel(issue: number, label: string): boolean {
  return issueLabels(issue).includes(label);
}

function removeRefinementLabel(issue: number): void {
  if (!hasLabel(issue, refinementLabel)) {
    console.log(`label "${refinementLabel}" not present`);
    return;
  }
  gh(["issue", "edit", String(issue), "--remove-label", refinementLabel]);
  console.log(`removed label "${refinementLabel}"`);
}

const withoutHtmlComments = (markdown: string): string =>
  markdown.replace(/<!--[\s\S]*?-->/g, "");

function tableCells(row: string): string[] {
  return row
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim());
}

function columnIndex(header: string[], name: string, fallback: number): number {
  const index = header.indexOf(name);
  return index < 0 ? fallback : index;
}

function countUnansweredQuestions(openQuestions: string): number {
  const rows = toLines(withoutHtmlComments(openQuestions)).filter((line) =>
    line.trim().startsWith("|"),
  );
  const [header, ...body] = rows.map(tableCells);
  if (!header) return 0;
  // Fall back to the template's column layout so an unknown header fails closed.
  const questionColumn = columnIndex(header, "Questions", 1);
  const answerColumn = columnIndex(header, "Answer", 3);
  return body.filter(
    (cells) =>
      !cells.every((cell) => /^:?-+:?$/.test(cell)) &&
      (cells[questionColumn] ?? "") !== "" &&
      (cells[answerColumn] ?? "") === "",
  ).length;
}

function hasFilesToChange(filesToChange: string): boolean {
  return toLines(withoutHtmlComments(filesToChange)).some((line) =>
    /^\s*[-*+]\s+\S/.test(line),
  );
}

function readyBlocker(content: Map<string, string>): string | null {
  const unanswered = countUnansweredQuestions(
    content.get(openQuestionsTitle) ?? "",
  );
  if (unanswered > 0) return `${unanswered} unanswered question(s)`;
  if (!hasFilesToChange(content.get(filesToChangeTitle) ?? "")) {
    return `### ${filesToChangeTitle} is empty`;
  }
  return null;
}

function labelExists(label: string): boolean {
  return gh([
    "label",
    "list",
    "--search",
    label,
    "--limit",
    "100",
    "--json",
    "name",
    "--jq",
    ".[].name",
  ])
    .split("\n")
    .includes(label);
}

function ensureReadyLabelExists(): void {
  if (labelExists(readyLabel)) return;
  try {
    gh([
      "label",
      "create",
      readyLabel,
      "--color",
      readyLabelColor,
      "--description",
      readyLabelDescription,
    ]);
    console.log(`created label "${readyLabel}"`);
  } catch (error) {
    // Another run may have created it in the meantime ("already exists").
    if (!labelExists(readyLabel)) throw error;
  }
}

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message.trim() : String(error);

// Runs after the body is saved: a label failure must not fail the save.
function markReady(issue: number, content: Map<string, string>): void {
  const blocker = readyBlocker(content);
  if (blocker) {
    console.log(`not marked ready: ${blocker}`);
    return;
  }
  try {
    ensureReadyLabelExists();
    gh(["issue", "edit", String(issue), "--add-label", readyLabel]);
    console.log(`added label "${readyLabel}"`);
  } catch (error) {
    console.warn(
      `warning: could not add label "${readyLabel}" — add it manually: ${errorMessage(error)}`,
    );
  }
}

function filesToChangeContent(body: string): string {
  const lines = toLines(body);
  const plan = findSection(lines, 2, implementationPlanTitle);
  const filesToChange =
    plan && findSection(lines, 3, filesToChangeTitle, contentRange(plan));
  if (!filesToChange) return "";
  return lines
    .slice(filesToChange.contentStart, filesToChange.contentEnd)
    .join("\n")
    .trim();
}

// Runs after the body is saved: a label failure must not fail the save. A
// stale label left behind self-heals at the next implement-plan pre-flight.
function removeImplementationGroupLabels(issue: number): void {
  try {
    const groupLabels = issueLabels(issue).filter((label) =>
      implementationGroupLabel.test(label),
    );
    for (const label of groupLabels) {
      gh(["issue", "edit", String(issue), "--remove-label", label]);
      console.log(`removed label "${label}" — the files to change changed`);
    }
  } catch (error) {
    console.warn(
      `warning: could not remove the implementation group labels — the next implement-plan pre-flight removes them: ${errorMessage(error)}`,
    );
  }
}

function save(issue: number): void {
  const content = readNewContent(issue);
  const oldBody = fetchBody(issue);
  const newBody = buildBody(oldBody, content);
  writeFileSync(newBodyPath(issue), newBody);
  gh(["issue", "edit", String(issue), "--body-file", newBodyPath(issue)]);
  console.log(`saved the plan to #${issue}`);
  removeRefinementLabel(issue);
  if (filesToChangeContent(oldBody) !== filesToChangeContent(newBody)) {
    removeImplementationGroupLabels(issue);
  }
  markReady(issue, content);
}

function main(): void {
  const [command, issueArg] = process.argv.slice(2);
  if (!/^\d+$/.test(issueArg ?? "")) throw new Error(usage);
  const issue = Number(issueArg);
  mkdirSync(plansDir, { recursive: true });

  if (command === "preview") preview(issue);
  else if (command === "save") save(issue);
  else throw new Error(usage);
}

try {
  main();
} catch (error: unknown) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
