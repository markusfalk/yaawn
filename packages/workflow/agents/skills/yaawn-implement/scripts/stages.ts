import { issueRefs } from "../../../lib/yaawn-issues.js";
import { agentNames } from "../../../lib/yaawn-agents.js";
import {
  type ReviewPerspective,
  reviewPerspectives,
} from "../../../lib/yaawn-review-perspectives.js";

export const STAGES = [
  "implement",
  "summarize",
  "review",
  "fix",
  "verify",
] as const;

export type Stage = (typeof STAGES)[number];

// A lane that stops before its first stage marker arrives has no stage yet.
export const laneStartedLabel = "started";

export type StageLabel = Stage | typeof laneStartedLabel;

export type LaneOutcomeState = "started" | "done" | "failed" | "stopped";

export interface LaneOutcome {
  issue: number;
  state: LaneOutcomeState;
  stage?: StageLabel;
}

const stageMarkerPrefix = "yaawn-stage:";

export function stageMarker(issue: number, stage: Stage): string {
  return `${stageMarkerPrefix} ${issue} ${stage}`;
}

// Lane output is untrusted: accept only the exact marker of the lane's own issue.
export function parseStageMarker(line: string, issue: number): Stage | undefined {
  return STAGES.find((stage) => line === stageMarker(issue, stage));
}

// The review turn a lane announces before each turn's review and fix.
export interface ReviewTurnMark {
  perspective: ReviewPerspective;
  cycle: number;
  cycles: number;
}

const reviewTurnMarkerPrefix = "yaawn-review-turn:";

export function reviewTurnMarker(
  issue: number,
  id: string,
  cycle: number,
  cycles: number,
): string {
  return `${reviewTurnMarkerPrefix} ${issue} ${id} ${cycle} ${cycles}`;
}

// Bounded fields only; the exact form is checked by rebuilding the line.
const reviewTurnPattern = /^yaawn-review-turn: \d{1,9} ([a-z]{1,32}) (\d{1,9}) (\d{1,9})$/;

// The shipped perspective with <id>, or undefined. A list that cannot be read
// shows the plain stage instead of stopping the launcher on a lane's line.
function knownPerspective(id: string): ReviewPerspective | undefined {
  try {
    return reviewPerspectives().find((perspective) => perspective.id === id);
  } catch {
    return undefined;
  }
}

// Lane output is untrusted: accept only the exact marker of the lane's own
// issue with a shipped perspective id and 1 <= cycle <= cycles.
export function parseReviewTurnMarker(
  line: string,
  issue: number,
): ReviewTurnMark | undefined {
  const match = reviewTurnPattern.exec(line);
  if (match === null) return undefined;
  const [, id, cycleText, cyclesText] = match;
  const cycle = Number(cycleText);
  const cycles = Number(cyclesText);
  if (cycle < 1 || cycle > cycles) return undefined;
  if (line !== reviewTurnMarker(issue, id, cycle, cycles)) return undefined;
  const perspective = knownPerspective(id);
  return perspective === undefined ? undefined : { perspective, cycle, cycles };
}

// The stage as a progress line names it: with the review turn when one is known.
export function stageWithTurn(stage: StageLabel, turn?: ReviewTurnMark): string {
  if (turn === undefined) return stage;
  return `${stage} — ${turn.perspective.name} (cycle ${turn.cycle} of ${turn.cycles})`;
}

// The stage line with the agent tag of the stage's session, when one is known.
export function withAgentTag(label: string, tag: string | undefined): string {
  return tag === undefined ? label : `${label} ${tag}`;
}

// Stages whose steps a lane announces as bullets under the stage line.
export const STEP_STAGES = ["implement", "summarize", "verify"] as const satisfies readonly Stage[];

export type StepStage = (typeof STEP_STAGES)[number];

export interface StepMark {
  stage: StepStage;
  step: number;
  text: string;
}

export interface FixMark {
  findings: number;
  blocking: number;
}

export interface FindingMark {
  finding: number;
  text: string;
}

