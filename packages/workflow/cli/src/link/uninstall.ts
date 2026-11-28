import path from "node:path";
import { agents, PathEscapeError, type Agent } from "../config/index.js";
import { UnmanagedLinkError } from "./errors.js";
import { Linker, managingAgents } from "./linker.js";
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
 * now, each path once, under the agent the linker names its owner: a link
 * Codex and Antigravity share, such as AGENTS.md or one in .agents/skills,
 * is listed under Antigravity while AGENTS.md links Antigravity's .yaawn
 * file, and under Codex otherwise. It only reads the file system. A
 * ".yaawn/skills" entry an older yaawn version wrote into Vibe's
 * skill_paths is not listed: it is left untouched.
 */
export async function findInstalledLinks(
  projectRoot: string,
  prefix: string,
): Promise<LinkEntry[]> {
  const linker = new Linker(path.resolve(projectRoot), prefix);
  return listedOnce(linker, await everyAgentsLinks(linker));
}

/**
 * The agents with at least one yaawn link, in display order: each agent
 * findInstalledLinks lists a link under, and each of savedStageAgents
 * that holds a link, even one listed under another agent sharing it. The
 * links alone cannot tell an Antigravity install from one with Codex
 * checked too: both place the same links, listed under Antigravity.
 */
export async function linkedAgents(
  projectRoot: string,
  prefix: string,
  savedStageAgents: readonly Agent[] = [],
): Promise<Agent[]> {
  const linker = new Linker(path.resolve(projectRoot), prefix);
  const entries = await everyAgentsLinks(linker);
  const listed = new Set(
    (await listedOnce(linker, entries)).map((entry) => entry.agent),
  );
  const holding = new Set(entries.map((entry) => entry.agent));
  return agents().filter(
    (agent) =>
      listed.has(agent) ||
      (savedStageAgents.includes(agent) && holding.has(agent)),
  );
}

/** The own links of every agent in registry order; see Linker.installed for links agents share. */
async function everyAgentsLinks(linker: Linker): Promise<LinkEntry[]> {
  const entries: LinkEntry[] = [];
  for (const agent of agents()) {
    entries.push(...(await linker.installed(agent)));
  }
  return entries;
}

/**
 * Keeps each path once, under its owner as Linker.owner decides it. The
 * owner of every path is looked up once.
 */
async function listedOnce(
  linker: Linker,
  entries: readonly LinkEntry[],
): Promise<LinkEntry[]> {
  const paths = [...new Set(entries.map((entry) => entry.path))];
  const owners = new Map(
    await Promise.all(
      paths.map(
        async (relative) => [relative, await linker.owner(relative)] as const,
      ),
    ),
  );
  return entries.filter((entry) => entry.agent === owners.get(entry.path));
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
  if (managingAgents(entry.path).length === 0) {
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
