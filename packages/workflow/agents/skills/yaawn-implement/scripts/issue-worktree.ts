import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type Issue, fetchIssue } from '../../../lib/yaawn-issues.js';
import { abortLeftoverMerge, filesInOneLine } from '../../../lib/yaawn-main-merge.js';
import { compareStrings } from '../../../lib/yaawn-sort.js';
import { withoutControlCharacters } from '../../../lib/yaawn-step-push.js';
import {
  type WorktreeUpdate,
  mainUpdateLine,
  removeMainUpdateNote,
  updateWorktreeFromMain,
} from '../../../lib/yaawn-worktree-update.js';
import {
  type IssueWorktreeResolution,
  type ResolveOptions,
  ensureWorktree,
  mainCopy,
  openIssueBranch,
  resolveIssueWorktree,
} from '../../../lib/yaawn-worktrees.js';
import { type ActiveRun, activeRunFailures, otherActiveRuns } from './active-runs.js';
import { type MainUpdateConflict, mainUpdateConflict } from './main-update-conflict.js';

// Everything a yaawn pipeline step writes for an issue — plans, decision log,
// body snapshots, results, metrics — lands in the issue's own worktree, never
// in the main copy. The worktree is created when the issue is first worked
// on (the end of /yaawn-refine, or /yaawn-design) and reused by
// every later step, /yaawn-implement's lane included.
//
// Usage: issue-worktree.ts <issue> [--update --step <step> [--unattended]]
//   prints the worktree's absolute path, or `FAIL <reason>; <fix>` when the
//   issue has two branches or its branch lookup fails — the lookup asks the
//   remote, so an unreachable remote fails here. `--update` first brings the
//   worktree up to date with the remote default branch; uncommitted work is
//   committed as the work of <step> (design, document, or implement), the
//   step that runs the update. Attended (design, document): refused while an overnight run works on the issue; a main
//   that is not merged fails with exit 1. `--unattended` (the overnight
//   launcher): a leftover merge is aborted first, settled files print as
//   `main: <file> — <how>`, an unreachable main goes on (exit 0), and an
//   unsettled clash exits 2 — the run brings main in again before
//   verification. An update that could not be undone says so and names
//   the worktree instead of `left as it was`, and exits 2 unattended.
//   A shutdown signal during the update stops its conflict session; the
//   update then undoes the merge and reports before the process exits.

export interface IssueFacts {
  title: string;
  labels: string[];
}

const issuePattern = /^[1-9][0-9]{0,8}$/;

export function parseIssueArgument(argument: string | undefined): number | null {
  return argument !== undefined && issuePattern.test(argument)
    ? Number(argument)
    : null;
}

export async function readIssueFacts(issue: number): Promise<IssueFacts> {
  const { title, labels } = await fetchIssue(issue);
  return { title: typeof title === 'string' ? title : '', labels };
}

// Opens the resolved worktree and returns its path: a found branch opens
// exactly as found, from the remote the resolver found it on. Two branches
// or a failed lookup throw with the reason and the fix, before anything is
// created.
function openResolvedWorktree(resolution: IssueWorktreeResolution): string {
  switch (resolution.kind) {
    case 'open':
      openIssueBranch(resolution);
      return resolution.path;
    case 'checkout':
    case 'none':
      ensureWorktree(resolution.path, resolution.branch);
      return resolution.path;
    case 'ambiguous':
    case 'fail':
      throw new Error(`${resolution.reason}; ${resolution.fix}`);
  }
}

// Git runs in the main copy, so a new branch starts from the main copy's
// HEAD and tracks its upstream's remote — wherever the session runs. The
// issue's branch is found by number, so a renamed issue keeps its branch:
// a checkout is reused, a local branch is checked out, and a remote-only
// branch is tracked, each under the branch's own name. A caller that has
// listed the remote already passes its listing in `options`.
export async function ensureIssueWorktree(
  issue: number,
  factsOf: (issue: number) => Promise<IssueFacts> = readIssueFacts,
  options: ResolveOptions = {},
): Promise<string> {
  const { title, labels } = await factsOf(issue);
  const previous = process.cwd();
  process.chdir(mainCopy());
  try {
    return openResolvedWorktree(resolveIssueWorktree(issue, { title, labels }, options));
  } finally {
    process.chdir(previous);
  }
}

function isEntryPoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

// The step lands in the work commit's message, so only a known step name may.
const updateSteps = ['design', 'document', 'implement'] as const;

type UpdateStep = (typeof updateSteps)[number];

const isUpdateStep = (value: string | undefined): value is UpdateStep =>
  updateSteps.some((step) => step === value);

const usage = `usage: issue-worktree.ts <issue> [--update --step <${updateSteps.join('|')}> [--unattended]]`;

type Mode = 'path' | 'attended' | 'unattended';

