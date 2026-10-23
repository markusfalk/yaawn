// Pure markdown-section machinery for yaawn-save-plan: finds the
// "Implementation Plan" section of an issue body and replaces its
// subsections. No I/O — save-plan.ts reads files and calls gh, this module
// only computes.

export interface Heading {
  level: number;
  title: string;
  line: number;
}

export interface LineRange {
  start: number;
  end: number;
}

export interface Section {
  headingLine: number;
  contentStart: number;
  contentEnd: number;
}

export const implementationPlanTitle = "Implementation Plan";
export const humanReadableTitle = "Human Readable";
export const openQuestionsTitle = "Open Questions";
export const filesToChangeTitle = "Files to Change";
export const llmPlanTitle = "LLM Plan";
export const planSubsections = [
  openQuestionsTitle,
  "Design Decisions",
  filesToChangeTitle,
  llmPlanTitle,
];
export const issueSubsections = [humanReadableTitle, ...planSubsections];

const subsectionLevel = 3;

export const headingList = (titles: string[]): string =>
  titles.map((title) => `### ${title}`).join(", ");

export function toLines(markdown: string): string[] {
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
export function headingsOf(lines: string[]): Heading[] {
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

export function findSection(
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

// Content inserted under a ### subsection may only carry headings deeper than
// the subsection: a heading at level 3 or shallower would end the subsection
// — or the whole ## Implementation Plan section — and restructure the issue
// template, so /yaawn-implement-plan would later extract a truncated plan.
// Shift every heading deeper so the shallowest one lands at minLevel, keeping
// the content's own hierarchy.
export function demoteHeadings(markdown: string, minLevel: number): string {
  const lines = toLines(markdown);
  const headings = headingsOf(lines);
  if (headings.length === 0) return markdown;
  const shallowest = Math.min(...headings.map((heading) => heading.level));
  const shift = minLevel - shallowest;
  if (shift <= 0) return markdown;
  headings.forEach((heading) => {
    const level = Math.min(6, heading.level + shift);
    lines[heading.line] =
      "#".repeat(level) + lines[heading.line].slice(heading.level);
  });
  return lines.join("\n");
}

function fitUnderSubsections(content: Map<string, string>): Map<string, string> {
  return new Map(
    [...content].map(([title, value]) => [
      title,
      demoteHeadings(value, subsectionLevel + 1),
    ]),
  );
}

// An issue saved by an older yaawn could carry shallow content headings (##
// or ###) inside the plan, which end the bounded plan range early and hide
// the later subsections. When that is the case, demote every stray heading
// below the subsection level — the subsection replacement rewrites their
// content anyway — so the subsections are found and a re-save restores the
// template structure. A healthy body is returned unchanged.
function healedPlanLines(lines: string[], plan: Section): string[] {
  const bounded = contentRange(plan);
  const complete = issueSubsections.every(
    (title) => findSection(lines, 3, title, bounded) !== null,
  );
  if (complete) return lines;
  const healed = [...lines];
  headingsOf(lines).forEach((heading) => {
    if (heading.line < plan.contentStart) return;
    if (heading.level === 3 && issueSubsections.includes(heading.title)) return;
    if (heading.level > 3) return;
    healed[heading.line] = "####" + healed[heading.line].slice(heading.level);
  });
  return healed;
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
  within: LineRange,
): { title: string; section: Section }[] {
  const found = issueSubsections.map((title) => ({
    title,
    section: findSection(lines, 3, title, within),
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
  within: LineRange,
  content: Map<string, string>,
): string[] {
  const bottomUp = findIssueSubsections(lines, within).sort(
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
function withFilesToChangeHeading(
  lines: string[],
  within: LineRange,
): string[] {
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

export function buildBody(body: string, content: Map<string, string>): string {
  const safeContent = fitUnderSubsections(content);
  const originalLines = toLines(body);
  const originalPlan = findSection(originalLines, 2, implementationPlanTitle);
  if (!originalPlan) {
    return `${appendImplementationPlan(body, safeContent).trimEnd()}\n`;
  }
  const healed = healedPlanLines(originalLines, originalPlan);
  const healedPlan = findSection(
    healed,
    2,
    implementationPlanTitle,
  ) as Section;
  const lines = withFilesToChangeHeading(healed, contentRange(healedPlan));
  const plan = findSection(lines, 2, implementationPlanTitle) as Section;
  const newBody = replaceSubsections(
    lines,
    contentRange(plan),
    safeContent,
  ).join("\n");
  return `${newBody.trimEnd()}\n`;
}

export function ownLlmPlanContent(body: string): string {
  const lines = toLines(body);
  const plan = findSection(lines, 2, implementationPlanTitle);
  if (!plan) return "";
  const healed = healedPlanLines(lines, plan);
  const healedPlan = findSection(healed, 2, implementationPlanTitle);
  if (!healedPlan) return "";
  const llmPlan = findSection(healed, 3, llmPlanTitle, contentRange(healedPlan));
  if (!llmPlan) return "";
  const firstSubheading = headingsOf(healed).find(
    (heading) =>
      heading.line > llmPlan.headingLine && heading.line < llmPlan.contentEnd,
  );
  return healed
    .slice(llmPlan.contentStart, firstSubheading?.line ?? llmPlan.contentEnd)
    .join("\n")
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim();
}

export function filesToChangeContent(body: string): string {
  const lines = toLines(body);
  const plan = findSection(lines, 2, implementationPlanTitle);
  if (!plan) return "";
  const healed = healedPlanLines(lines, plan);
  const healedPlan = findSection(healed, 2, implementationPlanTitle);
  if (!healedPlan) return "";
  const filesToChange = findSection(
    healed,
    3,
    filesToChangeTitle,
    contentRange(healedPlan),
  );
  if (!filesToChange) return "";
  return healed
    .slice(filesToChange.contentStart, filesToChange.contentEnd)
    .join("\n")
    .trim();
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

export interface OpenQuestion {
  number: string;
  question: string;
  owner: string;
}

// The Open Questions rows whose Answer cell is empty — the questions
// /yaawn-create-plan left for the user to answer.
export function openQuestions(section: string): OpenQuestion[] {
  const rows = toLines(withoutHtmlComments(section)).filter((line) =>
    line.trim().startsWith("|"),
  );
  const [header, ...body] = rows.map(tableCells);
  if (!header) return [];
  // Fall back to the template's column layout so an unknown header fails closed.
  const numberColumn = columnIndex(header, "#", 0);
  const questionColumn = columnIndex(header, "Questions", 1);
  const ownerColumn = columnIndex(header, "Owner", 2);
  const answerColumn = columnIndex(header, "Answer", 3);
  return body
    .filter(
      (cells) =>
        !cells.every((cell) => /^:?-+:?$/.test(cell)) &&
        (cells[questionColumn] ?? "") !== "" &&
        (cells[answerColumn] ?? "") === "",
    )
    .map((cells) => ({
      number: cells[numberColumn] ?? "",
      question: cells[questionColumn] ?? "",
      owner: cells[ownerColumn] ?? "",
    }));
}

function countUnansweredQuestions(section: string): number {
  return openQuestions(section).length;
}

// A table cell cannot span lines, and a raw pipe would split it.
const escapeCell = (text: string): string =>
  text.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ").trim();

// Fills the Answer cell of every row whose "#" cell is a key of `answers`.
// Never overwrites an existing answer; keys that match no open question come
// back as `unknown` so the caller can fail instead of saving a stale answer.
export function answerOpenQuestions(
  section: string,
  answers: Map<string, string>,
): { section: string; answered: string[]; unknown: string[] } {
  const lines = toLines(section);
  const rowLines = lines
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => line.trim().startsWith("|"))
    .map(({ index }) => index);
  const header =
    rowLines.length > 0 ? tableCells(lines[rowLines[0] ?? 0] ?? "") : [];
  const numberColumn = columnIndex(header, "#", 0);
  const questionColumn = columnIndex(header, "Questions", 1);
  const answerColumn = columnIndex(header, "Answer", 3);
  const answered: string[] = [];
  const unknown = new Set(answers.keys());
  rowLines.slice(1).forEach((rowLine) => {
    const raw = lines[rowLine] ?? "";
    const cells = tableCells(raw);
    if (cells.every((cell) => /^:?-+:?$/.test(cell))) return;
    const number = cells[numberColumn] ?? "";
    const answer = answers.get(number);
    if (number === "" || answer === undefined) return;
    if ((cells[questionColumn] ?? "") === "") return;
    if ((cells[answerColumn] ?? "") !== "") return;
    const rawCells = raw
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split(/(?<!\\)\|/);
    if (rawCells.length <= answerColumn) return;
    rawCells[answerColumn] = ` ${escapeCell(answer)} `;
    lines[rowLine] = `|${rawCells.join("|")}|`;
    answered.push(number);
    unknown.delete(number);
  });
  return { section: lines.join("\n"), answered, unknown: [...unknown] };
}

function hasFilesToChange(filesToChange: string): boolean {
  return toLines(withoutHtmlComments(filesToChange)).some((line) =>
    /^\s*[-*+]\s+\S/.test(line),
  );
}

export function readyBlocker(content: Map<string, string>): string | null {
  const unanswered = countUnansweredQuestions(
    content.get(openQuestionsTitle) ?? "",
  );
  if (unanswered > 0) return `${unanswered} unanswered question(s)`;
  if (!hasFilesToChange(content.get(filesToChangeTitle) ?? "")) {
    return `### ${filesToChangeTitle} is empty`;
  }
  return null;
}
