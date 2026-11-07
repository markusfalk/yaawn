import {
  type StringItem,
  endOfLine,
  isLineRest,
  nextLine,
  scanArray,
  skipKeyValue,
  skipSpace,
} from "./toml-scan.js";
import { YAAWN_DIR } from "./types.js";

// Finds the top-level skill_paths array in the config text and adds or
// removes the yaawn entry in it.

/** The skill_paths entry yaawn owns. */
export const VIBE_SKILL_PATH = `${YAAWN_DIR}/skills`;

export const KEY = "skill_paths";
export const ENTRY = `"${VIBE_SKILL_PATH}"`;
const KEY_LINE =
  /^[ \t]*(?:skill_paths|"skill_paths"|'skill_paths')[ \t]*=[ \t]*/;
const TABLE_HEADER = /^[ \t]*\[/;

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

export function isOurs(item: StringItem): boolean {
  return item.value === VIBE_SKILL_PATH;
}

/**
 * Finds the top-level skill_paths array: the key must come before the
 * first table header and hold an array of plain strings.
 */
export function findSkillPaths(text: string): Lookup {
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
export function withSkillPath(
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
export function withoutSkillPath(text: string): string {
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
