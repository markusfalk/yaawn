import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  type BigIntStats,
  constants,
  copyFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { errorMessage } from '../../../lib/yaawn-errors.js';
import { plansDir } from '../../../lib/yaawn-paths.js';
import { compareStrings } from '../../../lib/yaawn-sort.js';
import { metricsDir } from './metrics.js';

// The repair guard sees only files git tracks or does not ignore, minus the
// plans and metrics directories; the main update's merge check sees no
// ignored file either. Every file git ignores — and every untracked file in
// the plans and metrics directories — is guarded here instead: kept before
// the conflict session, and put back when the session changed, removed, or
// added one (fails closed). Ignored trees can be huge (node_modules, build
// output), so a file is copied only within the copy caps; any other file is
// watched by its metadata (inode, size, mode, mtime, ctime — the session can
// reset mtime, never ctime), and a change to it is named as not put back.
// Paths are relative to the worktree root, the working directory while the
// session runs. Git runs with argument arrays only, never through a shell,
// and never follows a symlink while listing; a symlink is kept as a link.

type KeptEntry =
  | { file: string; kind: 'copy'; size: bigint; mode: number; hash: string; copy: string }
  | { file: string; kind: 'symlink'; target: string }
  | { file: string; kind: 'watched'; stamp: string };

export interface UnguardedChanges {
  // Changed, removed, or added files, each put back as it was; sorted.
  putBack: string[];
  // Changed or removed files without a kept copy, and added directories:
  // left as the session left them; sorted.
  notPutBack: string[];
}

// Caps: a listing over them fails the update before the session starts.
const maxListingBytes = 128 * 1024 * 1024;
const maxListedFiles = 500_000;
// Copy caps: files over them are watched, not copied.
const maxCopiedFiles = 10_000;
const maxCopiedFileBytes = 8 * 1024 * 1024;
const maxCopiedBytes = 256 * 1024 * 1024;

const unguardedDirs = [plansDir, metricsDir];

// The first lists every ignored file; the second every untracked one in the
// plans and metrics directories, ignored or not. A nested repository is
// listed as its directory, with a trailing slash.
const listings = [
  ['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--', '.'],
  ['ls-files', '-z', '--others', '--', ...unguardedDirs],
];

const listed = (args: string[]): string[] =>
  execFileSync('git', args, {
    encoding: 'utf-8',
    maxBuffer: maxListingBytes,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  })
    .split('\0')
    .filter(Boolean)
    .map((file) => file.replace(/\/$/, ''));

function untrackedFiles(): string[] {
  const files = [...new Set(listings.flatMap(listed))];
  if (files.length > maxListedFiles)
    throw new Error(`more than ${maxListedFiles} ignored or untracked files to guard`);
  return files;
}

const isInUnguardedDir = (file: string): boolean =>
  unguardedDirs.some((dir) => file.startsWith(`${dir}/`));

interface CopyRank {
  file: string;
  unguarded: boolean;
  depth: number;
}

const copyRankOf = (file: string): CopyRank => ({
  file,
  unguarded: isInUnguardedDir(file),
  depth: file.split('/').length,
});

const byCopyRank = (a: CopyRank, b: CopyRank): number =>
  Number(b.unguarded) - Number(a.unguarded) ||
  a.depth - b.depth ||
  (a.file < b.file ? -1 : Number(a.file > b.file));

// Copies go first to the files most likely the user's own: the plans and
// metrics directories, then the shallowest paths (a project's .env before
// anything in node_modules).
const inCopyOrder = (files: string[]): string[] =>
  files.map(copyRankOf).sort(byCopyRank).map(({ file }) => file);

class CopyBudget {
  private files = 0;
  private bytes = 0;

  // True when a file of <size> bytes still fits, and books it.
  take(size: number): boolean {
    const fits =
      size <= maxCopiedFileBytes &&
      this.files < maxCopiedFiles &&
      this.bytes + size <= maxCopiedBytes;
    if (fits) {
      this.files += 1;
      this.bytes += size;
    }
    return fits;
  }
}

const hashOf = (file: string): string =>
  createHash('sha256').update(readFileSync(file)).digest('hex');

const modeOf = (stats: BigIntStats): number => Number(stats.mode) & 0o7777;

// Mode carries the file type too, so a type change changes the stamp.
const stampOf = (stats: BigIntStats): string =>
  [stats.ino, stats.mode, stats.size, stats.mtimeNs, stats.ctimeNs].join(':');

function lstatOrNull(file: string): BigIntStats | null {
  try {
    return lstatSync(file, { bigint: true });
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code === 'ENOENT' || code === 'ENOTDIR') return null;
    throw error;
  }
}

function keepEntry(file: string, copy: string, budget: CopyBudget): KeptEntry {
  const stats = lstatSync(file, { bigint: true });
  if (stats.isSymbolicLink()) return { file, kind: 'symlink', target: readlinkSync(file) };
  if (!stats.isFile() || !budget.take(Number(stats.size)))
    return { file, kind: 'watched', stamp: stampOf(stats) };
  copyFileSync(file, copy, constants.COPYFILE_FICLONE);
  return { file, kind: 'copy', size: stats.size, mode: modeOf(stats), hash: hashOf(copy), copy };
}

