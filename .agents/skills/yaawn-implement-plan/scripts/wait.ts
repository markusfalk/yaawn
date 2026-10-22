import { execFile } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { type LaunchRequest, parseLaunchRequest } from "./parallel.js";
import {
  type StageLabel,
  STAGES,
  laneStartedLabel,
  runningResult,
  stoppedResult,
} from "./stages.js";
import { plansDir, progressPath, resultPath } from "./targets.js";
import { branchName, branchWorktreeFromPorcelain } from "./worktrees.js";

// `overnight.ts wait <args>` blocks while a matching `overnight.ts run` is
// alive, for at most waitBoundMs, then prints one progress line per lane.

export const exitCodeRunEnded = 0;
export const exitCodeWaitError = 1;
export const exitCodeStillRunning = 2;

export const waitBoundMs = 9 * 60 * 1000;
const pollIntervalMs = 10 * 1000;
const processListMaxBuffer = 16 * 1024 * 1024;
const runCommandMarker = "yaawn-implement-plan/scripts/overnight.ts run";
const optionsWithValue = ["--max-parallel", "--agent"];
const issuePattern = /^\d+$/;
const resultFilePattern = /^yaawn-(\d+)-overnight-result\.md$/;
const stageLabels: StageLabel[] = [...STAGES, laneStartedLabel];
const doneStepPattern = /^\s*- \[[xX]\]/gm;
const openStepPattern = /^\s*- \[ \]/gm;

export interface WaitDependencies {
  listProcesses(): Promise<string[]>;
  listWorktrees(): Promise<string>;
  listPlanFiles(): string[];
  readFile(file: string): string | null;
  now(): number;
  sleep(ms: number): Promise<void>;
  print(line: string): void;
}

export interface StepCount {
  done: number;
  total: number;
}

export function parseWaitRequest(args: string[]): LaunchRequest {
  return parseLaunchRequest(args);
}

// --- process matching

// The command line is untrusted text; only the tokens after the run marker count.
export function runTokens(commandLine: string): string[] | null {
  const markerIndex = commandLine.indexOf(runCommandMarker);
  if (markerIndex === -1) return null;
  const rest = commandLine.slice(markerIndex + runCommandMarker.length);
  if (rest !== "" && !/^\s/.test(rest)) return null;
  return rest.split(/\s+/).filter(Boolean);
}

// The values after --max-parallel and --agent are not issues.
export function runIssues(tokens: string[]): number[] {
  return tokens
    .filter(
      (token, index) =>
        issuePattern.test(token) &&
        !optionsWithValue.includes(tokens[index - 1]),
    )
    .map(Number);
}

export function matchesRun(commandLine: string, laneIssues: number[]): boolean {
  const tokens = runTokens(commandLine);
  if (tokens === null) return false;
  if (tokens.includes("--ready")) return true;
  return runIssues(tokens).some((issue) => laneIssues.includes(issue));
}

// --- progress

export function countSteps(progress: string): StepCount | null {
  const done = progress.match(doneStepPattern)?.length ?? 0;
  const total = done + (progress.match(openStepPattern)?.length ?? 0);
  return total === 0 ? null : { done, total };
}

// Reads only the result's own markers, so free text in it is never echoed.
export function laneStatus(issue: number, result: string | null): string {
  if (result === null) return "not started";
  const stage = stageLabels.find((label) =>
    result.includes(runningResult(issue, label)),
  );
  if (stage !== undefined) return `stage ${stage}`;
  const stopped = stageLabels.find((label) =>
    result.includes(stoppedResult(issue, label)),
  );
  return stopped === undefined ? "ended" : `stopped in ${stopped}`;
}

export function progressLine(
  issue: number,
  status: string,
  steps: StepCount | null,
): string {
  const stepPart = steps === null ? "" : `, ${steps.done}/${steps.total} steps done`;
  return `#${issue} — ${status}${stepPart}`;
}

