// Shared by the full-screen tests: a fake terminal to draw on, the keys a test
// types, and a replay of what a screen wrote on a grid of cells, so a test
// reads what the terminal shows instead of the raw writes.

import { EventEmitter } from "node:events";
import { CONTENT_COLUMN } from "./screen.js";

export const CTRL_C = "\u0003";
export const ENTER = "\r";
export const DOWN = "\u001b[B";

/** An 80×24 terminal without colours that records everything written to it. */
export class FakeTerminal extends EventEmitter {
  readonly isTTY = true;
  rows = 24;
  columns = 80;
  text = "";

  hasColors(): boolean {
    return false;
  }

  write(chunk: string): boolean {
    this.text += chunk;
    return true;
  }

  /** Changes the size like a dragged window. */
  resize(columns: number, rows: number): void {
    this.columns = columns;
    this.rows = rows;
    this.emit("resize");
  }
}

/** Waits one turn of the event loop, until a prompt waits for the next key. */
export async function nextTick(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
}

export interface VirtualTerminalSize {
  readonly columns: number;
  readonly rows: number;
}

const ESC = "\u001b";
const ALTERNATE_SCREEN = "?1049";
/** A control sequence with its private marker, parameters and command; an operating system command; any other escape; or one character. */
// eslint-disable-next-line no-control-regex -- matches the escape sequences the virtual terminal replays
const TOKEN = /\u001b\[(\??)([\d;]*)([@-~])|\u001b\][^\u0007]*\u0007|\u001b[\s\S]|[\s\S]/gu;

type Grid = string[][];

/**
 * A tiny terminal: it moves the cursor, erases to the end of the line, the
 * line or the screen, switches to and from the alternate screen and prints
 * characters, wrapping at the last column and scrolling at the bottom. It
 * ignores every other sequence, such as colours or the cursor's visibility.
 */
class VirtualTerminal {
  private grid: Grid;
  private mainGrid: Grid | undefined;
  private row = 0;
  private column = 0;

  constructor(private readonly size: VirtualTerminalSize) {
    this.grid = blankGrid(size);
  }

  get cells(): readonly (readonly string[])[] {
    return this.grid;
  }

  replay(written: string): void {
    for (const token of written.matchAll(TOKEN)) {
      this.apply(token);
    }
  }

  private apply([token, privateMarker, parameters = "", command]: RegExpMatchArray): void {
    if (command === undefined) {
      if (!token.startsWith(ESC)) {
        this.print(token);
      }
      return;
    }
    const sequence = `${privateMarker ?? ""}${parameters}`;
    switch (command) {
      case "H":
        this.moveTo(parameters);
        return;
      case "K":
        this.eraseInLine(sequence);
        return;
      case "J":
        this.eraseInScreen(sequence);
        return;
      case "h":
        this.switchToAlternateScreen(sequence);
        return;
      case "l":
        this.switchToMainScreen(sequence);
        return;
      default:
        return;
    }
  }

  private moveTo(parameters: string): void {
    const [row = 1, column = 1] = parameters.split(";").map((part) => Number(part) || 1);
    this.row = Math.min(this.size.rows, row) - 1;
    this.column = Math.min(this.size.columns, column) - 1;
  }

  private eraseInLine(sequence: string): void {
    const line = this.grid[this.row] ?? [];
    if (sequence === "2") {
      line.fill(" ");
      return;
    }
    if (sequence === "" || sequence === "0") {
      line.fill(" ", this.column);
    }
  }

  private eraseInScreen(sequence: string): void {
    if (sequence === "2") {
      this.grid = blankGrid(this.size);
    }
  }

  private switchToAlternateScreen(sequence: string): void {
    if (sequence === ALTERNATE_SCREEN) {
      this.mainGrid = this.grid;
      this.grid = blankGrid(this.size);
    }
  }

  private switchToMainScreen(sequence: string): void {
    if (sequence === ALTERNATE_SCREEN) {
      this.grid = this.mainGrid ?? blankGrid(this.size);
      this.mainGrid = undefined;
    }
  }

  private print(character: string): void {
    if (character === "\n") {
      this.newLine();
      return;
    }
    if (character === "\r") {
      this.column = 0;
      return;
    }
    if (character < " ") {
      return;
    }
    if (this.column >= this.size.columns) {
      this.newLine();
    }
    const line = this.grid[this.row];
    if (line !== undefined) {
      line[this.column] = character;
    }
    this.column += 1;
  }

  private newLine(): void {
    this.column = 0;
    if (this.row < this.size.rows - 1) {
      this.row += 1;
      return;
    }
    this.grid = [...this.grid.slice(1), blankLine(this.size.columns)];
  }
}

function blankGrid({ columns, rows }: VirtualTerminalSize): Grid {
  return Array.from({ length: rows }, () => blankLine(columns));
}

function blankLine(columns: number): string[] {
  return Array.from({ length: columns }, () => " ");
}

function replayed(written: string, size: VirtualTerminalSize): readonly (readonly string[])[] {
  const terminal = new VirtualTerminal(size);
  terminal.replay(written);
  return terminal.cells;
}

/** The lines a terminal of size shows once written was written to it, trailing spaces trimmed. */
export function visibleLines(written: string, size: VirtualTerminalSize): string[] {
  return replayed(written, size).map((cells) => cells.join("").trimEnd());
}

/**
 * What the full-screen setup shows once written was written to a terminal
 * of size, in reading order — the breadcrumb, the owl panel, the content
 * area, then the help bar — with its whitespace collapsed.
 */
export function screenText(written: string, size: VirtualTerminalSize): string {
  const lines = replayed(written, size);
  const panel = lines.slice(1, -1);
  const owlPanel = panel.map((cells) => cells.slice(0, CONTENT_COLUMN - 1));
  const contentArea = panel.map((cells) => cells.slice(CONTENT_COLUMN - 1));
  return [lines.slice(0, 1), owlPanel, contentArea, lines.slice(-1)]
    .flat()
    .map((cells) => cells.join(""))
    .join("\n")
    .replace(/\s+/g, " ");
}
