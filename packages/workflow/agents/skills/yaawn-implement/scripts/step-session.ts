import { randomBytes } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readdirSync,
  readSync,
} from "node:fs";
import path from "node:path";
import { type AgentName } from "../../../lib/yaawn-agents.js";
import { type CodexRollout, codexRolloutsIn, newestCodexDayFolders } from "./codex-rollout.js";
import { isUuid } from "./peak.js";

// Tells which agent session ran a step. Other agent sessions may be active on
// the machine at the same time — an overnight run, a session in another
// project — so the session whose log was written last says nothing. Two
// signals come from the step's own session instead:
//
// - Its session id: Claude Code and Codex name their session in the
//   environment of every command they run. Vibe and Antigravity name none.
// - The start id: `step-usage.ts start` prints a random id, and every agent
//   writes a command's output to its own session log. The one log that holds
//   the id is the log of the session that ran the start.
//
// Session logs are untrusted: sessions run with all tools and could plant a
// symlink, FIFO or device there. Only plain names become path segments,
// nothing behind a symlink counts, and every read is bounded per chunk.

export interface SessionHomes {
  claudeHome: string;
  vibeHome: string;
  codexHome: string;
  antigravityHome: string;
}

export interface SessionIdentity {
  agent: AgentName;
  sessionId: string;
}

export interface ClaudeSession {
  agent: "claude";
  sessionId: string;
  transcriptPath: string;
}

export interface VibeSession {
  agent: "vibe";
  // "unified": logs/session/unified/<uuid>/ with a per-call journal;
  // "legacy": a direct child of logs/session/ with only session totals.
  format: "unified" | "legacy";
  // The session folder's name: a UUID (unified) or a plain name (legacy).
  sessionId: string;
  sessionDir: string;
}

export interface CodexSession extends CodexRollout {
  agent: "codex";
}

export interface AntigravitySession {
  agent: "antigravity";
  // The brain folder's name: the conversation's UUID.
  sessionId: string;
  sessionDir: string;
}

export type AgentSession = ClaudeSession | VibeSession | CodexSession | AntigravitySession;

// The session a step's usage is read from; when none can be named with
// certainty, how many session logs hold the start id (none, or several no
// session id picks one from).
export type StepSession =
  | { assigned: true; session: AgentSession }
  | { assigned: false; holders: number };

export interface StepStart {
  startId: string;
  startedAt: Date;
  // The session ids the start's environment named.
  identities: readonly SessionIdentity[];
}

// The variable each agent sets for the commands it runs. Claude Code names
// the session's transcript, Codex its rollout. Vibe and agy document none,
// so the start id alone picks their session.
const sessionIdVariables: readonly (readonly [AgentName, string])[] = [
  ["claude", "CLAUDE_CODE_SESSION_ID"],
  ["codex", "CODEX_THREAD_ID"],
];

// Plain names only: no leading dot, so never "." or ".."; a leading "-" is
// a Claude project dir name (the absolute path with "/" replaced by "-").
export const plainNamePattern = /^-?[A-Za-z0-9][A-Za-z0-9._-]*$/;
const jsonlExtension = ".jsonl";
const startIdPattern = /^[0-9a-f]{32}$/;
const chunkBytes = 64 * 1024;
// A unified Vibe session keeps its records up to two folders deep, e.g.
// journal/<n>.jsonl, chunks/<sha>.json, generations/<n>/checkpoint.json.
const unifiedVibeDepth = 2;
// agy keeps transcript.jsonl directly in a conversation's brain folder; its
// layout below is undocumented, so one folder more still finds a start id
// written there, and no deeper.
const antigravityDepth = 1;
// Coarse file times must not hide the log line written right after a start.
const writeTimeSlackMs = 60_000;

export const newStartId = (): string => randomBytes(16).toString("hex");

export const isStartId = (value: unknown): value is string =>
  typeof value === "string" && startIdPattern.test(value);

// The sessions the environment names, one per agent that set its variable
// to a UUID; an empty list for Vibe or a plain terminal.
export function envSessionIdentities(env: NodeJS.ProcessEnv): SessionIdentity[] {
  return sessionIdVariables.flatMap(([agent, variable]) => {
    const sessionId = env[variable];
    return sessionId !== undefined && isUuid(sessionId)
      ? [{ agent, sessionId: sessionId.toLowerCase() }]
      : [];
  });
}

