import { createInterface as createPrompt } from "node:readline/promises";
import { setTimeout as delay } from "node:timers/promises";
import { agentNames } from "../../../lib/yaawn-agents.js";
import { errorMessage } from "../../../lib/yaawn-errors.js";
import {
  type LeftoverSession,
  findLeftoverAgentSessions,
  isProcessAlive,
  killProcessGroupByPid,
} from "../../../lib/yaawn-processes.js";
import { printFailures } from "./lane-output.js";
import { type TitledLane, laneWorktreeAndBranchFor } from "./lanes.js";

// Agent sessions a previous run left running in the lane worktrees.

const leftoverStopTimeoutMs = 5000;
const leftoverPollIntervalMs = 250;

// Paths come from the process table: control characters are replaced so
// a crafted directory name cannot rewrite the terminal.
const printable = (text: string): string =>
  // eslint-disable-next-line no-control-regex -- matches the C0/C1 control characters a crafted path could use to rewrite the terminal
  text.replace(/[\u0000-\u001f\u007f-\u009f]/g, "?");

function describeLeftover(session: LeftoverSession): string {
  const cwd = session.cwd === null ? "unreadable" : printable(session.cwd);
  const worktree = session.worktree ?? "unknown";
  return `  pid ${session.pid} — ${session.agent}, cwd ${cwd}, worktree ${worktree}`;
}

function printLeftovers(sessions: LeftoverSession[]): void {
  console.log(
    "--- agent sessions from a previous run are still running in the lane worktrees (an unreadable working directory counts, to fail closed)",
  );
  sessions.map(describeLeftover).forEach((line) => console.log(line));
}

async function scannedLeftovers(
  lanes: TitledLane[],
): Promise<LeftoverSession[] | null> {
  const worktrees = lanes.map((lane) => laneWorktreeAndBranchFor(lane).path);
  try {
    return await findLeftoverAgentSessions(worktrees, agentNames);
  } catch (error) {
    printFailures([
      `could not check for leftover agent sessions: ${errorMessage(error)}`,
    ]);
    return null;
  }
}

// Anything but an explicit "stop" refuses: the orchestrator never kills on
// its own, and never without a terminal to ask.
async function leftoverChoice(): Promise<"stop" | "refuse"> {
  if (!process.stdin.isTTY) {
    console.log(
      "no terminal to choose whether to stop them; refusing to start. Stop the sessions (or ask the human) before launching",
    );
    return "refuse";
  }
  const prompt = createPrompt({ input: process.stdin, output: process.stdout });
  try {
    const answer = await prompt.question(
      "stop them, or refuse to start? [stop/refuse] (default: refuse) ",
    );
    return /^stop( them)?$/i.test(answer.trim()) ? "stop" : "refuse";
  } finally {
    prompt.close();
  }
}

async function survivorsAfterStop(pids: number[]): Promise<number[]> {
  const deadline = Date.now() + leftoverStopTimeoutMs;
  let alive = pids.filter(isProcessAlive);
  while (alive.length > 0 && Date.now() < deadline) {
    await delay(leftoverPollIntervalMs);
    alive = alive.filter(isProcessAlive);
  }
  return alive;
}

function signalLeftovers(pids: number[]): string[] {
  return pids.flatMap((pid) => {
    try {
      killProcessGroupByPid(pid, "SIGTERM");
      return [];
    } catch (error) {
      return [`could not stop pid ${pid}: ${errorMessage(error)}`];
    }
  });
}

async function stoppedLeftovers(sessions: LeftoverSession[]): Promise<boolean> {
  const pids = sessions.map((session) => session.pid);
  const signalFailures = signalLeftovers(pids);
  const survivors = await survivorsAfterStop(pids);
  const failures = [
    ...signalFailures,
    ...survivors.map(
      (pid) =>
        `pid ${pid} still running ${leftoverStopTimeoutMs / 1000}s after SIGTERM — not starting`,
    ),
  ];
  printFailures(failures);
  if (failures.length > 0) return false;
  console.log("leftover agent sessions stopped");
  return true;
}

// Runs after the lanes resolve and before the results print, only once
// every other check passed, so the sessions of another active run (whose
// lanes already fail the pre-flight) are never offered for stopping.
export async function leftoverSessionsCleared(lanes: TitledLane[]): Promise<boolean> {
  const sessions = await scannedLeftovers(lanes);
  if (sessions === null) return false;
  if (sessions.length === 0) return true;
  printLeftovers(sessions);
  const choice = await leftoverChoice();
  if (choice === "refuse") {
    console.log("leftover agent sessions: chose to refuse to start");
    return false;
  }
  console.log("leftover agent sessions: chose to stop them");
  return stoppedLeftovers(sessions);
}
