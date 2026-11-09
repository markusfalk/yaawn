import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readlinkSync } from "node:fs";
import { plansDir } from "../../../lib/yaawn-paths.js";
import { metricsDir } from "./metrics.js";

// The diff a review covers: changed files outside the plans and metrics
// directories, packed into chunks by size, and snapshots that prove a review left the
// tree untouched.

interface TreeSnapshot {
  head: string;
  status: string;
  trackedDiffHash: string;
  untrackedHash: string;
}

export interface DiffFile {
  path: string;
  size: number;
}

interface StatusEntry {
  path: string;
  untracked: boolean;
}

export interface ReviewChunk {
  index: number;
  count: number;
  files: DiffFile[];
}

const defaultReviewChunkBytes = 100 * 1024;

// numstat counts lines, not bytes: a changed line is estimated at this size.
const estimatedBytesPerDiffLine = 100;

const safePathPattern = /^[A-Za-z0-9._@+/-]+$/;
const numstatPattern = /^(-|\d+)\t(-|\d+)\t(.*)$/s;
const gitOutputMaxBuffer = 512 * 1024 * 1024;
// Working files and run logs are written by the run itself, never reviewed.
const outsidePlansAndMetrics = [
  "--",
  ".",
  `:!${plansDir}`,
  `:!${metricsDir}`,
];

function git(args: string[]): string {
  return execFileSync("git", args, {
    encoding: "utf-8",
    maxBuffer: gitOutputMaxBuffer,
  });
}

function sha256(content: string | Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

// Symlinks are hashed by target path, never followed (e.g. to /dev/zero).
function untrackedFileContent(file: string): string | Buffer {
  return lstatSync(file).isSymbolicLink()
    ? readlinkSync(file)
    : readFileSync(file);
}

function untrackedFilesHash(): string {
  const hash = createHash("sha256");
  git([
    "ls-files",
    "--others",
    "--exclude-standard",
    "-z",
    ...outsidePlansAndMetrics,
  ])
    .split("\0")
    .filter(Boolean)
    .forEach((file) =>
      hash.update(file).update("\0").update(untrackedFileContent(file)),
    );
  return hash.digest("hex");
}

// Status alone misses further edits to an already-modified file, so the
// tracked diff and the untracked files' contents are hashed as well.
export function treeSnapshot(): TreeSnapshot {
  return {
    head: git(["rev-parse", "HEAD"]).trim(),
    status: git([
      "status",
      "--porcelain",
      "--untracked-files=all",
      ...outsidePlansAndMetrics,
    ]),
    trackedDiffHash: sha256(
      git(["diff", "HEAD", "--binary", ...outsidePlansAndMetrics]),
    ),
    untrackedHash: untrackedFilesHash(),
  };
}

export function snapshotsMatch(before: TreeSnapshot, after: TreeSnapshot): boolean {
  return (
    before.head === after.head &&
    before.status === after.status &&
    before.trackedDiffHash === after.trackedDiffHash &&
    before.untrackedHash === after.untrackedHash
  );
}

function unparseable(kind: string, field: string): Error {
  return new Error(`unparseable git ${kind} entry ${JSON.stringify(field)}`);
}

// Porcelain v1 with -z: "XY path"; a rename or copy adds its source path as
// a field of its own, which is skipped — the destination is what changed.
export function parseStatusEntries(output: string): StatusEntry[] {
  const fields = output.split("\0");
  const entries: StatusEntry[] = [];
  for (let index = 0; index < fields.length; index++) {
    const field = fields[index];
    if (field === "") continue;
    if (field.length < 4 || field[2] !== " ") throw unparseable("status", field);
    const code = field.slice(0, 2);
    entries.push({ path: field.slice(3), untracked: code === "??" });
    if (/[RC]/.test(code)) index++;
  }
  return entries;
}

// numstat with -z: "added\tdeleted\tpath", or for a rename "added\tdeleted\t"
// followed by the source and destination paths as fields of their own.
// Binary files show "-" counts and map to null.
export function parseNumstat(output: string): Map<string, number | null> {
  const fields = output.split("\0");
  const changedLines = new Map<string, number | null>();
  for (let index = 0; index < fields.length; index++) {
    if (fields[index] === "") continue;
    const match = numstatPattern.exec(fields[index]);
    if (!match) throw unparseable("numstat", fields[index]);
    const [, added, deleted, inlinePath] = match;
    const path = inlinePath === "" ? (fields[index + 2] ?? "") : inlinePath;
    if (inlinePath === "") index += 2;
    const binary = added === "-" || deleted === "-";
    changedLines.set(path, binary ? null : Number(added) + Number(deleted));
  }
  return changedLines;
}

// File names end up in a prompt: only a strict character set passes, with
// no option-like leading "-" and no empty, "." or ".." segments.
export function isSafePath(path: string): boolean {
  return (
    safePathPattern.test(path) &&
    !path.startsWith("-") &&
    path
      .split("/")
      .every((segment) => segment !== "" && segment !== "." && segment !== "..")
  );
}

function comparePaths(left: DiffFile, right: DiffFile): number {
  if (left.path === right.path) return 0;
  return left.path < right.path ? -1 : 1;
}

// Greedy next-fit in path order, so related files stay together and the
// result is deterministic. A file larger than the limit gets its own chunk.
export function packDiffChunks(
  files: DiffFile[],
  limitBytes = defaultReviewChunkBytes,
): DiffFile[][] {
  const chunks: DiffFile[][] = [];
  let current: DiffFile[] = [];
  let currentSize = 0;
  for (const file of [...files].sort(comparePaths)) {
    if (current.length > 0 && currentSize + file.size > limitBytes) {
      chunks.push(current);
      current = [];
      currentSize = 0;
    }
    current.push(file);
    currentSize += file.size;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

// Never follows a symlink; a deleted file has no size on disk.
function sizeOnDisk(path: string): number {
  try {
    return lstatSync(path).size;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return 0;
    throw error;
  }
}

// A file in git status but not in numstat (e.g. a mode change) weighs 0.
function trackedFileSize(
  path: string,
  changedLines: number | null | undefined,
): number {
  if (changedLines === undefined) return 0;
  if (changedLines === null) return sizeOnDisk(path);
  return changedLines * estimatedBytesPerDiffLine;
}

function assertSafePaths(entries: StatusEntry[]): void {
  const unsafe = entries.filter((entry) => !isSafePath(entry.path));
  if (unsafe.length === 0) return;
  const names = unsafe.map((entry) => JSON.stringify(entry.path)).join(", ");
  throw new Error(
    `${unsafe.length} changed file name(s) outside the safe character set [A-Za-z0-9._@+/-] cannot be listed for review: ${names}`,
  );
}

// The actual diff outside the plans and metrics directories, not the plan's
// file list.
export function changedFiles(): DiffFile[] {
  const entries = parseStatusEntries(
    git([
      "status",
      "--porcelain",
      "-z",
      "--untracked-files=all",
      ...outsidePlansAndMetrics,
    ]),
  );
  assertSafePaths(entries);
  const changedLines = parseNumstat(
    git(["diff", "HEAD", "--numstat", "-z", ...outsidePlansAndMetrics]),
  );
  return entries.map((entry) => ({
    path: entry.path,
    size: entry.untracked
      ? sizeOnDisk(entry.path)
      : trackedFileSize(entry.path, changedLines.get(entry.path)),
  }));
}

export function toReviewChunks(packed: DiffFile[][]): ReviewChunk[] {
  return packed.map((files, index) => ({
    index: index + 1,
    count: packed.length,
    files,
  }));
}
