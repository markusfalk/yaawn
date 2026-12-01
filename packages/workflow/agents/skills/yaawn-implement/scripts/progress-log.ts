import { progressPath } from '../../../lib/yaawn-paths.js';
import {
  checkedStepCount,
  parseUncheckedSteps,
  progressLines,
} from '../../../lib/yaawn-progress.js';
import {
  maxSessionFileBytes,
  readSessionFile,
  writeReportFile,
} from './session-files.js';

// Reads the progress log a session writes: which steps are checked, and
// which step the next implement chunk works. What counts as a step is
// defined once, in lib/yaawn-progress.ts.
export { checkedStepCount, parseUncheckedSteps };

const maxChunkStepLength = 500;
const firstChunkStep =
  'No progress log exists yet: create it, then work its first unchecked step.';
const fixStepPattern = /^\s*- \[( |x)\] (Fix (\d+)\b.*)$/;
const fixStepTextPattern = /^Fix \d+\b/;
const blockingFixStepPattern = /^Fix \d+ — blocking —/;
const verificationFixesHeading = '## Verification fixes';
const sectionHeadingPattern = /^## /;

function isControlCharacter(character: string): boolean {
  const code = character.codePointAt(0) ?? 0;
  return code < 0x20 || (code >= 0x7f && code <= 0x9f);
}

// The step text comes from a log a --yolo session wrote: it is embedded as
// data only — single line, no control, bidi, or zero-width characters, no
// backticks that could close the prompt's fence, and capped in length.
export function sanitizeStepText(step: string): string {
  const cleaned = [...step]
    .map((character) => (isControlCharacter(character) ? ' ' : character))
    .join('')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '')
    .replaceAll('`', "'")
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > maxChunkStepLength
    ? `${cleaned.slice(0, maxChunkStepLength)}…`
    : cleaned;
}

