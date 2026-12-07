import { mkdirSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { errorMessage, firstLine } from '../../../lib/yaawn-errors.js';
import {
  type BlockedIssue,
  type Issue,
  chainView,
  evaluateBlocked,
  fetchBlocking,
  fetchIssue,
  resolveTargets,
} from '../../../lib/yaawn-issues.js';
import { unansweredQuestionTexts } from '../../../lib/yaawn-markdown.js';
import { plansDir } from '../../../lib/yaawn-paths.js';
import {
  currentToplevel,
  resolveIssueWorktree,
  samePath,
} from '../../../lib/yaawn-worktrees.js';
import { rejectAgentFlag } from './agent.js';
import {
  type LaunchRequest,
  parseLaunchRequest,
  dropDebugFlag,
} from './launch-request.js';
import { printBlocked } from './lane-output.js';
import { readyLaneIssues } from './lanes.js';
import { runMany } from './parallel.js';
import { preflightMany } from './preflight.js';
import { run } from './target-run.js';

const scriptPath = '.yaawn/skills/yaawn-implement/scripts/overnight.ts';

const usage = [
  `Usage: npx tsx ${scriptPath} <questions|preflight|run> <issue> [<issue>...] [--max-parallel N]`,
  `       npx tsx ${scriptPath} <questions|preflight|run> --ready [--max-parallel N]`,
].join('\n');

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

// Internal: parallel.ts starts `lane <issue>` inside the issue's worktree, so
// the work never lands in the main copy. Run by hand, it is the manual
// single-lane run; either way each stage reads its own saved agent.
async function runLaneCommand(args: string[]): Promise<void> {
  const rest = dropDebugFlag(args);
  if (rest.length !== 1 || !/^\d+$/.test(rest[0])) throw new Error(usage);
  const parent = Number(rest[0]);
  const { title, labels } = await fetchIssue(parent);
  const found = resolveIssueWorktree(parent, { title, labels });
  if (found.kind === 'ambiguous' || found.kind === 'fail') {
    throw new Error(`lane #${parent}: ${found.reason}; ${found.fix}`);
  }
  if (found.kind !== 'checkout' || !samePath(found.path, currentToplevel())) {
    throw new Error(`lane #${parent} must run in its worktree ${found.path}`);
  }
  if (!runsOwnScript()) {
    throw new Error(
      `lane #${parent} must run its own worktree's ${scriptPath}, not ${fileURLToPath(import.meta.url)}`,
    );
  }
  mkdirSync(plansDir, { recursive: true });
  process.exitCode = (await run(parent)) ? 0 : 1;
}

function launchRequest(args: string[]): LaunchRequest {
  try {
    return parseLaunchRequest(args);
  } catch (error) {
    throw new Error(`${errorMessage(error)}\n${usage}`);
  }
}

async function launch(command: string, args: string[]): Promise<void> {
  const request = launchRequest(args);
  mkdirSync(plansDir, { recursive: true });

  if (command === 'preflight')
    process.exitCode = (await preflightMany(request)) ? 0 : 1;
  else if (command === 'run')
    process.exitCode = (await runMany(request)) ? 0 : 1;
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
  if (questions.length === 0) console.log('no unanswered questions');
  else questions.forEach((question) => console.log(question));
}

// Every command refuses the removed --agent before doing anything.
export async function main(argv: string[] = process.argv.slice(2)): Promise<void> {
  const [command, ...args] = argv;
  rejectAgentFlag(args);
  if (command === 'lane') await runLaneCommand(args);
  else if (command === 'questions') await listQuestions(args);
  else await launch(command, args);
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
