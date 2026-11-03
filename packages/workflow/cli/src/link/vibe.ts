import { constants } from "node:fs";
import { mkdir, open, readdir, rmdir, unlink } from "node:fs/promises";
import path from "node:path";
import { ConfigTooLargeError } from "./errors.js";
import {
  DIR_MODE,
  FILE_MODE,
  containEntry,
  lstatIfExists,
  permissionBits,
  writeFileAtomically,
} from "./fs-utils.js";
import {
  KIND_CONFIG,
  LINK_CREATED,
  LINK_EXISTED,
  LINK_FAILED,
  LINK_REMOVED,
  LINK_SKIPPED,
  type LinkResult,
  type LinkStatus,
  YAAWN_DIR,
} from "./types.js";

/*
 * Vibe reaches the yaawn skills through one skill_paths entry in its
 * project config. The file is edited line-based, without a TOML parser:
 * only the top-level skill_paths array of plain strings is read and
 * changed, and every other byte of the file is written back unchanged.
 * A file whose skill_paths cannot be read that way is left untouched.
 */

/** The project-relative Vibe config file. */
export const VIBE_CONFIG = ".vibe/config.toml";
/** The skill_paths entry yaawn owns. */
export const VIBE_SKILL_PATH = `${YAAWN_DIR}/skills`;

const VIBE_DIR = ".vibe";
const KEY = "skill_paths";
const ENTRY = `"${VIBE_SKILL_PATH}"`;
/** Caps how much of the config file is read. */
const MAX_CONFIG_SIZE = 1 << 20;
const NO_FOLLOW = constants.O_NOFOLLOW ?? 0;
/** Every byte maps to one character, so bytes outside the edit are written back unchanged. */
const BYTE_ENCODING = "latin1";

const KEY_LINE =
  /^[ \t]*(?:skill_paths|"skill_paths"|'skill_paths')[ \t]*=[ \t]*/;
