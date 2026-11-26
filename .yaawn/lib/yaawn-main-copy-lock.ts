import { randomUUID } from "node:crypto";
import { Buffer } from "node:buffer";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeSync,
  type Stats,
} from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { errorMessage, firstLine } from "./yaawn-errors.js";
import { git } from "./yaawn-git.js";

// Lets only one workflow step update the main copy at a time. The lock is a
// file in the main copy's git folder, so it is never an uncommitted change.
// Built on node's own file functions: payload scripts run without packages.

export interface LockFailure {
  ok: false;
  reason: string;
}

export interface LockOptions {
  waitMs?: number;
  pollMs?: number;
  staleMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

interface Holder {
  pid: number | null;
  startedAt: number;
  token: string | null;
}

const threeMinutes = 180_000;

export const lockTimeoutReason =
  "another step is still updating the main copy — try again";

// Exclusive create never follows a symlink, nor opens an existing file.
const createFlags =
  constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | (constants.O_NOFOLLOW ?? 0);
const readFlags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0);

type CreateResult = "created" | "held" | LockFailure;

const creationFailure = (error: unknown): LockFailure => ({
  ok: false,
  reason: `could not create the main copy lock — ${firstLine(errorMessage(error))}`,
});

// The identity of the file behind `descriptor`, or null when it cannot be read.
function fileIdentity(descriptor: number): Stats | null {
  try {
    return fstatSync(descriptor);
  } catch {
    return null;
  }
}

// Writes the whole holder, then closes the descriptor exactly once.
function writeHolder(descriptor: number, holder: Holder): void {
  const content = Buffer.from(JSON.stringify(holder));
  try {
    const written = writeSync(descriptor, content);
    if (written !== content.length) {
      throw new Error(`wrote only ${written} of ${content.length} bytes`);
    }
  } finally {
    closeSync(descriptor);
  }
}

// Removes the lock this attempt created, only while the path still names that
// same file, so a replacement from another holder is never removed. A lock
// that cannot be identified or removed ages out by its modification time.
function removeOwnLock(lockPath: string, created: Stats | null): void {
  if (created === null) return;
  try {
    const current = lstatSync(lockPath);
    if (current.dev === created.dev && current.ino === created.ino) unlinkSync(lockPath);
  } catch {
    // Already gone, or left to age out.
  }
}

function createLock(lockPath: string, holder: Holder): CreateResult {
  let descriptor: number;
  try {
    descriptor = openSync(lockPath, createFlags, 0o600);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EEXIST" ? "held" : creationFailure(error);
  }
  const created = fileIdentity(descriptor);
  try {
    writeHolder(descriptor, holder);
    return "created";
  } catch (error) {
    removeOwnLock(lockPath, created);
    return creationFailure(error);
  }
}

// The lock file's text, or null when it is gone or cannot be read.
function readLock(lockPath: string): string | null {
  try {
    const descriptor = openSync(lockPath, readFlags);
    try {
      return readFileSync(descriptor, "utf-8");
    } finally {
      closeSync(descriptor);
    }
  } catch {
    return null;
  }
}

const validPid = (value: unknown): number | null =>
  Number.isSafeInteger(value) && (value as number) > 0 ? (value as number) : null;

// A lock without readable contents (just created, or not ours) ages by its
// modification time and is never judged by a pid.
function parseHolder(text: string, lockPath: string): Holder | null {
  try {
    const data = JSON.parse(text) as Partial<Record<keyof Holder, unknown>>;
    if (typeof data.startedAt === "number" && Number.isFinite(data.startedAt)) {
      const token = typeof data.token === "string" ? data.token : null;
      return { pid: validPid(data.pid), startedAt: data.startedAt, token };
    }
  } catch {
    // Falls through to the file's age.
  }
  try {
    return { pid: null, startedAt: lstatSync(lockPath).mtimeMs, token: null };
  } catch {
    return null;
  }
}

// EPERM means the process exists but belongs to someone else; any other
// error keeps the lock (fail closed).
function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

const isStale = (holder: Holder, now: number, staleMs: number): boolean =>
  (holder.pid !== null && !isAlive(holder.pid)) || now - holder.startedAt >= staleMs;

// Removes a lock whose holder crashed or that outlived the stale age. The
// lock is re-read right before removal, so a fresh lock is never removed.
function takeOverStale(lockPath: string, now: number, staleMs: number): boolean {
  const text = readLock(lockPath);
  const holder = text === null ? null : parseHolder(text, lockPath);
  if (holder === null || !isStale(holder, now, staleMs)) return false;
  if (readLock(lockPath) !== text) return false;
  try {
    unlinkSync(lockPath);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT";
  }
}

// Removes the lock only while it still holds this caller's token.
function releaseLock(lockPath: string, token: string): void {
  const text = readLock(lockPath);
  if (text === null || parseHolder(text, lockPath)?.token !== token) return;
  try {
    unlinkSync(lockPath);
  } catch {
    // A lock left behind is taken over once its holder is gone.
  }
}

async function acquireLock(
  lockPath: string,
  token: string,
  options: Required<LockOptions>,
): Promise<LockFailure | null> {
  const { waitMs, pollMs, staleMs, now, sleep } = options;
  const deadline = now() + waitMs;
  for (;;) {
    const created = createLock(lockPath, { pid: process.pid, startedAt: now(), token });
    if (created === "created") return null;
    if (created !== "held") return created;
    if (takeOverStale(lockPath, now(), staleMs)) continue;
    if (now() >= deadline) return { ok: false, reason: lockTimeoutReason };
    await sleep(pollMs);
  }
}

// Runs `run` while holding the lock file at `lockPath`. A held lock is
// re-checked every `pollMs` for up to `waitMs`.
export async function withFileLock<T>(
  lockPath: string,
  run: () => Promise<T>,
  options: LockOptions = {},
): Promise<T | LockFailure> {
  const token = randomUUID();
  const failure = await acquireLock(lockPath, token, {
    waitMs: threeMinutes,
    pollMs: 500,
    staleMs: threeMinutes,
    now: Date.now,
    sleep: (ms) => delay(ms),
    ...options,
  });
  if (failure !== null) return failure;
  try {
    return await run();
  } finally {
    releaseLock(lockPath, token);
  }
}

function mainCopyLockPath(mainCopyPath: string): string | LockFailure {
  try {
    const gitPath = git([
      "-C",
      mainCopyPath,
      "rev-parse",
      "--git-path",
      "yaawn-main-copy-sync.lock",
    ]).trim();
    return path.resolve(mainCopyPath, gitPath);
  } catch (error) {
    return {
      ok: false,
      reason: `could not locate the main copy lock — ${firstLine(errorMessage(error))}`,
    };
  }
}

// Runs `run` while holding the lock in the main copy's git folder.
export async function withMainCopyLock<T>(
  mainCopyPath: string,
  run: () => Promise<T>,
  options: LockOptions = {},
): Promise<T | LockFailure> {
  const lockPath = mainCopyLockPath(mainCopyPath);
  return typeof lockPath === "string"
    ? withFileLock(lockPath, run, options)
    : lockPath;
}