type Invocation =
  | { mode: 'path' }
  | { mode: 'attended' | 'unattended'; step: UpdateStep };

// The flags in any order; a duplicate or unknown flag matches no mode.
const modes = new Map<string, Mode>([
  ['', 'path'],
  ['--update', 'attended'],
  ['--unattended --update', 'unattended'],
]);

const modeOf = (flags: string[]): Mode | null =>
  modes.get([...flags].sort(compareStrings).join(' ')) ?? null;

const withoutStepOption = (flags: string[], at: number): string[] =>
  flags.filter((_, index) => index !== at && index !== at + 1);

// `--step <step>` goes with `--update` only, and `--update` needs it; a
// second `--step` is left among the flags and matches no mode.
function invocationOf(flags: string[]): Invocation | null {
  const at = flags.indexOf('--step');
  if (at === -1) return modeOf(flags) === 'path' ? { mode: 'path' } : null;
  const step = flags[at + 1];
  const mode = modeOf(withoutStepOption(flags, at));
  return mode !== null && mode !== 'path' && isUpdateStep(step) ? { mode, step } : null;
}

const oneLine = (text: string): string => withoutControlCharacters(text).trim();

const failureOf = (error: unknown): string =>
  `FAIL ${oneLine(error instanceof Error ? error.message : String(error))}`;

const unsettledWhy = ({ files, why }: { files: string[]; why: string }): string =>
  files.length > 0 ? `clash in ${filesInOneLine(files)}: ${why}` : why;

type NotMerged = Extract<WorktreeUpdate, { why: string }>;

const isNotMerged = (update: WorktreeUpdate): update is NotMerged => 'why' in update;

const whyOf = (update: NotMerged): string =>
  update.kind === 'unsettled' ? unsettledWhy(update) : update.why;

// Said whenever the update's undo did not verifiably succeed; <place>
// names where to look.
const notRestoredState = (place: string): string =>
  `worktree NOT restored — check ${place} (merge or partial edits may remain)`;

const worktreeStateOf = (update: NotMerged, worktree: string): string =>
  update.restored === false ? notRestoredState(oneLine(worktree)) : 'worktree left as it was';

// The unattended lines join a lane's posted result, so they name no local path.
const unattendedPlace = "the issue's worktree";

const notMergedLine = (update: WorktreeUpdate, worktree: string): string | null =>
  isNotMerged(update)
    ? `FAIL main not merged — ${whyOf(update)}; ${worktreeStateOf(update, worktree)}`
    : null;

// The main is unknown when the update stopped before the fetch.
export const stillBehindLine = (main: string | undefined, why: string): string =>
  `main: still behind ${main ?? 'main'} — ${why}; the run brings main in again before verification`;

export const unsettledExitCode = 2;

interface UnattendedOutcome {
  lines: string[];
  exitCode: number;
}

// Fails closed: a worktree the update could not put back exits as
// unsettled, so the launcher does not launch its lane; the state leads the
// line, so a capped line still names it.
const stillBehindOutcome = (update: NotMerged, exitCode: number): UnattendedOutcome =>
  update.restored === false
    ? {
        lines: [stillBehindLine(update.main, `${notRestoredState(unattendedPlace)}; ${whyOf(update)}`)],
        exitCode: unsettledExitCode,
      }
    : { lines: [stillBehindLine(update.main, whyOf(update))], exitCode };

// Only an unsettled clash stops the lane's base from moving; an
// unreachable main is brought in again before verification anyway.
const unattendedOutcomeOf = (update: WorktreeUpdate): UnattendedOutcome => {
  switch (update.kind) {
    case 'up-to-date':
    case 'updated':
      return { lines: [], exitCode: 0 };
    case 'settled':
      return {
        lines: update.lines.map(mainUpdateLine),
        exitCode: 0,
      };
    case 'unreachable':
      return stillBehindOutcome(update, 0);
    case 'unsettled':
      return stillBehindOutcome(update, unsettledExitCode);
    case 'failed':
      return stillBehindOutcome(update, 1);
  }
};

// Settles a clash of the update in the issue's worktree; <stop> aborts once
// the update is to stop.
export type ConflictSettler = (
  worktree: string,
  target: Issue,
  stop: AbortSignal,
) => MainUpdateConflict;

const targetOf = (issue: number, { title, labels }: IssueFacts): Issue => ({
  number: issue,
  title,
  body: '',
  labels,
  blockedBy: [],
});

export interface IssueWorktreeDeps {
  factsOf: (issue: number) => Promise<IssueFacts>;
  settlerOf: ConflictSettler;
  activeRunsOf: () => Promise<ActiveRun[]>;
}

const defaultDeps: IssueWorktreeDeps = {
  factsOf: readIssueFacts,
  settlerOf: mainUpdateConflict,
  activeRunsOf: otherActiveRuns,
};

