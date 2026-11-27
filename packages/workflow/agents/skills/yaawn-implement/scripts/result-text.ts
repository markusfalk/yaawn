import { isControlCharacter } from "./session-files.js";

// Agent text, command text, and agent-made file names in the result are
// data: one plain line without control, bidi, or zero-width characters, and
// without the characters that build markdown structure (code, emphasis,
// links, images, HTML, tables).
export function plainText(text: string): string {
  return [...text]
    .map((character) => (isControlCharacter(character) ? " " : character))
    .join("")
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "")
    .replace(/[`*[\]<>|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const maxNamedFiles = 5;

// At most maxNamedFiles names, then a count of the rest.
export function namedFiles(files: readonly string[]): string {
  const shown = files.slice(0, maxNamedFiles).join(", ");
  const hidden = files.length - maxNamedFiles;
  return hidden > 0 ? `${shown} and ${hidden} more files` : shown;
}
