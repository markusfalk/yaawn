import { constants } from "node:fs";
import { mkdir, open, readdir, rmdir, unlink } from "node:fs/promises";
import path from "node:path";
import { ConfigTooLargeError } from "./errors.js";
import {
  containEntry,
  DIR_MODE,
  FILE_MODE,
  lstatIfExists,
  permissionBits,
  writeFileAtomically,
} from "./fs-utils.js";
import {
  type LinkResult,
  type LinkStatus,
  KIND_CONFIG,
  LINK_CREATED,
  LINK_EXISTED,
  LINK_FAILED,
  LINK_REMOVED,
  LINK_SKIPPED,
} from "./types.js";
import {
  ENTRY,
  findSkillPaths,
  isOurs,
  KEY,
  VIBE_SKILL_PATH,
  withoutSkillPath,
  withSkillPath,
} from "./vibe-skill-paths.js";

/*
 * Vibe reaches the yaawn skills through one skill_paths entry in its
 * project config. The file is edited line-based, without a TOML parser:
 * only the top-level skill_paths array of plain strings is read and
 * changed, and every other byte of the file is written back unchanged.
 * A file whose skill_paths cannot be read that way is left untouched.
 */

/** The project-relative Vibe config file. */
export const VIBE_CONFIG = ".vibe/config.toml";

const VIBE_DIR = ".vibe";

/** Caps how much of the config file is read. */
const MAX_CONFIG_SIZE = 1 << 20;

const NO_FOLLOW = constants.O_NOFOLLOW ?? 0;

/** Every byte maps to one character, so bytes outside the edit are written back unchanged. */
const BYTE_ENCODING = "latin1";

/**
 * Ensures the skill_paths array in .vibe/config.toml lists
 * ".yaawn/skills": creates the file when missing, appends the entry when
 * the key exists without it, adds the key when it is missing, and leaves
 * every other key untouched. A symlinked .vibe folder or config file, or
 * a skill_paths this edit cannot read, is skipped.
 */
export async function addSkillPath(root: string): Promise<LinkResult> {
  try {
    return configResult(await ensureSkillPath(root));
  } catch (error) {
    return { ...configResult(LINK_FAILED), error };
  }
}

async function ensureSkillPath(root: string): Promise<LinkStatus> {
  if (await isSymlinkedFolder(root)) {
    return LINK_SKIPPED;
  }
  const file = containEntry(root, VIBE_CONFIG);
  const stats = await lstatIfExists(file);
  if (stats === undefined) {
    await mkdir(path.dirname(file), { recursive: true, mode: DIR_MODE });
    await writeFileAtomically(
      file,
      Buffer.from(`${KEY} = [${ENTRY}]\n`, BYTE_ENCODING),
      FILE_MODE,
    );
    return LINK_CREATED;
  }
  if (!stats.isFile()) {
    return LINK_SKIPPED;
  }
  const content = await readConfig(file);
  const lookup = findSkillPaths(content);
  if (lookup.state === "unsupported") {
    return LINK_SKIPPED;
  }
  if (lookup.state === "found" && lookup.items.some(isOurs)) {
    return LINK_EXISTED;
  }
  await writeFileAtomically(
    file,
    Buffer.from(withSkillPath(content, lookup), BYTE_ENCODING),
    permissionBits(stats),
  );
  return LINK_CREATED;
}

/** Removes the yaawn entry and reports it, or returns undefined when there was none. */
export async function removeSkillPathRecorded(
  root: string,
): Promise<LinkResult | undefined> {
  try {
    return (await removeSkillPath(root))
      ? configResult(LINK_REMOVED)
      : undefined;
  } catch (error) {
    return { ...configResult(LINK_FAILED), error };
  }
}

/** Reports whether .vibe/config.toml is a regular file whose skill_paths lists ".yaawn/skills". */
export async function hasSkillPath(root: string): Promise<boolean> {
  const content = await readRegularConfig(root);
  if (content === undefined) {
    return false;
  }
  const lookup = findSkillPaths(content);
  return lookup.state === "found" && lookup.items.some(isOurs);
}

/**
 * Removes ".yaawn/skills" from skill_paths, the key when nothing else is
 * left in it, the file when nothing else is left in it, and the .vibe
 * folder when it is then empty. Reports whether anything was removed.
 */
export async function removeSkillPath(root: string): Promise<boolean> {
  const content = await readRegularConfig(root);
  if (content === undefined) {
    return false;
  }
  const updated = withoutSkillPath(content);
  if (updated === content) {
    return false;
  }
  const file = containEntry(root, VIBE_CONFIG);
  if (updated.trim() === "") {
    await unlink(file);
    await removeIfEmpty(path.dirname(file));
    return true;
  }
  const stats = await lstatIfExists(file);
  await writeFileAtomically(
    file,
    Buffer.from(updated, BYTE_ENCODING),
    stats === undefined ? FILE_MODE : permissionBits(stats),
  );
  return true;
}

function configResult(status: LinkStatus): LinkResult {
  return {
    kind: KIND_CONFIG,
    status,
    path: VIBE_CONFIG,
    target: VIBE_SKILL_PATH,
  };
}

async function isSymlinkedFolder(root: string): Promise<boolean> {
  return (
    (await lstatIfExists(path.join(root, VIBE_DIR)))?.isSymbolicLink() === true
  );
}

async function readRegularConfig(root: string): Promise<string | undefined> {
  if (await isSymlinkedFolder(root)) {
    return undefined;
  }
  const file = containEntry(root, VIBE_CONFIG);
  const stats = await lstatIfExists(file);
  return stats?.isFile() === true ? readConfig(file) : undefined;
}

async function removeIfEmpty(dir: string): Promise<void> {
  const stats = await lstatIfExists(dir);
  if (stats?.isDirectory() === true && (await readdir(dir)).length === 0) {
    await rmdir(dir);
  }
}

/** Reads the config file without following a symlink, refusing files over MAX_CONFIG_SIZE. */
async function readConfig(file: string): Promise<string> {
  const handle = await open(file, constants.O_RDONLY | NO_FOLLOW);
  try {
    const buffer = Buffer.alloc(MAX_CONFIG_SIZE + 1);
    let total = 0;
    let bytesRead = -1;
    while (total < buffer.length && bytesRead !== 0) {
      ({ bytesRead } = await handle.read(
        buffer,
        total,
        buffer.length - total,
        null,
      ));
      total += bytesRead;
    }
    if (total > MAX_CONFIG_SIZE) {
      throw new ConfigTooLargeError(MAX_CONFIG_SIZE);
    }
    return buffer.subarray(0, total).toString(BYTE_ENCODING);
  } finally {
    await handle.close();
  }
}
