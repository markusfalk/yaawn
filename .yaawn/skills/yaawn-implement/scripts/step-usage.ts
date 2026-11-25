import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
  rmSync,
  writeSync,
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  type LaneSession,
  type StepMetric,
  appendIssueRunMetric,
  metricsDir,
} from "./metrics.js";
import { ensureIssueWorktree } from "./issue-worktree.js";
import { commitFailedStepMetrics } from "./metrics-commit.js";
import { commitAndPushStep } from "../../../lib/yaawn-step-push.js";
import {
  type CodexRollout,
  codexHome,
  codexRolloutsIn,
  codexTokenCountEvents,
  newestCodexDayFolders,
  sumRolloutTokens,
} from "./codex-rollout.js";
import { type AgentName } from "../../../lib/yaawn-agents.js";
import {
  type PeakContext,
  claudeWindowPeak,
  codexWindowPeak,
  copilotWindowPeak,
  forEachSafeLine,
  forEachVibeCallInWindow,
  isInWindow,
  isUuid,
  maxVibeMetaBytes,
  readBoundedRegularFile,
  vibeSessionLastTurn,
  vibeWindowPeak,
} from "./peak.js";
import { anyIssueWorktreeFromPorcelain } from "../../../lib/yaawn-porcelain.js";
import {
  type TokenCount,
  addTokens,
  claudeTokens,
  codexTokenCount,
  copilotTokens,
  noTokens,
  vibeTokens,
} from "../../../lib/yaawn-tokens.js";
import { listPorcelain, mainCopy } from "../../../lib/yaawn-worktrees.js";

// Records the token usage of one refine, design, document, or verify step, run
// interactively in the developer's own agent session. `start` drops a marker
// with the step's start time; `finish` sums the session's usage from that
// time to now, appends one line to the issue's metrics log in the issue's
// own worktree, and deletes the marker. A green step (`--outcome done`)
// commits every change of the worktree and pushes the issue's branch; any
// other outcome commits the worktree's metrics changes only. The git-ignored markers live in the
// main copy — at the start the issue may not exist yet; the log line never
// does.
//
// Usage: step-usage.ts start <step>
//        step-usage.ts finish <step> [--issue <n>] [--outcome done|failed]

export type RecordedStep = StepMetric["step"];

export type StepOutcome = "done" | "failed";

const stepOutcomes: readonly StepOutcome[] = ["done", "failed"];

export const recordedSteps: readonly RecordedStep[] = [
  "refine",
  "design",
  "document",
  "verify",
];

export interface StepContext {
  mainCopy: string;
  // The issue's worktree the step's line goes to; null records nothing.
  issueWorktree: (issue: number, step: RecordedStep) => Promise<string | null>;
  copilotHome: string;
  claudeHome: string;
  vibeHome: string;
  codexHome: string;
  now: Date;
}

export type DetectedAgent = AgentName | "unknown";

interface CopilotSession {
  agent: "copilot";
  sessionId: string;
  eventsPath: string;
  mtimeMs: number;
}

interface ClaudeSession {
  agent: "claude";
  sessionId: string;
  transcriptPath: string;
  mtimeMs: number;
}

interface VibeSession {
  agent: "vibe";
  // "unified": logs/session/unified/<uuid>/ with a per-call journal;
  // "legacy": a direct child of logs/session/ with only session totals.
  format: "unified" | "legacy";
  // The session folder's name: a UUID (unified) or a plain name (legacy).
  sessionId: string;
  sessionDir: string;
  mtimeMs: number;
}

interface CodexSession extends CodexRollout {
  agent: "codex";
}

type RunningSession = CopilotSession | ClaudeSession | VibeSession | CodexSession;

interface StepMarker {
  startedAt: Date;
}

type Fields = Record<string, unknown>;

const markersDir = `${metricsDir}/step-markers`;
const maxMarkerBytes = 4 * 1024;
// A marker older than this is a leftover of an earlier day's session, not a
// step still running in another session.
const takeoverWindowMs = 12 * 60 * 60 * 1000;
const usageRecordMarker = '"session.usage_record"';
const jsonlExtension = ".jsonl";
// Plain names only: no leading dot, so never "." or ".."; a leading "-" is
// a Claude project dir name (the absolute path with "/" replaced by "-").
const plainNamePattern = /^-?[A-Za-z0-9][A-Za-z0-9._-]*$/;