export const isSameIdentity = (first: SessionIdentity, second: SessionIdentity): boolean =>
  first.agent === second.agent && first.sessionId === second.sessionId;

// Both lists name the same sessions, in any order.
export function isSameEnvironment(
  first: readonly SessionIdentity[],
  second: readonly SessionIdentity[],
): boolean {
  return (
    first.length === second.length &&
    first.every((identity) => second.some((other) => isSameIdentity(identity, other)))
  );
}

const identityOf = (session: AgentSession): SessionIdentity => ({
  agent: session.agent,
  sessionId: session.sessionId.toLowerCase(),
});

export const isSameSession = (first: AgentSession, second: AgentSession): boolean =>
  isSameIdentity(identityOf(first), identityOf(second));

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
export function realSubfolders(dir: string, isAllowed: (name: string) => boolean): string[] {
  if (!realEntry(dir)?.isDirectory) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && isAllowed(entry.name))
    .map((entry) => entry.name);
}

// Regular files with plain names in a real folder and its real subfolders,
// down to the given depth.
function regularFilesBelow(dir: string, depth: number): string[] {
  if (!realEntry(dir)?.isDirectory) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => plainNamePattern.test(entry.name))
    .flatMap((entry) => {
      const entryPath = path.join(dir, entry.name);
      if (entry.isFile()) return [entryPath];
      return entry.isDirectory() && depth > 0 ? regularFilesBelow(entryPath, depth - 1) : [];
    });
}

