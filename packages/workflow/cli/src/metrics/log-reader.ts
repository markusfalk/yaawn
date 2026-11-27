import { constants as fsConstants } from "node:fs";
import fs, { type FileHandle } from "node:fs/promises";
import path from "node:path";

/** The folder of the per-issue logs, relative to the project root: one `yaawn-<issue>.jsonl` per issue. */
export const ISSUE_LOGS_SEGMENTS = [".yaawn", "metrics", "runs"] as const;

/** The file name of an issue's own log; its group is the issue number. */
export const ISSUE_LOG_NAME = /^yaawn-([1-9]\d{0,8})\.jsonl$/;

const RUN_STATES = ["done", "failed", "stopped"] as const;

export type RunState = (typeof RUN_STATES)[number];

/** The five yaawn pipeline steps that record their usage, in pipeline order. */
export const RUN_STEPS = ["refine", "design", "document", "implement", "verify"] as const;

export type RunStep = (typeof RUN_STEPS)[number];

/** The stages of an overnight lane, in run order; a failed or stopped line names the one it ended in. */
const LANE_STAGES = ["implement", "summarize", "review", "fix", "verify"] as const;

export type LaneStage = (typeof LANE_STAGES)[number];

/** The token counts of one agent, or of all agents together, in one session. */
export interface AgentUsage {
  readonly inputTokens: number;
  readonly cachedTokens: number;
  readonly outputTokens: number;
}

/** The largest context of a session, or only its last turn's context when no true peak was recorded. */
export interface RecordedPeak {
  readonly tokens: number;
  readonly kind: "peak" | "lastTurn";
}

/**
 * One session of a run; usage is undefined when the session logged none, label when it is not a string.
 * hasPeakContext tells whether the session has a peakContext key at all, whatever its value; peak is
 * undefined unless that value is a valid recorded peak. durationMs is undefined unless it is a non-negative whole
 * number of milliseconds. agent is the agent that ran the session; undefined ("unknown") unless it is non-empty text
 * of at most MAX_NAME_LENGTH characters, as on lines written before each stage had its own agent.
 */
export interface LoggedSession {
  readonly label: string | undefined;
  readonly usage: readonly AgentUsage[] | undefined;
  readonly hasPeakContext: boolean;
  readonly peak: RecordedPeak | undefined;
  readonly durationMs: number | undefined;
  readonly agent: string | undefined;
}

/** The states a review turn ends in. */
export const REVIEW_TURN_STATES = ["reviewed", "nothing to judge", "sat out"] as const;

export type ReviewTurnState = (typeof REVIEW_TURN_STATES)[number];

/** One finished review turn of a lane: its cycle, perspective id and state, and the findings it raised and settled. */
export interface LoggedReviewTurn {
  readonly cycle: number;
  readonly perspective: string;
  readonly state: ReviewTurnState;
  readonly blocking: number;
  readonly nonBlocking: number;
  readonly applied: number;
  readonly rejected: number;
}

/** The review a lane recorded: its valid turns, at most MAX_REVIEW_TURNS of them. */
export interface LoggedReview {
  readonly turns: readonly LoggedReviewTurn[];
}

/**
 * One logged run of a workflow step. issue is undefined when it is not a number, branch and agent when not a string,
 * durationMs when it is not a non-negative whole number of milliseconds. unassigned is true only when the line says
 * the session that ran the step could not be named with certainty, so its usage was not assigned to any session.
 * cause is read on failed lines only: undefined when the line has no cause key (not recorded), UNKNOWN_CAUSE when
 * its value is not non-empty text of at most MAX_NAME_LENGTH characters, else the recorded text, still unchecked.
 * stage is the lane stage a failed or stopped line ended in; undefined unless it is one of LANE_STAGES. stageAgent
 * is read on failed lines only: the agent the settings assign to that stage, undefined unless it is non-empty text
 * of at most MAX_NAME_LENGTH characters. A bad value is dropped and the line stays readable.
 */
