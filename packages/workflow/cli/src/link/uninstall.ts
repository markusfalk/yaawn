import path from "node:path";
import { agents, PathEscapeError, type Agent } from "../config/index.js";
import { UnmanagedLinkError } from "./errors.js";
import { Linker, managingAgent } from "./linker.js";
import { isSafeRelative } from "./names.js";
import type { LinkEntry } from "./types.js";

/** A link that could not be removed. */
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
 * Lists every yaawn link of every agent, whichever agents are selected
 * now. It only reads the file system. A ".yaawn/skills" entry an older
 * yaawn version wrote into Vibe's skill_paths is not listed: it is left
 * untouched.
 */
export async function findInstalledLinks(
  projectRoot: string,
  prefix: string,
): Promise<LinkEntry[]> {
  const root = path.resolve(projectRoot);
  const linker = new Linker(root, prefix);
  const entries: LinkEntry[] = [];
  for (const agent of agents()) {
    entries.push(...(await linker.installed(agent)));
  }
  return entries;
}

/** The agents with at least one yaawn link, in display order. */
export async function linkedAgents(
  projectRoot: string,
  prefix: string,
): Promise<Agent[]> {
  const linked = new Set(
    (await findInstalledLinks(projectRoot, prefix)).map((entry) => entry.agent),
  );
  return agents().filter((agent) => linked.has(agent));
}

/**
 * Removes one entry found by findInstalledLinks. It re-checks the entry
 * right before removing: a link is only unlinked, never followed, while
 * it is still yaawn's own: a link into .yaawn, or for the .vibe/skills
 * link, exactly to .yaawn/skills. Reports whether anything was removed.
 */
export async function removeLink(
  projectRoot: string,
  prefix: string,
  entry: LinkEntry,
): Promise<boolean> {
  const root = path.resolve(projectRoot);
  if (!isSafeRelative(entry.path)) {
    throw new PathEscapeError(entry.path, projectRoot);
  }
  if (managingAgent(entry.path) === undefined) {
    throw new UnmanagedLinkError(entry.path);
  }
  return (await new Linker(root, prefix).removeOwn(entry.path)) !== undefined;
}

/** Removes every entry, continuing past failures, and reports what was removed and what failed. */
export async function removeLinks(
  projectRoot: string,
  prefix: string,
  entries: readonly LinkEntry[],
): Promise<LinkRemovalResult> {
  const removed: LinkEntry[] = [];
  const failures: LinkRemovalFailure[] = [];
  for (const entry of entries) {
    try {
      if (await removeLink(projectRoot, prefix, entry)) {
        removed.push(entry);
      }
    } catch (error) {
      failures.push({ entry, error });
    }
  }
  return { removed, failures };
}
