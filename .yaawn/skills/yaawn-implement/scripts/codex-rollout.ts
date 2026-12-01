import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
} from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { errorMessage } from '../../../lib/yaawn-errors.js';
import {
  type TokenCount,
  sumCodexTokenCounts,
} from '../../../lib/yaawn-tokens.js';
import { codexTokenCountMarker, forEachSafeLine, isUuid } from './peak.js';

// Codex reports usage only in its own session rollout: one JSONL file per
// session at $CODEX_HOME/sessions/YYYY/MM/DD/rollout-<time>-<uuid>.jsonl,
// filed under the local date the session started. Its first line
// (session_meta) names the session's working directory and start time.
// Sessions run with all tools allowed, so everything below CODEX_HOME is
// untrusted: plain names only, real folders and regular files only, never
// through a symlink, every read bounded. A rollout holds prompts and code,
// so no error ever quotes its content — only the file and the field.

export interface CodexSessionContext {
  codexHome: string;
  // The lane's worktree, passed to codex exec as --cd.
  workingDirectory: string;
  startedAt: Date;
  now: Date;
}

export interface CodexRollout {
  // The session id from the file name: a UUID.
  sessionId: string;
  rolloutPath: string;
  mtimeMs: number;
}

type Fields = Record<string, unknown>;

const rolloutNamePattern =
  /^rollout-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-([0-9a-f-]{36})\.jsonl$/i;
const yearPattern = /^\d{4}$/;
const monthOrDayPattern = /^\d{2}$/;
const maxMetaLineBytes = 1024 * 1024;
const chunkBytes = 64 * 1024;
const newline = 0x0a;
// The lane measures a session's start as now minus its duration after its
// output drained (at most 5 s), so a rollout begun a little earlier still
// counts. Lanes run one session at a time per worktree: an earlier session
// of the same worktree falls inside this slack only if it ran shorter.
const startSlackMs = 10_000;
const newestDayFolderCount = 7;

export function codexHome(): string {
  return process.env.CODEX_HOME || path.join(homedir(), '.codex');
}

function fieldsOf(value: unknown): Fields | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Fields)
    : null;
}

function isRealDirectory(dir: string): boolean {
  try {
    return lstatSync(dir).isDirectory();
  } catch {
    return false;
  }
}

// Newest first by name; readdir's dirents never count a symlink as a folder.
function subfoldersNewestFirst(dir: string, pattern: RegExp): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && pattern.test(entry.name))
    .map((entry) => entry.name)
    .sort()
    .reverse();
}

// The newest date folders under sessions/, newest first.
export function newestCodexDayFolders(home: string): string[] {
  const sessionsDir = path.join(home, 'sessions');
  if (!isRealDirectory(sessionsDir)) return [];
  const days: string[] = [];
  for (const year of subfoldersNewestFirst(sessionsDir, yearPattern)) {
    const yearDir = path.join(sessionsDir, year);
    for (const month of subfoldersNewestFirst(yearDir, monthOrDayPattern)) {
      const monthDir = path.join(yearDir, month);
      for (const day of subfoldersNewestFirst(monthDir, monthOrDayPattern)) {
        days.push(path.join(monthDir, day));
        if (days.length === newestDayFolderCount) return days;
      }
    }
  }
  return days;
}

function rolloutIn(dayDir: string, name: string): CodexRollout | null {
  const sessionId = rolloutNamePattern.exec(name)?.[1];
  if (sessionId === undefined || !isUuid(sessionId)) return null;
  const rolloutPath = path.join(dayDir, name);
  try {
    const stats = lstatSync(rolloutPath);
    return stats.isFile() ? { sessionId, rolloutPath, mtimeMs: stats.mtimeMs } : null;
  } catch {
    return null;
  }
}

// The day folder's rollouts: regular files with a rollout name only.
export function codexRolloutsIn(dayDir: string): CodexRollout[] {
  return readdirSync(dayDir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => rolloutIn(dayDir, entry.name))
    .filter((rollout): rollout is CodexRollout => rollout !== null);
}

const pad = (value: number): string => String(value).padStart(2, '0');

// The local date's folder, when every folder on the way is a real one.
function realDayFolder(home: string, at: Date): string | null {
  const segments = [
    'sessions',
    String(at.getFullYear()),
    pad(at.getMonth() + 1),
    pad(at.getDate()),
  ];
  let dir = home;
  for (const segment of segments) {
    dir = path.join(dir, segment);
    if (!isRealDirectory(dir)) return null;
  }
  return dir;
}

