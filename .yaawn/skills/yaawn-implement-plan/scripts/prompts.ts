import { readFileSync, writeFileSync } from "node:fs";
import { errorMessage } from "../../../lib/yaawn-errors.js";
import { fetchIssue } from "../../../lib/yaawn-issues.js";
import { sectionWithHeading } from "../../../lib/yaawn-markdown.js";
import { llmPlanPath } from "./session-files.js";
import type { SessionSpec } from "./session-specs.js";

// The prompt a session gets: its asset filled with real values, and the
// LLM plan file it reads.

const implementationPlanTitle = "Implementation Plan";
const acceptanceCriteriaTitle = "Acceptance Criteria";
const acceptanceCriteriaHeading = `## ${acceptanceCriteriaTitle}`;
const fencePattern = /^ {0,3}(```|~~~)/;
const listItemPattern = /^(\s*[-*+] (?:\[[ xX]\] )?)(\S.*)$/;
const thenCriterionPattern = /^\s*[-*+] (?:\[[ xX]\] )?\*\*then\*\*/i;

// Each **then** line is one criterion; a section without any counts each
// list item instead. /yaawn-verify-executed-plan numbers them the same way,
// so the AC-<n> labels the sessions map match the ones the gate checks.
export function numberedAcceptanceCriteria(body: string): string {
  const lines = sectionWithHeading(body, 2, acceptanceCriteriaTitle)
    .split("\n")
    .slice(1);
  let inFence = false;
  const listItems = lines.map((line) => {
    if (fencePattern.test(line)) inFence = !inFence;
    return !inFence && listItemPattern.test(line);
  });
  const hasThen = lines.some(
    (line, index) => listItems[index] && thenCriterionPattern.test(line),
  );
  let count = 0;
  const numbered = lines.map((line, index) => {
    if (!listItems[index]) return line;
    if (hasThen && !thenCriterionPattern.test(line)) return line;
    count += 1;
    return line.replace(listItemPattern, `$1**AC-${count}** $2`);
  });
  if (count === 0) return "";
  return [
    acceptanceCriteriaHeading,
    "",
    `Numbered by the overnight run: AC-1 to AC-${count}, in issue order. Map every one in the progress log.`,
    ...numbered,
  ]
    .join("\n")
    .trim();
}

// Fetched fresh right before the session starts, so answers written after
// the pre-flight are included.
async function writeLlmPlan(issue: number): Promise<void> {
  const { title, body } = await fetchIssue(issue);
  const sections = [
    sectionWithHeading(body, 2, implementationPlanTitle),
    numberedAcceptanceCriteria(body),
  ].filter((section) => section !== "");
  writeFileSync(
    llmPlanPath(issue),
    `# #${issue} — ${title}\n\n${sections.join("\n\n")}\n`,
  );
}

// Fetched fresh before every chunk, so answers written meanwhile are included.
export async function refreshLlmPlan(issue: number, tail: string[]): Promise<boolean> {
  try {
    await writeLlmPlan(issue);
    return true;
  } catch (error) {
    tail.push(`could not write ${llmPlanPath(issue)}: ${errorMessage(error)}`);
    return false;
  }
}

// A replacer function keeps "$&"-style patterns in values literal, and
// <target> is replaced before the spec's own placeholders, so placeholder
// text inside a value (e.g. a step copied from the progress log) stays
// literal.
export function fillPlaceholders(
  prompt: string,
  target: number,
  placeholders: Record<string, string> = {},
): string {
  const replacements: Record<string, string> = {
    "<target>": String(target),
    ...placeholders,
  };
  return Object.entries(replacements).reduce(
    (text, [placeholder, value]) => text.replaceAll(placeholder, () => value),
    prompt,
  );
}

export function buildPrompt(spec: SessionSpec): string {
  return fillPlaceholders(
    readFileSync(spec.promptPath, "utf-8"),
    spec.target.number,
    spec.placeholders,
  );
}
