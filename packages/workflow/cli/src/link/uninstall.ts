import path from "node:path";
import { PathEscapeError } from "../config/index.js";
import { UnmanagedLinkError } from "./errors.js";
import { containEntry, isDirectory, readSortedDir } from "./fs-utils.js";
import { REMOVABLE_FOLDERS, Linker } from "./linker.js";
import { hasInstructionBlock, managedMemoryPaths, removeInstructionBlock } from "./memory.js";
import { isSafeName, isSafeRelative } from "./names.js";
import { KIND_IMPORTS, KIND_SYMLINK, type LinkEntry } from "./types.js";

/** A link or block that could not be removed. */
export interface LinkRemovalFailure {
  readonly entry: LinkEntry;
  readonly error: unknown;
}

/** What removeLinks removed and what it could not. */
export interface LinkRemovalResult {
  readonly removed: readonly LinkEntry[];
  readonly failures: readonly LinkRemovalFailure[];
}

/**
 * Lists every link into .agents in the agent folders, at the top level
 * or inside a real folder, and the managed block in every agent's memory
 * file, whichever agent is chosen now: switching agents keeps the old
 * links until uninstall. It only reads the file system.
 */
export async function findInstalledLinks(projectRoot: string): Promise<LinkEntry[]> {
  const root = path.resolve(projectRoot);
  const linker = new Linker(root);
  const entries: LinkEntry[] = [];
  for (const folder of REMOVABLE_FOLDERS) {
    entries.push(...(await installedIn(root, linker, folder)));
  }
  for (const memory of managedMemoryPaths()) {
    if (await hasInstructionBlock(root, memory)) {
      entries.push({ kind: KIND_IMPORTS, path: memory });
    }
  }
  return entries;
}

async function installedIn(root: string, linker: Linker, folder: string): Promise<LinkEntry[]> {
  const linkPath = containEntry(root, folder);
  if (!(await isDirectory(path.dirname(linkPath)))) {
    return [];
  }
  const state = await linker.classify(linkPath);
  if (state === "own") {
    return [{ kind: KIND_SYMLINK, path: folder }];
  }
  return state === "realDir" ? ownLinksIn(linker, linkPath, folder) : [];
}

async function ownLinksIn(linker: Linker, dir: string, folder: string): Promise<LinkEntry[]> {
  const entries: LinkEntry[] = [];
  for (const child of await readSortedDir(dir)) {
    if (!child.isSymbolicLink() || !isSafeName(child.name)) {
      continue;
    }
    if (await linker.pointsIntoAgents(path.join(dir, child.name))) {
      entries.push({ kind: KIND_SYMLINK, path: `${folder}/${child.name}` });
    }
  }
  return entries;
}

/**
 * Removes one entry found by findInstalledLinks. It re-checks the entry
 * right before removing: a link is only unlinked, never followed, while
 * it still points into .agents, and only the managed block is cut from a
 * managed memory file. Reports whether anything was removed.
 */
export async function removeLink(projectRoot: string, entry: LinkEntry): Promise<boolean> {
  const root = path.resolve(projectRoot);
  if (entry.kind === KIND_IMPORTS) {
    return removeInstructionBlock(root, entry.path);
  }
  if (!isSafeRelative(entry.path)) {
    throw new PathEscapeError(entry.path, projectRoot);
  }
  if (!isManagedLinkPath(entry.path)) {
    throw new UnmanagedLinkError(entry.path);
  }
  return new Linker(root).unlinkOwn(containEntry(root, entry.path));
}

/** Removes every entry, continuing past failures, and reports what was removed and what failed. */
export async function removeLinks(projectRoot: string, entries: readonly LinkEntry[]): Promise<LinkRemovalResult> {
  const removed: LinkEntry[] = [];
  const failures: LinkRemovalFailure[] = [];
  for (const entry of entries) {
    try {
      if (await removeLink(projectRoot, entry)) {
        removed.push(entry);
      }
    } catch (error) {
      failures.push({ entry, error });
    }
  }
  return { removed, failures };
}

/** Accepts an agent folder yaawn links, or an entry directly inside one. */
function isManagedLinkPath(relative: string): boolean {
  return REMOVABLE_FOLDERS.includes(relative) || REMOVABLE_FOLDERS.includes(path.posix.dirname(relative));
}
