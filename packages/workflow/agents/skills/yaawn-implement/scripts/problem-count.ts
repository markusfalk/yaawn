import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
} from 'node:fs';
import { stripVTControlCharacters } from 'node:util';

// Counts the problems a failing verification command reports in its log, so
// the verify stage sees progress when the same command fails with fewer
// problems. Known summaries come first (test runners' failed counts, ESLint
// "N problems", tsc "Found N errors", and similar), added up across the log;
// a log without one counts its lines with an error or fail marker.
//
// The log is untrusted text: only its last maxLogBytes are read, summaries
// are looked for only in short lines, and every pattern runs in linear time.

const maxLogBytes = 16 * 1024 * 1024;
const maxSummaryLineLength = 500;

type LineCount = (line: string) => number | null;

const firstNumber =
  (pattern: RegExp): LineCount =>
  (line) => {
    const match = pattern.exec(line);
    return match ? Number(match[1]) : null;
  };

const sum = (counts: number[]): number =>
  counts.reduce((total, count) => total + count, 0);

// pytest: "==== 2 failed, 3 passed, 1 error in 0.50s ====" counts failed
// tests and errors; a section header like "==== FAILURES ====" counts none.
const pytestSummary: LineCount = (line) => {
  const trimmed = line.trim();
  if (!trimmed.startsWith('=') || !trimmed.endsWith('=')) return null;
  const counts = [...trimmed.matchAll(/(\d+) (?:failed|errors?)\b/g)].map(
    ([, count]) => Number(count),
  );
  return counts.length > 0 ? sum(counts) : null;
};

const summaryCounts: readonly LineCount[] = [
  pytestSummary,
  // vitest "Tests  4 failed | 10 passed", jest "Tests:  2 failed, 5 passed"
  firstNumber(/^\s*Tests:?\s+(\d+) failed\b/),
  // ESLint, Stylelint "✖ 7 problems (5 errors, 2 warnings)"
  firstNumber(/^\s*[✖✗×]\s*(\d+) problems?\b/),
  // tsc "Found 8 errors in 3 files.", mypy, ruff
  firstNumber(/^\s*Found (\d+) errors?\b/),
  // node:test TAP "# fail 5" and spec reporter "ℹ fail 6"
  firstNumber(/^\s*(?:#|ℹ) fail (\d+)\s*$/),
  // cargo "test result: FAILED. 7 passed; 2 failed;"
  firstNumber(/^\s*test result: FAILED\. \d+ passed; (\d+) failed\b/),
  // Prettier "[warn] Code style issues found in 4 files."
  firstNumber(/^\s*\[warn\] Code style issues found in (\d+) files?\b/),
  // mocha "3 failing", Playwright "2 failed", pytest -q "2 failed, 1 passed"
  firstNumber(/^\s*(\d+) (?:failing|failed)\b/),
];

const summaryCount = (line: string): number | null =>
  line.length > maxSummaryLineLength
    ? null
    : summaryCounts.reduce<number | null>(
        (found, count) => found ?? count(line),
        null,
      );

const problemMarker = /\b(?:errors?|fail(?:s|ed|ures?|ing)?)\b|ERR!/i;

export function countProblems(log: string): number {
  const lines = stripVTControlCharacters(log).split(/\r\n?|\n/);
  const summaries = lines
    .map(summaryCount)
    .filter((count): count is number => count !== null);
  return summaries.length > 0
    ? sum(summaries)
    : lines.filter((line) => problemMarker.test(line)).length;
}

// Reads at most the last maxLogBytes of a regular file; a symlink at the
// path is never followed.
export function readLogTail(path: string): string {
  if (!lstatSync(path).isFile()) throw new Error(`${path} is not a regular file`);
  const descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const { size } = fstatSync(descriptor);
    const length = Math.min(size, maxLogBytes);
    const buffer = Buffer.alloc(length);
    const read = readSync(descriptor, buffer, 0, length, size - length);
    return buffer.toString('utf-8', 0, read);
  } finally {
    closeSync(descriptor);
  }
}

// Null when the log cannot be read: no count, so no progress is claimed
// from it (fail closed).
export function countLogProblems(path: string): number | null {
  try {
    return countProblems(readLogTail(path));
  } catch {
    return null;
  }
}
