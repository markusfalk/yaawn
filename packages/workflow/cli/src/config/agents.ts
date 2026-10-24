import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { UnknownAgentError } from "./errors.js";

/**
 * Coding agents the installer can set up. They are the only values
 * accepted for --agent, the wizard's single-select section and the
 * project's settings file.
 */
export const AGENT_COPILOT = "copilot";
export const AGENT_CLAUDE = "claude";
export const AGENT_VIBE = "vibe";
const AGENTS = [AGENT_COPILOT, AGENT_CLAUDE, AGENT_VIBE] as const;

export type Agent = (typeof AGENTS)[number];

export const DEFAULT_AGENT: Agent = AGENT_COPILOT;

/** yaawn's runtime directory inside the project; the settings file lives there. */
export const PROJECT_DIR = ".yaawn";

/** Caps how much of the settings file is read, so a huge file cannot exhaust memory. */
export const MAX_SETTINGS_SIZE = 64 * 1024;

const SETTINGS_DIR_MODE = 0o755;
const SETTINGS_FILE_MODE = 0o644;

/** Returns the allowed coding agents in display order. */
export function agents(): Agent[] {
  return [...AGENTS];
}

export function isAgent(value: unknown): value is Agent {
  return typeof value === "string" && (AGENTS as readonly string[]).includes(value);
}

/**
 * Returns the agent saved in the settings file at filePath, or undefined
 * when the file is missing, not a regular file, oversized, unparsable or
 * names an agent outside the allow-list, so callers fall back safely.
 */
export function readAgentSetting(filePath: string): Agent | undefined {
  const text = readBoundedText(filePath);
  if (text === undefined) {
    return undefined;
  }
  const agent = parseAgent(text);
  return isAgent(agent) ? agent : undefined;
}

function readBoundedText(filePath: string): string | undefined {
  try {
    if (!fs.statSync(filePath).isFile()) {
      return undefined;
    }
    const buffer = readAtMost(filePath, MAX_SETTINGS_SIZE + 1);
    return buffer.length > MAX_SETTINGS_SIZE ? undefined : buffer.toString("utf8");
  } catch {
    return undefined;
  }
}

function readAtMost(filePath: string, limit: number): Buffer {
  const buffer = Buffer.alloc(limit);
  const descriptor = fs.openSync(filePath, "r");
  try {
    let total = 0;
    let bytesRead = -1;
    while (total < limit && bytesRead !== 0) {
      bytesRead = fs.readSync(descriptor, buffer, total, limit - total, null);
      total += bytesRead;
    }
    return buffer.subarray(0, total);
  } finally {
    fs.closeSync(descriptor);
  }
}

function parseAgent(text: string): unknown {
  try {
    const settings = JSON.parse(text) as unknown;
    if (typeof settings !== "object" || settings === null || Array.isArray(settings)) {
      return undefined;
    }
    return Object.hasOwn(settings, "agent") ? (settings as { agent: unknown }).agent : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Writes {"agent":"<agent>"} to filePath, creating its directory. The
 * content goes to a sibling temp file first and is renamed into place,
 * so a crash never leaves a half-written settings file. The caller must
 * have contained filePath inside the project.
 */
export function writeAgentSetting(filePath: string, agent: string): void {
  if (!isAgent(agent)) {
    throw new UnknownAgentError(agent);
  }
  createSettingsDir(filePath);
  writeFileAtomically(filePath, `${JSON.stringify({ agent })}\n`);
}

/** Creates the directory that holds the settings file at filePath. */
export function createSettingsDir(filePath: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: SETTINGS_DIR_MODE });
}

function writeFileAtomically(filePath: string, content: string): void {
  const tempPath = `${filePath}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tempPath, content, { flag: "wx", mode: SETTINGS_FILE_MODE });
    fs.renameSync(tempPath, filePath);
  } catch (error) {
    fs.rmSync(tempPath, { force: true });
    throw error;
  }
}
