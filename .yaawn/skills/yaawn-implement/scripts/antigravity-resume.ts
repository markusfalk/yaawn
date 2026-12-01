import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

// Resuming an interrupted agy session. The earlier session's transcript (its
// stream-json stdout) names the conversation in its init and result events;
// one with no successful result event was cut off — by a usage limit, an
// outage, a timeout, or a stopped run — and its conversation goes on with
// `--conversation <id>`. There is deliberately no `--continue` fallback:
// every lane shares ~/.gemini/antigravity-cli, so "the last conversation"
// may be another parallel lane's. Without a known id the session starts
// fresh. The transcript path is per issue and session, inside the lane's own
// worktree, so an id never crosses lanes.

type Fields = Record<string, unknown>;

// agy's home, read at call time. agy documents no variable that moves it.
export const antigravityHome = (): string =>
  path.join(homedir(), '.gemini', 'antigravity-cli');

// The init event is the first line; a result event may carry the session's
// whole final answer, so the tail window is larger.
const headBytes = 64 * 1024;
const tailBytes = 1024 * 1024;
const newline = '\n';

// Also checked in agent.ts before it becomes an argument: never a flag.
export const conversationIdPattern = /^[A-Za-z0-9][A-Za-z0-9-]{0,127}$/;

function eventOf(line: string): Fields | null {
  try {
    const event: unknown = JSON.parse(line);
    return typeof event === 'object' && event !== null && !Array.isArray(event)
      ? (event as Fields)
      : null;
  } catch {
    return null;
  }
}

function readAt(descriptor: number, position: number, length: number): string {
  const buffer = Buffer.alloc(length);
  let filled = 0;
  for (;;) {
    const bytesRead = readSync(
      descriptor,
      buffer,
      filled,
      length - filled,
      position + filled,
    );
    filled += bytesRead;
    if (bytesRead === 0 || filled === length) break;
  }
  return buffer.toString('utf-8', 0, filled);
}

// Only whole lines: a window that starts or ends inside a line drops it.
function windowLines(
  descriptor: number,
  start: number,
  end: number,
  size: number,
): string[] {
  const lines = readAt(descriptor, start, end - start).split(newline);
  return lines.slice(start > 0 ? 1 : 0, end < size ? -1 : undefined);
}

// The byte ranges to read: the whole file when it fits in head and tail —
// adjacent windows would each drop one half of the line across their seam —
// else a disjoint head and tail.
const readWindows = (size: number): Array<[number, number]> =>
  size <= headBytes + tailBytes
    ? [[0, size]]
    : [
        [0, headBytes],
        [size - tailBytes, size],
      ];

// The transcript is untrusted — the session ran with all tools and could
// leave a symlink, FIFO, or device there: never follow, never block, and
// read only its head and tail.
function transcriptEvents(transcriptPath: string): Fields[] {
  const descriptor = openSync(
    transcriptPath,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stats = fstatSync(descriptor);
    if (!stats.isFile()) return [];
    const { size } = stats;
    return readWindows(size)
      .flatMap(([start, end]) => windowLines(descriptor, start, end, size))
      .map(eventOf)
      .filter((event): event is Fields => event !== null);
  } finally {
    closeSync(descriptor);
  }
}

// Also how session-retry.ts tells a failed session's result event apart, so
// the resume reader and the failure classifier agree on "success".
export const isSuccessResult = (event: Fields): boolean =>
  event.type === 'result' &&
  typeof event.status === 'string' &&
  event.status.toLowerCase() === 'success';

const conversationIdOf = (event: Fields): string | null =>
  typeof event.conversation_id === 'string' &&
  conversationIdPattern.test(event.conversation_id)
    ? event.conversation_id
    : null;

// The conversation to resume, or null to start fresh. Best effort: an
// unreadable transcript starts fresh and never fails the session.
export function interruptedConversation(transcriptPath: string): string | null {
  let events: Fields[];
  try {
    events = transcriptEvents(transcriptPath);
  } catch {
    return null;
  }
  if (events.some(isSuccessResult)) return null;
  const ids = events
    .map(conversationIdOf)
    .filter((id): id is string => id !== null);
  return ids.at(-1) ?? null;
}
