import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readdirSync,
  readSync,
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import type { Readable } from "node:stream";

// Peak context per agent session: the input of its largest single model call,
// cached tokens included, from the main agent or a subagent (Codex: from its
// session rollout, which has no subagent split). Legacy Vibe
// sessions expose no per-call data, so their value is the last turn's
// context, not a peak; unified Vibe sessions journal every call.

export interface PeakContext {
  tokens: number;
  kind: "peak" | "lastTurn";
}

type Fields = Record<string, unknown>;

const maxLineBytes = 1024 * 1024;
const chunkBytes = 64 * 1024;
const newline = 0x0a;
const usageRecordMarker = '"session.usage_record"';
export const maxVibeMetaBytes = 8 * 1024 * 1024;
const coreInputMarker = '"core_input"';
const journalNamePattern = /^[A-Za-z0-9][A-Za-z0-9._-]*\.jsonl$/;
const subagentIdPattern = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fieldsOf(value: unknown): Fields | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Fields)
    : null;
}

function isTokenCount(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function parsedFields(line: string): Fields | null {
  try {
    return fieldsOf(JSON.parse(line));
  } catch {
    return null;
  }
}

// True when an event's ISO timestamp lies in [from, to]; a missing or
// unparsable timestamp is never in the window.
export function isInWindow(timestamp: unknown, from: Date, to: Date): boolean {
  const time = typeof timestamp === "string" ? Date.parse(timestamp) : NaN;
  return isTimeInWindow(time, from, to);
}

function isTimeInWindow(timeMs: number, from: Date, to: Date): boolean {
  return timeMs >= from.getTime() && timeMs <= to.getTime();
}

function usageRecordInputTokens(event: Fields | null): number | null {
  if (event?.type !== "session.usage_record") return null;
  const inputTokens = fieldsOf(fieldsOf(event.data)?.usage)?.inputTokens;
  return isTokenCount(inputTokens) ? inputTokens : null;
}

function recordInputTokens(line: string): number | null {
  if (!line.includes(usageRecordMarker)) return null;
  return usageRecordInputTokens(parsedFields(line));
}

interface LineSplitter {
  push(part: Buffer): void;
  end(): void;
}

// Calls onLine for every line of at most maxLineBytes; longer lines are
// skipped so a planted giant line cannot exhaust memory.
function boundedLineSplitter(onLine: (line: string) => void): LineSplitter {
  let pending: Buffer[] = [];
  let pendingBytes = 0;
  let skipping = false;
  const keep = (part: Buffer): void => {
    if (skipping) return;
    pendingBytes += part.length;
    if (pendingBytes > maxLineBytes) {
      skipping = true;
      pending = [];
    } else {
      pending.push(Buffer.from(part));
    }
  };
  const endLine = (): void => {
    if (!skipping) onLine(Buffer.concat(pending).toString("utf-8"));
    pending = [];
    pendingBytes = 0;
    skipping = false;
  };
  return {
    push(part) {
      let start = 0;
      for (;;) {
        const end = part.indexOf(newline, start);
        if (end === -1) break;
        keep(part.subarray(start, end));
        endLine();
        start = end + 1;
      }
      keep(part.subarray(start));
    },
    end() {
      if (pendingBytes > 0) endLine();
    },
  };
}

function forEachBoundedLine(
  descriptor: number,
  onLine: (line: string) => void,
): void {
  const chunk = Buffer.alloc(chunkBytes);
  const splitter = boundedLineSplitter(onLine);
  for (;;) {
    const bytesRead = readSync(descriptor, chunk, 0, chunkBytes, null);
    if (bytesRead === 0) break;
    splitter.push(chunk.subarray(0, bytesRead));
  }
  splitter.end();
}

// Session logs are untrusted: sessions run with all tools and could plant a
// symlink, FIFO, or device there. Never follow, never block, bound each line.
export function forEachSafeLine(
  file: string,
  onLine: (line: string) => void,
): void {
  const descriptor = openSync(
    file,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    if (!fstatSync(descriptor).isFile()) {
      throw new Error(`${file} is not a regular file`);
    }
    forEachBoundedLine(descriptor, onLine);
  } finally {
    closeSync(descriptor);
  }
}

export function copilotPeak(eventsPath: string): PeakContext {
  const noRecord = -1;
  let peak = noRecord;
  forEachSafeLine(eventsPath, (line) => {
    const inputTokens = recordInputTokens(line);
    if (inputTokens !== null) peak = Math.max(peak, inputTokens);
  });
  if (peak === noRecord) throw new Error(`${eventsPath} has no usage records`);
  return { tokens: peak, kind: "peak" };
}

// The largest call in [from, to], main agent and subagents alike; null when
// the window holds no usage record. Throws when the log cannot be read.
export function copilotWindowPeak(
  eventsPath: string,
  from: Date,
  to: Date,
): PeakContext | null {
  let peak = -1;
  forEachSafeLine(eventsPath, (line) => {
    if (!line.includes(usageRecordMarker)) return;
    const event = parsedFields(line);
    if (!isInWindow(event?.timestamp, from, to)) return;
    const inputTokens = usageRecordInputTokens(event);
    if (inputTokens !== null) peak = Math.max(peak, inputTokens);
  });
  return peak < 0 ? null : { tokens: peak, kind: "peak" };
}

export const isUuid = (value: string): boolean => uuidPattern.test(value);

// The id becomes a path segment, so only a UUID may pass: no separators, no "..".
export function copilotEventsPath(sessionId: string): string {
  if (!isUuid(sessionId)) {
    throw new Error(`session id ${JSON.stringify(sessionId)} is not a UUID`);
  }
  const copilotHome =
    process.env.COPILOT_HOME || path.join(homedir(), ".copilot");
  return path.join(copilotHome, "session-state", sessionId, "events.jsonl");
}

// Reads at most maxBytes so a file growing after fstat cannot exceed the limit.
export function readBoundedRegularFile(file: string, maxBytes: number): string {
  const descriptor = openSync(
    file,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    if (!fstatSync(descriptor).isFile()) {
      throw new Error(`${file} is not a regular file`);
    }
    const buffer = Buffer.alloc(maxBytes + 1);
    let length = 0;
    for (;;) {
      const bytesRead = readSync(
        descriptor,
        buffer,
        length,
        buffer.length - length,
        null,
      );
      if (bytesRead === 0) break;
      length += bytesRead;
      if (length > maxBytes) {
        throw new Error(`${file} is over the ${maxBytes}-byte limit`);
      }
    }
    return buffer.toString("utf-8", 0, length);
  } finally {
    closeSync(descriptor);
  }
}

function lastTurnPromptTokens(metaPath: string): number | null {
  const meta = fieldsOf(
    JSON.parse(readBoundedRegularFile(metaPath, maxVibeMetaBytes)),
  );
  const tokens = fieldsOf(meta?.stats)?.last_turn_prompt_tokens;
  return isTokenCount(tokens) ? tokens : null;
}

function realDirectory(dir: string): boolean {
  try {
    return lstatSync(dir).isDirectory();
  } catch {
    return false;
  }
}

function subagentMetaPaths(sessionDir: string): string[] {
  const subagentsDir = path.join(sessionDir, "subagents");
  if (!realDirectory(subagentsDir)) return [];
  return readdirSync(subagentsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && subagentIdPattern.test(entry.name))
    .map((entry) => path.join(subagentsDir, entry.name, "meta.json"));
}

// Vibe's session journal is untrusted like every session output: never follow
// a symlink, read regular files only, bound each read, and let only plain
// subagent ids become path segments.
export function vibeLastTurn(outputDir: string): PeakContext {
  return vibeSessionLastTurn(path.join(outputDir, "session"));
}

// The same for one session directory, e.g. one under Vibe's session logs.
export function vibeSessionLastTurn(sessionDir: string): PeakContext {
  if (!realDirectory(sessionDir)) {
    throw new Error(`${sessionDir} is not a directory`);
  }
  let lastTurn = lastTurnPromptTokens(path.join(sessionDir, "meta.json")) ?? -1;
  for (const metaPath of subagentMetaPaths(sessionDir)) {
    try {
      lastTurn = Math.max(lastTurn, lastTurnPromptTokens(metaPath) ?? -1);
    } catch {
      // An unreadable subagent meta must not hide the others.
    }
  }
  if (lastTurn < 0) throw new Error(`${sessionDir} has no last turn`);
  return { tokens: lastTurn, kind: "lastTurn" };
}

// One model call of a unified Vibe session: its raw snake_case usage.
export interface VibeCall {
  actionId: string;
  usage: Fields;
}

// A journal line's model call when it lies in [from, to], else null. Only
// `core_input` records count: `action_result` repeats the same usage.
function vibeCallInWindow(line: string, from: Date, to: Date): VibeCall | null {
  if (!line.includes(coreInputMarker)) return null;
  const record = parsedFields(line);
  if (record?.type !== "core_input") return null;
  const input = fieldsOf(fieldsOf(record.payload)?.input);
  const timeMs = fieldsOf(input?.determinism)?.time_unix_ms;
  if (!isTokenCount(timeMs) || !isTimeInWindow(timeMs, from, to)) return null;
  const command = fieldsOf(input?.command);
  const usage = fieldsOf(fieldsOf(command?.result)?.usage);
  if (typeof command?.action_id !== "string" || !usage) return null;
  return { actionId: command.action_id, usage };
}

// The session's journal files: plain .jsonl names, regular files only,
// in a real journal folder — never through a symlink.
function vibeJournalFiles(sessionDir: string): string[] {
  const journalDir = path.join(sessionDir, "journal");
  if (!realDirectory(sessionDir) || !realDirectory(journalDir)) {
    throw new Error(`${journalDir} is not a directory`);
  }
  return readdirSync(journalDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && journalNamePattern.test(entry.name))
    .map((entry) => path.join(journalDir, entry.name))
    .sort();
}

// Calls onCall once per model call in [from, to] of a unified Vibe session's
// journal: a call journaled again under the same action_id is skipped. Pass
// one seenActionIds set to dedupe across several sessions.
// Throws when the journal cannot be read.
export function forEachVibeCallInWindow(
  sessionDir: string,
  from: Date,
  to: Date,
  onCall: (call: VibeCall) => void,
  seenActionIds: Set<string> = new Set(),
): void {
  for (const journal of vibeJournalFiles(sessionDir)) {
    forEachSafeLine(journal, (line) => {
      const call = vibeCallInWindow(line, from, to);
      if (!call || seenActionIds.has(call.actionId)) return;
      seenActionIds.add(call.actionId);
      onCall(call);
    });
  }
}

// The largest call in [from, to] over the given unified Vibe sessions (a
// session and its child sessions); Vibe's input_tokens already include the
// cached tokens. Null when the window holds no call.
export function vibeWindowPeak(
  sessionDirs: readonly string[],
  from: Date,
  to: Date,
): PeakContext | null {
  let peak = -1;
  const seenActionIds = new Set<string>();
  for (const sessionDir of sessionDirs) {
    forEachVibeCallInWindow(
      sessionDir,
      from,
      to,
      ({ usage }) => {
        if (isTokenCount(usage.input_tokens)) peak = Math.max(peak, usage.input_tokens);
      },
      seenActionIds,
    );
  }
  return peak < 0 ? null : { tokens: peak, kind: "peak" };
}

const claudeInputFields = [
  "input_tokens",
  "cache_read_input_tokens",
  "cache_creation_input_tokens",
] as const;

// One call's context: a missing field counts 0, an invalid one drops the event.
function assistantEventTokens(event: Fields | null): number | null {
  if (event?.type !== "assistant") return null;
  const usage = fieldsOf(fieldsOf(event.message)?.usage);
  if (!usage) return null;
  let tokens = 0;
  for (const field of claudeInputFields) {
    if (!(field in usage)) continue;
    const value = usage[field];
    if (!isTokenCount(value)) return null;
    tokens += value;
  }
  return Number.isFinite(tokens) ? tokens : null;
}

function assistantCallTokens(line: string): number | null {
  return assistantEventTokens(parsedFields(line));
}

// The largest message in [from, to] over the main transcript, its sidechain
// lines, and subagent transcripts; null when the window holds none. A max, so
// repeated messages need no dedupe. Throws when a transcript cannot be read.
export function claudeWindowPeak(
  transcripts: readonly string[],
  from: Date,
  to: Date,
): PeakContext | null {
  let peak = -1;
  for (const transcript of transcripts) {
    forEachSafeLine(transcript, (line) => {
      const event = parsedFields(line);
      if (!isInWindow(event?.timestamp, from, to)) return;
      const tokens = assistantEventTokens(event);
      if (tokens !== null) peak = Math.max(peak, tokens);
    });
  }
  return peak < 0 ? null : { tokens: peak, kind: "peak" };
}

// Keeps a running max over stdout "assistant" events, main agent and
// subagents alike. A max, not a sum: content blocks of one message repeat
// its usage. Stdout is untrusted, so each line is bounded like the files.
export function watchClaudePeak(
  stream: Readable | null,
): () => PeakContext | null {
  let peak = -1;
  if (stream) {
    const splitter = boundedLineSplitter((line) => {
      const tokens = assistantCallTokens(line);
      if (tokens !== null) peak = Math.max(peak, tokens);
    });
    stream.on("data", (chunk: Buffer | string) => {
      splitter.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
    });
    stream.on("end", () => splitter.end());
  }
  return () => (peak < 0 ? null : { tokens: peak, kind: "peak" });
}

export const codexTokenCountMarker = '"token_count"';

// One Codex call's context: a token_count event's last_token_usage, whose
// input_tokens already include the cached tokens. null for any other line,
// an event without info, or an invalid count.
function codexCallTokens(event: Fields | null): number | null {
  const payload = fieldsOf(event?.payload);
  if (event?.type !== "event_msg" || payload?.type !== "token_count") return null;
  const inputTokens = fieldsOf(fieldsOf(payload.info)?.last_token_usage)?.input_tokens;
  return isTokenCount(inputTokens) ? inputTokens : null;
}

// The largest call in the Codex rollout whose line passes isWanted; a max,
// so a repeated token_count event needs no dedupe. Codex reports no
// subagent split: every call is the session's own.
function codexLargestCall(
  rolloutPath: string,
  isWanted: (event: Fields | null) => boolean,
): number {
  let peak = -1;
  forEachSafeLine(rolloutPath, (line) => {
    if (!line.includes(codexTokenCountMarker)) return;
    const event = parsedFields(line);
    const tokens = isWanted(event) ? codexCallTokens(event) : null;
    if (tokens !== null) peak = Math.max(peak, tokens);
  });
  return peak;
}

export function codexPeak(rolloutPath: string): PeakContext {
  const peak = codexLargestCall(rolloutPath, () => true);
  if (peak < 0) throw new Error(`${rolloutPath} has no token_count events`);
  return { tokens: peak, kind: "peak" };
}

// The largest call in [from, to]; null when the window holds none. Throws
// when the rollout cannot be read.
export function codexWindowPeak(
  rolloutPath: string,
  from: Date,
  to: Date,
): PeakContext | null {
  const peak = codexLargestCall(rolloutPath, (event) =>
    isInWindow(event?.timestamp, from, to),
  );
  return peak < 0 ? null : { tokens: peak, kind: "peak" };
}