// Remembers each directory it checked: every directory above a file must
// be a real one, so nothing is read through a symlink the session put in
// place of a directory.
class RealDirs {
  private readonly known = new Map<string, boolean>();

  hasRealParents(file: string): boolean {
    const dir = path.posix.dirname(file);
    return dir === '.' || this.isRealDir(dir);
  }

  private isRealDir(dir: string): boolean {
    const known = this.known.get(dir);
    if (known !== undefined) return known;
    const real = this.hasRealParents(dir) && lstatOrNull(dir)?.isDirectory() === true;
    this.known.set(dir, real);
    return real;
  }
}

function matches(entry: KeptEntry, stats: BigIntStats): boolean {
  if (entry.kind === 'watched') return stampOf(stats) === entry.stamp;
  if (entry.kind === 'symlink')
    return stats.isSymbolicLink() && readlinkSync(entry.file) === entry.target;
  return (
    stats.isFile() &&
    stats.size === entry.size &&
    modeOf(stats) === entry.mode &&
    hashOf(entry.file) === entry.hash
  );
}

function isUnchanged(entry: KeptEntry, dirs: RealDirs): boolean {
  if (!dirs.hasRealParents(entry.file)) return false;
  const stats = lstatOrNull(entry.file);
  return stats !== null && matches(entry, stats);
}

const isRestorable = (entry: KeptEntry): boolean => entry.kind !== 'watched';

const isDirectory = (file: string): boolean => lstatOrNull(file)?.isDirectory() === true;

// The session may have put a symlink in place of a directory: every parent
// must be a real directory, so nothing is written or removed through one.
function ensureRealParents(file: string): void {
  const parts = path.posix.dirname(file).split('/');
  parts
    .map((_, index) => parts.slice(0, index + 1).join('/'))
    .forEach((dir) => {
      const stats = lstatOrNull(dir);
      if (stats === null) mkdirSync(dir);
      else if (!stats.isDirectory()) throw new Error(`${dir} is no directory`);
    });
}

// COPYFILE_EXCL: nothing that reappeared at the path is written through.
function putBackEntry(entry: KeptEntry): void {
  ensureRealParents(entry.file);
  rmSync(entry.file, { recursive: true, force: true });
  if (entry.kind === 'symlink') symlinkSync(entry.target, entry.file);
  else if (entry.kind === 'copy') copyFileSync(entry.copy, entry.file, constants.COPYFILE_EXCL);
}

// Removes a symlink itself, never what it points to.
function removeAdded(file: string): void {
  ensureRealParents(file);
  rmSync(file, { force: true });
}

const fileOf = ({ file }: KeptEntry): string => file;

export class UnguardedFiles {
  private constructor(
    private readonly store: string,
    private readonly entries: KeptEntry[],
    private readonly isOwnFile: (file: string) => boolean,
  ) {}

  // <isOwnFile> names the session's own files, which it may write. The
  // copies live in a private temporary directory (mode 700).
  static keep(isOwnFile: (file: string) => boolean): UnguardedFiles {
    const store = mkdtempSync(path.join(tmpdir(), 'yaawn-unguarded-'));
    try {
      const budget = new CopyBudget();
      const entries = inCopyOrder(untrackedFiles().filter((file) => !isOwnFile(file))).map(
        (file, index) => keepEntry(file, path.join(store, String(index)), budget),
      );
      return new UnguardedFiles(store, entries, isOwnFile);
    } catch (error) {
      rmSync(store, { recursive: true, force: true });
      throw error;
    }
  }

  // Puts back what it can and removes the copies. A failing put-back throws
  // and keeps the copies, so no original is lost.
  putBackChanged(): UnguardedChanges {
    const changes = this.putBackOrKeepCopies();
    rmSync(this.store, { recursive: true, force: true });
    return changes;
  }

  private putBackOrKeepCopies(): UnguardedChanges {
    try {
      return this.putBack();
    } catch (error) {
      throw new Error(
        `unguarded files not put back (originals kept in ${this.store}): ${errorMessage(error)}`,
      );
    }
  }

  private putBack(): UnguardedChanges {
    const dirs = new RealDirs();
    const kept = new Set(this.entries.map(fileOf));
    const changed = this.entries.filter((entry) => !isUnchanged(entry, dirs));
    const added = untrackedFiles().filter((file) => !kept.has(file) && !this.isOwnFile(file));
    const restorable = changed.filter(isRestorable);
    const addedDirs = added.filter(isDirectory);
    const removable = added.filter((file) => !addedDirs.includes(file));
    restorable.forEach(putBackEntry);
    removable.forEach(removeAdded);
    return {
      putBack: [...restorable.map(fileOf), ...removable].sort(compareStrings),
      notPutBack: [
        ...changed.filter((entry) => !isRestorable(entry)).map(fileOf),
        ...addedDirs,
      ].sort(compareStrings),
    };
  }
}
