const BELL = 0x07;
const TAB = 0x09;
const LINE_FEED = 0x0a;
const ESCAPE = 0x1b;
const DELETE = 0x7f;
const CONTROL_SEQUENCE_INTRODUCER = 0x9b;
const STRING_TERMINATOR = 0x9c;
const BACKSLASH = 0x5c;

/** The characters that open a control sequence after an escape: `ESC [`. */
const CSI_AFTER_ESCAPE = "[";
/** The characters that open a control string after an escape: OSC, DCS, SOS, PM and APC. */
const CONTROL_STRING_AFTER_ESCAPE = new Set(["]", "P", "X", "^", "_"]);
/** The C1 characters that open a control string: DCS, SOS, OSC, PM and APC. */
const C1_CONTROL_STRING = new Set([0x90, 0x98, 0x9d, 0x9e, 0x9f]);

/**
 * Strips escape sequences and control characters other than line breaks
 * and tabs, so text from the user's disk or config cannot drive the terminal.
 * The text between two controls is kept; a control string that never ends
 * is dropped up to the end of the text.
 */
export function sanitize(text: string): string {
  let kept = "";
  let index = 0;
  while (index < text.length) {
    const end = controlEnd(text, index);
    if (end === index) {
      kept += text.charAt(index);
      index += 1;
    } else {
      index = end;
    }
  }
  return kept;
}

/** The index right after the control at start, or start itself when the text there is no control. */
function controlEnd(text: string, start: number): number {
  const code = text.charCodeAt(start);
  if (code === ESCAPE) {
    return escapeSequenceEnd(text, start + 1);
  }
  if (code === CONTROL_SEQUENCE_INTRODUCER) {
    return controlSequenceEnd(text, start + 1);
  }
  if (C1_CONTROL_STRING.has(code)) {
    return controlStringEnd(text, start + 1);
  }
  return isControlCharacter(code) ? start + 1 : start;
}

/** The end of an escape sequence whose text after the escape starts at start (ECMA-48 / ECMA-35). */
function escapeSequenceEnd(text: string, start: number): number {
  const opener = text.charAt(start);
  if (opener === CSI_AFTER_ESCAPE) {
    return controlSequenceEnd(text, start + 1);
  }
  if (CONTROL_STRING_AFTER_ESCAPE.has(opener)) {
    return controlStringEnd(text, start + 1);
  }
  const afterIntermediates = skipRange(text, start, 0x20, 0x2f);
  return endsWithFinal(text, afterIntermediates, 0x30, 0x7e);
}

/** The end of a control sequence whose parameters start at start: parameters, intermediates, one final byte. */
function controlSequenceEnd(text: string, start: number): number {
  const afterParameters = skipRange(text, start, 0x30, 0x3f);
  const afterIntermediates = skipRange(text, afterParameters, 0x20, 0x2f);
  return endsWithFinal(text, afterIntermediates, 0x40, 0x7e);
}

/**
 * The end of a control string whose content starts at start: right after
 * its BEL or string terminator, at an escape that starts another sequence,
 * or the end of the text when it never ends.
 */
function controlStringEnd(text: string, start: number): number {
  for (let index = start; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code === BELL || code === STRING_TERMINATOR) {
      return index + 1;
    }
    if (code === ESCAPE) {
      return text.charCodeAt(index + 1) === BACKSLASH ? index + 2 : index;
    }
  }
  return text.length;
}

/** The index right after the final byte at index when it lies in first..last, else index itself. */
function endsWithFinal(
  text: string,
  index: number,
  first: number,
  last: number,
): number {
  return isInRange(text.charCodeAt(index), first, last) ? index + 1 : index;
}

/** The first index from start whose character lies outside first..last. */
function skipRange(
  text: string,
  start: number,
  first: number,
  last: number,
): number {
  let index = start;
  while (isInRange(text.charCodeAt(index), first, last)) {
    index += 1;
  }
  return index;
}

function isInRange(code: number, first: number, last: number): boolean {
  return code >= first && code <= last;
}

/** A C0 or C1 control character, or DEL, other than a tab or a line feed. */
function isControlCharacter(code: number): boolean {
  if (code === TAB || code === LINE_FEED) {
    return false;
  }
  return code < 0x20 || isInRange(code, DELETE, 0x9f);
}
