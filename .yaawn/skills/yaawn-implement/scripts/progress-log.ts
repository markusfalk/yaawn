import { progressPath } from "../../../lib/yaawn-paths.js";
import {
  maxSessionFileBytes,
  readSessionFile,
  writeReportFile,
} from "./session-files.js";

// Reads the progress log a session writes: which steps are checked, and
// which step the next implement chunk works.

const maxChunkStepLength = 500;
const firstChunkStep =
  "No progress log exists yet: create it, then work its first unchecked step.";
const uncheckedStepPattern = /^\s*- \[ \] (.*)$/;
const checkedStepPattern = /^\s*- \[x\]/;
const uncheckedBlockingFixPattern = /^\s*- \[ \] Fix \d+ — blocking —/m;
const verificationFixesHeading = "## Verification fixes";
const sectionHeadingPattern = /^## /;

function progressLines(progressLog: string): string[] {
  return progressLog.replace(/\r\n/g, "\n").split("\n");
}

export function parseUncheckedSteps(progressLog: string): string[] {
  return progressLines(progressLog)
    .map((line) => uncheckedStepPattern.exec(line)?.[1].trim())
    .filter((step): step is string => step !== undefined && step !== "");
}

export function checkedStepCount(progressLog: string): number {
  return progressLines(progressLog).filter((line) =>
    checkedStepPattern.test(line),
  ).length;
}

function isControlCharacter(character: string): boolean {
  const code = character.codePointAt(0) ?? 0;
  return code < 0x20 || (code >= 0x7f && code <= 0x9f);
}

// The step text comes from a log a --yolo session wrote: it is embedded as
// data only — single line, no control, bidi, or zero-width characters, no
// backticks that could close the prompt's fence, and capped in length.
export function sanitizeStepText(step: string): string {
  const cleaned = [...step]
    .map((character) => (isControlCharacter(character) ? " " : character))
    .join("")
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "")
    .replaceAll("`", "'")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > maxChunkStepLength
    ? `${cleaned.slice(0, maxChunkStepLength)}…`
    : cleaned;
}

export function readProgressLog(issue: number): string | null {
  try {
    return readSessionFile(progressPath(issue), maxSessionFileBytes);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export interface ImplementChunk {
  index: number;
  step: string;
}

// Numbered by the steps already checked, so a resumed run never overwrites
// an earlier chunk's transcript.
export function nextChunk(progressLog: string | null): ImplementChunk | null {
  if (progressLog === null) return { index: 1, step: firstChunkStep };
  const [step] = parseUncheckedSteps(progressLog);
  if (step === undefined) return null;
  return {
    index: checkedStepCount(progressLog) + 1,
    step: sanitizeStepText(step),
  };
}

export function madeProgress(before: string | null, after: string | null): boolean {
  if (after === null) return false;
  return checkedStepCount(after) > checkedStepCount(before ?? "");
}

export function hasUncheckedBlockingFix(issue: number): boolean {
  const progressLog = readProgressLog(issue);
  return (
    progressLog !== null && uncheckedBlockingFixPattern.test(progressLog)
  );
}

function changedFilesNote(fix: number, files: string[]): string {
  const list = files.length
    ? files.map((file) => `\`${sanitizeStepText(file)}\``).join(", ")
    : "none";
  return `- verify-fix-${fix} — changed files (recorded by the run): ${list}`;
}

function withVerificationFixesSection(lines: string[]): string[] {
  if (lines.includes(verificationFixesHeading)) return lines;
  const body = lines.join("\n").trimEnd();
  const prefix = body === "" ? [] : [...body.split("\n"), ""];
  return [...prefix, verificationFixesHeading, ""];
}

function trimTrailingBlankLines(lines: string[]): string[] {
  let end = lines.length;
  while (end > 0 && lines[end - 1].trim() === "") end -= 1;
  return lines.slice(0, end);
}

// The note goes after the section's last line, before the next "## "
// heading or the end of the log. A plain bullet, never a checkbox, so it
// cannot change which steps count as done.
function insertAtSectionEnd(lines: string[], note: string): string[] {
  const start = lines.indexOf(verificationFixesHeading);
  const next = lines.findIndex(
    (line, index) => index > start && sectionHeadingPattern.test(line),
  );
  const body = trimTrailingBlankLines(
    lines.slice(start + 1, next === -1 ? lines.length : next),
  );
  const following = next === -1 ? [] : ["", ...lines.slice(next)];
  return [
    ...lines.slice(0, start + 1),
    ...(body.length ? body : [""]),
    note,
    ...following,
  ];
}

// Records which files a verification fix session changed, as seen by the
// run's own snapshots — independent of what the session wrote itself.
export function appendVerificationFixFiles(
  issue: number,
  fix: number,
  files: string[],
): void {
  const lines = progressLines(readProgressLog(issue) ?? "");
  const updated = insertAtSectionEnd(
    withVerificationFixesSection(lines),
    changedFilesNote(fix, files),
  );
  writeReportFile(progressPath(issue), `${updated.join("\n").trimEnd()}\n`);
}
