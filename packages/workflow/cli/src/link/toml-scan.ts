// Scans just enough TOML to step over keys, values, arrays, inline tables,
// strings and comments.

const BARE_KEY = /[A-Za-z0-9_-]/;
const BARE_VALUE_END = new Set([",", "]", "}", "#", "\n"]);

/** One string in the skill_paths array, with its offsets in the file. */
export interface StringItem {
  readonly value: string;
  readonly start: number;
  readonly end: number;
}

interface ScannedArray {
  readonly items: readonly (StringItem | undefined)[];
  readonly close: number;
}

/** The offset of the line break that ends the line holding pos, or the text length. */
export function endOfLine(text: string, pos: number): number {
  const index = text.indexOf("\n", pos);
  return index === -1 ? text.length : index;
}

export function nextLine(text: string, pos: number): number {
  return Math.min(endOfLine(text, pos) + 1, text.length);
}

/** Reports whether only blanks and a comment follow pos on its line. */
export function isLineRest(text: string, pos: number): boolean {
  const rest = text.slice(pos, endOfLine(text, pos)).trim();
  return rest === "" || rest.startsWith("#");
}

/** Skips spaces and tabs, and with lines also line breaks and comments. */
export function skipSpace(text: string, from: number, lines: boolean): number {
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
export function skipKeyValue(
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
export function scanArray(text: string, open: number): ScannedArray | undefined {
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