export interface LoggedRun {
  readonly time: number;
  readonly issue: number | undefined;
  readonly step: RunStep;
  readonly branch: string | undefined;
  readonly agent: string | undefined;
  readonly state: RunState;
  readonly cause: string | undefined;
  readonly stage: LaneStage | undefined;
  readonly stageAgent: string | undefined;
  readonly durationMs: number | undefined;
  readonly unassigned: boolean;
  readonly review: LoggedReview | undefined;
  readonly sessions: readonly LoggedSession[];
}

/**
 * An unreadable line: its 1-based number in the log read, or `<file>:<number>` once the issue logs are merged.
 */
export type UnreadableLine = number | string;

export const PR_STATES = ["open", "merged", "closed"] as const;

export type PrState = (typeof PR_STATES)[number];

export const VERIFY_RESULTS = ["passed", "failed", "missing"] as const;

export type VerifyResult = (typeof VERIFY_RESULTS)[number];

/** Fields common to every outcome line: when it was logged and the issue it belongs to. */
export interface OutcomeBase {
  readonly time: number;
  readonly issue: number;
}

/**
 * What a pull request of the issue produced, as far as one line knows it; a field is undefined when the line does
 * not record it or records it invalid. Times are milliseconds since the epoch.
 */
export interface PrOutcomeLine extends OutcomeBase {
  readonly kind: "pr";
  readonly number: number;
  readonly branch: string | undefined;
  readonly state: PrState | undefined;
  readonly openedAt: number | undefined;
  readonly mergedAt: number | undefined;
  readonly additions: number | undefined;
  readonly deletions: number | undefined;
  readonly reviewRounds: number | undefined;
  readonly comments: number | undefined;
  readonly verifyResult: VerifyResult | undefined;
}

/** A deployment of the issue's merged change. */
export interface DeployOutcomeLine extends OutcomeBase {
  readonly kind: "deploy";
  readonly deployedAt: number;
  readonly environment: string | undefined;
  readonly source: string | undefined;
}

/** The value class the issue was labelled with. */
export interface ValueClassOutcomeLine extends OutcomeBase {
  readonly kind: "value-class";
  readonly label: string;
}

/**
 * When the issue was created and closed, and its yaawn labels; labels is undefined when the line records none.
 * closedAt is null when the line records the issue as open, so a reopened issue clears its earlier close.
 */
export interface IssueOutcomeLine extends OutcomeBase {
  readonly kind: "issue";
  readonly createdAt: number | undefined;
  readonly closedAt: number | null | undefined;
  readonly labels: readonly string[] | undefined;
}

/** One logged outcome line; the lines of an issue fold in log order, an absent outcome reads as none recorded. */
export type LoggedOutcome = PrOutcomeLine | DeployOutcomeLine | ValueClassOutcomeLine | IssueOutcomeLine;

/** The readable runs and outcomes of the logs in file order and their unreadable lines. */
export interface MetricsLog {
  readonly runs: readonly LoggedRun[];
  readonly outcomes: readonly LoggedOutcome[];
  readonly unreadableLines: readonly UnreadableLine[];
}

export function issueLogsDir(projectRoot: string): string {
  return path.join(projectRoot, ...ISSUE_LOGS_SEGMENTS);
}

/**
 * The project's metrics logs: every issue's own log in issue order.
 * A missing folder has none; a folder that is a symbolic link or no directory throws UnsafeLogError.
 */
export async function metricsLogPaths(projectRoot: string): Promise<string[]> {
  const dir = issueLogsDir(projectRoot);
  let names: string[];
  try {
    if (!(await fs.lstat(dir)).isDirectory()) {
      throw new UnsafeLogError();
    }
    names = await fs.readdir(dir);
  } catch (error) {
    if (hasCode(error, ["ENOENT"])) {
      return [];
    }
    throw error;
  }
  return names
    .map((name) => ({ name, issue: ISSUE_LOG_NAME.exec(name)?.[1] }))
    .filter((log): log is { name: string; issue: string } => log.issue !== undefined)
    .sort((a, b) => Number(a.issue) - Number(b.issue))
    .map(({ name }) => path.join(dir, name));
}