const TABLE_HEADER = /^[ \t]*\[/;
const BARE_KEY = /[A-Za-z0-9_-]/;
const BARE_VALUE_END = new Set([",", "]", "}", "#", "\n"]);

/** One string in the skill_paths array, with its offsets in the file. */
interface StringItem {
  readonly value: string;
  readonly start: number;
  readonly end: number;
}

/** Where the top-level skill_paths array is, or where to add it. */
type Lookup =
  | { readonly state: "absent"; readonly insertAt: number }
  | {
      readonly state: "found";
      readonly keyStart: number;
      readonly close: number;
      readonly open: number;
      readonly items: readonly StringItem[];
    }
  | { readonly state: "unsupported" };

interface ScannedArray {
  readonly items: readonly (StringItem | undefined)[];
  readonly close: number;
}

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

function isOurs(item: StringItem): boolean {
  return item.value === VIBE_SKILL_PATH;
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

/**
 * Finds the top-level skill_paths array: the key must come before the
 * first table header and hold an array of plain strings.
 */
function findSkillPaths(text: string): Lookup {
  let pos = 0;
  while (pos < text.length) {
    const lineEnd = endOfLine(text, pos);
    const line = text.slice(pos, lineEnd);
    if (TABLE_HEADER.test(line)) {
      return { state: "absent", insertAt: pos };
    }
    const key = KEY_LINE.exec(line);
    if (key !== null) {
      return readKeyArray(text, pos, pos + key[0].length);
    }
    const valueEnd = skipKeyValue(text, pos, lineEnd);
    if (valueEnd === undefined) {
      return { state: "unsupported" };
    }
    pos = nextLine(text, valueEnd);
  }
  return { state: "absent", insertAt: text.length };
}

function readKeyArray(
  text: string,
  keyStart: number,
  valueStart: number,
): Lookup {
  if (text[valueStart] !== "[") {
    return { state: "unsupported" };
  }
  const array = scanArray(text, valueStart);
  if (array === undefined || !isLineRest(text, array.close + 1)) {
    return { state: "unsupported" };
  }
  const items = array.items.filter(
    (item): item is StringItem => item !== undefined,
  );
  if (items.length !== array.items.length) {
    return { state: "unsupported" };
  }
  return {
    state: "found",
    keyStart,
    open: valueStart,
    close: array.close,
    items,
  };
}

/** Adds the yaawn entry to the array, or a new skill_paths line before the first table header. */
function withSkillPath(
  text: string,
  lookup: Exclude<Lookup, { state: "unsupported" }>,
): string {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  if (lookup.state === "absent") {
    const before = text.slice(0, lookup.insertAt);
    const separator = before === "" || before.endsWith("\n") ? "" : eol;
    return `${before}${separator}${KEY} = [${ENTRY}]${eol}${text.slice(lookup.insertAt)}`;
  }
  const last = lookup.items.at(-1);
  if (last === undefined) {
    return insert(text, lookup.open + 1, ENTRY);
  }
  const comma = commaAfter(text, last.end, lookup.close);
  const lineBreak = text.indexOf(
    "\n",
    comma === undefined ? last.end : comma + 1,
  );
  if (lineBreak === -1 || lineBreak > lookup.close) {
    return comma === undefined
      ? insert(text, last.end, `, ${ENTRY}`)
      : insert(text, comma + 1, ` ${ENTRY}`);
  }
  const at = text[lineBreak - 1] === "\r" ? lineBreak - 1 : lineBreak;
  const line = `${eol}${indentationOf(text, last.start)}${ENTRY}${comma === undefined ? "" : ","}`;
  const withLine = insert(text, at, line);
  return comma === undefined ? insert(withLine, last.end, ",") : withLine;
}

/** Removes every yaawn entry from the array, and the whole key when nothing else is left in it. */
function withoutSkillPath(text: string): string {
  let current = text;
  for (;;) {
    const lookup = findSkillPaths(current);
    if (lookup.state !== "found") {
      return current;
    }
    const index = lookup.items.findIndex(isOurs);
    if (index === -1) {
      return current;
    }
    current =
      lookup.items.length === 1
        ? current.slice(0, lookup.keyStart) +
          current.slice(nextLine(current, lookup.close))
        : withoutItem(current, lookup.items, index, lookup.close);
  }
}

function withoutItem(
  text: string,
  items: readonly StringItem[],
  index: number,
  close: number,
): string {
  const item = items[index];
  const previous = items[index - 1];
  if (item === undefined) {
    return text;
  }
  const comma = commaAfter(text, item.end, close);
  if (comma === undefined && previous !== undefined) {
    const previousComma =
      commaAfter(text, previous.end, item.start) ?? previous.end;
    return text.slice(0, previousComma) + text.slice(item.end);
  }
  let end = comma === undefined ? item.end : comma + 1;
  while (text[end] === " " || text[end] === "\t") {
    end++;
  }
  const updated = text.slice(0, item.start) + text.slice(end);
  const lineStart = updated.lastIndexOf("\n", item.start - 1) + 1;
  const lineEnd = endOfLine(updated, item.start);
  if (updated.slice(lineStart, lineEnd).trim() === "") {
    return (
      updated.slice(0, lineStart) + updated.slice(nextLine(updated, lineEnd))
    );
  }
  return updated;
}

function insert(text: string, at: number, addition: string): string {
  return text.slice(0, at) + addition + text.slice(at);
}

function indentationOf(text: string, offset: number): string {
  const lineStart = text.lastIndexOf("\n", offset - 1) + 1;
  return /^[ \t]*/.exec(text.slice(lineStart, offset))?.[0] ?? "";
}

/** The offset of the comma that follows from, before limit, skipping blanks, line breaks and comments. */
function commaAfter(
  text: string,
  from: number,
  limit: number,
): number | undefined {
  const pos = skipSpace(text, from, true);
  return pos < limit && text[pos] === "," ? pos : undefined;
}

/** The offset of the line break that ends the line holding pos, or the text length. */
function endOfLine(text: string, pos: number): number {
  const index = text.indexOf("\n", pos);
  return index === -1 ? text.length : index;
}

function nextLine(text: string, pos: number): number {
  return Math.min(endOfLine(text, pos) + 1, text.length);
}

/** Reports whether only blanks and a comment follow pos on its line. */
function isLineRest(text: string, pos: number): boolean {
  const rest = text.slice(pos, endOfLine(text, pos)).trim();
  return rest === "" || rest.startsWith("#");
}

/** Skips spaces and tabs, and with lines also line breaks and comments. */
function skipSpace(text: string, from: number, lines: boolean): number {
  let pos = from;
  for (;;) {
    const char = text[pos];
    if (
      char === " " ||
      char === "\t" ||
      (lines && (char === "\n" || char === "\r"))
    ) {
      pos++;
    } else if (lines && char === "#") {
      pos = endOfLine(text, pos);
    } else {
      return pos;
    }
  }
}

/** Skips one `key = value` line, returning the end of the value, or the line end for a blank or comment line. */
function skipKeyValue(
  text: string,
  lineStart: number,
  lineEnd: number,
): number | undefined {
  const start = skipSpace(text, lineStart, false);
  if (start >= lineEnd || text[start] === "#" || text[start] === "\r") {
    return lineEnd;
  }
  const keyEnd = skipKey(text, start);
  if (keyEnd === undefined || text[keyEnd] !== "=") {
    return undefined;
  }
  return skipValue(text, skipSpace(text, keyEnd + 1, false));
}

/** Skips a bare, quoted or dotted key and the blanks after it. */
function skipKey(text: string, from: number): number | undefined {
  let pos = from;
  for (;;) {
    const quoted = readString(text, pos);
    if (quoted !== undefined) {
      pos = quoted.end;
    } else if (BARE_KEY.test(text[pos] ?? "")) {
      while (BARE_KEY.test(text[pos] ?? "")) {
        pos++;
      }
    } else {
      return undefined;
    }
    pos = skipSpace(text, pos, false);
    if (text[pos] !== ".") {
      return pos;
    }
    pos = skipSpace(text, pos + 1, false);
  }
}

/** Skips one value of any type, returning its end, or undefined when it cannot be read. */
function skipValue(text: string, pos: number): number | undefined {
  const quoted = readString(text, pos);
  if (quoted !== undefined) {
    return quoted.end;
  }
  if (text[pos] === "[") {
    return addOne(scanArray(text, pos)?.close);
  }
  if (text[pos] === "{") {
    return skipInlineTable(text, pos);
  }
  let end = pos;
  while (end < text.length && !BARE_VALUE_END.has(text[end] ?? "")) {
    end++;
  }
  while (
    end > pos &&
    (text[end - 1] === " " || text[end - 1] === "\t" || text[end - 1] === "\r")
  ) {
    end--;
  }
  return end > pos ? end : undefined;
}

function addOne(value: number | undefined): number | undefined {
  return value === undefined ? undefined : value + 1;
}

/** Scans the array opening at pos; string items carry their value, other items are undefined. */
function scanArray(text: string, open: number): ScannedArray | undefined {
  const items: (StringItem | undefined)[] = [];
  let pos = open + 1;
  for (;;) {
    pos = skipSpace(text, pos, true);
    if (text[pos] === "]") {
      return { items, close: pos };
    }
    const start = pos;
    const quoted = readString(text, pos);
    const end = quoted?.end ?? skipValue(text, pos);
    if (end === undefined || pos >= text.length) {
      return undefined;
    }
    items.push(
      quoted === undefined ? undefined : { value: quoted.value, start, end },
    );
    pos = skipSpace(text, end, true);
    if (text[pos] === ",") {
      pos++;
    } else if (text[pos] !== "]") {
      return undefined;
    }
  }
}

function skipInlineTable(text: string, open: number): number | undefined {
  let pos = skipSpace(text, open + 1, true);
  if (text[pos] === "}") {
    return pos + 1;
  }
  for (;;) {
    const keyEnd = skipKey(text, pos);
    if (keyEnd === undefined || text[keyEnd] !== "=") {
      return undefined;
    }
    const valueEnd = skipValue(text, skipSpace(text, keyEnd + 1, false));
    if (valueEnd === undefined) {
      return undefined;
    }
    pos = skipSpace(text, valueEnd, true);
    if (text[pos] === "}") {
      return pos + 1;
    }
    if (text[pos] !== ",") {
      return undefined;
    }
    pos = skipSpace(text, pos + 1, true);
  }
}

/** Reads a basic, literal or multi-line string starting at pos; escapes are only resolved for \\ and \". */
function readString(
  text: string,
  pos: number,
): { value: string; end: number } | undefined {
  if (text.startsWith('"""', pos) || text.startsWith("'''", pos)) {
    const delimiter = text.slice(pos, pos + 3);
    const close = findClosing(text, pos + 3, delimiter, delimiter === '"""');
    return close === undefined
      ? undefined
      : { value: text.slice(pos + 3, close), end: close + 3 };
  }
  const quote = text[pos];
  if (quote !== '"' && quote !== "'") {
    return undefined;
  }
  const close = findClosing(text, pos + 1, quote, quote === '"');
  if (close === undefined || text.slice(pos + 1, close).includes("\n")) {
    return undefined;
  }
  const raw = text.slice(pos + 1, close);
  return {
    value: quote === '"' ? raw.replace(/\\(["\\])/g, "$1") : raw,
    end: close + 1,
  };
}

function findClosing(
  text: string,
  from: number,
  delimiter: string,
  escapes: boolean,
): number | undefined {
  for (let pos = from; pos < text.length; pos++) {
    if (escapes && text[pos] === "\\") {
      pos++;
    } else if (text.startsWith(delimiter, pos)) {
      return pos;
    }
  }
  return undefined;
}
