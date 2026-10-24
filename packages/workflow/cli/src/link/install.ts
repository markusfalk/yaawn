import path from "node:path";
import { isAgent, UnknownAgentError } from "../config/index.js";
import { Linker } from "./linker.js";
import { writeInstructionBlock } from "./memory.js";
import type { LinkResult } from "./types.js";

/**
 * Links the .agents payload for agent: relative symlinks into .agents
 * and, for agents without a linked instructions folder, the managed
 * instruction block in their memory file. A failure is recorded in its
 * result and the remaining links are still attempted; only an unknown
 * agent or an unusable project root rejects.
 */
export async function linkAgent(projectRoot: string, prefix: string, agent: string): Promise<LinkResult[]> {
  if (!isAgent(agent)) {
    throw new UnknownAgentError(agent);
  }
  const root = path.resolve(projectRoot);
  const results = await new Linker(root, prefix).linkAgentFolders(agent);
  const block = await writeInstructionBlock(root, agent);
  return block === undefined ? results : [...results, block];
}