/** Merges the logs read in order; their unreadable lines are named `<file>:<number>`. */
export function mergeMetricsLogs(logs: readonly { readonly path: string; readonly log: MetricsLog }[]): MetricsLog {
  return {
    runs: logs.flatMap(({ log }) => log.runs),
    outcomes: logs.flatMap(({ log }) => log.outcomes),
    unreadableLines: logs.flatMap(({ path: logPath, log }) =>
      log.unreadableLines.map((line) => `${path.basename(logPath)}:${String(line)}`),
    ),
  };
}

/** Thrown when the log is a symbolic link or not a regular file, so it is never read. */
export class UnsafeLogError extends Error {
  constructor() {
    super("not a regular file");
    this.name = "UnsafeLogError";
  }
}

const MAX_LINE_BYTES = 1024 * 1024;
const CHUNK_BYTES = 64 * 1024;
const NEWLINE = 0x0a;
// A symbolic link opened with O_NOFOLLOW fails with ELOOP (EMLINK on FreeBSD); a folder on Windows with EISDIR.
const UNSAFE_OPEN_CODES = ["ELOOP", "EMLINK", "EISDIR"] as const;
// Windows has no O_NOFOLLOW or O_NONBLOCK.
const O_NOFOLLOW: number | undefined = fsConstants.O_NOFOLLOW;
const O_NONBLOCK: number | undefined = fsConstants.O_NONBLOCK;

/**
 * Reads the log line by line without following a symbolic link; a missing log has no runs.
 * Blank lines are ignored; lines over 1 MiB or without a valid run or outcome are unreadable.
 */
export async function readMetricsLog(logPath: string): Promise<MetricsLog> {
  const handle = await openLog(logPath);
  if (handle === undefined) {
    return { runs: [], outcomes: [], unreadableLines: [] };
  }
  try {
    if (!(await handle.stat()).isFile()) {
      throw new UnsafeLogError();
    }
    return await parseLines(handle);
  } finally {
    await handle.close();
  }
}

async function openLog(logPath: string): Promise<FileHandle | undefined> {
  try {
    if (O_NOFOLLOW === undefined && (await fs.lstat(logPath)).isSymbolicLink()) {
      throw new UnsafeLogError();
    }
    // O_NONBLOCK keeps a named pipe at the log path from blocking the open.
    return await fs.open(logPath, fsConstants.O_RDONLY | (O_NOFOLLOW ?? 0) | (O_NONBLOCK ?? 0));
  } catch (error) {
    if (hasCode(error, ["ENOENT"])) {
      return undefined;
    }
    if (hasCode(error, UNSAFE_OPEN_CODES)) {
      throw new UnsafeLogError();
    }
    throw error;
  }
}

async function parseLines(handle: FileHandle): Promise<MetricsLog> {
  const runs: LoggedRun[] = [];
  const outcomes: LoggedOutcome[] = [];
  const unreadableLines: number[] = [];
  let lineNumber = 0;
  const finishLine = (line: string | undefined): void => {
    lineNumber += 1;
    if (line !== undefined && line.trim() === "") {
      return;
    }
    const entry = line === undefined ? undefined : parseEntry(line);
    if (entry === undefined) {
      unreadableLines.push(lineNumber);
    } else if ("kind" in entry) {
      outcomes.push(entry);
    } else {
      runs.push(entry);
    }
  };
  const splitter = new LineSplitter(finishLine);
  const buffer = Buffer.alloc(CHUNK_BYTES);
  let { bytesRead } = await handle.read(buffer, 0, CHUNK_BYTES, null);
  while (bytesRead > 0) {
    splitter.push(buffer.subarray(0, bytesRead));
    ({ bytesRead } = await handle.read(buffer, 0, CHUNK_BYTES, null));
  }
  splitter.end();
  return { runs, outcomes, unreadableLines };
}

