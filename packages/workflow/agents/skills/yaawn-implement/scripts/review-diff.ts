import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { outsideInstalledPayload, plansDir } from '../../../lib/yaawn-paths.js';
import { metricsDir } from './metrics.js';

// The diff a review covers: files changed against the review base outside
// the plans and metrics directories, packed into chunks by size, and
// snapshots that prove a review left the tree untouched.

export interface TreeSnapshot {
  head: string;
  status: string;
  trackedDiffHash: string;
  untrackedHash: string;
}

export interface DiffFile {
  path: string;
  size: number;
}

export interface ReviewChunk {
  index: number;
  count: number;
  files: DiffFile[];
}

const defaultReviewChunkBytes = 100 * 1024;

// numstat counts lines, not bytes: a changed line is estimated at this size.
const estimatedBytesPerDiffLine = 100;

// A full SHA-1 or SHA-256 object name, as git merge-base prints it.
const commitIdPattern = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
// The base without a fetched default branch: it leaves committed work out.
export const headBase = 'HEAD';
const safePathPattern = /^[A-Za-z0-9._@+/()[\]-]+$/;
const numstatPattern = /^(-|\d+)\t(-|\d+)\t(.*)$/s;
const gitOutputMaxBuffer = 512 * 1024 * 1024;
// Working files and run logs are written by the run itself, never reviewed.
const outsidePlansAndMetrics = [
  '--',
  '.',
  `:!${plansDir}`,
  `:!${metricsDir}`,
];
// What a review reads: the installed yaawn payload is never reviewed either.
const reviewedPaths = [...outsidePlansAndMetrics, ...outsideInstalledPayload];

function git(args: string[]): string {
  return execFileSync('git', args, {
    encoding: 'utf-8',
    maxBuffer: gitOutputMaxBuffer,
  });
}

function sha256(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex');
}

// Symlinks are hashed by target path, never followed (e.g. to /dev/zero).
function untrackedFileContent(file: string): string | Buffer {
  return lstatSync(file).isSymbolicLink()
    ? readlinkSync(file)
    : readFileSync(file);
}

function untrackedFilesHash(): string {
  const hash = createHash('sha256');
  git([
    'ls-files',
    '--others',
    '--exclude-standard',
    '-z',
    ...outsidePlansAndMetrics,
  ])
    .split('\0')
    .filter(Boolean)
    .forEach((file) =>
      hash.update(file).update('\0').update(untrackedFileContent(file)),
    );
  return hash.digest('hex');
}

