import { mkdirSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { errorMessage, firstLine } from "../../../lib/yaawn-errors.js";
import {
  type BlockedIssue,
  type Issue,
  chainView,
  evaluateBlocked,
  fetchBlocking,
  fetchIssue,
  resolveTargets,
} from "../../../lib/yaawn-issues.js";
import { unansweredQuestionTexts } from "../../../lib/yaawn-markdown.js";
import { plansDir } from "../../../lib/yaawn-paths.js";
import {
  currentToplevel,
  runsInOwnWorktree,
  worktreePath,
} from "../../../lib/yaawn-worktrees.js";
import { type AgentArguments, agentArguments, readAgent } from "./agent.js";
import {
  type LaunchRequest,
  parseLaunchRequest,
  splitDebugFlag,
} from "./launch-request.js";
import { printBlocked } from "./lane-output.js";
import { readyLaneIssues } from "./lanes.js";
import { runMany } from "./parallel.js";
import { preflightMany } from "./preflight.js";
import { runWithAgent } from "./target-run.js";

const scriptPath = ".yaawn/skills/yaawn-implement-plan/scripts/overnight.ts";

const usage = [
  `Usage: npx tsx ${scriptPath} <questions|preflight|run> <issue> [<issue>...] [--max-parallel N] [--debug] [--agent copilot|claude|vibe]`,
  `       npx tsx ${scriptPath} <questions|preflight|run> --ready [--max-parallel N] [--debug] [--agent copilot|claude|vibe]`,
].join("\n");

// Fail closed when the loaded orchestrator is not this worktree's own copy: a
// lane that runs another copy's stage logic (e.g. the main copy's, picked by
// a wrong script path) corrupts the run — refuse instead of continuing.
function runsOwnScript(): boolean {
  try {
    const self = realpathSync(fileURLToPath(import.meta.url));
    return path.resolve(realpathSync(currentToplevel()), scriptPath) === self;
  } catch {
    return false;
  }
}

// Internal: parallel.ts starts `lane <issue> --agent <name>` inside the
// issue's worktree, so the work never lands in the main copy.
async function runLaneCommand(
  args: string[],
  agentOption: string | null,
): Promise<void> {
  // parallel.ts appends --debug after --agent when the launch was a --debug
  // run, so the lane reports the recorded token usage in its result.
  const { debug, rest } = splitDebugFlag(args);
  if (rest.length !== 1 || !/^\d+$/.test(rest[0])) throw new Error(usage);
  const parent = Number(rest[0]);
  const { title, labels } = await fetchIssue(parent);
  if (!runsInOwnWorktree(parent, title, labels)) {
    throw new Error(
      `lane #${parent} must run in its worktree ${worktreePath(parent, title, labels)}`,
    );
  }
  if (!runsOwnScript()) {
    throw new Error(
      `lane #${parent} must run its own worktree's ${scriptPath}, not ${fileURLToPath(import.meta.url)}`,
    );
  }
  mkdirSync(plansDir, { recursive: true });
  const choice = readAgent(agentOption);
  process.exitCode = (await runWithAgent(parent, choice, debug)) ? 0 : 1;
}

function launchRequest(args: string[]): LaunchRequest {
  try {
    return parseLaunchRequest(args);
  } catch (error) {
    throw new Error(`${errorMessage(error)}\n${usage}`);
  }
}

async function launch(
  command: string,
  args: string[],
  agentOption: string | null,
): Promise<void> {
  const request = launchRequest(args);
  mkdirSync(plansDir, { recursive: true });

  if (command === "preflight")
    process.exitCode = (await preflightMany(request, agentOption)) ? 0 : 1;
  else if (command === "run")
    process.exitCode = (await runMany(request, agentOption)) ? 0 : 1;
  else throw new Error(usage);
}

// Fails closed: an issue that cannot be fetched stops the listing, so no
// question is silently skipped.
async function laneTargets(issue: number): Promise<Issue[]> {
  try {
    return await resolveTargets(issue);
  } catch (error) {
    throw new Error(`could not fetch #${issue}: ${firstLine(errorMessage(error))}`);
  }
}

function targetQuestions(target: Issue): string[] {
  return unansweredQuestionTexts(target.body).map(
    (question) => `#${target.number} ${question}`,
  );
}

interface LaneBlocking {
  blocked: BlockedIssue[];
  chains: string[];
}

// Fails closed like the pre-flight: a cycle or a blocker whose state cannot
// be read stops the listing, naming the cycle or the unresolved issue.
async function laneBlocking(laneIssues: number[]): Promise<LaneBlocking> {
  if (laneIssues.length === 0) return { blocked: [], chains: [] };
  try {
    const graph = await fetchBlocking(laneIssues);
    return {
      blocked: evaluateBlocked(laneIssues, graph),
      chains: chainView(laneIssues, graph),
    };
  } catch (error) {
    throw new Error(firstLine(errorMessage(error)));
  }
}

// Read-only: lists the lane issues an open native blocker holds back and the
// blocking chains, then
// every unblocked lane target's unanswered open questions, so they can be
// asked before the slower pre-flight checks run. Blocked issues get no lane,
// so their questions are not asked yet.
export async function listQuestions(args: string[]): Promise<void> {
  const request = launchRequest(args);
  const laneIssues = request.ready ? await readyLaneIssues() : request.issues;
  const { blocked, chains } = await laneBlocking(laneIssues);
  printBlocked(blocked, chains);
  const blockedIssues = new Set(blocked.map(({ issue }) => issue));
  const questions: string[] = [];
  for (const issue of laneIssues.filter((issue) => !blockedIssues.has(issue))) {
    for (const target of await laneTargets(issue)) {
      questions.push(...targetQuestions(target));
    }
  }
  if (questions.length === 0) console.log("no unanswered questions");
  else questions.forEach((question) => console.log(question));
}

function splitAgentArguments(args: string[]): AgentArguments {
  try {
    return agentArguments(args);
  } catch (error) {
    throw new Error(`${errorMessage(error)}\n${usage}`);
  }
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  const { agentOption, rest } = splitAgentArguments(args);
  if (command === "lane") await runLaneCommand(rest, agentOption);
  else if (command === "questions") await listQuestions(rest);
  else await launch(command, rest, agentOption);
}

// Only the script entry point runs main, so tests can import the parsers.
function isEntryPoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