function fieldsOf(value: unknown): Fields | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Fields)
    : null;
}

// lstat, so a symlink is never a directory or a regular file here.
function realEntry(
  file: string,
): { isDirectory: boolean; isFile: boolean; mtimeMs: number } | null {
  try {
    const stats = lstatSync(file);
    return {
      isDirectory: stats.isDirectory(),
      isFile: stats.isFile(),
      mtimeMs: stats.mtimeMs,
    };
  } catch {
    return null;
  }
}

// Subfolders of a real folder; readdir's dirents never count a symlink as one.
function realSubfolders(dir: string, isAllowed: (name: string) => boolean): string[] {
  if (!realEntry(dir)?.isDirectory) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && isAllowed(entry.name))
    .map((entry) => entry.name);
}

function newestOf<T extends { mtimeMs: number }>(sessions: T[]): T | null {
  let newest: T | null = null;
  for (const session of sessions) {
    if (!newest || session.mtimeMs > newest.mtimeMs) newest = session;
  }
  return newest;
}

// The running session is the one whose events log changed last. Only UUID
// directory names become path segments, and nothing behind a symlink counts.
export function newestCopilotSession(copilotHome: string): CopilotSession | null {
  const stateDir = path.join(copilotHome, "session-state");
  const sessions: CopilotSession[] = [];
  for (const sessionId of realSubfolders(stateDir, isUuid)) {
    const eventsPath = path.join(stateDir, sessionId, "events.jsonl");
    const events = realEntry(eventsPath);
    if (events?.isFile) {
      sessions.push({ agent: "copilot", sessionId, eventsPath, mtimeMs: events.mtimeMs });
    }
  }
  return newestOf(sessions);
}

// Claude keeps one transcript per session at projects/<project>/<uuid>.jsonl.
// Only a UUID file name is a session, and only a regular file counts.
export function newestClaudeSession(claudeHome: string): ClaudeSession | null {
  const projectsDir = path.join(claudeHome, "projects");
  const sessions: ClaudeSession[] = [];
  for (const project of realSubfolders(projectsDir, (name) => plainNamePattern.test(name))) {
    const projectDir = path.join(projectsDir, project);
    for (const name of readdirSync(projectDir)) {
      if (!name.endsWith(jsonlExtension)) continue;
      const sessionId = name.slice(0, -jsonlExtension.length);
      if (!isUuid(sessionId)) continue;
      const transcriptPath = path.join(projectDir, name);
      const transcript = realEntry(transcriptPath);
      if (transcript?.isFile) {
        sessions.push({ agent: "claude", sessionId, transcriptPath, mtimeMs: transcript.mtimeMs });
      }
    }
  }
  return newestOf(sessions);
}

// A Vibe session folder counts only with a real meta.json, so helper folders
// such as continue-pointers are never sessions; it changes last when its
// meta.json is rewritten.
function vibeSessionIn(
  parentDir: string,
  sessionId: string,
  format: VibeSession["format"],
): VibeSession | null {
  const sessionDir = path.join(parentDir, sessionId);
  const folder = realEntry(sessionDir);
  const meta = realEntry(path.join(sessionDir, "meta.json"));
  if (!folder?.isDirectory || !meta?.isFile) return null;
  const mtimeMs = Math.max(folder.mtimeMs, meta.mtimeMs);
  return { agent: "vibe", format, sessionId, sessionDir, mtimeMs };
}

// Vibe logs each session to a folder under logs/session. Unified sessions
// live one level deeper, at logs/session/unified/<uuid>/; legacy sessions
// are plain-named direct children.
export function newestVibeSession(vibeHome: string): VibeSession | null {
  const sessionsDir = path.join(vibeHome, "logs", "session");
  const unifiedName = "unified";
  const unifiedDir = path.join(sessionsDir, unifiedName);
  const legacyIds = realSubfolders(
    sessionsDir,
    (entry) => entry !== unifiedName && plainNamePattern.test(entry),
  );
  return newestOf(
    [
      ...legacyIds.map((sessionId) => vibeSessionIn(sessionsDir, sessionId, "legacy")),
      ...realSubfolders(unifiedDir, isUuid).map((sessionId) =>
        vibeSessionIn(unifiedDir, sessionId, "unified"),
      ),
    ].filter((session): session is VibeSession => session !== null),
  );
}