// A text field of a step or finding marker: printable characters only, single
// spaces between them, no space at either end. Control, format (bidi, zero-width),
// separator, private-use, unassigned, and lone surrogate code points never match.
const markerTextPattern = String.raw`[^\p{C}\p{Z}](?:[^\p{C}\p{Z}]| )*`;
const markerTextOutside = /[\p{C}\p{Z}]+/gu;

export const stepTextMax = 240;
export const findingTextMax = 400;

// The text as a marker carries it: every run of non-printable characters and
// whitespace folded into one space, trimmed, and capped at <max> characters.
// A text the marker pattern matched folds to itself, and an over-cap one caps
// to a shorter one, so rebuilding a parsed line also rejects an over-cap text.
function markerText(text: string, max: number): string {
  return capCodePoints(text.replace(markerTextOutside, " ").trim(), max);
}

// The text cut to at most <max> code points, never splitting a surrogate pair:
// an over-cap text keeps its first <max> - 1 code points, trimmed, and ends in "…".
export function capCodePoints(text: string, max: number): string {
  const characters = [...text];
  if (characters.length <= max) return text;
  return `${characters.slice(0, max - 1).join("").trimEnd()}…`;
}

const stepMarkerPrefix = "yaawn-step:";

export function stepMarker(issue: number, stage: StepStage, step: number, text: string): string {
  return `${stepMarkerPrefix} ${issue} ${stage} ${step} ${markerText(text, stepTextMax)}`;
}

// Bounded fields only; the exact form is checked by rebuilding the line.
const stepPattern = new RegExp(
  String.raw`^yaawn-step: \d{1,9} ([a-z]{1,16}) (\d{1,9}) (${markerTextPattern})$`,
  "u",
);

function isStepStage(stage: string): stage is StepStage {
  return (STEP_STAGES as readonly string[]).includes(stage);
}

// Lane output is untrusted: accept only the exact marker of the lane's own issue
// with a stage that has steps, step >= 1, and printable text of at most
// `stepTextMax` characters.
export function parseStepMarker(line: string, issue: number): StepMark | undefined {
  const match = stepPattern.exec(line);
  if (match === null) return undefined;
  const [, stage, stepText, text] = match;
  const step = Number(stepText);
  if (!isStepStage(stage) || step < 1) return undefined;
  if (line !== stepMarker(issue, stage, step, text)) return undefined;
  return { stage, step, text };
}

const fixMarkerPrefix = "yaawn-fix:";

export function fixMarker(issue: number, findings: number, blocking: number): string {
  return `${fixMarkerPrefix} ${issue} ${findings} ${blocking}`;
}

const fixPattern = /^yaawn-fix: \d{1,9} (\d{1,9}) (\d{1,9})$/;

// Lane output is untrusted: accept only the exact marker of the lane's own issue
// with 0 <= blocking <= findings.
export function parseFixMarker(line: string, issue: number): FixMark | undefined {
  const match = fixPattern.exec(line);
  if (match === null) return undefined;
  const findings = Number(match[1]);
  const blocking = Number(match[2]);
  if (blocking > findings) return undefined;
  if (line !== fixMarker(issue, findings, blocking)) return undefined;
  return { findings, blocking };
}

const findingMarkerPrefix = "yaawn-finding:";

export function findingMarker(issue: number, finding: number, text: string): string {
  return `${findingMarkerPrefix} ${issue} ${finding} ${markerText(text, findingTextMax)}`;
}

const findingPattern = new RegExp(
  String.raw`^yaawn-finding: \d{1,9} (\d{1,9}) (${markerTextPattern})$`,
  "u",
);

// Lane output is untrusted: accept only the exact marker of the lane's own issue
// with finding >= 1 and printable text of at most `findingTextMax` characters.
export function parseFindingMarker(line: string, issue: number): FindingMark | undefined {
  const match = findingPattern.exec(line);
  if (match === null) return undefined;
  const [, findingText, text] = match;
  const finding = Number(findingText);
  if (finding < 1) return undefined;
  if (line !== findingMarker(issue, finding, text)) return undefined;
  return { finding, text };
}

// The two parts of a To-unblock text: what went wrong (cause) and what to do (hint).
export interface FailureNote {
  cause: string;
  hint: string;
}

