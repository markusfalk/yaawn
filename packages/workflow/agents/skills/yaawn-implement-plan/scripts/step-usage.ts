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
import { type AgentName, agentNames, settingsPath } from "./agent.js";
import {
  type PeakContext,
  claudeWindowPeak,
  copilotWindowPeak,
  forEachSafeLine,
  isInWindow,
  isUuid,
  readBoundedRegularFile,
  vibeSessionLastTurn,
} from "./peak.js";
import type { TokenCount } from "./usage.js";
import {
  anyIssueWorktreeFromPorcelain,
  defaultBranches,
  listPorcelain,
  mainCopyFromPorcelain,
} from "./worktrees.js";

// Records the token usage of one prepare, create, save, or verify step, run
// interactively in the developer's own agent session. `start` drops a marker
// with the step's start time; `finish` sums the session's usage from that
// time to now, appends one line to the issue's metrics log in the issue's
// own worktree, and deletes the marker. The git-ignored markers live in the
// main copy — at the start the issue may not exist yet; the log line never
// does.
//
// Usage: step-usage.ts start <step>
//        step-usage.ts finish <step> [--issue <n>]

export type RecordedStep = StepMetric["step"];

export const recordedSteps: readonly RecordedStep[] = [
  "prepare",
  "create",
  "save",
  "verify",
];

export interface StepContext {
  mainCopy: string;
  // The issue's worktree the step's line goes to; null records nothing.
  issueWorktree: (issue: number, step: RecordedStep) => string | null;
  copilotHome: string;
  claudeHome: string;
  vibeHome: string;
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
  sessionDir: string;
  mtimeMs: number;
}

type RunningSession = CopilotSession | ClaudeSession | VibeSession;

interface StepMarker {
  startedAt: Date;
}

type Fields = Record<string, unknown>;

const markersDir = `${metricsDir}/step-markers`;
const maxMarkerBytes = 4 * 1024;
const maxSettingsBytes = 64 * 1024;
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

function tokenCount(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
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

// Vibe logs each session to a folder under logs/session; it changes last
// when its meta.json is rewritten.
export function newestVibeSession(vibeHome: string): VibeSession | null {
  const sessionsDir = path.join(vibeHome, "logs", "session");
  const sessions: VibeSession[] = [];
  for (const name of realSubfolders(sessionsDir, (entry) => plainNamePattern.test(entry))) {
    const sessionDir = path.join(sessionsDir, name);
    const folder = realEntry(sessionDir);
    if (!folder?.isDirectory) continue;
    const meta = realEntry(path.join(sessionDir, "meta.json"));
    const mtimeMs = Math.max(folder.mtimeMs, meta?.isFile ? meta.mtimeMs : 0);
    sessions.push({ agent: "vibe", sessionDir, mtimeMs });
  }
  return newestOf(sessions);
}

function orNull<T>(find: () => T | null): T | null {
  try {
    return find();
  } catch {
    return null;
  }
}

// The running session is the newest one across all agents; an agent whose
// session folders cannot be listed simply has none.
function newestSession(context: StepContext): RunningSession | null {
  return newestOf<RunningSession>(
    [
      orNull(() => newestCopilotSession(context.copilotHome)),
      orNull(() => newestClaudeSession(context.claudeHome)),
      orNull(() => newestVibeSession(context.vibeHome)),
    ].filter((session): session is RunningSession => session !== null),
  );
}

// The settings file is read like any untrusted file: bounded, no symlink,
// and only a known agent name passes.
function settingsAgent(mainCopy: string): AgentName | null {
  try {
    const settings = fieldsOf(
      JSON.parse(
        readBoundedRegularFile(path.join(mainCopy, settingsPath), maxSettingsBytes),
      ),
    );
    return agentNames.find((agent) => agent === settings?.agent) ?? null;
  } catch {
    return null;
  }
}

function fallbackAgent(context: StepContext): DetectedAgent {
  return settingsAgent(context.mainCopy) ?? "unknown";
}

// The newest session's owner, else the settings agent, else "unknown".
export function detectAgent(context: StepContext): DetectedAgent {
  return newestSession(context)?.agent ?? fallbackAgent(context);
}

function markerName(
  session: RunningSession | null,
  agent: DetectedAgent,
  step: RecordedStep,
): string {
  if (session?.agent === "copilot" || session?.agent === "claude") {
    return `${session.agent}-${session.sessionId}-${step}.json`;
  }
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

function addTokens(total: TokenCount | null, call: TokenCount): TokenCount {
  return {
    inputTokens: (total?.inputTokens ?? 0) + call.inputTokens,
    cachedTokens: (total?.cachedTokens ?? 0) + call.cachedTokens,
    outputTokens: (total?.outputTokens ?? 0) + call.outputTokens,
  };
}

// One call's tokens, or null when the line is no usage record in the window.
function recordInWindow(line: string, from: Date, to: Date): TokenCount | null {
  if (!line.includes(usageRecordMarker)) return null;
  try {
    const event = fieldsOf(JSON.parse(line));
    if (event?.type !== "session.usage_record") return null;
    if (!isInWindow(event.timestamp, from, to)) return null;
    const usage = fieldsOf(fieldsOf(event.data)?.usage);
    const inputTokens = tokenCount(usage?.inputTokens);
    const cachedTokens = tokenCount(usage?.cacheReadTokens ?? 0);
    const outputTokens = tokenCount(usage?.outputTokens);
    if (inputTokens === null || cachedTokens === null || outputTokens === null) {
      return null;
    }
    return { inputTokens, cachedTokens, outputTokens };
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
    if (call) total = addTokens(total, call);
  });
  return total;
}

interface ClaudeMessage {
  id: string;
  tokens: TokenCount;
}

// Mapped like usage.ts maps Claude usage: input includes cache reads and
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
    const input = tokenCount(usage.input_tokens);
    const cacheRead = tokenCount(usage.cache_read_input_tokens ?? 0);
    const cacheCreation = tokenCount(usage.cache_creation_input_tokens ?? 0);
    const outputTokens = tokenCount(usage.output_tokens);
    if (input === null || cacheRead === null || cacheCreation === null || outputTokens === null) {
      return null;
    }
    return {
      id: message.id,
      tokens: {
        inputTokens: input + cacheRead + cacheCreation,
        cachedTokens: cacheRead,
        outputTokens,
      },
    };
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
  for (const tokens of messages.values()) total = addTokens(total, tokens);
  return total;
}