export function readProgressLog(issue: number): string | null {
  try {
    return readSessionFile(progressPath(issue), maxSessionFileBytes);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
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

// "Step <n> — <text>" with a step number the step marker accepts.
const numberedStepPattern = /^Step ([1-9]\d{0,8})(?:\s*[—–:-]\s*|\s+)(\S.*)$/u;

// The step and text a chunk's step marker carries; the launcher's bullet puts
// the number in front. The number travels only in the step field: a step that
// names its own number gives that number and the text after it, any other —
// a fix step included — the chunk's number and its whole text.
export interface ChunkStep {
  step: number;
  text: string;
}

export function chunkStep(chunk: ImplementChunk): ChunkStep {
  if (chunk.step === firstChunkStep) return { step: chunk.index, text: 'creating the progress log' };
  const numbered = numberedStepPattern.exec(chunk.step);
  if (numbered === null) return { step: chunk.index, text: chunk.step };
  return { step: Number(numbered[1]), text: numbered[2] };
}

export function madeProgress(before: string | null, after: string | null): boolean {
  if (after === null) return false;
  return checkedStepCount(after) > checkedStepCount(before ?? '');
}

// The open steps the implement stage finds when the lane starts: whether it
// has work, and whether a plan step is among it rather than only the fix
// steps a stopped fix turn left open. A missing log is a lane whose plan
// steps all lie ahead.
export interface OpenWork {
  open: boolean;
  planStep: boolean;
}

export function openWorkOf(progressLog: string | null): OpenWork {
  if (progressLog === null) return { open: true, planStep: true };
  const open = parseUncheckedSteps(progressLog);
  return {
    open: open.length > 0,
    planStep: open.some((step) => !fixStepTextPattern.test(step)),
  };
}

// One fix-step line: its number, whether it is checked, and its text.
interface FixStep {
  number: number;
  checked: boolean;
  step: string;
}

function fixSteps(progressLog: string): FixStep[] {
  return progressLines(progressLog).flatMap((line) => {
    const match = fixStepPattern.exec(line);
    return match === null
      ? []
      : [{ number: Number(match[3]), checked: match[1] === 'x', step: match[2].trim() }];
  });
}

// How many fix-step lines each number has; taken before a fix turn, it
// tells the turn's new lines from the lines of earlier turns.
export type FixStepCounts = ReadonlyMap<number, number>;

export function fixStepCounts(progressLog: string): FixStepCounts {
  return fixSteps(progressLog).reduce(
    (counts, { number }) => counts.set(number, (counts.get(number) ?? 0) + 1),
    new Map<number, number>(),
  );
}

// How many fix-step lines each of <numbers> has, in their order. Stored with
// a reviewed turn before its fix starts, they tell the turn's own lines from
// earlier turns' — also when a relaunch continues the fix after a session
// of the turn already wrote its lines.
export function fixLinesOf(progressLog: string, numbers: number[]): number[] {
  const counts = fixStepCounts(progressLog);
  return numbers.map((number) => counts.get(number) ?? 0);
}

// The counts <fixLinesOf> took, keyed by finding number again.
export function fixStepCountsOf(numbers: number[], lines: number[]): FixStepCounts {
  return new Map(numbers.map((number, index) => [number, lines[index] ?? 0]));
}

// The latest fix-step line of <number> written after <before> counted its
// lines, or null when the turn wrote none for it.
function latestFixStep(
  steps: FixStep[],
  number: number,
  before: FixStepCounts,
): FixStep | null {
  const lines = steps.filter((step) => step.number === number);
  return lines.length > (before.get(number) ?? 0) ? (lines.at(-1) ?? null) : null;
}

const noFixSteps: FixStepCounts = new Map();

// The first of <numbers> whose latest fix-step line is not checked: its open
// line, or a step that names it missing when the log has no line for it
// past <before> — a fix session that never wrote its fix step has not
// worked the finding, and a reopened finding needs a new line (Design
// Decision 36).
export function firstOpenFix(
  progressLog: string,
  numbers: number[],
  before: FixStepCounts = noFixSteps,
): string | null {
  const steps = fixSteps(progressLog);
  const open = numbers
    .map((number) => ({ number, latest: latestFixStep(steps, number, before) }))
    .find(({ latest }) => latest === null || !latest.checked);
  if (open === undefined) return null;
  return open.latest?.step ?? `Fix ${open.number} — missing from the progress log`;
}

// The open line of the first of <numbers> whose latest fix-step line is
// open and blocking, or null: the non-blocking pass never starts while one
// is left.
export function firstUncheckedBlockingFix(
  progressLog: string,
  numbers: number[],
): string | null {
  const steps = fixSteps(progressLog);
  const open = numbers
    .map((number) => latestFixStep(steps, number, noFixSteps))
    .find(
      (latest) =>
        latest !== null && !latest.checked && blockingFixStepPattern.test(latest.step),
    );
  return open?.step ?? null;
}

function changedFilesNote(fix: number, files: string[]): string {
  const list = files.length
    ? files.map((file) => `\`${sanitizeStepText(file)}\``).join(', ')
    : 'none';
  return `- verify-fix-${fix} — changed files (recorded by the run): ${list}`;
}

function withVerificationFixesSection(lines: string[]): string[] {
  if (lines.includes(verificationFixesHeading)) return lines;
  const body = lines.join('\n').trimEnd();
  const prefix = body === '' ? [] : [...body.split('\n'), ''];
  return [...prefix, verificationFixesHeading, ''];
}

function trimTrailingBlankLines(lines: string[]): string[] {
  let end = lines.length;
  while (end > 0 && lines[end - 1].trim() === '') end -= 1;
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
  const following = next === -1 ? [] : ['', ...lines.slice(next)];
  return [
    ...lines.slice(0, start + 1),
    ...(body.length ? body : ['']),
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
  const lines = progressLines(readProgressLog(issue) ?? '');
  const updated = insertAtSectionEnd(
    withVerificationFixesSection(lines),
    changedFilesNote(fix, files),
  );
  writeReportFile(progressPath(issue), `${updated.join('\n').trimEnd()}\n`);
}
