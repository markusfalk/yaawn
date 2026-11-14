import type { Dirent, Stats } from "node:fs";
import { chmod, lstat, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { contain } from "../config/index.js";

export const DIR_MODE = 0o755;
export const FILE_MODE = 0o644;
const PERMISSION_BITS = 0o777;

export function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

/** The entry's own stats without following a symlink, or undefined when it does not exist. */
export async function lstatIfExists(target: string): Promise<Stats | undefined> {
  try {
    return await lstat(target);
  } catch (error) {
    if (isMissing(error)) {
      return undefined;
    }
    throw error;
  }
}

export async function isDirectory(target: string): Promise<boolean> {
  try {
    return (await stat(target)).isDirectory();
  } catch {
    return false;
  }
}

/** Reports whether the slash-separated elements name a directory contained in root. */
export async function isContainedDirectory(root: string, ...elements: readonly string[]): Promise<boolean> {
  try {
    return await isDirectory(contain(root, ...elements));
  } catch {
    return false;
  }
}

/** Reports whether the slash-separated elements name a regular file contained in root. */
export async function isContainedFile(root: string, ...elements: readonly string[]): Promise<boolean> {
  try {
    return (await stat(contain(root, ...elements))).isFile();
  } catch {
    return false;
  }
}

/**
 * Contains the parent of the slash-separated, root-relative entry rather
 * than the entry itself, so a symlinked entry resolves to the link, never
 * to its target.
 */
export function containEntry(root: string, relative: string): string {
  const parent = contain(root, path.posix.dirname(relative));
  return path.join(parent, path.posix.basename(relative));
}

/** The entries of dir sorted by name, in the order the Go installer listed them. */
export async function readSortedDir(dir: string): Promise<Dirent[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  return entries.sort((left, right) => compareNames(left.name, right.name));
}

function compareNames(left: string, right: string): number {
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
}

export function permissionBits(stats: Stats): number {
  return stats.mode & PERMISSION_BITS;
}

/**
 * Writes content to a sibling temp file and renames it over filePath, so
 * a crash never leaves a half-written file and an entry that replaced
 * filePath is swapped out rather than written through.
 */
export async function writeFileAtomically(filePath: string, content: Buffer, mode: number): Promise<void> {
  const tempPath = `${filePath}.${process.pid}.tmp`;
  try {
    await writeFile(tempPath, content, { flag: "wx", mode });
    await chmod(tempPath, mode);
    await rename(tempPath, filePath);
  } catch (error) {
    await rm(tempPath, { force: true });
    throw error;
  }
}
