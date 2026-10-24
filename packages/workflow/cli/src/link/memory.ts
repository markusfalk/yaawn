import { constants } from "node:fs";
import { mkdir, open, unlink } from "node:fs/promises";
import path from "node:path";
import { AGENT_CLAUDE, AGENT_VIBE, type Agent, contain } from "../config/index.js";
import { MalformedBlockError, MemoryTooLargeError, UnmanagedFileError } from "./errors.js";
import {
  DIR_MODE,
  FILE_MODE,
  containEntry,
  isContainedDirectory,
  isDirectory,
  lstatIfExists,
  permissionBits,
  readSortedDir,
  writeFileAtomically,
} from "./fs-utils.js";
import { isSafeName, relativeTarget } from "./names.js";
import {
  AGENTS_DIR,
  KIND_IMPORTS,
  LINK_CREATED,
  LINK_EXISTED,
  LINK_FAILED,
  LINK_SKIPPED,
  type LinkResult,
  type LinkStatus,
} from "./types.js";

/*
 * Agents that read no linked instructions folder get the instruction
 * files listed in one managed block of their memory file instead; yaawn
 * never touches the rest of that file. Claude Code @-imports each file
 * from .claude/CLAUDE.md; Vibe reads a list in the root AGENTS.md.
 */
const CLAUDE_MEMORY = ".claude/CLAUDE.md";
const VIBE_MEMORY = "AGENTS.md";
const INSTRUCTIONS_DIR = "instructions";
const INSTRUCTION_SUFFIX = ".instructions.md";
const BLOCK_START = "<!-- yaawn:instructions:start -->";
const BLOCK_END = "<!-- yaawn:instructions:end -->";
const VIBE_INTRO =
  "Before editing a file, read each yaawn instruction file below whose `applyTo` matches it and follow it.";
/** Caps how much of a memory file is read. */
const MAX_MEMORY_SIZE = 1 << 20;
const NO_FOLLOW = constants.O_NOFOLLOW ?? 0;
/*
 * Memory files are handled as latin1 text: every byte maps to one
 * character, so offsets stay byte offsets and bytes outside the block
 * are written back unchanged even when they are not valid UTF-8.
 */
const BYTE_ENCODING = "latin1";

/** One agent's memory file holding the managed block. */
interface ManagedFile {
  readonly agent: Agent;
  /** The project-relative, slash-separated memory file. */
  readonly path: string;
  /** The slash-separated instructions folder as the block lines name it. */
  readonly target: string;
  /** The line written before the listed files, if any. */
  readonly intro?: string;
  /** Starts each listed instruction file's line. */
  readonly linePrefix: string;
}

/** The only memory files the installer writes to or removes a block from. */
const MANAGED_FILES: readonly ManagedFile[] = [
  {
    agent: AGENT_CLAUDE,
    path: CLAUDE_MEMORY,
    target: relativeTarget(CLAUDE_MEMORY, `${AGENTS_DIR}/${INSTRUCTIONS_DIR}`),
    linePrefix: "@",
  },
  {
    agent: AGENT_VIBE,
    path: VIBE_MEMORY,
    target: `${AGENTS_DIR}/${INSTRUCTIONS_DIR}`,
    intro: VIBE_INTRO,
    linePrefix: "- ",
  },
];

type BlockLocation =
  | { readonly state: "absent" }
  | { readonly state: "malformed" }
  | { readonly state: "found"; readonly start: number; readonly end: number };

/** The project-relative memory files any agent may hold a managed block in. */
export function managedMemoryPaths(): string[] {
  return MANAGED_FILES.map((file) => file.path);
}

/**
 * Creates or refreshes the managed block in agent's memory file. Returns
 * undefined when agent has no memory file or there is no instruction
 * file to list. A symlink or anything but a regular file there is
 * skipped, never written through.
 */
export async function writeInstructionBlock(root: string, agent: Agent): Promise<LinkResult | undefined> {
  const memory = MANAGED_FILES.find((file) => file.agent === agent);
  if (memory === undefined) {
    return undefined;
  }
  try {
    const files = await instructionFiles(root);
    if (files.length === 0) {
      return undefined;
    }
    const status = await updateMemory(root, memory.path, blockFor(memory, files));
    return importsResult(memory, status);
  } catch (error) {
    return { ...importsResult(memory, LINK_FAILED), error };
  }
}

function importsResult(memory: ManagedFile, status: LinkStatus): LinkResult {
  return { kind: KIND_IMPORTS, status, path: memory.path, target: memory.target };
}

async function updateMemory(root: string, relative: string, block: string): Promise<LinkStatus> {
  const file = containEntry(root, relative);
  const stats = await lstatIfExists(file);
  if (stats === undefined) {
    await mkdir(path.dirname(file), { recursive: true, mode: DIR_MODE });
    await writeFileAtomically(file, Buffer.from(block, BYTE_ENCODING), FILE_MODE);
    return LINK_CREATED;
  }
  if (!stats.isFile()) {
    return LINK_SKIPPED;
  }
  const content = await readMemory(file);
  const updated = withBlock(content, block);
  if (updated === content) {
    return LINK_EXISTED;
  }
  await writeFileAtomically(file, Buffer.from(updated, BYTE_ENCODING), permissionBits(stats));
  return LINK_CREATED;
}