/** Splits bytes into lines and hands each one on; a line over 1 MiB is handed on as undefined and never kept whole. */
class LineSplitter {
  private parts: Buffer[] = [];
  private length = 0;
  private tooLong = false;

  constructor(private readonly onLine: (line: string | undefined) => void) {}

  push(chunk: Buffer): void {
    let start = 0;
    for (let end = chunk.indexOf(NEWLINE); end !== -1; end = chunk.indexOf(NEWLINE, start)) {
      this.append(chunk.subarray(start, end));
      this.flush();
      start = end + 1;
    }
    this.append(chunk.subarray(start));
  }

  end(): void {
    if (this.length > 0 || this.tooLong) {
      this.flush();
    }
  }

  private append(bytes: Buffer): void {
    if (this.tooLong || bytes.length === 0) {
      return;
    }
    this.length += bytes.length;
    if (this.length > MAX_LINE_BYTES) {
      this.tooLong = true;
      this.parts = [];
      return;
    }
    this.parts.push(Buffer.from(bytes));
  }

  private flush(): void {
    this.onLine(this.tooLong ? undefined : Buffer.concat(this.parts).toString("utf8"));
    this.parts = [];
    this.length = 0;
    this.tooLong = false;
  }
}

/** Whether the error carries one of the system error codes. */
export function hasCode(error: unknown, codes: readonly string[]): boolean {
  return isRecord(error) && codes.some((code) => code === error["code"]);
}

/** A line typed "outcome" is an outcome or unreadable, never a run; every other line is a run or unreadable. */
function parseEntry(line: string): LoggedRun | LoggedOutcome | undefined {
  const value = parseJson(line);
  if (!isRecord(value)) {
    return undefined;
  }
  return value["type"] === "outcome" ? parseOutcome(value) : parseRun(value);
}

/** One outcome line of a log; undefined when it is no valid outcome line. */
export function parseOutcomeLine(line: string): LoggedOutcome | undefined {
  const value = parseJson(line);
  return isRecord(value) && value["type"] === "outcome" ? parseOutcome(value) : undefined;
}

// Bounds on the text fields of an outcome line, so a bogus log cannot flood the report.
export const MAX_BRANCH_LENGTH = 255;
export const MAX_NAME_LENGTH = 100;
// Only the yaawn labels of an issue are recorded, at most MAX_LABELS of them.
export const YAAWN_LABEL_PREFIX = "Yaawn: ";
const MAX_LABELS = 20;

/**
 * An outcome needs a valid timestamp, issue and kind and the field its kind cannot do without (a pr's number, a
 * deploy's deployedAt, a value class's label), or the line is unreadable; any other field that is invalid reads
 * as not recorded.
 */
function parseOutcome(value: Readonly<Record<string, unknown>>): LoggedOutcome | undefined {
  const { timestamp, issue, kind } = value;
  const time = timeOf(timestamp);
  if (time === undefined || !isIssueNumber(issue)) {
    return undefined;
  }
  const base = { time, issue };
  switch (kind) {
    case "pr":
      return parsePrOutcome(value, base);
    case "deploy":
      return parseDeployOutcome(value, base);
    case "value-class":
      return parseValueClassOutcome(value, base);
    case "issue":
      return {
        ...base,
        kind: "issue",
        createdAt: timeOf(value["createdAt"]),
        closedAt: closeTimeOf(value["closedAt"]),
        labels: yaawnLabelsOf(value["labels"]),
      };
    default:
      return undefined;
  }
}

function parsePrOutcome(value: Readonly<Record<string, unknown>>, base: OutcomeBase): PrOutcomeLine | undefined {
  const { number, state, verifyResult } = value;
  if (!isIssueNumber(number)) {
    return undefined;
  }
  return {
    ...base,
    kind: "pr",
    number,
    branch: boundedText(value["branch"], MAX_BRANCH_LENGTH),
    state: PR_STATES.find((known) => known === state),
    openedAt: timeOf(value["openedAt"]),
    mergedAt: timeOf(value["mergedAt"]),
    additions: countOf(value["additions"]),
    deletions: countOf(value["deletions"]),
    reviewRounds: countOf(value["reviewRounds"]),
    comments: countOf(value["comments"]),
    verifyResult: VERIFY_RESULTS.find((known) => known === verifyResult),
  };
}