interface WindowRecord {
  usage: TokenCount | null;
  peakContext: PeakContext | null;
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
      usage: orNull(() => copilotWindowUsage(eventsPath, from, to)),
      peakContext: orNull(() => copilotWindowPeak(eventsPath, from, to)),
    };
  }
  if (session?.agent === "claude") {
    const claude = session;
    const transcripts = orNull(() => claudeTranscripts(claude));
    if (!transcripts) return { usage: null, peakContext: null };
    return {
      usage: orNull(() => claudeWindowUsage(transcripts, from, to)),
      peakContext: orNull(() => claudeWindowPeak(transcripts, from, to)),
    };
  }
  // Vibe exposes no per-call usage; its last turn's context is the peak.
  if (session?.agent === "vibe") {
    const { sessionDir } = session;
    return {
      usage: null,
      peakContext: orNull(() => vibeSessionLastTurn(sessionDir)),
    };
  }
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

// Without a session, the marker names only the agent from the settings (or
// "unknown"), so the step is still logged with its duration as "no data".
export function startStep(step: RecordedStep, context: StepContext): void {
  const session = newestSession(context);
  const agent = session?.agent ?? fallbackAgent(context);
  writeMarker(markerPath(context.mainCopy, markerName(session, agent, step)), {
    startedAt: context.now,
  });
}

// Without a marker nothing is recorded: the step never started in this
// session, or it was already finished. Without an issue, or without the
// issue's worktree, the marker goes and nothing is recorded: the main copy
// is never written.
export function finishStep(
  step: RecordedStep,
  issue: number | undefined,
  context: StepContext,
): StepMetric | null {
  const session = newestSession(context);
  const agent = session?.agent ?? fallbackAgent(context);
  const marker = markerPath(context.mainCopy, markerName(session, agent, step));
  const started = readMarker(marker);
  if (!started) return null;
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
    const worktree = context.issueWorktree(issue, step);
    if (worktree === null) return null;
    appendIssueRunMetric(worktree, issue, record);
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
}

export function parseStepCommand(args: readonly string[]): StepCommand {
  const [command, stepArgument, ...rest] = args;
  if (command !== "start" && command !== "finish") {
    throw new Error("usage: step-usage.ts start|finish <step> [--issue <n>]");
  }
  const step = recordedSteps.find((known) => known === stepArgument);
  if (!step) {
    throw new Error(`step must be one of ${recordedSteps.join(", ")}`);
  }
  if (rest.length === 0) return { command, step };
  const [flag, issueArgument, ...extra] = rest;
  if (
    command !== "finish" ||
    flag !== "--issue" ||
    issueArgument === undefined ||
    !issuePattern.test(issueArgument) ||
    extra.length > 0
  ) {
    throw new Error("--issue takes one positive issue number, on finish only");
  }
  return { command, step, issue: Number(issueArgument) };
}

// Verify works on an issue that was implemented already: it never creates a
// worktree. Every earlier step creates the issue's worktree on first use.
function liveIssueWorktree(issue: number, step: RecordedStep): string | null {
  if (step !== "verify") return ensureIssueWorktree(issue);
  return anyIssueWorktreeFromPorcelain(listPorcelain(), issue);
}

function liveContext(): StepContext {
  return {
    mainCopy: mainCopyFromPorcelain(listPorcelain(), defaultBranches()),
    issueWorktree: liveIssueWorktree,
    copilotHome: process.env.COPILOT_HOME || path.join(homedir(), ".copilot"),
    claudeHome: path.join(homedir(), ".claude"),
    vibeHome: process.env.VIBE_HOME || path.join(homedir(), ".vibe"),
    now: new Date(),
  };
}

// Recording must never block a workflow step: report and return cleanly.
export function runStepUsage(
  args: readonly string[],
  contextOf: () => StepContext = liveContext,
): void {
  try {
    const { command, step, issue } = parseStepCommand(args);
    if (command === "start") startStep(step, contextOf());
    else finishStep(step, issue, contextOf());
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

if (isEntryPoint()) runStepUsage(process.argv.slice(2));