// Status alone misses further edits to an already-modified file, so the
// tracked diff and the untracked files' contents are hashed as well.
export function treeSnapshot(): TreeSnapshot {
  return {
    head: git(['rev-parse', 'HEAD']).trim(),
    status: git([
      'status',
      '--porcelain',
      '--untracked-files=all',
      ...outsidePlansAndMetrics,
    ]),
    trackedDiffHash: sha256(
      git(['diff', 'HEAD', '--binary', ...outsidePlansAndMetrics]),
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

// A snapshot as 64 hex digits, so the stored review position stays small:
// two fingerprints are equal exactly when snapshotsMatch holds.
export function snapshotFingerprint({
  head,
  status,
  trackedDiffHash,
  untrackedHash,
}: TreeSnapshot): string {
  return sha256(JSON.stringify([head, status, trackedDiffHash, untrackedHash]));
}

function unparseable(kind: string, field: string): Error {
  return new Error(`unparseable git ${kind} entry ${JSON.stringify(field)}`);
}

// numstat with -z: "added\tdeleted\tpath", or for a rename "added\tdeleted\t"
// followed by the source and destination paths as fields of their own.
// Binary files show "-" counts and map to null.
export function parseNumstat(output: string): Map<string, number | null> {
  const fields = output.split('\0');
  const changedLines = new Map<string, number | null>();
  for (let index = 0; index < fields.length; index++) {
    if (fields[index] === '') continue;
    const match = numstatPattern.exec(fields[index]);
    if (!match) throw unparseable('numstat', fields[index]);
    const [, added, deleted, inlinePath] = match;
    const path = inlinePath === '' ? (fields[index + 2] ?? '') : inlinePath;
    if (inlinePath === '') index += 2;
    const binary = added === '-' || deleted === '-';
    changedLines.set(path, binary ? null : Number(added) + Number(deleted));
  }
  return changedLines;
}

// File names end up in a prompt: only a strict character set passes, with
// no option-like leading "-" and no empty, "." or ".." segments. "( ) [ ]"
// are in the set for Next.js route folders such as `(shell)` and `[locale]`:
// none of them can close a backtick span, start a prompt line, or form a
// `<placeholder>`, and the prompts quote each name as ':(literal)<file>' so
// neither the shell nor git's pathspec glob reads them.
export function isSafePath(path: string): boolean {
  return (
    safePathPattern.test(path) &&
    !path.startsWith('-') &&
    path
      .split('/')
      .every((segment) => segment !== '' && segment !== '.' && segment !== '..')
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
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0;
    throw error;
  }
}

// A file in the diff's name list but not in numstat (e.g. a mode change)
// weighs 0.
function trackedFileSize(
  path: string,
  changedLines: number | null | undefined,
): number {
  if (changedLines === undefined) return 0;
  if (changedLines === null) return sizeOnDisk(path);
  return changedLines * estimatedBytesPerDiffLine;
}

// Changed files whose names fall outside the reviewable set, so the review
// stage can stop with a blocker that names them.
export class UnlistableFilesError extends Error {
  readonly files: readonly string[];

  constructor(files: readonly string[]) {
    const names = files.map((path) => JSON.stringify(path)).join(', ');
    super(
      `${files.length} changed file name(s) outside the safe character set [A-Za-z0-9._@+/()[]-] cannot be listed for review: ${names}`,
    );
    this.name = 'UnlistableFilesError';
    this.files = files;
  }
}

function assertSafePaths(paths: string[]): void {
  const unsafe = paths.filter((path) => !isSafePath(path));
  if (unsafe.length > 0) throw new UnlistableFilesError(unsafe);
}

// The point the branch split from the fetched remote default branch, so
// work the lane committed (and then merged main over) stays in the review
// while main's merged changes stay out — the pull request's diff. Without a
// fetched branch, a shared history, or a well-formed answer, it is HEAD. The
// result goes into a prompt, so only a full commit id passes.
export function reviewBase(mainRef: string | null): string {
  if (mainRef === null || mainRef.startsWith('-')) return headBase;
  try {
    const output = execFileSync('git', ['merge-base', 'HEAD', mainRef], {
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return commitIdPattern.test(output) ? output : headBase;
  } catch {
    return headBase;
  }
}

function assertReviewBase(base: string): void {
  if (base !== headBase && !commitIdPattern.test(base))
    throw new Error(`unusable review base ${JSON.stringify(base)}`);
}

const nulSeparated = (output: string): string[] =>
  output.split('\0').filter(Boolean);

// The actual diff outside the plans and metrics directories and the
// installed yaawn payload, not the plan's file list: the working tree
// against the review base (committed and uncommitted changes alike) plus the
// untracked files.
export function changedFiles(base = headBase): DiffFile[] {
  assertReviewBase(base);
  const tracked = nulSeparated(
    git(['diff', base, '--name-only', '-z', ...reviewedPaths]),
  );
  const untracked = nulSeparated(
    git([
      'ls-files',
      '--others',
      '--exclude-standard',
      '-z',
      ...reviewedPaths,
    ]),
  );
  assertSafePaths([...tracked, ...untracked]);
  const changedLines = parseNumstat(
    git(['diff', base, '--numstat', '-z', ...reviewedPaths]),
  );
  return [
    ...tracked.map((path) => ({
      path,
      size: trackedFileSize(path, changedLines.get(path)),
    })),
    ...untracked.map((path) => ({ path, size: sizeOnDisk(path) })),
  ];
}

export function toReviewChunks(packed: DiffFile[][]): ReviewChunk[] {
  return packed.map((files, index) => ({
    index: index + 1,
    count: packed.length,
    files,
  }));
}