// The worktree to update, its issue, and the step whose work is committed first.
interface IssueUpdate {
  worktree: string;
  target: Issue;
  step: UpdateStep;
}

const shutdownSignals: NodeJS.Signals[] = ['SIGTERM', 'SIGINT', 'SIGHUP'];

// A shutdown signal never ends the process in the middle of the update: it
// stops the conflict session, and the update undoes its merge as for any
// failed session. A git command the same signal ended fails, and is undone
// the same way. The process exits once the update reported.
async function untilUpdated<T>(update: (stop: AbortSignal) => Promise<T>): Promise<T> {
  const stop = new AbortController();
  const onSignal = (): void => stop.abort();
  shutdownSignals.forEach((signal) => process.on(signal, onSignal));
  try {
    return await update(stop.signal);
  } finally {
    shutdownSignals.forEach((signal) => process.off(signal, onSignal));
  }
}

// A clash gets one conflict session in the worktree.
const updateFromMain = (
  { worktree, target, step }: IssueUpdate,
  settlerOf: ConflictSettler,
): Promise<WorktreeUpdate> =>
  untilUpdated((stop) =>
    updateWorktreeFromMain(
      { worktree, issue: target.number },
      { step, ...settlerOf(worktree, target, stop) },
    ),
  );

// Fails closed: a run that cannot be ruled out counts as active.
async function activeRunFailure(
  issue: number,
  activeRunsOf: () => Promise<ActiveRun[]>,
): Promise<string | null> {
  try {
    const failures = activeRunFailures([{ issue, targets: [] }], await activeRunsOf());
    return failures.length > 0 ? oneLine(failures.join('; ')) : null;
  } catch {
    return 'could not check for active overnight runs';
  }
}

// An overnight run on the issue owns its worktree, so an attended update
// waits for it; an update that met no clash prints nothing.
async function attendedUpdate(
  update: IssueUpdate,
  { settlerOf, activeRunsOf }: IssueWorktreeDeps,
): Promise<number> {
  const activeRun = await activeRunFailure(update.target.number, activeRunsOf);
  if (activeRun !== null) {
    console.log(`FAIL ${activeRun}`);
    return 1;
  }
  const failure = notMergedLine(await updateFromMain(update, settlerOf), update.worktree);
  if (failure === null) return 0;
  console.log(failure);
  return 1;
}

// The launcher is itself the active run on the issue, so no active-run
// check; a merge an earlier run left in progress is aborted first.
async function unattendedUpdate(
  issueUpdate: IssueUpdate,
  settlerOf: ConflictSettler,
): Promise<number> {
  const { worktree, target } = issueUpdate;
  const leftover = abortLeftoverMerge({ worktree, issue: target.number });
  if (leftover.kind === 'failed') {
    const why = `a merge an earlier run left in progress could not be aborted: ${oneLine(leftover.reason)}`;
    console.log(stillBehindLine(undefined, why));
    return unsettledExitCode;
  }
  const update = await updateFromMain(issueUpdate, settlerOf);
  const { lines, exitCode } = unattendedOutcomeOf(update);
  lines.forEach((line) => console.log(line));
  // The settled files print now, so a later step's end must not print them again.
  if (update.kind === 'settled') removeMainUpdateNote(worktree);
  return exitCode;
}

function updateIn(
  invocation: Invocation,
  worktree: string,
  target: Issue,
  deps: IssueWorktreeDeps,
): Promise<number> {
  switch (invocation.mode) {
    case 'path':
      return Promise.resolve(0);
    case 'attended':
      return attendedUpdate({ worktree, target, step: invocation.step }, deps);
    case 'unattended':
      return unattendedUpdate({ worktree, target, step: invocation.step }, deps.settlerOf);
  }
}

// Prints the worktree's path and returns the exit code; `--update --step
// <step>` first brings the worktree up to date with the remote default
// branch, settling a clash with <settlerOf>'s conflict session.
export async function runIssueWorktree(
  args: string[],
  deps: Partial<IssueWorktreeDeps> = {},
): Promise<number> {
  const resolved: IssueWorktreeDeps = { ...defaultDeps, ...deps };
  const [argument, ...flags] = args;
  const issue = parseIssueArgument(argument);
  const invocation = invocationOf(flags);
  if (issue === null || invocation === null) {
    console.error(usage);
    return 1;
  }
  try {
    const facts = await resolved.factsOf(issue);
    const worktree = await ensureIssueWorktree(issue, async () => facts);
    console.log(`worktree: ${worktree}`);
    return await updateIn(invocation, worktree, targetOf(issue, facts), resolved);
  } catch (error) {
    console.log(failureOf(error));
    return 1;
  }
}

if (isEntryPoint()) {
  void runIssueWorktree(process.argv.slice(2)).then((exitCode) => {
    process.exitCode = exitCode;
  });
}
