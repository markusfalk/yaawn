// Pure markdown machinery shared by the yaawn skill scripts: headings,
// sections and the plan's Questions table. No I/O.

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

export interface OpenQuestion {
  number: string;
  question: string;
  owner: string;
}

const questionsTitle = 'Questions';
// A ### section ends at the next heading down to ####, so a "#### Definition
// of Done" block under "### LLM Plan" is not part of the plan.
const sectionContentLevel = 3;
const sectionContentBoundaryLevel = 4;

export function toLines(markdown: string): string[] {
  return markdown.split(/\r?\n/);
}

export const withoutHtmlComments = (markdown: string): string =>
  markdown.replace(/<!--[\s\S]*?-->/g, '');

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

// The section's heading line and content, e.g. a whole "## Implementation
// Plan"; empty when the body has no such heading.
export function sectionWithHeading(
  body: string,
  level: number,
  title: string,
): string {
  const lines = toLines(body);
  const section = findSection(lines, level, title);
  if (!section) return '';
  return lines
    .slice(section.headingLine, section.contentEnd)
    .join('\n')
    .trim();
}

// The content under the first "### <heading>", without HTML comments, up to
// the next heading of level 4 or shallower.
export function sectionContent(body: string, heading: string): string {
  const lines = toLines(body);
  const headings = headingsOf(lines);
  const start = headings.find(
    (candidate) =>
      candidate.level === sectionContentLevel && candidate.title === heading,
  );
  if (!start) return '';
  const end = headings.find(
    (candidate) =>
      candidate.line > start.line &&
      candidate.level <= sectionContentBoundaryLevel,
  );
  return withoutHtmlComments(
    lines.slice(start.line + 1, end?.line ?? lines.length).join('\n'),
  ).trim();
}

// Cells may contain escaped pipes ("\|"); only unescaped pipes separate cells.
export function tableCells(row: string): string[] {
  return row
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim());
}

export const isSeparatorRow = (cells: string[]): boolean =>
  cells.every((cell) => /^:?-+:?$/.test(cell));

// A GFM table with every cell padded to its column's width: renderers still
// see a normal table, but the raw source already reads as an aligned table
// in a terminal or a plain file. Separator cells keep at least three dashes.
// Widths count UTF-16 code units, so a wide glyph can offset its row by one.
export function alignTable(header: string[], rows: string[][]): string[] {
  const widths = header.map((cell, column) =>
    Math.max(
      3,
      cell.length,
      ...rows.map((row) => (row[column] ?? '').length),
    ),
  );
  const line = (cells: string[]): string =>
    `| ${widths
      .map((width, column) => (cells[column] ?? '').padEnd(width))
      .join(' | ')} |`;
  const separator = widths.map((width) => '-'.repeat(width));
  return [line(header), line(separator), ...rows.map(line)];
}

export function columnIndex(
  header: string[],
  name: string,
  fallback: number,
): number {
  const index = header.indexOf(name);
  return index < 0 ? fallback : index;
}

// The rows of a Questions table whose Answer cell is empty — the questions
// /yaawn-design left for the user to answer.
export function openQuestions(section: string): OpenQuestion[] {
  const rows = toLines(withoutHtmlComments(section)).filter((line) =>
    line.trim().startsWith('|'),
  );
  const [header, ...body] = rows.map(tableCells);
  if (!header) return [];
  // Fall back to the template's column layout so an unknown header fails closed.
  const numberColumn = columnIndex(header, '#', 0);
  const questionColumn = columnIndex(header, questionsTitle, 1);
  const ownerColumn = columnIndex(header, 'Owner', 2);
  const answerColumn = columnIndex(header, 'Answer', 3);
  return body
    .filter(
      (cells) =>
        !isSeparatorRow(cells) &&
        (cells[questionColumn] ?? '') !== '' &&
        (cells[answerColumn] ?? '') === '',
    )
    .map((cells) => ({
      number: cells[numberColumn] ?? '',
      question: cells[questionColumn] ?? '',
      owner: cells[ownerColumn] ?? '',
    }));
}

const bodyOpenQuestions = (body: string): OpenQuestion[] =>
  openQuestions(sectionContent(body, questionsTitle));

// The ID of each unanswered question in the body's ### Questions table, or
// its text when the ID cell is empty.
export function unansweredQuestions(body: string): string[] {
  return bodyOpenQuestions(body).map(
    ({ number, question }) => number || question,
  );
}

// ID and text of each unanswered question, so it can be asked without
// re-reading the issue.
export function unansweredQuestionTexts(body: string): string[] {
  return bodyOpenQuestions(body).map(({ number, question }) =>
    number ? `${number} ${question}` : question,
  );
}
