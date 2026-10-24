import type { Dirent, Stats } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import path from "node:path";
import { contain } from "../config/index.js";

export const DIR_MODE = 0o755;
export const FILE_MODE = 0o644;
export const EXEC_MODE = 0o755;

export function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && (error.code === "ENOENT" || error.code === "ENOTDIR");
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

/** Reports whether something exists at target; errors other than a missing entry count as existing. */
export async function pathExists(target: string): Promise<boolean> {
  try {
    await lstat(target);
    return true;
  } catch (error) {
    return !isMissing(error);
  }
}

/** The entries of dir sorted by name, or undefined when dir does not exist. */
export async function readSortedDir(dir: string): Promise<Dirent[] | undefined> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries.sort((left, right) => compareNames(left.name, right.name));
  } catch (error) {
    if (isMissing(error)) {
      return undefined;
    }
    throw error;
  }
}

export function compareNames(left: string, right: string): number {
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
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

/** Returns target relative to root, slash-separated. */
export function toDisplayPath(root: string, target: string): string {
  return path.relative(root, target).split(path.sep).join("/");
}
