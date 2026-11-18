// Pure markdown-section machinery for yaawn-save-plan: finds the
// "Implementation Plan" section of an issue body and replaces its
// subsections. No I/O — save-plan.ts reads files and calls gh, this module
// only computes.

import {
  type LineRange,
  type Section,
  columnIndex,
  findSection,
  headingsOf,
  isSeparatorRow,
  openQuestions,
  tableCells,
  toLines,
  withoutHtmlComments,
} from "../../../lib/yaawn-markdown.js";
import { valueTypes, type ValueType } from "../../../lib/yaawn-labels.js";

export const implementationPlanTitle = "Implementation Plan";
export const humanReadableTitle = "Human Readable";
export const openQuestionsTitle = "Questions";
export const designDecisionsTitle = "Design Decisions";
export const filesToChangeTitle = "Files to Change";
export const llmPlanTitle = "LLM Plan";
export const planSubsections = [
  openQuestionsTitle,
  designDecisionsTitle,
  filesToChangeTitle,
  llmPlanTitle,
];
export const issueSubsections = [humanReadableTitle, ...planSubsections];

const subsectionLevel = 3;

export const headingList = (titles: string[]): string =>
  titles.map((title) => `### ${title}`).join(", ");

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
  return withoutHtmlComments(
    healed
      .slice(llmPlan.contentStart, firstSubheading?.line ?? llmPlan.contentEnd)
      .join("\n"),
  ).trim();
}

// The lines of one ### subsection of the body's Implementation Plan, or
// null when the body has no such subsection.
function planSubsectionLines(body: string, title: string): string[] | null {
  const lines = toLines(body);
  const plan = findSection(lines, 2, implementationPlanTitle);
  if (!plan) return null;
  const healed = healedPlanLines(lines, plan);
  const healedPlan = findSection(healed, 2, implementationPlanTitle);
  if (!healedPlan) return null;
  const subsection = findSection(healed, 3, title, contentRange(healedPlan));
  if (!subsection) return null;
  return healed.slice(subsection.contentStart, subsection.contentEnd);
}

export function filesToChangeContent(body: string): string {
  return (planSubsectionLines(body, filesToChangeTitle) ?? []).join("\n").trim();
}

const valueTypeDecision = "value type";

const plainCell = (cell: string): string => cell.replace(/[*_`]/g, "").trim();

// One word, optionally followed by "value", then the end of the choice or an
// explanation after a dash or colon. Alternatives such as "Customer/Future"
// or "Commercial or Future", and suffixes such as "Future2", do not match.
const valueChoicePattern = /^([a-z]+)(?:\s+value)?(?:$|\s*[—–:]|\s+-\s)/i;

const valueTypeIn = (choice: string): ValueType | null => {
  const word = valueChoicePattern.exec(plainCell(choice))?.[1]?.toLowerCase();
  return valueTypes.find((type) => type.toLowerCase() === word) ?? null;
};

// The Choice cells of every "Value type" row of the body's Design Decisions
// table.
function valueTypeChoices(body: string): string[] {
  const section = planSubsectionLines(body, designDecisionsTitle) ?? [];
  const [header, ...rows] = toLines(withoutHtmlComments(section.join("\n")))
    .filter((line) => line.trim().startsWith("|"))
    .map(tableCells);
  if (!header) return [];
  const decisionColumn = columnIndex(header, "Decision", 1);
  const choiceColumn = columnIndex(header, "Choice", 2);
  return rows
    .filter(
      (cells) =>
        !isSeparatorRow(cells) &&
        plainCell(cells[decisionColumn] ?? "").toLowerCase() === valueTypeDecision,
    )
    .map((cells) => cells[choiceColumn] ?? "");
}

const singleValueType = (choices: string[]): ValueType | null => {
  const types = new Set(choices.map(valueTypeIn));
  return types.size === 1 ? ([...types][0] ?? null) : null;
};

// The value type decided in refinement: the Choice of the "Value type" row
// of the plan's Design Decisions table. A choice that is not exactly one of
// the five types, or rows naming different types, give null — the class is
// never guessed.
export function valueTypeOf(body: string): ValueType | null {
  return singleValueType(valueTypeChoices(body));
}

// The value type a save records: saving replaces the issue's Design
// Decisions table, so a value type decided in refinement is carried forward
// from the body before the save when the new plan has no "Value type" row.
// A "Value type" row in the new plan takes precedence, even when it is not
// one of the five types.
export function savedValueType(before: string, after: string): ValueType | null {
  const replacement = valueTypeChoices(after);
  return singleValueType(replacement.length > 0 ? replacement : valueTypeChoices(before));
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
    if (isSeparatorRow(cells)) return;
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
