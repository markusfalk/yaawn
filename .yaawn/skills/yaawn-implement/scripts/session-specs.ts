import type { ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { AgentName } from "../../../lib/yaawn-agents.js";
import type { Issue } from "../../../lib/yaawn-issues.js";
import { type LaneTimeouts, type SessionKind, sessionAgent } from "./agent.js";
import type { LaneSession } from "./metrics.js";
import type { PeakContext } from "./peak.js";
import { type ImplementChunk, sanitizeStepText } from "./progress-log.js";
import { undoneNote } from "./repair-guard.js";
import type { ReviewChunk } from "./review-diff.js";
import type { OutsideCause } from "./session-retry.js";
import {
  type ConflictStage,
  type FixPass,
  type RepairReviewStage,
  conflictSessionLabel,
  conflictTranscriptPath,
  fixRetryTranscriptPath,
  fixSessionLabel,
  fixTranscriptPath,
  implementRetryFileLabel,
  implementRetryTranscriptPath,
  implementSessionLabel,
  implementTranscriptPath,
  mainUpdateConflictLabel,
  mainUpdateConflictTranscriptPath,
  otherFixPass,
  repairReviewReportPath,
  repairReviewRetryTranscriptPath,
  repairReviewSessionLabel,
  repairReviewTranscriptPath,
  repairVerdictPath,
  retryFileLabel,
  reviewChunkReportPath,
  reviewRetryTranscriptPath,
  reviewSessionLabel,
  reviewTranscriptPath,
  summarizeTranscriptPath,
  usageReportPath,
  verifyFixSessionLabel,
  verifyFixTranscriptPath,
} from "./session-files.js";
import type { Stage } from "./stages.js";
import type { Blocker } from "./unblock.js";

// What a session is: its agent, target, prompt and files. One builder per
// session kind; each reads its stage's saved agent at session start.

// The running session and how to read its peak, so the stop path can
// record it too.
interface InFlightSession {
  readonly spec: SessionSpec;
  readonly claudePeak: () => PeakContext | null;
  readonly elapsed: () => number;
}

export interface SessionHandle {
  // The lane's agent in its metric record: the implement stage's. Each
  // session runs on its own spec's agent.
  readonly laneAgent: AgentName;
  readonly laneIssue: number;
  // Per target, one entry per session that ran.
  readonly usage: Map<number, LaneSession[]>;
  current: ChildProcess | null;
  inFlight: InFlightSession | null;
  // Read once at lane start from the settings.
  readonly timeouts: LaneTimeouts;
  // Aborted when the lane stops: every wait ends at once.
  readonly stop: AbortController;
  // Set when a session or the plan fetch failed on a cause outside the
  // project (an expired login, a full disk): no later session starts.
  outsideCause?: OutsideCause;
  // Per target, the result's "Also repaired outside this issue" lines, one
  // or more per repair session that left changes behind.
  readonly outOfIssue: Map<number, string[]>;
  // Per target, what stopped it: the first failure a stage recorded.
  readonly blockers: Map<number, Blocker>;
}

export interface SessionSpec {
  agent: AgentName;
  target: Issue;
  promptPath: string;
  kind: SessionKind;
  nameSuffix: string;
  // Chosen by the lane, so it knows where Copilot writes its event log.
  sessionId: string;
  // Names the session in the per-target tokens: list and its usage file.
  label: string;
  transcriptPath: string;
  usagePath: string;
  // Filled in after <target>, so placeholder text inside a value stays literal.
  placeholders?: Record<string, string>;
  // Set on a repair session: the run appends the repair block to its prompt.
  repair?: RepairContext;
  // Set on a read-only session's rerun: the run appends why its previous
  // session failed — a read-only review gets no repair block.
  retryReason?: string;
  // What reruns, named in the appended section's heading.
  rerunOf?: ReadOnlyRerun;
}

// The read-only sessions a failed report reruns.
export type ReadOnlyRerun = "chunk" | "repair review";

// The failure a repair session works and where it writes its verdict.
export interface RepairContext {
  failure: string;
  verdictPath: string;
}

const sessionPromptPath =
  ".yaawn/skills/yaawn-implement/assets/session-prompt.md";
const reviewPromptPath =
  ".yaawn/skills/yaawn-implement/assets/review-prompt.md";
const summarizePromptPath =
  ".yaawn/skills/yaawn-implement/assets/summarize-prompt.md";
const fixPromptPath =
  ".yaawn/skills/yaawn-implement/assets/fix-prompt.md";
const verifyFixPromptPath =
  ".yaawn/skills/yaawn-implement/assets/verify-fix-prompt.md";
export const repairBlockPath =
  ".yaawn/skills/yaawn-implement/assets/repair-block.md";
const conflictPromptPath =
  ".yaawn/skills/yaawn-implement/assets/conflict-prompt.md";
const mainUpdateConflictPromptPath = fileURLToPath(
  new URL("../assets/conflict-prompt.md", import.meta.url),
);
const repairReviewPromptPath =
  ".yaawn/skills/yaawn-implement/assets/repair-review-prompt.md";
const maxSessionTitleLength = 50;
const chunkStepPlaceholder = "<chunk-step>";
const chunkFilesPlaceholder = "<chunk-files>";
const chunkReportPlaceholder = "<chunk-report>";
const chunkIndexPlaceholder = "<chunk-index>";
const chunkCountPlaceholder = "<chunk-count>";
const reviewBasePlaceholder = "<review-base>";
const fixPassPlaceholder = "<fix-pass>";
const otherFixPassPlaceholder = "<other-fix-pass>";

function slugify(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function truncateAtWord(slug: string, maxLength: number): string {
  if (slug.length <= maxLength) return slug;
  const words = slug.slice(0, maxLength + 1).split("-");
  return words.length > 1
    ? words.slice(0, -1).join("-")
    : slug.slice(0, maxLength);
}

export function sessionName({ number, title }: Issue): string {
  const shortTitle = truncateAtWord(slugify(title), maxSessionTitleLength);
  return shortTitle ? `${number}-${shortTitle}` : String(number);
}

export function implementSession(
  target: Issue,
  chunk: ImplementChunk,
): SessionSpec {
  const agent = sessionAgent("implement");
  return {
    agent,
    target,
    promptPath: sessionPromptPath,
    kind: "implement",
    nameSuffix: `-${chunk.index}`,
    sessionId: randomUUID(),
    label: implementSessionLabel(chunk.index),
    transcriptPath: implementTranscriptPath(target.number, chunk.index, agent),
    usagePath: usageReportPath(
      target.number,
      implementSessionLabel(chunk.index),
      agent,
    ),
    placeholders: { [chunkStepPlaceholder]: chunk.step },
  };
}

// One repair of a plan step a session left unchecked. <retry> counts the
// repairs of this step and names the session; <repair> counts those of the
// stage and names its verdict. <undone> names why the repair guard undid
// the previous repair session.
export interface ImplementRepair {
  repair: number;
  retry: number;
  undone: string[];
}

// The step's own implement session again, followed by the repair block.
export function implementRepairSession(
  target: Issue,
  chunk: ImplementChunk,
  { repair, retry, undone }: ImplementRepair,
): SessionSpec {
  const spec = implementSession(target, chunk);
  const fileLabel = implementRetryFileLabel(chunk.index, retry);
  return {
    ...spec,
    nameSuffix: `-${chunk.index}-retry-${retry}`,
    label: `${spec.label} retry ${retry}`,
    transcriptPath: implementRetryTranscriptPath(
      target.number,
      chunk.index,
      retry,
      spec.agent,
    ),
    usagePath: usageReportPath(target.number, fileLabel, spec.agent),
    repair: repairContext(
      target.number,
      "implement",
      repair,
      `plan step ${chunk.index} checked no new step in the progress log: ${chunk.step}${undoneNote(undone)}`,
    ),
  };
}

// <review-base>: the commit the summary's diff stat is taken against.
export function summarizeSession(target: Issue, base: string): SessionSpec {
  const agent = sessionAgent("summarize");
  return {
    agent,
    target,
    promptPath: summarizePromptPath,
    kind: "summarize",
    nameSuffix: "-summarize",
    sessionId: randomUUID(),
    label: "summarize",
    transcriptPath: summarizeTranscriptPath(target.number, agent),
    usagePath: usageReportPath(target.number, "summarize", agent),
    placeholders: { [reviewBasePlaceholder]: base },
  };
}

// The review prompt's chunk placeholders get real values: the chunk's number
// and count, its file list, and the path of its report — so the reviewer
// writes a parseable report exactly where the orchestrator reads it back —
// and the review base the chunk's files are diffed against.
export function reviewPlaceholders(
  issue: number,
  chunk: ReviewChunk,
  base: string,
): Record<string, string> {
  return {
    [chunkFilesPlaceholder]: chunk.files
      .map((file) => `- \`${file.path}\``)
      .join("\n"),
    [chunkReportPlaceholder]: reviewChunkReportPath(issue, chunk.index),
    [chunkIndexPlaceholder]: String(chunk.index),
    [chunkCountPlaceholder]: String(chunk.count),
    [reviewBasePlaceholder]: base,
  };
}

// Arguments are passed as an array (no shell), so prompt text and issue
// titles can never be interpreted as shell syntax. The file names were
// checked against safePathPattern, so they cannot break out of the list.
export function reviewSession(
  target: Issue,
  chunk: ReviewChunk,
  base: string,
): SessionSpec {
  const agent = sessionAgent("review");
  return {
    agent,
    target,
    promptPath: reviewPromptPath,
    kind: "review",
    nameSuffix: `-${reviewSessionLabel(chunk.index)}`,
    sessionId: randomUUID(),
    label: reviewSessionLabel(chunk.index),
    transcriptPath: reviewTranscriptPath(target.number, chunk.index, agent),
    usagePath: usageReportPath(
      target.number,
      reviewSessionLabel(chunk.index),
      agent,
    ),
    placeholders: reviewPlaceholders(target.number, chunk, base),
  };
}

// One rerun of a review chunk whose report is unreadable. <retry> counts
// the reruns of this chunk and names the session.
export interface ReviewRetry {
  retry: number;
  reason: string;
}

// The chunk's own review session again, told why the previous one failed.
// The reason is sanitized to a single line without backticks, so it cannot
// close the fence it is embedded in.
export function reviewRetrySession(
  target: Issue,
  chunk: ReviewChunk,
  base: string,
  { retry, reason }: ReviewRetry,
): SessionSpec {
  const spec = reviewSession(target, chunk, base);
  const fileLabel = retryFileLabel(spec.label, retry);
  return {
    ...spec,
    nameSuffix: `-${fileLabel}`,
    label: `${spec.label} retry ${retry}`,
    transcriptPath: reviewRetryTranscriptPath(
      target.number,
      chunk.index,
      retry,
      spec.agent,
    ),
    usagePath: usageReportPath(target.number, fileLabel, spec.agent),
    retryReason: sanitizeStepText(reason),
    rerunOf: "chunk",
  };
}

export function fixSession(target: Issue, pass: FixPass): SessionSpec {
  const agent = sessionAgent("fix");
  return {
    agent,
    target,
    promptPath: fixPromptPath,
    kind: "fix",
    nameSuffix: `-fix-${pass}`,
    sessionId: randomUUID(),
    label: fixSessionLabel(pass),
    transcriptPath: fixTranscriptPath(target.number, pass, agent),
    usagePath: usageReportPath(target.number, fixSessionLabel(pass), agent),
    placeholders: {
      [fixPassPlaceholder]: pass,
      [otherFixPassPlaceholder]: otherFixPass[pass],
    },
  };
}

// One repair of the fix steps a fix pass left unchecked; <step> is the
// first of them.
export type FixRepair = ImplementRepair & { step: string };

// The pass's own fix session again, followed by the repair block.
export function fixRepairSession(
  target: Issue,
  pass: FixPass,
  { repair, retry, undone, step }: FixRepair,
): SessionSpec {
  const spec = fixSession(target, pass);
  const fileLabel = retryFileLabel(spec.label, retry);
  return {
    ...spec,
    nameSuffix: `-fix-${pass}-retry-${retry}`,
    label: `${spec.label} retry ${retry}`,
    transcriptPath: fixRetryTranscriptPath(
      target.number,
      pass,
      retry,
      spec.agent,
    ),
    usagePath: usageReportPath(target.number, fileLabel, spec.agent),
    repair: repairContext(
      target.number,
      "fix",
      repair,
      `fix-steps remain unchecked in the progress log after the ${pass} fix pass: ${step}${undoneNote(undone)}`,
    ),
  };
}

// The failure is sanitized to a single line without backticks, so text from a
// log or command can never break out of the block it is embedded in.
export function repairContext(
  target: number,
  stage: Stage,
  repair: number,
  failure: string,
): RepairContext {
  return {
    failure: sanitizeStepText(failure),
    verdictPath: repairVerdictPath(target, stage, repair),
  };
}

// One failing verification command and the fix attempt that works it;
// <undone> names why the repair guard undid the previous fix session.
export interface VerifyFix {
  index: number;
  step: number;
  command: string;
  log: string;
  undone?: string[];
}

// The command comes only from the commands file; it is still sanitized to a
// single line without backticks so it cannot close the prompt's fence.
export function verifyFixSession(target: Issue, fix: VerifyFix): SessionSpec {
  const agent = sessionAgent("verify");
  const label = verifyFixSessionLabel(fix.index);
  return {
    agent,
    target,
    promptPath: verifyFixPromptPath,
    kind: "verify",
    nameSuffix: `-${label}`,
    sessionId: randomUUID(),
    label,
    transcriptPath: verifyFixTranscriptPath(target.number, fix.index, agent),
    usagePath: usageReportPath(target.number, label, agent),
    placeholders: {
      "<verify-fix-index>": String(fix.index),
      "<verify-step>": String(fix.step),
      "<verify-log>": fix.log,
      // Last, so placeholder text inside the command stays literal.
      "<verify-command>": sanitizeStepText(fix.command),
    },
    repair: repairContext(
      target.number,
      "verify",
      fix.index,
      `verification command ${fix.step} fails: ${fix.command}${undoneNote(fix.undone ?? [])}`,
    ),
  };
}

// Control, format (bidi, zero-width), and line or paragraph separator
// characters that JSON.stringify leaves as they are.
const unescapedInvisibles = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

// split("") yields UTF-16 code units, so a character beyond the BMP becomes
// its escaped surrogate pair.
const unicodeEscape = (character: string): string =>
  character
    .split("")
    .map((unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`)
    .join("");

// One JSON string on one visible line: JSON.parse gives the exact text back.
export const jsonStringLine = (text: string): string =>
  JSON.stringify(text).replace(unescapedInvisibles, unicodeEscape);

// The conflicted files come from git, but their names are written by whoever
// committed them: each is embedded losslessly as one JSON string per line,
// so no name can span lines, close the prompt's fence, or hide characters.
const conflictFileLines = (files: string[]): string =>
  files.map(jsonStringLine).join("\n");

// The file names come last, so placeholder text inside one stays literal;
// the reason is fixed text from the run.
const conflictPlaceholders = (
  files: string[],
  reason: string,
  report: string,
): Record<string, string> => ({
  "<conflict-reason>": reason,
  "<conflict-report>": report,
  "<conflict-files>": conflictFileLines(files),
});

// Conflict session <index> of <stage>: resolves the conflicts a merge of the
// remote default branch stopped with, in <files> only; <reason> says why the
// merge ran. It runs on the stage's own agent and gets no repair block nor a
// report section: the run checks and commits the merge itself.
export function conflictSession(
  target: Issue,
  stage: ConflictStage,
  index: number,
  files: string[],
  reason: string,
): SessionSpec {
  const agent = sessionAgent(stage);
  const label = conflictSessionLabel(stage, index);
  return {
    agent,
    target,
    promptPath: conflictPromptPath,
    kind: stage,
    nameSuffix: `-${label}`,
    sessionId: randomUUID(),
    label,
    transcriptPath: conflictTranscriptPath(target.number, stage, index, agent),
    usagePath: usageReportPath(target.number, label, agent),
    placeholders: conflictPlaceholders(files, reason, ""),
  };
}

// Why a main update outside a lane merged main, as its conflict session
// reads it.
const mainUpdateConflictReason =
  "A workflow step of the issue is starting, and its branch was behind the project's default branch. The run committed the worktree's changes and merged the remote default branch into the issue branch, so the step works on the latest main.";

// The report section a main update's conflict session gets; the report path
// is embedded as one JSON string line, like the file names.
const conflictReportSection = (reportPath: string): string =>
  [
    "",
    "",
    "## Report",
    "",
    "Write how you settled the files to the report file below — the one file outside the list you may write. Write one `<file>: <how it was settled>` line per listed file and nothing else: the file's decoded path exactly as listed, a colon and a space, then in a few words how you combined the two sides, for example `README.md: kept the new install step and the issue's renamed heading`. A file you leave unresolved gets a line saying why. The report path, written by the run as one JSON string — decode it like the file names:",
    "",
    "```text",
    jsonStringLine(reportPath),
    "```",
  ].join("\n");

// The main update's conflict session: resolves the clash a merge of the
// remote default branch stopped with, in <files> only, and writes one line
// per file to <reportPath>. It runs on the fix stage's agent, model, and
// effort. Its prompt is read next to this script — the copy the running
// code ships — never from the worktree, whose copy may be old or itself
// clashing mid-merge.
export function mainUpdateConflictSession(
  target: Issue,
  files: string[],
  reportPath: string,
): SessionSpec {
  const agent = sessionAgent("fix");
  return {
    agent,
    target,
    promptPath: mainUpdateConflictPromptPath,
    kind: "fix",
    nameSuffix: `-${mainUpdateConflictLabel}`,
    sessionId: randomUUID(),
    label: mainUpdateConflictLabel,
    transcriptPath: mainUpdateConflictTranscriptPath(target.number, agent),
    usagePath: usageReportPath(target.number, mainUpdateConflictLabel, agent),
    placeholders: conflictPlaceholders(
      files,
      mainUpdateConflictReason,
      conflictReportSection(reportPath),
    ),
  };
}

// The repair review prompt's placeholders: the stage, its saved repair
// diffs one per line, and the report path the orchestrator reads back. The
// diff paths are listed by the run from names it matched itself, so none
// can break out of the list.
export function repairReviewPlaceholders(
  issue: number,
  stage: RepairReviewStage,
  diffs: string[],
): Record<string, string> {
  return {
    "<repair-stage>": stage,
    "<repair-review-report>": repairReviewReportPath(issue, stage),
    "<repair-diffs>": diffs.map((diff) => `- \`${diff}\``).join("\n"),
  };
}

// The read-only repair review of <stage>: <diffs> are the stage's saved
// repair diffs, listed one per line in its prompt. It runs on the stage's
// own agent.
export function repairReviewSession(
  target: Issue,
  stage: RepairReviewStage,
  diffs: string[],
): SessionSpec {
  const agent = sessionAgent(stage);
  const label = repairReviewSessionLabel(stage);
  return {
    agent,
    target,
    promptPath: repairReviewPromptPath,
    kind: stage,
    nameSuffix: `-${label}`,
    sessionId: randomUUID(),
    label,
    transcriptPath: repairReviewTranscriptPath(target.number, stage, agent),
    usagePath: usageReportPath(target.number, label, agent),
    placeholders: repairReviewPlaceholders(target.number, stage, diffs),
  };
}

// One rerun of a repair review whose report is unreadable, told why — like
// a review chunk's rerun, it gets no repair block. The reason is sanitized
// to a single line without backticks, so it cannot close its fence.
export function repairReviewRetrySession(
  target: Issue,
  stage: RepairReviewStage,
  diffs: string[],
  { retry, reason }: ReviewRetry,
): SessionSpec {
  const spec = repairReviewSession(target, stage, diffs);
  const fileLabel = retryFileLabel(spec.label, retry);
  return {
    ...spec,
    nameSuffix: `-${fileLabel}`,
    label: `${spec.label} retry ${retry}`,
    transcriptPath: repairReviewRetryTranscriptPath(
      target.number,
      stage,
      retry,
      spec.agent,
    ),
    usagePath: usageReportPath(target.number, fileLabel, spec.agent),
    retryReason: sanitizeStepText(reason),
    rerunOf: "repair review",
  };
}
