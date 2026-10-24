import { stripVTControlCharacters } from "node:util";

// eslint-disable-next-line no-control-regex -- matches the C0/C1 control characters that could drive the terminal
const CONTROL_CHARACTERS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

/**
 * Strips escape sequences and control characters other than line breaks
 * and tabs, so text from the user's disk or config cannot drive the terminal.
 */
export function sanitize(text: string): string {
  return stripVTControlCharacters(text).replace(CONTROL_CHARACTERS, "");
}