function parseDeployOutcome(
  value: Readonly<Record<string, unknown>>,
  base: OutcomeBase,
): DeployOutcomeLine | undefined {
  const deployedAt = timeOf(value["deployedAt"]);
  if (deployedAt === undefined) {
    return undefined;
  }
  return {
    ...base,
    kind: "deploy",
    deployedAt,
    environment: boundedText(value["environment"], MAX_NAME_LENGTH),
    source: boundedText(value["source"], MAX_NAME_LENGTH),
  };
}

function parseValueClassOutcome(
  value: Readonly<Record<string, unknown>>,
  base: OutcomeBase,
): ValueClassOutcomeLine | undefined {
  const label = boundedText(value["label"], MAX_NAME_LENGTH);
  return label === undefined ? undefined : { ...base, kind: "value-class", label };
}

/** A timestamp as milliseconds since the epoch; undefined unless it is text that parses as a date. */
export function timeOf(value: unknown): number | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const time = Date.parse(value);
  return Number.isNaN(time) ? undefined : time;
}

/** An issue's close time; null when the value is null, recording the issue as open; else as timeOf reads it. */
export function closeTimeOf(value: unknown): number | null | undefined {
  return value === null ? null : timeOf(value);
}

/** The bounded yaawn labels of a label list; undefined unless it is a list. */
export function yaawnLabelsOf(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  return value.filter(isYaawnLabel).slice(0, MAX_LABELS);
}

function isYaawnLabel(value: unknown): value is string {
  return typeof value === "string" && value.startsWith(YAAWN_LABEL_PREFIX) && value.length <= MAX_NAME_LENGTH;
}

/** A non-negative whole number; undefined otherwise. */
export function countOf(value: unknown): number | undefined {
  return isCount(value) ? value : undefined;
}

/** Non-empty text up to maxLength characters; undefined otherwise. */
export function boundedText(value: unknown, maxLength: number): string | undefined {
  return typeof value === "string" && value.length > 0 && value.length <= maxLength ? value : undefined;
}

/** Whether the value is a positive whole number. */
export function isIssueNumber(value: unknown): value is number {
  return isCount(value) && value > 0;
}

function parseRun(value: Readonly<Record<string, unknown>>): LoggedRun | undefined {
  const { timestamp, issue, step, branch, agent, state, durationMs, sessions } = value;
  // A missing or unknown step makes the line unreadable rather than counting its tokens under another step.
  if (typeof timestamp !== "string" || !isRunStep(step) || !isRunState(state) || !Array.isArray(sessions)) {
    return undefined;
  }
  const time = Date.parse(timestamp);
  if (Number.isNaN(time)) {
    return undefined;
  }
  return {
    time,
    issue: typeof issue === "number" && Number.isSafeInteger(issue) ? issue : undefined,
    step,
    branch: typeof branch === "string" ? branch : undefined,
    agent: typeof agent === "string" ? agent : undefined,
    state,
    cause: state === "failed" ? causeOf(value) : undefined,
    stage: state === "done" ? undefined : LANE_STAGES.find((known) => known === value["stage"]),
    stageAgent: state === "failed" ? boundedText(value["stageAgent"], MAX_NAME_LENGTH) : undefined,
    durationMs: isCount(durationMs) ? durationMs : undefined,
    unassigned: value["unassigned"] === true,
    review: reviewOf(value["review"]),
    sessions: sessions.filter(isRecord).map(parseSession),
  };
}

// As many turns as the lane's stored review position holds; a longer list is malformed.
const MAX_REVIEW_TURNS = 600;
// A perspective id as the perspective list allows it; whether the list holds it is the report's concern.
const PERSPECTIVE_ID = /^[a-z]{1,32}$/;

