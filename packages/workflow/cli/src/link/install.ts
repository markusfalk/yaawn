import path from "node:path";
import { agents, isAgent, UnknownAgentError } from "../config/index.js";
import { Linker } from "./linker.js";
import type { LinkResult } from "./types.js";

/**
 * Wires the .yaawn payload for exactly the selected agents: creates their
 * links and removes the ones whose entry the payload no longer ships, and
 * removes every yaawn link of the agents not selected. A failure is
 * recorded in its result and the rest is still attempted; only an
 * unknown agent, a registry agent without a link layout or an unusable
 * project root rejects.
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
  }
  return results;
}
