import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { errorMessage, firstLine } from "../../../lib/yaawn-errors.js";
import { gh } from "../../../lib/yaawn-gh.js";
import { findSection } from "../../../lib/yaawn-markdown.js";

// Verify owns the checkboxes of an issue's "## Acceptance Criteria" section:
// a passing verify ticks them, a failing one clears them. Only the marks
// change; every other byte of the body stays as read.

export type CriteriaMode = "tick" | "clear";

export interface CriteriaChange {
  body: string;
  changed: number;
}

const criteriaLevel = 2;
const criteriaTitle = "Acceptance Criteria";

const doneWord: Record<CriteriaMode, string> = {
  tick: "ticked",
  clear: "cleared",
};

const unchangedWord: Record<CriteriaMode, string> = {
  tick: "already ticked",
  clear: "already clear",
};

// The command that redoes the save: finish re-checks the proof before it
// ticks; clear-criteria only clears.
const rerunSubcommand: Record<CriteriaMode, string> = {
  tick: "finish",
  clear: "clear-criteria",
};

const rerunCommand = (mode: CriteriaMode, issue: number): string =>
  `npx tsx .yaawn/skills/yaawn-verify/scripts/verify.ts ${rerunSubcommand[mode]} ${issue}`;

// GitHub has no compare-and-swap for issue edits: a save is read back and
// redone once from the fresh body when a concurrent save wiped the marks.
const maxWrites = 2;
const staleReason = "a concurrent edit of the issue wiped the marks twice";

// A task box: "- [ ]", "- [x]" or "- [X]" at any indentation. "*", "+" and
// numbered task items are left as they are.
const taskBox = /^(\s*- \[)([ xX])\]/;
const fenceOpening = /^\s*(`{3,}|~{3,})/;
const fenceClosing = /^\s*(`{3,}|~{3,})\s*$/;

type Mark = "x" | " ";

const isTicked = (mark: string): boolean => mark !== " ";

const closesFence = (line: string, fence: string): boolean => {
  const closing = fenceClosing.exec(line)?.[1];
  return (
    closing !== undefined &&
    closing[0] === fence[0] &&
    closing.length >= fence.length
  );
};

// Whether an HTML comment is still open at the end of the line.
function commentOpenAfter(line: string, openAtStart: boolean): boolean {
  const lastOpen = line.lastIndexOf("<!--");
  const lastClose = line.lastIndexOf("-->");
  if (lastOpen === -1 && lastClose === -1) return openAtStart;
  return lastOpen > lastClose;
}

// For every line: true when it starts outside fenced code and HTML comments,
// so a box on it is a real box.
function proseLines(lines: string[]): boolean[] {
  let fence: string | null = null;
  let inComment = false;
  return lines.map((line) => {
    if (fence !== null) {
      if (closesFence(line, fence)) fence = null;
      return false;
    }
    const isProse = !inComment;
    inComment = commentOpenAfter(line, inComment);
    if (isProse) fence = fenceOpening.exec(line)?.[1] ?? null;
    return isProse && fence === null;
  });
}

const withMark = (line: string, target: Mark): string =>
  line.replace(taskBox, (box, prefix: string, mark: string) =>
    isTicked(mark) === isTicked(target) ? box : `${prefix}${target}]`,
  );

// For every line: true when a box on it belongs to the criteria section —
// inside the first "## Acceptance Criteria" section and outside fenced code
// and HTML comments. The section is found on the prose only, so a heading
// inside a comment or fence neither starts nor ends it; blanking the other
// lines keeps every index aligned with the original lines.
function criteriaLines(lines: string[]): boolean[] {
  const prose = proseLines(lines);
  const proseOnly = lines.map((line, index) => (prose[index] ? line : ""));
  const section = findSection(proseOnly, criteriaLevel, criteriaTitle);
  if (!section) return lines.map(() => false);
  return lines.map(
    (_, index) =>
      index >= section.contentStart &&
      index < section.contentEnd &&
      prose[index],
  );
}