// The cap of each part of a failure note, on the unblock marker and on the
// failed line alike, so a part the marker accepts is never cut on screen.
export const failureNoteTextMax = 240;

const unblockMarkerPrefix = "yaawn-unblock:";

// The cause field never holds an em dash, so the first " — " of the marker
// always ends the cause; the hint after it may hold any.
const markerCausePattern = String.raw`[^\p{C}\p{Z}—](?:[^\p{C}\p{Z}—]| )*`;

// The cause as the marker carries it: every em dash a hyphen, then folded and
// capped like any marker text.
const markerCause = (cause: string): string =>
  markerText(cause.replaceAll("—", "-"), failureNoteTextMax);

// The cause and the hint of the run's own To-unblock text of the target that
// stopped the lane: "yaawn-unblock: <issue> <cause> — <hint>".
export function unblockMarker(issue: number, note: FailureNote): string {
  const hint = markerText(note.hint, failureNoteTextMax);
  return `${unblockMarkerPrefix} ${issue} ${markerCause(note.cause)} — ${hint}`;
}

// Bounded fields only; the exact form is checked by rebuilding the line.
const unblockPattern = new RegExp(
  String.raw`^yaawn-unblock: \d{1,9} (${markerCausePattern}) — (${markerTextPattern})$`,
  "u",
);

// Lane output is untrusted: accept only the exact marker of the lane's own issue
// with a printable cause without an em dash and a printable hint, each of at
// most `failureNoteTextMax` characters.
export function parseUnblockMarker(line: string, issue: number): FailureNote | undefined {
  const match = unblockPattern.exec(line);
  if (match === null) return undefined;
  const [, cause, hint] = match;
  if (line !== unblockMarker(issue, { cause, hint })) return undefined;
  return { cause, hint };
}

// A session (or gh call) that hit a usage limit or an outage waits before it
// runs again; the lane announces the wait so the terminal shows the pause and
// when it resumes: "yaawn-wait: <issue> <tool> <kind> <resetAt> <label>".
export type WaitKind = "usage-limit" | "outage";

export interface WaitMark {
  readonly tool: string;
  readonly kind: WaitKind;
  // Epoch ms of the stated reset; null when the error stated none.
  readonly resetAt: number | null;
  readonly label: string;
}

export const waitLabelMax = 120;

const waitMarkerPrefix = "yaawn-wait:";

// 0 stands for no stated reset, so the field stays digits only.
export function waitMarker(issue: number, mark: WaitMark): string {
  const reset = mark.resetAt === null ? 0 : mark.resetAt;
  return `${waitMarkerPrefix} ${issue} ${mark.tool} ${mark.kind} ${reset} ${markerText(mark.label, waitLabelMax)}`;
}

// Bounded fields only; the exact form is checked by rebuilding the line.
const waitPattern = new RegExp(
  String.raw`^yaawn-wait: \d{1,9} ([a-z]{1,12}) (usage-limit|outage) (\d{1,15}) (${markerTextPattern})$`,
  "u",
);

const knownWaitTool = (tool: string): boolean =>
  tool === "gh" || (agentNames as readonly string[]).includes(tool);

// Lane output is untrusted: accept only the exact marker of the lane's own
// issue with a shipped agent (or gh) as the tool, a known kind, a safe reset
// field, and printable label text of at most `waitLabelMax` characters.
export function parseWaitMarker(line: string, issue: number): WaitMark | undefined {
  const match = waitPattern.exec(line);
  if (match === null) return undefined;
  const [, tool, kind, resetText, label] = match;
  const reset = Number(resetText);
  if (!knownWaitTool(tool) || !Number.isSafeInteger(reset) || reset < 0) return undefined;
  const mark: WaitMark = {
    tool,
    kind: kind as WaitKind,
    resetAt: reset === 0 ? null : reset,
    label,
  };
  if (line !== waitMarker(issue, mark)) return undefined;
  return mark;
}

// Nested lines carry no issue prefix: the parent stage or review line names it.
const stepBulletIndent = "  ";

// "fix" sits under "review" of the "#<issue> review …" line above it, whatever
// the issue number's width.
const fixLineIndent = (issue: number): string => " ".repeat(`#${issue} `.length);

