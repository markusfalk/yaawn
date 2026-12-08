import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import { type BlockedIssue, issueRefs } from '../../../lib/yaawn-issues.js';

// Output helpers shared by the parallel launcher and the single lane: the
// failure tail of a process, the FAIL lines of a pre-flight, and the blocked
// lines of the issues it skips.

const failureTailLines = 20;
export const exitCodeTerminated = 143;

export function printFailures(failures: string[]): void {
  failures.forEach((failure) => console.log(`FAIL ${failure}`));
}

export function printLines(lines: string[]): void {
  lines.forEach((line) => console.log(line));
}

// A lane dropped before the walk-away banner; the other lanes still launch.
export const notLaunchedLine = (issue: number, why: string): string =>
  `#${issue} not launched — ${why}`;

// A wait instruction, never a failure: the issue keeps its ready label and a
// later launch picks it up once every blocker is closed.
export function blockedLine({ issue, openBlockers }: BlockedIssue): string {
  const blockers = issueRefs(openBlockers);
  const close = openBlockers.length === 1 ? 'closes' : 'close';
  return `#${issue} — blocked by open ${blockers} (picked up once ${blockers} ${close})`;
}

// One blocked line per skipped issue, then the chain view.
export function printBlocked(blocked: BlockedIssue[], chains: string[]): void {
  blocked.forEach((issue) => console.log(blockedLine(issue)));
  if (chains.length === 0) return;
  console.log('blocking chains:');
  chains.forEach((chain) => console.log(`  ${chain}`));
}

// The lanes of one run share one stdout, so a nested line that follows
// another lane's line first prints its own parent lines again. A lane never
// interrupts itself, so a single lane's layout stays as it is.
export interface LanePrinter {
  line: (issue: number, text: string) => void;
  nested: (issue: number, parents: string[], text: string) => void;
}

// One printer per run of lanes: it remembers the issue whose line the
// terminal shows last.
export function createLanePrinter(): LanePrinter {
  let lastIssue: number | undefined;
  const line = (issue: number, text: string): void => {
    lastIssue = issue;
    console.log(text);
  };
  const nested = (issue: number, parents: string[], text: string): void => {
    if (lastIssue !== issue) parents.forEach((parent) => console.log(parent));
    line(issue, text);
  };
  return { line, nested };
}

export interface TailLimits {
  readonly maxLines: number;
  readonly maxLineLength?: number;
}

export function keepTail(
  stream: Readable | null,
  tail: string[],
  limits: TailLimits = { maxLines: failureTailLines },
): void {
  if (!stream) return;
  createInterface({ input: stream }).on('line', (line) => {
    tail.push(line.slice(0, limits.maxLineLength));
    if (tail.length > limits.maxLines) tail.shift();
  });
}

function codeBlock(lines: string[]): string {
  const longestBacktickRun = Math.max(
    0,
    ...lines
      .flatMap((line) => line.match(/`+/g) ?? [])
      .map((run) => run.length),
  );
  const fence = '`'.repeat(Math.max(3, longestBacktickRun + 1));
  return [fence, ...lines, fence].join('\n');
}

export function failureLines(tail: string[]): string {
  return tail.length === 0
    ? 'no output captured'
    : `last ${tail.length} output lines:\n${codeBlock(tail)}`;
}