/**
 * The review a line recorded, read as untrusted data: undefined when it is missing, not an object, its counts are
 * not whole numbers or its turns not a list of at most MAX_REVIEW_TURNS; a turn that does not validate is dropped on
 * its own. A bad review never makes the line unreadable.
 */
function reviewOf(value: unknown): LoggedReview | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const { cycles, cyclesRun, parts, turns } = value;
  if (!isIssueNumber(cycles) || !isCount(cyclesRun) || !isCount(parts)) {
    return undefined;
  }
  if (!Array.isArray(turns) || turns.length > MAX_REVIEW_TURNS) {
    return undefined;
  }
  return { turns: turns.flatMap(reviewTurnOf) };
}

function reviewTurnOf(value: unknown): LoggedReviewTurn[] {
  if (!isRecord(value)) {
    return [];
  }
  const { cycle, perspective, blocking, nonBlocking, applied, rejected } = value;
  const state = REVIEW_TURN_STATES.find((known) => known === value["state"]);
  if (!isIssueNumber(cycle) || typeof perspective !== "string" || !PERSPECTIVE_ID.test(perspective)) {
    return [];
  }
  if (state === undefined || !isCount(blocking) || !isCount(nonBlocking) || !isCount(applied) || !isCount(rejected)) {
    return [];
  }
  return [{ cycle, perspective, state, blocking, nonBlocking, applied, rejected }];
}

/** The cause id a failed line uses when the lane could not tell why it failed; a bad cause value reads as it too. */
export const UNKNOWN_CAUSE = "unknown";

/** A bad cause value never makes the line unreadable; only an absent cause key reads as not recorded. */
function causeOf(value: Readonly<Record<string, unknown>>): string | undefined {
  return "cause" in value ? (boundedText(value["cause"], MAX_NAME_LENGTH) ?? UNKNOWN_CAUSE) : undefined;
}

function parseJson(line: string): unknown {
  try {
    return JSON.parse(line) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Main agent and subagents count together; Vibe logs them as one allAgents entry.
 * The usage counts as missing unless every count in it is valid.
 */
function parseSession(session: Readonly<Record<string, unknown>>): LoggedSession {
  const label = session["session"];
  const durationMs = session["durationMs"];
  return {
    label: typeof label === "string" ? label : undefined,
    usage: parseUsage(session["usage"]),
    hasPeakContext: "peakContext" in session,
    peak: parsePeak(session["peakContext"]),
    durationMs: isCount(durationMs) ? durationMs : undefined,
    agent: boundedText(session["agent"], MAX_NAME_LENGTH),
  };
}

function parsePeak(value: unknown): RecordedPeak | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const { tokens, kind } = value;
  if (!isCount(tokens) || (kind !== "peak" && kind !== "lastTurn")) {
    return undefined;
  }
  return { tokens, kind };
}

function parseUsage(usage: unknown): readonly AgentUsage[] | undefined {
  if (!isRecord(usage)) {
    return undefined;
  }
  const agents = "allAgents" in usage ? [usage["allAgents"]] : [usage["mainAgent"], usage["subagents"]];
  const parsed = agents.map(parseAgentUsage);
  return parsed.every((agent): agent is AgentUsage => agent !== undefined) ? parsed : undefined;
}

function parseAgentUsage(value: unknown): AgentUsage | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const { inputTokens, cachedTokens, outputTokens } = value;
  if (!isCount(inputTokens) || !isCount(cachedTokens) || !isCount(outputTokens)) {
    return undefined;
  }
  if (cachedTokens > inputTokens) {
    return undefined;
  }
  return { inputTokens, cachedTokens, outputTokens };
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isRunState(value: unknown): value is RunState {
  return RUN_STATES.some((state) => state === value);
}

function isRunStep(value: unknown): value is RunStep {
  return RUN_STEPS.some((step) => step === value);
}

/** Whether the value is a plain JSON object. */
export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
