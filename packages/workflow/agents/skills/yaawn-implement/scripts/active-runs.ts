import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { type Lane, laneIssueNumbers } from './groups.js';
import { toIssueNumber } from './launch-request.js';

// Finds other overnight runs that are still active, so a launch never
// races one over the same lanes.

export interface ActiveRun {
  pid: number;
  tokens: string[];
}

const pgrepNoMatch = 1;
const execFileAsync = promisify(execFile);

export async function output(command: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync(command, args, { encoding: 'utf-8' });
  return stdout;
}

async function parentPid(pid: number): Promise<number> {
  try {
    const parent = Number(
      (await output('ps', ['-o', 'ppid=', '-p', String(pid)])).trim(),
    );
    return Number.isSafeInteger(parent) ? parent : 0;
  } catch {
    return 0;
  }
}

// npx and tsx start this orchestrator through parent processes whose command
// lines match the run pattern too; none of them is another run.
async function ownProcessChain(): Promise<Set<number>> {
  const chain = new Set<number>();
  for (
    let pid = process.pid;
    pid > 1 && !chain.has(pid);
    pid = await parentPid(pid)
  ) {
    chain.add(pid);
  }
  return chain;
}

async function matchingPids(pattern: string): Promise<number[]> {
  try {
    return (await output('pgrep', ['-f', pattern]))
      .split('\n')
      .filter(Boolean)
      .map(Number);
  } catch (error) {
    if ((error as { code?: unknown }).code === pgrepNoMatch) return [];
    throw error;
  }
}

const runCommandMarker = 'yaawn-implement/scripts/overnight.ts run';

async function commandLine(pid: number): Promise<string> {
  try {
    return (await output('ps', ['-o', 'args=', '-p', String(pid)])).trim();
  } catch {
    return '';
  }
}

function runArguments(args: string): string[] {
  const markerIndex = args.indexOf(runCommandMarker);
  if (markerIndex === -1) return [];
  return args
    .slice(markerIndex + runCommandMarker.length)
    .split(/\s+/)
    .filter(Boolean);
}

// The values after --max-parallel and --agent are not issues.
function runIssueArguments(tokens: string[]): number[] {
  return tokens
    .filter(
      (token, index) =>
        !['--max-parallel', '--agent'].includes(tokens[index - 1]),
    )
    .map(toIssueNumber)
    .filter((value): value is number => value !== null);
}

// Read before the lanes are known, so it can run alongside the other checks.
export async function otherActiveRuns(): Promise<ActiveRun[]> {
  const [ownChain, pids] = await Promise.all([
    ownProcessChain(),
    matchingPids(runCommandMarker),
  ]);
  return Promise.all(
    pids
      .filter((pid) => !ownChain.has(pid))
      .map(async (pid) => ({
        pid,
        tokens: runArguments(await commandLine(pid)),
      })),
  );
}

// A --ready run's lanes are not on its command line, so it conflicts with every lane.
function otherRunFailures(
  { pid, tokens }: ActiveRun,
  laneIssues: number[],
): string[] {
  if (tokens.includes('--ready'))
    return [`overnight --ready run already active (pid ${pid})`];
  const activeIssues = runIssueArguments(tokens);
  return laneIssues
    .filter((issue) => activeIssues.includes(issue))
    .map((issue) => `overnight run already active for #${issue}`);
}

export function activeRunFailures(lanes: Lane[], activeRuns: ActiveRun[]): string[] {
  const laneIssues = [...new Set(lanes.flatMap(laneIssueNumbers))];
  const failures = activeRuns.flatMap((run) =>
    otherRunFailures(run, laneIssues),
  );
  return [...new Set(failures)];
}
