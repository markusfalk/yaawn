/** One row a paragraph wraps into, and the offset in the wrapped text it starts at. */
export interface WrappedPart {
  readonly text: string;
  readonly start: number;
}

/** A row the content area may leave out when the content does not fit. */
export interface CollapsibleRow {
  readonly collapsible: boolean;
}

/**
 * Breaks text into lines of at most width characters at spaces, keeping its
 * line breaks; a longer word is cut. Each line names the offset in text it
 * starts at.
 */
export function wrap(text: string, width: number): WrappedPart[] {
  const parts: WrappedPart[] = [];
  let offset = 0;
  for (const paragraph of text.split('\n')) {
    parts.push(...wrapParagraph(paragraph, width, offset));
    offset += paragraph.length + 1;
  }
  return parts;
}

/**
 * Rows with as many collapsible rows left out, from the last one on, as it
 * takes to fit height, and the hidden-text rows in place of the first one
 * left out; rows that fit or have nothing to collapse stay as they are.
 * Leaving out every collapsible row may still not be enough.
 */
export function shortened<Row extends CollapsibleRow>(
  rows: readonly Row[],
  height: number,
  hiddenText: readonly Row[],
): readonly Row[] {
  const excess = rows.length - height;
  const collapsible = rows.flatMap((row, index) =>
    row.collapsible ? [index] : [],
  );
  if (excess <= 0 || collapsible.length === 0) {
    return rows;
  }
  const kept = Math.max(0, collapsible.length - excess - hiddenText.length);
  const leftOut = new Set(collapsible.slice(kept));
  const marker = collapsible[kept];
  return rows.flatMap((row, index): readonly Row[] =>
    index === marker ? hiddenText : leftOut.has(index) ? [] : [row],
  );
}

/**
 * The lines paragraph wraps into, their offsets counted from offset, where
 * the paragraph starts in its text.
 */
function wrapParagraph(
  paragraph: string,
  width: number,
  offset: number,
): WrappedPart[] {
  const parts: WrappedPart[] = [];
  let line: WrappedPart = { text: '', start: offset };
  let wordStart = offset;
  for (const word of paragraph.split(' ')) {
    const joined =
      line.text === ''
        ? { text: word, start: wordStart }
        : { text: `${line.text} ${word}`, start: line.start };
    if (joined.text.length <= width) {
      line = joined;
    } else {
      if (line.text !== '') {
        parts.push(line);
      }
      const { rows, rest } = cutLongWord(word, width, wordStart);
      parts.push(...rows);
      line = rest;
    }
    wordStart += word.length + 1;
  }
  parts.push(line);
  return parts;
}

/**
 * The full rows of width characters a word longer than width is cut into,
 * and the rest of at most width characters that starts the next line; a word
 * that fits is all rest. Offsets are counted from start, where the word starts.
 */
function cutLongWord(
  word: string,
  width: number,
  start: number,
): { readonly rows: WrappedPart[]; readonly rest: WrappedPart } {
  const cuts = Math.max(0, Math.ceil(word.length / width) - 1);
  const rows = Array.from({ length: cuts }, (_, index) => ({
    text: word.slice(index * width, (index + 1) * width),
    start: start + index * width,
  }));
  const restOffset = cuts * width;
  const rest = { text: word.slice(restOffset), start: start + restOffset };
  return { rows, rest };
}
