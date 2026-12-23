import type { AgentName } from '../../../lib/yaawn-agents.js';
import type { RepairReviewStage } from './session-files.js';
import { type FailureNote, type Stage, type StageLabel, laneStartedLabel } from './stages.js';

// Why a lane failed, as one id from a fixed list, and the To-unblock text
// each id stands for. Only the id is ever recorded: no tool name, agent text
// or error output is part of it. The CLI's metrics report reads the same ids.

export const FAILURE_CAUSES = [
  'agent-login',
  'gh-login',
  'undeclared-tool',
  'disk-full',
  'agent-outage',
  'github-outage',
  'main-conflict',
  'weakened-test',
  'blocked-step',
  'gave-up',
  'agent-not-ready',
  'unlistable-files',
  'review-listing-failed',
  'yaawn-defect',
] as const;

export type FailureCause = (typeof FAILURE_CAUSES)[number];

// A failure no path names.
export const UNKNOWN_CAUSE = 'unknown';

export type RecordedCause = FailureCause | typeof UNKNOWN_CAUSE;

export const isFailureCause = (value: unknown): value is FailureCause =>
  FAILURE_CAUSES.some((cause) => cause === value);

type NoParams = Readonly<Record<string, never>>;

// Which of the four gave-up wordings a stuck point takes.
export type GaveUpWording = 'unchecked' | 'all-unchecked' | 'still-fails' | 'no-report';

export type UnknownWhere =
  | { readonly where: 'stage-failed'; readonly stage: Stage }
  | { readonly where: 'lane-ended'; readonly stage: StageLabel }
  | { readonly where: 'after-result' };

// The variable parts of each id's text. Callers pass them sanitized: the
// templates embed them as they are.
export interface UnblockParams {
  // null: a repair verdict found the expired login, naming no agent.
  readonly 'agent-login': { readonly agent: AgentName | null };
  readonly 'gh-login': NoParams;
  // <subject> is what needs the tool.
  readonly 'undeclared-tool': { readonly tool: string; readonly subject: string };
  readonly 'disk-full': NoParams;
  readonly 'agent-outage': { readonly agent: AgentName };
  readonly 'github-outage': NoParams;
  readonly 'main-conflict': {
    readonly files: string;
    // The remote default branch the run merged.
    readonly ref: string;
    // Whether the run aborted the merge, so none is left to resolve.
    readonly aborted: boolean;
  };
  readonly 'weakened-test': { readonly files: string; readonly stage: RepairReviewStage };
  readonly 'blocked-step': { readonly point: string };
  readonly 'gave-up': { readonly point: string; readonly wording: GaveUpWording };
  readonly 'agent-not-ready': { readonly stage: Stage; readonly agent: string };
  // <files> are the changed file names outside the reviewable character set.
  readonly 'unlistable-files': { readonly files: string };
  // <message> is the listing error's message, already cut to length.
  readonly 'review-listing-failed': { readonly message: string };
  // <point> is where the stage stuck on the defect; the result lists the
  // defects themselves.
  readonly 'yaawn-defect': { readonly point: string };
  readonly unknown: UnknownWhere;
}

// An id with its parameters: the one value both the recorded id and the
// To-unblock text come from, so the two never disagree.
export type UnblockCall<C extends RecordedCause = RecordedCause> = {
  readonly [K in C]: { readonly cause: K; readonly params: UnblockParams[K] };
}[C];

const relaunchLane = 'then relaunch the lane';
const relaunchRun = 'then relaunch the run';

// Vibe offers several sign-in methods and accepts any of them, so its remedy
// names none; the pre-flight sign-in check ends with the same words.
export const vibeSignInRemedy = 'sign in to Vibe with any sign-in method';

const loginCommands: Readonly<Record<AgentName | 'gh', string>> = {
  claude: 'run `claude auth login`',
  codex: 'run `codex login`',
  vibe: vibeSignInRemedy,
  antigravity: 'run `agy` and sign in again',
  gh: 'run `gh auth login`',
};

// The two parts of a To-unblock text: what went wrong, and what to do.
const note = (cause: string, hint: string): FailureNote => ({ cause, hint });

// Callers pass only allow-listed names, so naming the tool echoes no free
// text — as the agent.ts guards and lastingOutageNote do.
function expiredLoginNote(tool: AgentName | 'gh'): FailureNote {
  if (!Object.hasOwn(loginCommands, tool))
    return note(`${tool} login expired`, `log in to it again on this machine, ${relaunchRun}`);
  const expired = tool === 'codex' ? 'codex authentication expired' : `${tool} login expired`;
  return note(
    expired,
    `re-authentication needed: ${loginCommands[tool]} on this machine, ${relaunchRun}`,
  );
}

