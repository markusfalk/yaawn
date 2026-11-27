import { describe, expect, it } from "vitest";
import { shortened, wrap } from "./layout.js";

interface Row {
  readonly text: string;
  readonly collapsible: boolean;
}

const row = (text: string): Row => ({ text, collapsible: false });
const collapsibleRow = (text: string): Row => ({ text, collapsible: true });
const HIDDEN_TEXT = [row("hidden")];

describe("wrap", () => {
  it("breaks at the last space that keeps a line within the width", () => {
    expect(wrap("one two three", 7)).toEqual([
      { text: "one two", start: 0 },
      { text: "three", start: 8 },
    ]);
  });

  it("cuts a word longer than the width across rows", () => {
    expect(wrap("abcdefghij", 4)).toEqual([
      { text: "abcd", start: 0 },
      { text: "efgh", start: 4 },
      { text: "ij", start: 8 },
    ]);
  });

  it("starts a long word on a new line before cutting it", () => {
    expect(wrap("ab cdefghij", 4)).toEqual([
      { text: "ab", start: 0 },
      { text: "cdef", start: 3 },
      { text: "ghij", start: 7 },
    ]);
  });

  it("keeps line breaks and counts offsets across them", () => {
    expect(wrap("ab\ncd", 10)).toEqual([
      { text: "ab", start: 0 },
      { text: "cd", start: 3 },
    ]);
  });
});

describe("shortened", () => {
  it("keeps rows that fit the height as they are", () => {
    const rows = [row("a"), collapsibleRow("b")];

    expect(shortened(rows, 2, HIDDEN_TEXT)).toBe(rows);
  });

  it("leaves out the collapsible rows from the last one on and marks them hidden", () => {
    const rows = [
      row("a"),
      collapsibleRow("b"),
      collapsibleRow("c"),
      collapsibleRow("d"),
      collapsibleRow("e"),
      row("f"),
    ];

    expect(shortened(rows, 5, HIDDEN_TEXT).map(({ text }) => text)).toEqual([
      "a",
      "b",
      "c",
      "hidden",
      "f",
    ]);
  });

  it("replaces every collapsible row by the hidden text when that is needed to fit", () => {
    const rows = [
      row("a"),
      collapsibleRow("b"),
      collapsibleRow("c"),
      collapsibleRow("d"),
      row("e"),
    ];

    expect(shortened(rows, 3, HIDDEN_TEXT).map(({ text }) => text)).toEqual([
      "a",
      "hidden",
      "e",
    ]);
  });
});