// Split on "\n" only, so a CRLF body keeps its "\r" on every line.
const bodyLines = (body: string): string[] => body.split("\n");

const countCriteriaBoxes = (body: string): number => {
  const lines = bodyLines(body);
  const isCriteriaLine = criteriaLines(lines);
  return lines.filter(
    (line, index) => isCriteriaLine[index] && taskBox.test(line),
  ).length;
};

function markCriteria(body: string, target: Mark): CriteriaChange {
  const lines = bodyLines(body);
  const isCriteriaLine = criteriaLines(lines);
  const marked = lines.map((line, index) =>
    isCriteriaLine[index] ? withMark(line, target) : line,
  );
  const changed = marked.filter((line, index) => line !== lines[index]).length;
  return { body: marked.join("\n"), changed };
}

export const tickCriteria = (body: string): CriteriaChange =>
  markCriteria(body, "x");

export const clearCriteria = (body: string): CriteriaChange =>
  markCriteria(body, " ");

const markers: Record<CriteriaMode, (body: string) => CriteriaChange> = {
  tick: tickCriteria,
  clear: clearCriteria,
};

// The issue number reaches gh as plain digits only.
function issueArgument(issue: number): string {
  const digits = String(issue);
  if (!Number.isSafeInteger(issue) || !/^[1-9][0-9]*$/.test(digits)) {
    throw new Error(`invalid issue number: ${digits}`);
  }
  return digits;
}

// gh's --jq output ends with one newline that is not part of the body.
async function readIssueBody(issue: string): Promise<string> {
  const output = await gh([
    "issue",
    "view",
    issue,
    "--json",
    "body",
    "--jq",
    ".body",
  ]);
  return output.replace(/\n$/, "");
}

// The body travels through a private temp file, never through a shell or a
// command-line argument, and the file is removed whatever happens.
async function writeIssueBody(issue: string, body: string): Promise<void> {
  const dir = await mkdtemp(path.join(tmpdir(), "yaawn-criteria-"));
  try {
    const file = path.join(dir, "body.md");
    await writeFile(file, body, { encoding: "utf-8", mode: 0o600 });
    await gh(["issue", "edit", issue, "--body-file", file]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// Reads the body fresh, writes only when a mark changes, and reads it back:
// a stale save that wiped the marks is redone once from the fresh body.
// Returns null when the marks are set, the warning reason otherwise.
async function saveMarks(
  issue: string,
  mode: CriteriaMode,
): Promise<string | null> {
  const mark = markers[mode];
  const body = await readIssueBody(issue);
  if (countCriteriaBoxes(body) === 0) {
    console.log(`no acceptance criteria in #${issue} — issue unchanged`);
    return null;
  }
  let change = mark(body);
  if (change.changed === 0) {
    console.log(`acceptance criteria: ${unchangedWord[mode]} in #${issue}`);
    return null;
  }
  for (let write = 1; write <= maxWrites; write += 1) {
    await writeIssueBody(issue, change.body);
    const readBack = mark(await readIssueBody(issue));
    if (readBack.changed === 0) {
      console.log(
        `acceptance criteria: ${doneWord[mode]} ${change.changed} boxes in #${issue}`,
      );
      return null;
    }
    change = readBack;
  }
  return staleReason;
}

// Returns a warning line instead of throwing: a failed save never fails
// verify. Never prints body content.
export async function saveCriteriaTicks(
  issue: number,
  mode: CriteriaMode,
): Promise<string | null> {
  const warning = (reason: string): string =>
    `WARN acceptance criteria not ${doneWord[mode]} — ${reason}; rerun: ${rerunCommand(mode, issue)}`;
  try {
    const reason = await saveMarks(issueArgument(issue), mode);
    return reason === null ? null : warning(reason);
  } catch (error) {
    return warning(firstLine(errorMessage(error)));
  }
}