/** Lists the top-level instruction files in .agents, sorted; a missing folder yields none. */
async function instructionFiles(root: string): Promise<string[]> {
  if (!(await isContainedDirectory(root, AGENTS_DIR, INSTRUCTIONS_DIR))) {
    return [];
  }
  const entries = await readSortedDir(contain(root, AGENTS_DIR, INSTRUCTIONS_DIR));
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(INSTRUCTION_SUFFIX) && isSafeName(entry.name))
    .map((entry) => entry.name);
}

/** Reports whether the memory file at relative is a regular file holding a well-formed managed block. */
export async function hasInstructionBlock(root: string, relative: string): Promise<boolean> {
  const file = containEntry(root, relative);
  if (!(await isDirectory(path.dirname(file)))) {
    return false;
  }
  const stats = await lstatIfExists(file);
  if (stats === undefined || !stats.isFile()) {
    return false;
  }
  return findBlock(await readMemory(file)).state === "found";
}

/**
 * Cuts the managed block from the memory file at relative and deletes
 * the file only when nothing but whitespace is left. Refuses any file
 * outside the managed memory files. Reports whether anything was removed.
 */
export async function removeInstructionBlock(root: string, relative: string): Promise<boolean> {
  if (!MANAGED_FILES.some((file) => file.path === relative)) {
    throw new UnmanagedFileError(relative);
  }
  const file = containEntry(root, relative);
  const stats = await lstatIfExists(file);
  if (stats === undefined || !stats.isFile()) {
    return false;
  }
  const content = await readMemory(file);
  const location = findBlock(content);
  if (location.state === "malformed") {
    throw new MalformedBlockError();
  }
  if (location.state === "absent") {
    return false;
  }
  const rest = withoutBlock(content, location.start, location.end);
  if (rest.trim() === "") {
    await unlink(file);
    return true;
  }
  await writeFileAtomically(file, Buffer.from(rest, BYTE_ENCODING), permissionBits(stats));
  return true;
}

function blockFor(memory: ManagedFile, files: readonly string[]): string {
  const intro = memory.intro === undefined ? [] : [memory.intro];
  const lines = files.map((file) => `${memory.linePrefix}${memory.target}/${toBytes(file)}`);
  return [BLOCK_START, ...intro, ...lines, BLOCK_END, ""].join("\n");
}

/** Re-encodes a UTF-8 file name as the byte text the memory file is handled in. */
function toBytes(text: string): string {
  return Buffer.from(text, "utf8").toString(BYTE_ENCODING);
}

/** Replaces the managed block in content, or appends it after a blank line when content has none. */
function withBlock(content: string, block: string): string {
  const location = findBlock(content);
  if (location.state === "malformed") {
    throw new MalformedBlockError();
  }
  if (location.state === "found") {
    return content.slice(0, location.start) + block + content.slice(location.end);
  }
  if (content === "") {
    return block;
  }
  return content.endsWith("\n") ? `${content}\n${block}` : `${content}\n\n${block}`;
}

/** Drops content[start:end] and, when the block ended the file, the blank line withBlock put before it. */
function withoutBlock(content: string, start: number, end: number): string {
  let before = content.slice(0, start);
  const after = content.slice(end);
  if (after === "" && before.trim() !== "") {
    before = `${before.replace(/\n+$/, "")}\n`;
  }
  return before + after;
}

/**
 * Locates the managed block including the line break after its end
 * marker. Exactly one start marker followed by one end marker counts as
 * found; any other combination is malformed.
 */
function findBlock(content: string): BlockLocation {
  const starts = countOccurrences(content, BLOCK_START);
  const ends = countOccurrences(content, BLOCK_END);
  if (starts === 0 && ends === 0) {
    return { state: "absent" };
  }
  const start = content.indexOf(BLOCK_START);
  const endMarker = content.indexOf(BLOCK_END);
  if (starts !== 1 || ends !== 1 || endMarker < start) {
    return { state: "malformed" };
  }
  const end = endMarker + BLOCK_END.length;
  return { state: "found", start, end: content.startsWith("\n", end) ? end + 1 : end };
}

function countOccurrences(content: string, marker: string): number {
  return content.split(marker).length - 1;
}

/** Reads the memory file without following a symlink, refusing files over MAX_MEMORY_SIZE. */
async function readMemory(file: string): Promise<string> {
  const handle = await open(file, constants.O_RDONLY | NO_FOLLOW);
  try {
    const buffer = Buffer.alloc(MAX_MEMORY_SIZE + 1);
    let total = 0;
    let bytesRead = -1;
    while (total < buffer.length && bytesRead !== 0) {
      ({ bytesRead } = await handle.read(buffer, total, buffer.length - total, null));
      total += bytesRead;
    }
    if (total > MAX_MEMORY_SIZE) {
      throw new MemoryTooLargeError(MAX_MEMORY_SIZE);
    }
    return buffer.subarray(0, total).toString(BYTE_ENCODING);
  } finally {
    await handle.close();
  }
}