// Codex keeps one rollout per session under sessions/YYYY/MM/DD; only the
// newest date folders are scanned, and only regular rollout files count.
export function newestCodexSession(home: string): CodexSession | null {
  return newestOf(
    newestCodexDayFolders(home)
      .flatMap(codexRolloutsIn)
      .map((rollout): CodexSession => ({ agent: "codex", ...rollout })),
  );
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// A failed read never blocks the step, but it is reported, so "no data" in
// the log is never a silent surprise.
function orWarn<T>(what: string, find: () => T | null): T | null {
  try {
    return find();
  } catch (error) {
    console.error(`step-usage: could not read ${what} (${messageOf(error)}); recorded as no data`);
    return null;
  }
}

// The running session is the newest one across all agents; an agent whose
// session folders cannot be listed has none, with a warning.
function newestSession(context: StepContext): RunningSession | null {
  return newestOf<RunningSession>(
    [
      orWarn("the Copilot sessions", () => newestCopilotSession(context.copilotHome)),
      orWarn("the Claude sessions", () => newestClaudeSession(context.claudeHome)),
      orWarn("the Vibe sessions", () => newestVibeSession(context.vibeHome)),
      orWarn("the Codex sessions", () => newestCodexSession(context.codexHome)),
    ].filter((session): session is RunningSession => session !== null),
  );
}

// The newest session's owner, else "unknown".
export function detectAgent(context: StepContext): DetectedAgent {
  return newestSession(context)?.agent ?? "unknown";
}

function markerName(
  session: RunningSession | null,
  agent: DetectedAgent,
  step: RecordedStep,
): string {
  // The session id ties the marker to its session, so a mid-step session
  // switch finds no marker and records nothing.
  if (session) return `${session.agent}-${session.sessionId}-${step}.json`;
  return `${agent}-${step}.json`;
}

function markerPath(mainCopy: string, name: string): string {
  return path.join(mainCopy, markersDir, name);
}

// O_NOFOLLOW guards only the file itself, so the folder must be real too.
function isInRealFolder(file: string): boolean {
  return realEntry(path.dirname(file))?.isDirectory === true;
}

// O_NOFOLLOW: never write through a symlink planted at the marker path.
function writeMarker(file: string, marker: StepMarker): void {
  mkdirSync(path.dirname(file), { recursive: true });
  if (!isInRealFolder(file)) {
    throw new Error("the step-markers folder is not a real directory");
  }
  const descriptor = openSync(
    file,
    constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW,
    0o600,
  );
  try {
    writeSync(descriptor, `${JSON.stringify({ startedAt: marker.startedAt.toISOString() })}\n`);
  } finally {
    closeSync(descriptor);
  }
}

function readMarker(file: string): StepMarker | null {
  if (!isInRealFolder(file)) return null;
  let descriptor: number;
  try {
    descriptor = openSync(
      file,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
  } catch {
    return null;
  }
  try {
    if (!fstatSync(descriptor).isFile()) return null;
    const buffer = Buffer.alloc(maxMarkerBytes);
    const length = readSync(descriptor, buffer, 0, maxMarkerBytes, 0);
    const startedAt = fieldsOf(JSON.parse(buffer.toString("utf-8", 0, length)))
      ?.startedAt;
    if (typeof startedAt !== "string") return null;
    const time = new Date(startedAt);
    return Number.isNaN(time.getTime()) ? null : { startedAt: time };
  } catch {
    return null;
  } finally {
    closeSync(descriptor);
  }
}

// One call's tokens, or null when the line is no usage record in the window.
function recordInWindow(line: string, from: Date, to: Date): TokenCount | null {
  if (!line.includes(usageRecordMarker)) return null;
  try {
    const event = fieldsOf(JSON.parse(line));
    if (event?.type !== "session.usage_record") return null;
    if (!isInWindow(event.timestamp, from, to)) return null;
    return copilotTokens(fieldsOf(event.data)?.usage);
  } catch {
    return null;
  }
}

// Every usage record in the window counts, main agent and subagents alike:
// they all land in the one events log. inputTokens include cached tokens.
export function copilotWindowUsage(
  eventsPath: string,
  from: Date,
  to: Date,
): TokenCount | null {
  let total: TokenCount | null = null;
  forEachSafeLine(eventsPath, (line) => {
    const call = recordInWindow(line, from, to);
    if (call) total = addTokens(total ?? noTokens, call);
  });
  return total;
}

interface ClaudeMessage {
  id: string;
  tokens: TokenCount;
}

// Mapped with the shared Claude usage parser: input includes cache reads and
// writes, cached counts the reads.
function claudeMessageInWindow(
  line: string,
  from: Date,
  to: Date,
): ClaudeMessage | null {
  try {
    const event = fieldsOf(JSON.parse(line));
    if (event?.type !== "assistant") return null;
    if (!isInWindow(event.timestamp, from, to)) return null;
    const message = fieldsOf(event.message);
    const usage = fieldsOf(message?.usage);
    if (typeof message?.id !== "string" || !usage) return null;
    return { id: message.id, tokens: claudeTokens(usage) };
  } catch {
    return null;
  }
}

// The main transcript, then its subagent transcripts. Only plain .jsonl
// names in real folders, and only regular files.
export function claudeTranscripts(session: ClaudeSession): string[] {
  const subagentsDir = path.join(
    path.dirname(session.transcriptPath),
    session.sessionId,
    "subagents",
  );
  const transcripts = [session.transcriptPath];
  if (!realEntry(path.dirname(subagentsDir))?.isDirectory) return transcripts;
  if (!realEntry(subagentsDir)?.isDirectory) return transcripts;
  for (const name of readdirSync(subagentsDir).sort()) {
    if (!name.endsWith(jsonlExtension) || !plainNamePattern.test(name)) continue;
    const transcript = path.join(subagentsDir, name);
    if (realEntry(transcript)?.isFile) transcripts.push(transcript);
  }
  return transcripts;
}

// Content blocks of one message repeat its usage, and subagent transcripts
// repeat sidechain lines, so each message id counts once (its last line).
export function claudeWindowUsage(
  transcripts: readonly string[],
  from: Date,
  to: Date,
): TokenCount | null {
  const messages = new Map<string, TokenCount>();
  for (const transcript of transcripts) {
    forEachSafeLine(transcript, (line) => {
      const message = claudeMessageInWindow(line, from, to);
      if (message) messages.set(message.id, message.tokens);
    });
  }
  let total: TokenCount | null = null;
  for (const tokens of messages.values()) total = addTokens(total ?? noTokens, tokens);
  return total;
}

// The calls in the window, each token_count event repeated by Codex once;
// null when the window holds no call. Throws when the rollout cannot be read
// or a count in the window is malformed.
export function codexWindowUsage(
  rolloutPath: string,
  from: Date,
  to: Date,
): TokenCount | null {
  const events = codexTokenCountEvents(rolloutPath).filter((event) =>
    isInWindow(fieldsOf(event)?.timestamp, from, to),
  );
  const tokens = sumRolloutTokens(rolloutPath, events);
  return events.some((event) => codexTokenCount(event) !== null) ? tokens : null;
}

interface WindowRecord {
  usage: TokenCount | null;
  peakContext: PeakContext | null;
}

const maxVibeChildDepth = 4;

function vibeChildIdOf(entry: unknown): unknown {
  return typeof entry === "string" ? entry : fieldsOf(entry)?.session_id;
}

function isMissingFile(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | null)?.code === "ENOENT";
}

// The meta.json of every unified session. A folder without one is not a
// session and is skipped. Throws when a meta.json cannot be read or parsed,
// as it might link one of the step's child sessions and skipping it would
// record partial usage.
function unifiedVibeMetas(unifiedDir: string): Map<string, Fields> {
  const metas = new Map<string, Fields>();
  for (const sessionId of realSubfolders(unifiedDir, isUuid)) {
    const metaPath = path.join(unifiedDir, sessionId, "meta.json");
    let text: string;
    try {
      text = readBoundedRegularFile(metaPath, maxVibeMetaBytes);
    } catch (error) {
      if (isMissingFile(error)) continue;
      throw error;
    }
    const meta = fieldsOf(JSON.parse(text));
    if (!meta) throw new Error(`${metaPath} is not a JSON object`);
    metas.set(sessionId, meta);
  }
  return metas;
}

// The session's folder followed by its child sessions' (subagents), linked
// either by the child's parent_session_id or the parent's child_sessions,
// down to a bounded depth. Only UUIDs become path segments; each session is
// visited once.
export function vibeSessionDirs(sessionDir: string): string[] {
  const unifiedDir = path.dirname(sessionDir);
  const metas = unifiedVibeMetas(unifiedDir);
  const childrenOf = new Map<string, unknown[]>();
  for (const [sessionId, meta] of metas) {
    const parentId = meta.parent_session_id;
    if (typeof parentId !== "string") continue;
    childrenOf.set(parentId, [...(childrenOf.get(parentId) ?? []), sessionId]);
  }
  const visited = new Set([path.basename(sessionDir)]);
  let level = [...visited];
  for (let depth = 0; depth < maxVibeChildDepth && level.length > 0; depth++) {
    const next: string[] = [];
    for (const parentId of level) {
      const listed = metas.get(parentId)?.child_sessions;
      const candidates = [
        ...(Array.isArray(listed) ? listed.map(vibeChildIdOf) : []),
        ...(childrenOf.get(parentId) ?? []),
      ];
      for (const childId of candidates) {
        if (typeof childId !== "string" || !isUuid(childId) || visited.has(childId)) continue;
        visited.add(childId);
        next.push(childId);
      }
    }
    level = next;
  }
  visited.delete(path.basename(sessionDir));
  return [sessionDir, ...[...visited].map((childId) => path.join(unifiedDir, childId))];
}

// Every journaled call in the window of the given unified Vibe sessions (a
// session and its child sessions), each action once; a call with malformed
// usage is skipped. Null when the window holds no call. Throws when a
// journal cannot be read.
export function vibeWindowUsage(
  sessionDirs: readonly string[],
  from: Date,
  to: Date,
): TokenCount | null {
  let total: TokenCount | null = null;
  const seenActionIds = new Set<string>();
  for (const dir of sessionDirs) {
    forEachVibeCallInWindow(
      dir,
      from,
      to,
      ({ usage }) => {
        try {
          total = addTokens(total ?? noTokens, vibeTokens(usage));
        } catch {
          // A malformed call must not hide the others.
        }
      },
      seenActionIds,
    );
  }
  return total;
}

function windowRecord(
  session: RunningSession | null,
  from: Date,
  to: Date,
): WindowRecord {
  // An unreadable log is "no data": recording must never block a step.
  if (session?.agent === "copilot") {
    const { eventsPath } = session;
    return {
      usage: orWarn("the Copilot usage", () => copilotWindowUsage(eventsPath, from, to)),
      peakContext: orWarn("the Copilot peak context", () => copilotWindowPeak(eventsPath, from, to)),
    };
  }
  if (session?.agent === "claude") {
    const claude = session;
    const transcripts = orWarn("the Claude transcripts", () => claudeTranscripts(claude));
    if (!transcripts) return { usage: null, peakContext: null };
    return {
      usage: orWarn("the Claude usage", () => claudeWindowUsage(transcripts, from, to)),
      peakContext: orWarn("the Claude peak context", () => claudeWindowPeak(transcripts, from, to)),
    };
  }
  // Unified Vibe sessions journal every call, so they window like the others,
  // subagent (child) sessions included.
  if (session?.agent === "vibe" && session.format === "unified") {
    const vibe = session;
    const sessionDirs = orWarn("the Vibe sessions", () => vibeSessionDirs(vibe.sessionDir));
    if (!sessionDirs) return { usage: null, peakContext: null };
    return {
      usage: orWarn("the Vibe usage", () => vibeWindowUsage(sessionDirs, from, to)),
      peakContext: orWarn("the Vibe peak context", () => vibeWindowPeak(sessionDirs, from, to)),
    };
  }
  if (session?.agent === "codex") {
    const { rolloutPath } = session;
    return {
      usage: orWarn("the Codex usage", () => codexWindowUsage(rolloutPath, from, to)),
      peakContext: orWarn("the Codex peak context", () => codexWindowPeak(rolloutPath, from, to)),
    };
  }
  // Legacy Vibe exposes no per-call usage, so its usage stays "no data"; its
  // last turn's context stands in for the peak.
  if (session?.agent === "vibe") {
    const { sessionDir } = session;
    return {
      usage: null,
      peakContext: orWarn("the Vibe last turn", () => vibeSessionLastTurn(sessionDir)),
    };
  }
  console.error("step-usage: no Copilot, Claude, Vibe or Codex session log found; recorded as no data");
  return { usage: null, peakContext: null };
}

function stepSession(
  step: RecordedStep,
  window: WindowRecord,
  durationMs: number,
): LaneSession {
  return {
    session: step,
    usage: window.usage && { allAgents: window.usage },
    peakContext: window.peakContext,
    durationMs,
  };
}

// Without a session, the marker names the agent as "unknown", so the step is
// still logged with its duration as "no data".
export function startStep(step: RecordedStep, context: StepContext): void {
  const session = newestSession(context);
  const agent = session?.agent ?? "unknown";
  writeMarker(markerPath(context.mainCopy, markerName(session, agent, step)), {
    startedAt: context.now,
  });
}

// A recent marker for this step that is not this session's own means the
// step did start, but another agent session on the machine has been written
// to since: the newest session is no longer the one that started the step.
function startedInAnotherSession(step: RecordedStep, context: StepContext): boolean {
  const dir = path.join(context.mainCopy, markersDir);
  if (!realEntry(dir)?.isDirectory) return false;
  return readdirSync(dir)
    .filter((name) => name.endsWith(`-${step}.json`))
    .map((name) => readMarker(path.join(dir, name)))
    .some(
      (marker) =>
        marker !== null &&
        context.now.getTime() - marker.startedAt.getTime() < takeoverWindowMs,
    );
}

// Nothing is recorded either way; the line keeps the miss from being silent.
function reportTakeover(step: RecordedStep, context: StepContext): void {
  if (!startedInAnotherSession(step, context)) return;
  console.error(
    `step-usage: not recorded (the ${step} step was started in another session — a different agent session on this machine was written to more recently than the one that started the step)`,
  );
}

// Without a marker nothing is recorded: the step never started in this
// session, or it was already finished. Without an issue, or without the
// issue's worktree, the marker goes and nothing is recorded: the main copy
// is never written. Only an outcome of `done` commits and pushes the whole
// worktree; anything else commits its metrics alone and pushes them only
// when no other local commit would be published with them.
export async function finishStep(
  step: RecordedStep,
  issue: number | undefined,
  context: StepContext,
  outcome?: StepOutcome,
): Promise<StepMetric | null> {
  const session = newestSession(context);
  const agent = session?.agent ?? "unknown";
  const marker = markerPath(context.mainCopy, markerName(session, agent, step));
  const started = readMarker(marker);
  if (!started) {
    reportTakeover(step, context);
    return null;
  }
  const durationMs = Math.max(
    0,
    context.now.getTime() - started.startedAt.getTime(),
  );
  const record: StepMetric = {
    timestamp: context.now.toISOString(),
    ...(issue !== undefined && { issue }),
    step,
    state: "done",
    agent,
    durationMs,
    sessions: [
      stepSession(step, windowRecord(session, started.startedAt, context.now), durationMs),
    ],
  };
  try {
    if (issue === undefined) return null;
    const worktree = await context.issueWorktree(issue, step);
    if (worktree === null) return null;
    appendIssueRunMetric(worktree, issue, record);
    if (outcome === "done") {
      commitAndPushStep({ worktree, step, issue, mainCopyOf: () => context.mainCopy });
    } else {
      commitFailedStepMetrics(worktree, step, issue, () => context.mainCopy);
    }
  } finally {
    rmSync(marker, { force: true });
  }
  return record;
}

// --- command line

const issuePattern = /^[1-9][0-9]{0,8}$/;

interface StepCommand {
  command: "start" | "finish";
  step: RecordedStep;
  issue?: number;
  // Missing when the flag or its value is missing or unknown.
  outcome?: StepOutcome;
}

const finishFlagsUsage =
  "finish takes --issue <positive issue number> and --outcome done|failed, each at most once";

const finishFlagNames = ["--issue", "--outcome"];

// Flag and value pairs; a trailing flag has an undefined value.
function finishFlags(rest: readonly string[]): Map<string, string | undefined> {
  const flags = new Map<string, string | undefined>();
  for (let index = 0; index < rest.length; index += 2) {
    const flag = rest[index];
    if (!finishFlagNames.includes(flag) || flags.has(flag)) throw new Error(finishFlagsUsage);
    flags.set(flag, rest[index + 1]);
  }
  return flags;
}

function parsedIssue(flags: Map<string, string | undefined>): number | undefined {
  if (!flags.has("--issue")) return undefined;
  const issueArgument = flags.get("--issue");
  if (issueArgument === undefined || !issuePattern.test(issueArgument)) {
    throw new Error("--issue takes one positive issue number, on finish only");
  }
  return Number(issueArgument);
}

const parsedOutcome = (flags: Map<string, string | undefined>): StepOutcome | undefined =>
  stepOutcomes.find((known) => known === flags.get("--outcome"));

export function parseStepCommand(args: readonly string[]): StepCommand {
  const [command, stepArgument, ...rest] = args;
  if (command !== "start" && command !== "finish") {
    throw new Error(
      "usage: step-usage.ts start|finish <step> [--issue <n>] [--outcome done|failed]",
    );
  }
  const step = recordedSteps.find((known) => known === stepArgument);
  if (!step) {
    throw new Error(`step must be one of ${recordedSteps.join(", ")}`);
  }
  if (rest.length === 0) return { command, step };
  if (command !== "finish") throw new Error(finishFlagsUsage);
  const flags = finishFlags(rest);
  const issue = parsedIssue(flags);
  const outcome = parsedOutcome(flags);
  return {
    command,
    step,
    ...(issue !== undefined && { issue }),
    ...(outcome !== undefined && { outcome }),
  };
}

// Verify works on an issue that was implemented already: it never creates a
// worktree. Every earlier step creates the issue's worktree on first use.
async function liveIssueWorktree(
  issue: number,
  step: RecordedStep,
): Promise<string | null> {
  if (step !== "verify") return ensureIssueWorktree(issue);
  return anyIssueWorktreeFromPorcelain(listPorcelain(), issue);
}

// Where each agent keeps its session logs: the folder its own environment
// variable names, else its default below the user's home.
export function agentHomes(
  env: NodeJS.ProcessEnv,
  home: string,
): Pick<StepContext, "copilotHome" | "claudeHome" | "vibeHome"> {
  return {
    copilotHome: env.COPILOT_HOME || path.join(home, ".copilot"),
    claudeHome: env.CLAUDE_CONFIG_DIR || path.join(home, ".claude"),
    vibeHome: env.VIBE_HOME || path.join(home, ".vibe"),
  };
}

function liveContext(): StepContext {
  return {
    mainCopy: mainCopy(),
    issueWorktree: liveIssueWorktree,
    ...agentHomes(process.env, homedir()),
    codexHome: codexHome(),
    now: new Date(),
  };
}

// Recording must never block a workflow step: report and return cleanly.
export async function runStepUsage(
  args: readonly string[],
  contextOf: () => StepContext = liveContext,
): Promise<void> {
  try {
    const { command, step, issue, outcome } = parseStepCommand(args);
    if (command === "start") startStep(step, contextOf());
    else {
      // Fail closed: a forgotten or mistyped outcome never pushes the step's work.
      if (outcome === undefined) console.error("step-usage: --outcome missing — treated as failed");
      await finishStep(step, issue, contextOf(), outcome);
    }
  } catch (error) {
    console.error(
      `step-usage: not recorded (${error instanceof Error ? error.message : "unknown error"})`,
    );
  }
}

// Only the script entry point runs main, so tests can import the functions.
function isEntryPoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) void runStepUsage(process.argv.slice(2));
