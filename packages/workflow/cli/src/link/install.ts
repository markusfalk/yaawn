import path from "node:path";
import {
  AGENT_VIBE,
  agents,
  isAgent,
  UnknownAgentError,
} from "../config/index.js";
import { isContainedDirectory } from "./fs-utils.js";
import { Linker } from "./linker.js";
import type { LinkResult } from "./types.js";
import { VIBE_SKILL_PATH } from "./vibe-skill-paths.js";
import { addSkillPath, removeSkillPathRecorded } from "./vibe.js";

/**
 * Wires the .yaawn payload for exactly the selected agents: creates their
 * links and removes the ones whose entry the payload no longer ships, and
 * removes every yaawn link of the agents not selected. Vibe gets the
 * ".yaawn/skills" entry in skill_paths instead of links. A failure is
 * recorded in its result and the rest is still attempted; only an
 * unknown agent or an unusable project root rejects.
 */
export async function linkAgents(
  projectRoot: string,
  prefix: string,
  selected: readonly string[],
): Promise<LinkResult[]> {
  const unknown = selected.find((agent) => !isAgent(agent));
  if (unknown !== undefined) {
    throw new UnknownAgentError(unknown);
  }
  const root = path.resolve(projectRoot);
  const linker = new Linker(root, prefix);
  const results: LinkResult[] = [];
  for (const agent of agents()) {
    const wanted = selected.includes(agent);
    results.push(
      ...(wanted ? await linker.link(agent) : await linker.unlink(agent)),
    );
    if (agent === AGENT_VIBE) {
      const result = wanted
        ? await vibeEntry(root)
        : await removeSkillPathRecorded(root);
      if (result !== undefined) {
        results.push(result);
      }
    }
  }
  return results;
}

async function vibeEntry(root: string): Promise<LinkResult | undefined> {
  return (await isContainedDirectory(root, VIBE_SKILL_PATH))
    ? addSkillPath(root)
    : undefined;
}
