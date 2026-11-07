import { existsSync, rmSync } from "node:fs";
import { errorMessage } from "../../../lib/yaawn-errors.js";
import type { Issue } from "../../../lib/yaawn-issues.js";
import { progressPath } from "../../../lib/yaawn-paths.js";
import { madeProgress, nextChunk, readProgressLog } from "./progress-log.js";
import { refreshLlmPlan } from "./prompts.js";
import { summaryPath } from "./session-files.js";
import {
  type SessionHandle,
  implementSession,
  summarizeSession,
} from "./session-specs.js";
import { recordExitCode, runSession } from "./sessions.js";

// The implement and summarize stages of a target.

type ChunkOutcome = "progressed" | "finished" | "stuck";

// The agent CLI can exit non-zero after a session that finished normally
// (a shutdown race: ~/.copilot/logs shows "Cannot invoke native session
// after disposal has started" after a graceful shutdown). The progress log,
// not the exit code, decides — a chunk that checks no new step fails the
// target, so a stuck step never relaunches forever. Keep the exit code in
// the failure output for diagnosis.
async function runImplementChunk(
  target: Issue,
  tail: string[],
  handle: SessionHandle,
): Promise<ChunkOutcome> {
  const before = readProgressLog(target.number);
  const chunk = nextChunk(before);
  if (chunk === null) return "finished";
  if (!(await refreshLlmPlan(target.number, tail))) return "stuck";
  const code = await runSession(
    implementSession(target, handle.agent, chunk),
    tail,
    handle,
  );
  recordExitCode(code, `${handle.agent} chunk ${chunk.index}`, tail);
  const after = readProgressLog(target.number);
  if (madeProgress(before, after)) return "progressed";
  tail.push(
    `implement failed: chunk ${chunk.index} checked no new step in ${progressPath(target.number)}`,
  );
  return "stuck";
}

// One session per first unchecked step until none is left; an interrupted
// run resumes from the progress log.
export async function implementTarget(
  target: Issue,
  tail: string[],
  handle: SessionHandle,
): Promise<boolean> {
  try {
    let outcome: ChunkOutcome = "progressed";
    while (outcome === "progressed") {
      outcome = await runImplementChunk(target, tail, handle);
    }
    return outcome === "finished";
  } catch (error) {
    tail.push(`implement failed: ${errorMessage(error)}`);
    return false;
  }
}

function removeStaleSummary(issue: number): void {
  rmSync(summaryPath(issue), { force: true });
}

// The summary is informational: a missing one never fails the target.
export async function summarizeTarget(
  target: Issue,
  tail: string[],
  handle: SessionHandle,
): Promise<void> {
  try {
    removeStaleSummary(target.number);
  } catch (error) {
    tail.push(
      `could not remove ${summaryPath(target.number)}: ${errorMessage(error)}`,
    );
  }
  const code = await runSession(
    summarizeSession(target, handle.agent),
    tail,
    handle,
  );
  recordExitCode(code, "summarize session", tail);
  if (!existsSync(summaryPath(target.number))) {
    tail.push(`summarize session wrote no ${summaryPath(target.number)}`);
  }
}