const lastingOutageNote = (tool: AgentName | 'gh'): FailureNote =>
  note(
    `${tool} stayed unreachable for about an hour`,
    `check its service status and this machine's network, ${relaunchRun}`,
  );

const gaveUpNotes: Readonly<Record<GaveUpWording, (point: string) => FailureNote>> = {
  unchecked: (point) => note(`${point} is still unchecked`, `finish it by hand, ${relaunchLane}`),
  'all-unchecked': (point) =>
    note(`${point} are still unchecked`, `finish them by hand, ${relaunchLane}`),
  'still-fails': (point) => note(`${point} still fails`, `fix it by hand, ${relaunchLane}`),
  'no-report': (point) =>
    note(
      `${point} has no readable report`,
      `check the review agent's output in the session log, ${relaunchLane}`,
    ),
};

function mainConflictNote({ files, ref, aborted }: UnblockParams['main-conflict']): FailureNote {
  const conflicts = `merging main into the branch conflicts in ${files}`;
  return aborted
    ? note(
        conflicts,
        `the run aborted that merge: merge ${ref} into the branch again, resolve the conflicts by hand, commit the merge, ${relaunchLane}`,
      )
    : note(conflicts, `resolve the conflict by hand, commit the merge, ${relaunchLane}`);
}

function unknownNote(unknown: UnknownWhere): FailureNote {
  switch (unknown.where) {
    case 'stage-failed':
      return note(`the ${unknown.stage} stage failed`, `fix the cause, ${relaunchLane}`);
    case 'lane-ended': {
      const where =
        unknown.stage === laneStartedLabel
          ? 'before its first stage'
          : `in the ${unknown.stage} stage`;
      return note(`the lane ended without a result ${where}`, 'relaunch the lane');
    }
    case 'after-result':
      return note(
        'the lane failed after its result reported every target done',
        `check the lane's output for the error, ${relaunchLane}`,
      );
  }
}

// The To-unblock text per id, as its cause and its hint. Kept apart at the
// source, so no reader ever splits a joined text on a separator the cause's
// command or file names can hold too.
export const unblockTemplates: {
  readonly [C in RecordedCause]: (params: UnblockParams[C]) => FailureNote;
} = {
  'agent-login': ({ agent }) =>
    agent === null
      ? note('a repair found an expired login', `log in to the coding agent again, ${relaunchLane}`)
      : expiredLoginNote(agent),
  'gh-login': () => expiredLoginNote('gh'),
  'undeclared-tool': ({ tool, subject }) =>
    note(`${subject} needs ${tool}, which the project declares nowhere`, `install it, ${relaunchLane}`),
  'disk-full': () => note('the disk is full', `free space on this machine, ${relaunchRun}`),
  'agent-outage': ({ agent }) => lastingOutageNote(agent),
  'github-outage': () => lastingOutageNote('gh'),
  'main-conflict': mainConflictNote,
  'weakened-test': ({ files, stage }) =>
    note(
      `a repair weakened a test in ${files}`,
      `restore its checks by hand, delete the ${stage} stage's saved repair diffs in .yaawn/plans/, ${relaunchLane}`,
    ),
  'blocked-step': ({ point }) => note(`${point} cannot pass`, 'rework the plan'),
  'gave-up': ({ point, wording }) => gaveUpNotes[wording](point),
  'agent-not-ready': ({ stage, agent }) =>
    note(
      `the ${stage} stage's agent ${agent} is not ready`,
      `install it or log in to it again, ${relaunchLane}`,
    ),
  'unlistable-files': ({ files }) =>
    note(
      `changed file names outside the reviewable character set: ${files}`,
      `rename them, ${relaunchLane}`,
    ),
  'review-listing-failed': ({ message }) =>
    note(`the review could not list the change: ${message}`, `fix the cause, ${relaunchLane}`),
  'yaawn-defect': ({ point }) =>
    note(
      `${point} is blocked by a defect in an installed yaawn file`,
      `report the yaawn defects listed above to yaawn, update yaawn once fixed, ${relaunchLane}`,
    ),
  unknown: unknownNote,
};

// The cause and the hint an id's To-unblock text names.
export const unblockNote = <C extends RecordedCause>(call: UnblockCall<C>): FailureNote =>
  unblockTemplates[call.cause](call.params);

// The To-unblock text without the "**To unblock:** " lead: "<cause> — <hint>".
export const unblockText = <C extends RecordedCause>(call: UnblockCall<C>): string => {
  const { cause, hint } = unblockNote(call);
  return `${cause} — ${hint}`;
};
