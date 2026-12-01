import { type ChildProcess, spawn } from 'node:child_process';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { errorMessage } from '../../../lib/yaawn-errors.js';
import { drainOutput } from '../../../lib/yaawn-processes.js';
import { withoutControlCharacters } from '../../../lib/yaawn-step-push.js';
import { mainCopy } from '../../../lib/yaawn-worktrees.js';
import { stillBehindLine } from './issue-worktree.js';
import type { LaneRun } from './parallel.js';

// The lane-start update: before a lane is spawned, the main copy's
// `issue-worktree.ts <issue> --update --step implement --unattended` brings
// the lane's worktree up to date with the remote main in a child process of
// its own. The lane starts whatever the update returns; its `main:` lines
// join the lane's result.

export interface LaneUpdate {
  code: number | null;
  stdout: string;
  stderr: string;
  // Why the update could not run at all.
  failure?: string;
  // Set when stdout passed maxOutputBytes: the lines after the cut are lost.
  stdoutCut?: true;
}

const issueWorktreeScript = '.yaawn/skills/yaawn-implement/scripts/issue-worktree.ts';

// The main copy's script, never the worktree's: the worktree's code is what
// the update is about to change.
export function laneUpdateArgs(issue: number, mainCopyDir: string): string[] {
  return [
    'tsx',
    path.resolve(mainCopyDir, issueWorktreeScript),
    String(issue),
    '--update',
    '--step',
    'implement',
    '--unattended',
  ];
}

// The child's output is untrusted: it lands in the lane's result, which the
// agent posts. Control characters go, and every line and the count are capped;
// what a cap drops is counted in one line, never dropped silently.
const maxLineLength = 500;
const maxReasonLength = 300;
const maxLines = 50;

// Collects at most maxOutputBytes of a stream and drops the rest, so a
// runaway child cannot fill the launcher's memory.
const maxOutputBytes = 64 * 1024;

const cleaned = (line: string, limit: number): string =>
  withoutControlCharacters(line).trim().slice(0, limit);

const linesOf = (text: string): string[] =>
  text.split('\n').map((line) => cleaned(line, maxLineLength)).filter(Boolean);

const isMainLine = (line: string): boolean => line.startsWith('main: ');

export const isStillBehindLine = (line: string): boolean => line.startsWith('main: still behind');

const failPrefix = 'FAIL ';

const exitReason = (code: number | null): string =>
  code === null
    ? 'lane-start update ended without an exit code'
    : `lane-start update exited with code ${code}`;

// The most specific reason the update names: why it could not start, its
// last FAIL line, its last error line, or else its exit code.
function failedUpdateWhy(update: LaneUpdate): string {
  const failLine = linesOf(update.stdout)
    .filter((line) => line.startsWith(failPrefix))
    .at(-1)
    ?.slice(failPrefix.length);
  const reason =
    update.failure ?? failLine ?? linesOf(update.stderr).at(-1) ?? exitReason(update.code);
  return cleaned(reason, maxReasonLength);
}

const fileCount = (count: number): string => (count === 1 ? '1 more settled file' : `${count} more settled files`);

const cutCount = (omitted: number): string =>
  omitted === 0 ? 'more settled files' : `at least ${fileCount(omitted)}`;

// The line that stands for the main lines a cap dropped, or null when none
// was; every settled file stays listed in the merge commit's message.
function omittedLine(omitted: number, cut: boolean): string | null {
  if (cut)
    return `main: … ${cutCount(omitted)} not listed — the update's output passed ${maxOutputBytes / 1024} KiB; the merge commit lists every settled file`;
  return omitted === 0
    ? null
    : `main: … ${fileCount(omitted)} not listed — the merge commit lists every settled file`;
}

export function laneUpdateLines(update: LaneUpdate): string[] {
  const lines = linesOf(update.stdout).filter(isMainLine);
  const listed = lines.slice(0, maxLines);
  const omitted = omittedLine(lines.length - listed.length, update.stdoutCut === true);
  const reported = omitted === null ? listed : [...listed, omitted];
  if (update.code === 0 || listed.some(isStillBehindLine)) return reported;
  return [...reported, stillBehindLine(undefined, failedUpdateWhy(update))];
}

interface BoundedOutput {
  text: string;
  cut: boolean;
}

// A cut stream keeps only its complete lines: a line cut short could name
// a file that is not the one settled.
const completeLines = (text: string): string => text.slice(0, text.lastIndexOf('\n') + 1);

function boundedOutput(stream: Readable | null): () => BoundedOutput {
  const chunks: Buffer[] = [];
  let size = 0;
  let cut = false;
  stream?.on('data', (chunk: Buffer) => {
    const kept = chunk.subarray(0, Math.max(0, maxOutputBytes - size));
    cut ||= kept.length < chunk.length;
    chunks.push(kept);
    size += kept.length;
  });
  return () => {
    const text = Buffer.concat(chunks).toString('utf-8');
    return { text: cut ? completeLines(text) : text, cut };
  };
}

// The update children, each leading a process group of its own, with the
// lane each one updates.
const groupLeaders = new WeakMap<ChildProcess, LaneRun>();

// True for an update child: a shutdown stops and awaits its whole group —
// npx, tsx, and the update itself — never only the npx wrapper.
export const leadsProcessGroup = (child: ChildProcess): boolean =>
  groupLeaders.has(child);

// The lane an update child updates; undefined for any other child.
export const updatedRunOf = (child: ChildProcess): LaneRun | undefined =>
  groupLeaders.get(child);

// No shell: the arguments go to npx as an array. Detached, so the child
// leads a process group the launcher can stop as a whole.
function startUpdate(run: LaneRun, mainCopyDir: string): ChildProcess {
  const child = spawn('npx', laneUpdateArgs(run.lane.issue, mainCopyDir), {
    cwd: mainCopyDir,
    detached: true,
    env: { ...process.env, NO_COLOR: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  groupLeaders.set(child, run);
  return child;
}

const notStarted = (error: unknown): LaneUpdate => ({
  code: null,
  stdout: '',
  stderr: '',
  failure: errorMessage(error),
});

// Never rejects. The child joins the lane children while it runs, so a
// shutdown signal stops its group with the lanes and awaits it.
export function updateLane(
  run: LaneRun,
  children: Set<ChildProcess>,
  mainCopyOf: () => string = mainCopy,
): Promise<LaneUpdate> {
  let child: ChildProcess;
  try {
    child = startUpdate(run, mainCopyOf());
  } catch (error) {
    return Promise.resolve(notStarted(error));
  }
  return new Promise((resolve) => {
    children.add(child);
    const stdout = boundedOutput(child.stdout);
    const stderr = boundedOutput(child.stderr);
    let settled = false;
    const settle = (code: number | null, failure?: string): void => {
      if (settled) return;
      settled = true;
      children.delete(child);
      const out = stdout();
      resolve({
        code,
        stdout: out.text,
        stderr: stderr().text,
        ...(failure ? { failure } : {}),
        ...(out.cut ? { stdoutCut: true as const } : {}),
      });
    };
    child.on('error', (error) => settle(null, error.message));
    child.on('exit', (code) => {
      void drainOutput(child).then(() => settle(code));
    });
  });
}