// One level under the fix line.
const findingBulletIndent = (issue: number): string => `${fixLineIndent(issue)}  `;

// Every stage's step bullet reads "Step <n> — <text>"; the number comes only
// from the mark's step field, so an emitter sends bare text.
export function stepBullet(mark: StepMark): string {
  return `${stepBulletIndent}* Step ${mark.step} — ${mark.text}`;
}

export function fixLine(issue: number, mark: FixMark, tag: string | undefined): string {
  const counts = `fix (${mark.findings} finding(s), ${mark.blocking} blocking)`;
  return `${fixLineIndent(issue)}${withAgentTag(counts, tag)}`;
}

// "Finding <n>" is the finding's "### <n>." number in the review report; the
// word keeps it apart from the "#<issue>" of the lines around it.
export function findingBullet(issue: number, mark: FindingMark): string {
  return `${findingBulletIndent(issue)}* Finding ${mark.finding} — ${mark.text}`;
}

// Each field folded and capped like a marker's text; a field that folds to
// nothing leaves the bare line.
export function failedLine(issue: number, note: FailureNote | undefined): string {
  const bare = `#${issue} failed`;
  if (note === undefined) return bare;
  const cause = markerText(note.cause, failureNoteTextMax);
  const hint = markerText(note.hint, failureNoteTextMax);
  if (cause === "" || hint === "") return bare;
  return `${bare} — ${cause} — to unblock: ${hint}`;
}

// "2h 3m", "45m", "30s": the pause's remaining wait, coarse on purpose.
function waitDurationText(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
  }
  if (minutes >= 1) return `${minutes}m`;
  return `${Math.floor(ms / 1000)}s`;
}

// The pause as a progress line: the session's label, what it hit, and when it
// resumes — "in <duration>" counted from <now>, so tests pass their own clock.
export function waitLine(issue: number, mark: WaitMark, now = Date.now()): string {
  const paused = `#${issue} ${mark.label} paused`;
  if (mark.kind === "outage") {
    return `${paused} — hit a ${mark.tool} outage — waiting, then runs again`;
  }
  const resetAt = mark.resetAt;
  if (resetAt === null || Number.isNaN(new Date(resetAt).getTime())) {
    return `${paused} — hit ${mark.tool}'s usage limit — waiting, then runs again`;
  }
  const remaining = Math.max(0, resetAt - now);
  return `${paused} — hit ${mark.tool}'s usage limit, resumes at ${new Date(resetAt).toISOString()} (in ${waitDurationText(remaining)}), then runs again`;
}

export function runningResult(
  issue: number,
  stage: StageLabel,
  turn?: ReviewTurnMark,
): string {
  return `#${issue} running — stage ${stageWithTurn(stage, turn)}`;
}

export function stoppedResult(issue: number, stage: StageLabel): string {
  return `#${issue} stopped in ${stage}`;
}

function issuesIn(lanes: LaneOutcome[], states: LaneOutcomeState[]): number[] {
  return lanes
    .filter((lane) => states.includes(lane.state))
    .map((lane) => lane.issue);
}

function failedPart(failed: number[]): string {
  const refs = failed.length > 0 ? ` (${issueRefs(failed)})` : "";
  return `${failed.length} failed${refs}`;
}

function stoppedPart(stopped: LaneOutcome[]): string {
  const refs = stopped
    .map((lane) => `#${lane.issue} in ${lane.stage ?? laneStartedLabel}`)
    .join(", ");
  return `, ${stopped.length} stopped (${refs})`;
}

export function runResultLine(lanes: LaneOutcome[]): string {
  const done = issuesIn(lanes, ["done"]);
  if (done.length === lanes.length)
    return `run result: all ${lanes.length} lanes done`;
  const failed = issuesIn(lanes, ["started", "failed"]);
  const stopped = lanes.filter((lane) => lane.state === "stopped");
  const stoppedSuffix = stopped.length > 0 ? stoppedPart(stopped) : "";
  return `run result: ${done.length} done, ${failedPart(failed)}${stoppedSuffix}`;
}