// A --ready run's lanes are not on its command line; its live result files name them.
export function readyLanesFrom(
  planFiles: string[],
  readFile: (file: string) => string | null,
): number[] {
  return planFiles
    .map((file) => resultFilePattern.exec(file)?.[1])
    .filter((issue): issue is string => issue !== undefined)
    .map(Number)
    .filter((issue) =>
      readFile(resultPath(issue))?.includes(`#${issue} running — stage`),
    )
    .sort((left, right) => left - right);
}

export class RunWaiter {
  constructor(private readonly dependencies: WaitDependencies) {}

  async wait(request: LaunchRequest): Promise<number> {
    try {
      const lanes = this.lanes(request);
      const ended = await this.waitUntilEndedOrBound(lanes);
      await this.printProgress(lanes);
      return ended ? exitCodeRunEnded : exitCodeStillRunning;
    } catch (error) {
      this.dependencies.print(`wait failed: ${errorMessage(error)}`);
      return exitCodeWaitError;
    }
  }

  private lanes(request: LaunchRequest): number[] {
    if (!request.ready) return request.issues;
    const { listPlanFiles, readFile } = this.dependencies;
    return readyLanesFrom(listPlanFiles(), readFile);
  }

  // A listing error throws, so it is never mistaken for "the run ended".
  private async waitUntilEndedOrBound(lanes: number[]): Promise<boolean> {
    const { now, sleep } = this.dependencies;
    const deadline = now() + waitBoundMs;
    while (await this.isRunActive(lanes)) {
      const remaining = deadline - now();
      if (remaining <= 0) return false;
      await sleep(Math.min(pollIntervalMs, remaining));
    }
    return true;
  }

  private async isRunActive(lanes: number[]): Promise<boolean> {
    const commandLines = await this.dependencies.listProcesses();
    return commandLines.some((commandLine) => matchesRun(commandLine, lanes));
  }

  private async printProgress(lanes: number[]): Promise<void> {
    const porcelain = await this.dependencies.listWorktrees();
    lanes
      .map((issue) => this.laneLine(issue, porcelain))
      .forEach((line) => this.dependencies.print(line));
  }

  private laneLine(issue: number, porcelain: string): string {
    const { readFile } = this.dependencies;
    const status = laneStatus(issue, readFile(resultPath(issue)));
    const worktree = branchWorktreeFromPorcelain(porcelain, branchName(issue));
    const progress =
      worktree === null ? null : readFile(path.join(worktree, progressPath(issue)));
    return progressLine(issue, status, progress === null ? null : countSteps(progress));
  }
}

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.split("\n")[0];
}

// --- node defaults

const execFileAsync = promisify(execFile);

// Spawned with an argument array, never through a shell; -ww keeps long
// command lines whole.
async function listProcesses(): Promise<string[]> {
  const { stdout } = await execFileAsync("ps", ["-A", "-ww", "-o", "args="], {
    encoding: "utf-8",
    maxBuffer: processListMaxBuffer,
  });
  return stdout.split("\n").filter(Boolean);
}

async function listWorktrees(): Promise<string> {
  const { stdout } = await execFileAsync(
    "git",
    ["worktree", "list", "--porcelain"],
    { encoding: "utf-8" },
  );
  return stdout;
}

function listPlanFiles(): string[] {
  return existsSync(plansDir) ? readdirSync(plansDir) : [];
}

function readFile(file: string): string | null {
  return existsSync(file) ? readFileSync(file, "utf-8") : null;
}

export function nodeWaitDependencies(): WaitDependencies {
  return {
    listProcesses,
    listWorktrees,
    listPlanFiles,
    readFile,
    now: Date.now,
    sleep: (ms) => delay(ms),
    print: (line) => console.log(line),
  };
}

export function waitForRun(request: LaunchRequest): Promise<number> {
  return new RunWaiter(nodeWaitDependencies()).wait(request);
}
