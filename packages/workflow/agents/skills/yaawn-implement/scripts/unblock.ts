import { namedFiles, plainText } from "./result-text.js";
import type {
  RepairReviewStage,
  RepairStatus,
  RepairVerdict,
} from "./session-files.js";
import { type OutsideCause, outsideCauseLine } from "./session-retry.js";
import type { SessionHandle } from "./session-specs.js";
import { type Stage, type StageLabel, laneStartedLabel } from "./stages.js";

// What stopped a failed target, and the one run-written line that tells the
// Developer how to unblock it. Every agent- or command-derived part of the
// line is data: one plain line, capped, so the action at its end survives.

// Where a stage stuck.
export type StuckPoint =
  | { readonly kind: "plan-step"; readonly step: number }
  // null: the fix pass names no step number.
  | { readonly kind: "fix-step"; readonly step: number | null }
  | {
      readonly kind: "verification-command";
      readonly step: number;
      readonly command: string;
    }
  | { readonly kind: "review-chunk"; readonly chunk: number; readonly count: number }
  | { readonly kind: "repair-review"; readonly stage: RepairReviewStage };

type OutsideVerdict = Extract<RepairStatus, { status: "outside" }>;

export type Blocker =
  | { readonly kind: "outside"; readonly cause: OutsideCause; readonly subject?: string }
  | { readonly kind: "outside-verdict"; readonly verdict: OutsideVerdict }
  | {
      readonly kind: "conflict";
      readonly files: readonly string[];
      // The remote default branch the run merged.
      readonly ref: string;
      // Whether the run aborted the merge, so none is left to resolve.
      readonly aborted: boolean;
    }
  | {
      readonly kind: "weakened-test";
      readonly stage: RepairReviewStage;
      readonly files: readonly string[];
    }
  | { readonly kind: "blocked"; readonly at: StuckPoint }
  | { readonly kind: "gave-up"; readonly at: StuckPoint }
  | { readonly kind: "agent-not-ready"; readonly stage: Stage; readonly agent: string }
  | { readonly kind: "stage-failed"; readonly stage: Stage }
  | { readonly kind: "lane-ended"; readonly stage: StageLabel }
  | { readonly kind: "lane-failed-after-result" };

const unblockLead = "**To unblock:** ";
const maxFieldLength = 150;
const relaunchLane = "then relaunch the lane";
const checkReviewAgent = `check the review agent's output in the session log, ${relaunchLane}`;

function field(text: string): string {
  const plain = plainText(text);
  return plain.length > maxFieldLength
    ? `${plain.slice(0, maxFieldLength)}…`
    : plain;
}

const filesField = (files: readonly string[]): string =>
  field(namedFiles(files.map(plainText)));

function stuckPointName(at: StuckPoint): string {
  switch (at.kind) {
    case "plan-step":
      return `plan step ${at.step}`;
    case "fix-step":
      return at.step === null ? "the fix steps" : `fix step ${at.step}`;
    case "verification-command":
      return `verification command ${at.step} (${field(at.command)})`;
    case "review-chunk":
      return `review chunk ${at.chunk} of ${at.count}`;
    case "repair-review":
      return `the ${at.stage} stage's repair review`;
  }
}

function gaveUpText(at: StuckPoint): string {
  const name = stuckPointName(at);
  switch (at.kind) {
    case "plan-step":
      return `${name} is still unchecked — finish it by hand, ${relaunchLane}`;
    case "fix-step":
      return at.step === null
        ? `${name} are still unchecked — finish them by hand, ${relaunchLane}`
        : `${name} is still unchecked — finish it by hand, ${relaunchLane}`;
    case "verification-command":
      return `${name} still fails — fix it by hand, ${relaunchLane}`;
    case "review-chunk":
    case "repair-review":
      return `${name} has no readable report — ${checkReviewAgent}`;
  }
}

// The tool an outside cause names is plain too: a verdict's comes from an
// agent.
function outsideText(cause: OutsideCause, subject: string | undefined): string {
  const plainCause =
    cause.kind === "undeclared-tool" ? { ...cause, tool: field(cause.tool) } : cause;
  return subject === undefined
    ? outsideCauseLine(plainCause)
    : outsideCauseLine(plainCause, field(subject));
}

function outsideVerdictText(verdict: OutsideVerdict): string {
  if (verdict.cause === "undeclared tool")
    return outsideText({ kind: "undeclared-tool", tool: verdict.tool }, "a repair");
  return verdict.cause === "expired login"
    ? `a repair found an expired login — log in to the coding agent again, ${relaunchLane}`
    : outsideCauseLine({ kind: "full-disk" });
}

function laneEndedText(stage: StageLabel): string {
  const where =
    stage === laneStartedLabel ? "before its first stage" : `in the ${stage} stage`;
  return `the lane ended without a result ${where} — relaunch the lane`;
}

function conflictText(blocker: Extract<Blocker, { kind: "conflict" }>): string {
  const conflicts = `merging main into the branch conflicts in ${filesField(blocker.files)}`;
  return blocker.aborted
    ? `${conflicts} — the run aborted that merge: merge ${field(blocker.ref)} into the branch again, resolve the conflicts by hand, commit the merge, ${relaunchLane}`
    : `${conflicts} — resolve the conflict by hand, commit the merge, ${relaunchLane}`;
}

function blockerText(blocker: Blocker): string {
  switch (blocker.kind) {
    case "outside":
      return outsideText(blocker.cause, blocker.subject);
    case "outside-verdict":
      return outsideVerdictText(blocker.verdict);
    case "conflict":
      return conflictText(blocker);
    case "weakened-test":
      return `a repair weakened a test in ${filesField(blocker.files)} — restore its checks by hand, delete the ${blocker.stage} stage's saved repair diffs in .yaawn/plans/, ${relaunchLane}`;
    case "blocked":
      return `${stuckPointName(blocker.at)} cannot pass — rework the plan`;
    case "gave-up":
      return gaveUpText(blocker.at);
    case "agent-not-ready":
      return `the ${blocker.stage} stage's agent ${field(blocker.agent)} is not ready — install it or log in to it again, ${relaunchLane}`;
    case "stage-failed":
      return `the ${blocker.stage} stage failed — fix the cause, ${relaunchLane}`;
    case "lane-ended":
      return laneEndedText(blocker.stage);
    case "lane-failed-after-result":
      return `the lane failed after its result reported every target done — check the lane's output for the error, ${relaunchLane}`;
  }
}

export const unblockLine = (blocker: Blocker): string =>
  `${unblockLead}${blockerText(blocker)}`;

// A cause outside the project: the lane's remaining targets would meet it
// too, so they are not run.
export const isOutsideBlocker = (blocker: Blocker): boolean =>
  blocker.kind === "outside" || blocker.kind === "outside-verdict";

// The blocker a repair verdict that ends the stage names, or null.
export function verdictBlocker(
  verdict: RepairVerdict,
  at: StuckPoint,
): Blocker | null {
  if (verdict.status === "blocked") return { kind: "blocked", at };
  if (verdict.status === "outside") return { kind: "outside-verdict", verdict };
  return null;
}

// Called where a stage fails, next to its failure line. The first blocker a
// target records is what stopped it; a later one is a consequence.
export function recordBlocker(
  handle: SessionHandle,
  issue: number,
  blocker: Blocker | null,
): void {
  if (blocker === null || handle.blockers.has(issue)) return;
  handle.blockers.set(issue, blocker);
}
