import type { AgentName } from "../../../lib/yaawn-agents.js";
import type { RepairReviewStage } from "./session-files.js";
import { type Stage, type StageLabel, laneStartedLabel } from "./stages.js";

// Why a lane failed, as one id from a fixed list, and the To-unblock text
// each id stands for. Only the id is ever recorded: no tool name, agent text
// or error output is part of it. The CLI's metrics report reads the same ids.

export const FAILURE_CAUSES = [
  "agent-login",
  "gh-login",
  "undeclared-tool",
  "disk-full",
  "agent-outage",
  "github-outage",
  "main-conflict",
  "weakened-test",
  "blocked-step",
  "gave-up",
  "agent-not-ready",
] as const;

export type FailureCause = (typeof FAILURE_CAUSES)[number];

// A failure no path names.
export const UNKNOWN_CAUSE = "unknown";

export type RecordedCause = FailureCause | typeof UNKNOWN_CAUSE;

export const isFailureCause = (value: unknown): value is FailureCause =>
  FAILURE_CAUSES.some((cause) => cause === value);

type NoParams = Readonly<Record<string, never>>;

// Which of the four gave-up wordings a stuck point takes.
export type GaveUpWording = "unchecked" | "all-unchecked" | "still-fails" | "no-report";

export type UnknownWhere =
  | { readonly where: "stage-failed"; readonly stage: Stage }
  | { readonly where: "lane-ended"; readonly stage: StageLabel }
  | { readonly where: "after-result" };

// The variable parts of each id's text. Callers pass them sanitized: the
// templates embed them as they are.
export interface UnblockParams {
  // null: a repair verdict found the expired login, naming no agent.
  readonly "agent-login": { readonly agent: AgentName | null };
  readonly "gh-login": NoParams;
  // <subject> is what needs the tool.
  readonly "undeclared-tool": { readonly tool: string; readonly subject: string };
  readonly "disk-full": NoParams;
  readonly "agent-outage": { readonly agent: AgentName };
  readonly "github-outage": NoParams;
  readonly "main-conflict": {
    readonly files: string;
    // The remote default branch the run merged.
    readonly ref: string;
    // Whether the run aborted the merge, so none is left to resolve.
    readonly aborted: boolean;
  };
  readonly "weakened-test": { readonly files: string; readonly stage: RepairReviewStage };
  readonly "blocked-step": { readonly point: string };
  readonly "gave-up": { readonly point: string; readonly wording: GaveUpWording };
  readonly "agent-not-ready": { readonly stage: Stage; readonly agent: string };
  readonly unknown: UnknownWhere;
}

// An id with its parameters: the one value both the recorded id and the
// To-unblock text come from, so the two never disagree.
export type UnblockCall<C extends RecordedCause = RecordedCause> = {
  readonly [K in C]: { readonly cause: K; readonly params: UnblockParams[K] };
}[C];

const relaunchLane = "then relaunch the lane";
const relaunchRun = "then relaunch the run";

const loginCommands: Readonly<Record<AgentName | "gh", string>> = {
  claude: "run `claude auth login`",
  codex: "run `codex login`",
  vibe: "run `vibe --setup`",
  antigravity: "run `agy` and sign in again",
  gh: "run `gh auth login`",
};

// Callers pass only allow-listed names, so naming the tool echoes no free
// text — as the agent.ts guards and lastingOutageText do.
function expiredLoginText(tool: AgentName | "gh"): string {
  if (!Object.hasOwn(loginCommands, tool))
    return `${tool} login expired — log in to it again on this machine, ${relaunchRun}`;
  const expired = tool === "codex" ? "codex authentication expired" : `${tool} login expired`;
  return `${expired} — re-authentication needed: ${loginCommands[tool]} on this machine, ${relaunchRun}`;
}

const lastingOutageText = (tool: AgentName | "gh"): string =>
  `${tool} stayed unreachable for about an hour — check its service status and this machine's network, ${relaunchRun}`;

const gaveUpTexts: Readonly<Record<GaveUpWording, (point: string) => string>> = {
  unchecked: (point) => `${point} is still unchecked — finish it by hand, ${relaunchLane}`,
  "all-unchecked": (point) => `${point} are still unchecked — finish them by hand, ${relaunchLane}`,
  "still-fails": (point) => `${point} still fails — fix it by hand, ${relaunchLane}`,
  "no-report": (point) =>
    `${point} has no readable report — check the review agent's output in the session log, ${relaunchLane}`,
};

function mainConflictText({ files, ref, aborted }: UnblockParams["main-conflict"]): string {
  const conflicts = `merging main into the branch conflicts in ${files}`;
  return aborted
    ? `${conflicts} — the run aborted that merge: merge ${ref} into the branch again, resolve the conflicts by hand, commit the merge, ${relaunchLane}`
    : `${conflicts} — resolve the conflict by hand, commit the merge, ${relaunchLane}`;
}

function unknownText(unknown: UnknownWhere): string {
  switch (unknown.where) {
    case "stage-failed":
      return `the ${unknown.stage} stage failed — fix the cause, ${relaunchLane}`;
    case "lane-ended": {
      const where =
        unknown.stage === laneStartedLabel
          ? "before its first stage"
          : `in the ${unknown.stage} stage`;
      return `the lane ended without a result ${where} — relaunch the lane`;
    }
    case "after-result":
      return `the lane failed after its result reported every target done — check the lane's output for the error, ${relaunchLane}`;
  }
}

// The To-unblock text per id, without the "**To unblock:** " lead.
export const unblockTemplates: {
  readonly [C in RecordedCause]: (params: UnblockParams[C]) => string;
} = {
  "agent-login": ({ agent }) =>
    agent === null
      ? `a repair found an expired login — log in to the coding agent again, ${relaunchLane}`
      : expiredLoginText(agent),
  "gh-login": () => expiredLoginText("gh"),
  "undeclared-tool": ({ tool, subject }) =>
    `${subject} needs ${tool}, which the project declares nowhere — install it, ${relaunchLane}`,
  "disk-full": () => `the disk is full — free space on this machine, ${relaunchRun}`,
  "agent-outage": ({ agent }) => lastingOutageText(agent),
  "github-outage": () => lastingOutageText("gh"),
  "main-conflict": mainConflictText,
  "weakened-test": ({ files, stage }) =>
    `a repair weakened a test in ${files} — restore its checks by hand, delete the ${stage} stage's saved repair diffs in .yaawn/plans/, ${relaunchLane}`,
  "blocked-step": ({ point }) => `${point} cannot pass — rework the plan`,
  "gave-up": ({ point, wording }) => gaveUpTexts[wording](point),
  "agent-not-ready": ({ stage, agent }) =>
    `the ${stage} stage's agent ${agent} is not ready — install it or log in to it again, ${relaunchLane}`,
  unknown: unknownText,
};

export const unblockText = <C extends RecordedCause>(call: UnblockCall<C>): string =>
  unblockTemplates[call.cause](call.params);