// A session that crosses midnight is still filed under its start date.
function sessionDayFolders(session: CodexSessionContext, earliest: Date): string[] {
  const days = [earliest, session.startedAt, session.now]
    .map((at) => realDayFolder(session.codexHome, at))
    .filter((dir): dir is string => dir !== null);
  return [...new Set(days)];
}

// Reads at most maxMetaLineBytes: Codex's first line is its session_meta.
function readFirstLine(file: string): string {
  const descriptor = openSync(
    file,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    if (!fstatSync(descriptor).isFile()) {
      throw new Error(`${file} is not a regular file`);
    }
    const buffer = Buffer.alloc(maxMetaLineBytes);
    let length = 0;
    while (length < buffer.length) {
      const size = Math.min(chunkBytes, buffer.length - length);
      const bytesRead = readSync(descriptor, buffer, length, size, null);
      if (bytesRead === 0) break;
      const end = buffer.subarray(0, length + bytesRead).indexOf(newline, length);
      if (end !== -1) return buffer.toString('utf-8', 0, end);
      length += bytesRead;
    }
    if (length === buffer.length) {
      throw new Error(`${file} has a first line over ${maxMetaLineBytes} bytes`);
    }
    return buffer.toString('utf-8', 0, length);
  } finally {
    closeSync(descriptor);
  }
}

interface SessionMeta {
  cwd: string;
  startedAtMs: number;
}

// null when the first line is no valid session_meta: such a rollout cannot
// be tied to a session, so it is never counted.
function sessionMetaOf(rolloutPath: string): SessionMeta | null {
  try {
    const line = fieldsOf(JSON.parse(readFirstLine(rolloutPath)));
    const payload = fieldsOf(line?.payload);
    if (line?.type !== 'session_meta' || typeof payload?.cwd !== 'string') {
      return null;
    }
    const timestamp = payload.timestamp ?? line.timestamp;
    const startedAtMs = typeof timestamp === 'string' ? Date.parse(timestamp) : NaN;
    if (!path.isAbsolute(payload.cwd) || Number.isNaN(startedAtMs)) return null;
    return { cwd: payload.cwd, startedAtMs };
  } catch {
    return null;
  }
}

function realPathOf(dir: string): string {
  try {
    return realpathSync(dir);
  } catch {
    return path.resolve(dir);
  }
}

interface MatchedRollout {
  rolloutPath: string;
  startedAtMs: number;
}

// The newest rollout that started in the session's working directory at or
// after its start. Parallel lanes run in their own worktrees, so their
// rollouts never match. Throws when no rollout matches.
export function findCodexRollout(session: CodexSessionContext): string {
  const earliest = new Date(session.startedAt.getTime() - startSlackMs);
  const workingDirectory = realPathOf(session.workingDirectory);
  const matches = sessionDayFolders(session, earliest)
    .flatMap(codexRolloutsIn)
    .flatMap(({ rolloutPath }): MatchedRollout[] => {
      const meta = sessionMetaOf(rolloutPath);
      if (!meta || meta.startedAtMs < earliest.getTime()) return [];
      if (realPathOf(meta.cwd) !== workingDirectory) return [];
      return [{ rolloutPath, startedAtMs: meta.startedAtMs }];
    })
    .sort((first, second) => second.startedAtMs - first.startedAtMs);
  if (matches.length === 0) {
    throw new Error(
      `no Codex rollout for ${session.workingDirectory} since ${earliest.toISOString()} under ${path.join(session.codexHome, 'sessions')}`,
    );
  }
  return matches[0].rolloutPath;
}

// Every token_count line of the rollout, parsed. A line that does not parse
// fails the whole read: a partial sum would pass for the session's usage.
export function codexTokenCountEvents(rolloutPath: string): unknown[] {
  const events: unknown[] = [];
  forEachSafeLine(rolloutPath, (line) => {
    if (!line.includes(codexTokenCountMarker)) return;
    try {
      events.push(JSON.parse(line));
    } catch {
      throw new Error(`${rolloutPath} has a token_count line that is not valid JSON`);
    }
  });
  return events;
}

// The summed calls of the given rollout events; a malformed count throws,
// naming the file and the field.
export function sumRolloutTokens(
  rolloutPath: string,
  events: readonly unknown[],
): TokenCount {
  try {
    return sumCodexTokenCounts(events);
  } catch (error) {
    throw new Error(`${rolloutPath}: ${errorMessage(error)}`);
  }
}