// Claude keeps one transcript per session at projects/<project>/<uuid>.jsonl.
// Only a UUID file name is a session, and only a regular file counts.
export function claudeSessions(claudeHome: string): ClaudeSession[] {
  const projectsDir = path.join(claudeHome, "projects");
  return realSubfolders(projectsDir, (name) => plainNamePattern.test(name)).flatMap((project) => {
    const projectDir = path.join(projectsDir, project);
    return readdirSync(projectDir).flatMap((name): ClaudeSession[] => {
      const sessionId = name.slice(0, -jsonlExtension.length);
      if (!name.endsWith(jsonlExtension) || !isUuid(sessionId)) return [];
      const transcriptPath = path.join(projectDir, name);
      return realEntry(transcriptPath)?.isFile
        ? [{ agent: "claude", sessionId, transcriptPath }]
        : [];
    });
  });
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

// A Vibe session folder counts only with a real meta.json, so helper folders
// such as continue-pointers are never sessions.
function vibeSessionIn(
  parentDir: string,
  sessionId: string,
  format: VibeSession["format"],
): VibeSession | null {
  const sessionDir = path.join(parentDir, sessionId);
  return realEntry(path.join(sessionDir, "meta.json"))?.isFile
    ? { agent: "vibe", format, sessionId, sessionDir }
    : null;
}

// Vibe logs each session to a folder under logs/session. Unified sessions
// live one level deeper, at logs/session/unified/<uuid>/; legacy sessions
// are plain-named direct children.
export function vibeSessions(vibeHome: string): VibeSession[] {
  const sessionsDir = path.join(vibeHome, "logs", "session");
  const unifiedName = "unified";
  const unifiedDir = path.join(sessionsDir, unifiedName);
  const legacyIds = realSubfolders(
    sessionsDir,
    (entry) => entry !== unifiedName && plainNamePattern.test(entry),
  );
  return [
    ...legacyIds.map((sessionId) => vibeSessionIn(sessionsDir, sessionId, "legacy")),
    ...realSubfolders(unifiedDir, isUuid).map((sessionId) =>
      vibeSessionIn(unifiedDir, sessionId, "unified"),
    ),
  ].filter((session): session is VibeSession => session !== null);
}

// Codex keeps one rollout per session under sessions/YYYY/MM/DD; only the
// newest date folders are scanned, and only regular rollout files count.
export function codexSessions(home: string): CodexSession[] {
  return newestCodexDayFolders(home)
    .flatMap(codexRolloutsIn)
    .map((rollout): CodexSession => ({ agent: "codex", ...rollout }));
}

// agy keeps each conversation in a folder at brain/<uuid>/; only a real
// folder with a UUID name is a session.
export function antigravitySessions(antigravityHome: string): AntigravitySession[] {
  const brainDir = path.join(antigravityHome, "brain");
  return realSubfolders(brainDir, isUuid).map(
    (sessionId): AntigravitySession => ({
      agent: "antigravity",
      sessionId,
      sessionDir: path.join(brainDir, sessionId),
    }),
  );
}

// Every file the session writes its commands' output to.
function sessionLogFiles(session: AgentSession): string[] {
  switch (session.agent) {
    case "claude":
      return claudeTranscripts(session);
    case "codex":
      return [session.rolloutPath];
    case "vibe":
      return regularFilesBelow(
        session.sessionDir,
        session.format === "unified" ? unifiedVibeDepth : 0,
      );
    case "antigravity":
      return regularFilesBelow(session.sessionDir, antigravityDepth);
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isMissingFile(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | null)?.code === "ENOENT";
}

// Whether the regular file holds the text, read chunk by chunk so a match
// across two chunks still counts. A file gone since it was listed holds
// nothing; any other failure throws.
function fileHolds(file: string, text: string): boolean {
  const needle = Buffer.from(text);
  let descriptor: number;
  try {
    descriptor = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    if (isMissingFile(error)) return false;
    throw error;
  }
  try {
    if (!fstatSync(descriptor).isFile()) return false;
    const buffer = Buffer.alloc(chunkBytes + needle.length);
    let carried = 0;
    for (;;) {
      const bytesRead = readSync(descriptor, buffer, carried, chunkBytes, null);
      if (bytesRead === 0) return false;
      const filled = carried + bytesRead;
      if (buffer.subarray(0, filled).includes(needle)) return true;
      carried = Math.min(needle.length - 1, filled);
      buffer.copy(buffer, 0, filled - carried, filled);
    }
  } finally {
    closeSync(descriptor);
  }
}

const isWrittenSince = (file: string, sinceMs: number): boolean =>
  (realEntry(file)?.mtimeMs ?? -Infinity) >= sinceMs;

// A failed search never blocks the step, but it is reported.
function orWarn<T>(what: string, find: () => T[]): T[] {
  try {
    return find();
  } catch (error) {
    console.error(`step-usage: could not search ${what} (${messageOf(error)})`);
    return [];
  }
}

function allSessions(homes: SessionHomes): AgentSession[] {
  return [
    ...orWarn("the Claude sessions", () => claudeSessions(homes.claudeHome)),
    ...orWarn("the Vibe sessions", () => vibeSessions(homes.vibeHome)),
    ...orWarn("the Codex sessions", () => codexSessions(homes.codexHome)),
    ...orWarn("the Antigravity sessions", () => antigravitySessions(homes.antigravityHome)),
  ];
}

// Whether a log the session wrote to since the start holds the start id;
// only those logs are read.
function holdsStartId(session: AgentSession, start: StepStart): boolean {
  const sinceMs = start.startedAt.getTime() - writeTimeSlackMs;
  return sessionLogFiles(session).some(
    (file) => isWrittenSince(file, sinceMs) && fileHolds(file, start.startId),
  );
}

// A session whose logs cannot be read holds nothing, with a warning.
function safelyHoldsStartId(session: AgentSession, start: StepStart): boolean {
  try {
    return holdsStartId(session, start);
  } catch (error) {
    console.error(
      `step-usage: could not search the ${session.agent} session ${session.sessionId} (${messageOf(error)})`,
    );
    return false;
  }
}

// Every session whose log holds the start id.
export function sessionsHoldingStart(homes: SessionHomes, start: StepStart): AgentSession[] {
  return allSessions(homes).filter((session) => safelyHoldsStartId(session, start));
}

// The one session whose log holds the start id. When several do — a copied
// or forked session repeats its log — the session ids of the start's and the
// finish's environments pick one; else nothing is assigned.
export function sessionOfStart(
  homes: SessionHomes,
  start: StepStart,
  finishIdentities: readonly SessionIdentity[],
): StepSession {
  const holders = sessionsHoldingStart(homes, start);
  const named =
    holders.length === 1
      ? holders
      : holders.filter((session) =>
          [...start.identities, ...finishIdentities].some((identity) =>
            isSameIdentity(identity, identityOf(session)),
          ),
        );
  const [session] = named;
  return named.length === 1 && session
    ? { assigned: true, session }
    : { assigned: false, holders: holders.length };
}
