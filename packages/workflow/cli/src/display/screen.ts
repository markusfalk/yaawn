import process from 'node:process';
import { emitKeypressEvents } from 'node:readline';

import { fill, type Messages } from '../config/index.js';
import { shortened, wrap } from './layout.js';
import { type ExitEmitter, type Frame, isMotionless, OwlEyes, type OwlFace, SITTING_POSES } from './owl.js';
import { type ColorTarget, Palette } from './palette.js';
import { sanitize } from './sanitize.js';

/** The smallest terminal the full-screen setup draws in. */
export const MIN_COLUMNS = 80;
export const MIN_ROWS = 24;

const ESC = '\u001b';
const ENTER_ALTERNATE_SCREEN = `${ESC}[?1049h`;
const LEAVE_ALTERNATE_SCREEN = `${ESC}[?1049l`;
const HIDE_CURSOR = `${ESC}[?25l`;
const SHOW_CURSOR = `${ESC}[?25h`;
const RESET_MARGINS = `${ESC}[r`;
const CLEAR_SCREEN = `${ESC}[2J`;
const ERASE_TO_END_OF_LINE = `${ESC}[K`;

const BREADCRUMB_ROW = 1;
/** The first row of the owl panel and the content area, below the breadcrumb and one blank row. */
const PANEL_TOP = 3;
const OWL_COLUMN = 3;
/** The content area starts right of the owl panel. */
export const CONTENT_COLUMN = 14;
/** The breadcrumb, the blank rows around the panels and the help bar. */
const RESERVED_ROWS = 4;
const BREADCRUMB_SEPARATOR = '  ›  ';
const GROUP_SYMBOLS: Readonly<Record<GroupState, string>> = {
  done: '◇',
  current: '◆',
  upcoming: '○',
};
const EMPTY_FRAME: ScreenFrame = { breadcrumb: [], content: [], help: '' };

/** Where a group stands in the breadcrumb: answered, being asked, or still to come. */
export type GroupState = 'done' | 'current' | 'upcoming';

export interface BreadcrumbGroup {
  readonly title: string;
  readonly state: GroupState;
}

/**
 * How a content line is drawn: "heading" is a question below the step title,
 * "selected" the focused choice of a list — underlined, or marked with a
 * pointer in its indent on a terminal without colour.
 */
export type LineStyle = 'plain' | 'title' | 'heading' | 'selected' | 'muted' | 'warning';

/** Marks the focused choice in its indent where no underline can show it. */
const SELECTED_MARKER = '›';

/** One paragraph of the content area; it wraps at the area's width. */
export interface ContentLine {
  readonly text: string;
  readonly style?: LineStyle;
  /** Spaces in front of every wrapped line. */
  readonly indent?: number;
  /**
   * Whether the line may be shortened when the content does not fit: its
   * wrapped rows are left out, from the last collapsible row on, before any
   * top line is dropped.
   */
  readonly collapsible?: boolean;
  /**
   * Where the terminal cursor shows on this line: the offset in text it
   * stands before. Screen magnifiers and screen readers follow it. The
   * cursor is hidden while no line names one or the line's row is left out
   * because the content does not fit; at most one line of a frame names it.
   */
  readonly caret?: number;
}

/** One wrapped, padded and styled row of the content area. */
interface ContentRow {
  readonly text: string;
  readonly collapsible: boolean;
  /** The column in the row the terminal cursor shows at; undefined on every row without the caret. */
  readonly caret: number | undefined;
}

/** Everything one full-screen frame shows; every text is sanitized before it is drawn. */
export interface ScreenFrame {
  readonly breadcrumb: readonly BreadcrumbGroup[];
  readonly content: readonly ContentLine[];
  readonly help: string;
  /** The owl's final face, which holds still; when omitted the owl blinks, and reads while keys arrive. */
  readonly pose?: OwlFace;
}

/** A key as node:readline reports it. */
export interface Key {
  readonly name?: string;
  readonly sequence?: string;
  readonly ctrl?: boolean;
  readonly meta?: boolean;
}

/** The terminal the screen draws on; NodeJS.WriteStream satisfies it. */
export interface ScreenOutput extends ColorTarget {
  readonly rows?: number;
  readonly columns?: number;
  write(chunk: string): unknown;
  on?(event: 'resize', listener: () => void): unknown;
  off?(event: 'resize', listener: () => void): unknown;
}

/** The terminal the screen reads keys from; raw mode is switched on only for a terminal. */
export interface ScreenInput extends NodeJS.ReadableStream {
  readonly isTTY?: boolean;
  setRawMode?(mode: boolean): unknown;
}

export interface ScreenOptions {
  readonly messages: Messages;
  readonly output: ScreenOutput;
  readonly input: ScreenInput;
  readonly brandColor: string;
  readonly env?: NodeJS.ProcessEnv;
  /** Where the screen hooks its last-chance restore when the process exits; process by default. */
  readonly exitEmitter?: ExitEmitter;
  /** Returns a number in [0, 1) that spreads the owl's blinks; Math.random by default. */
  readonly random?: () => number;
}

interface TerminalSize {
  readonly columns: number;
  readonly rows: number;
}

/** The segments a frame drew on a terminal of size, which the screen still shows, and where it showed the cursor. */
interface DrawnSegments {
  readonly size: TerminalSize;
  readonly segments: readonly string[];
  /** The sequence that placed and showed the cursor; undefined while the cursor is hidden. */
  readonly cursor: string | undefined;
}

/** Raised when the terminal is smaller than MIN_COLUMNS × MIN_ROWS, before the screen is entered or once a resize shrank it. */
export class TerminalTooSmallError extends Error {
  override readonly name = 'TerminalTooSmallError';
}

/**
 * The full-screen shell of the setup: the alternate screen buffer with a
 * breadcrumb bar on top, a help bar at the bottom, the owl pinned in the
 * left panel and the content area right of it. Hand-rolled ANSI, like the
 * owl. Entering fails closed on a terminal below the minimum size, and so
 * does a resize below it: the screen is left, the key reader fails with the
 * size error, and the screen draws nothing and cannot be entered again. A
 * resize that keeps the minimum clears the screen and redraws the last
 * frame. A frame is drawn as segments — the breadcrumb, each owl line, each
 * content row and the help bar — and only the segments that differ from the
 * ones on screen are written, so the screen is never cleared to draw the
 * next frame. Leaving restores the cursor, raw mode and the normal screen,
 * and also runs when the process exits while the screen is entered. While a
 * frame names no pose, the owl's eyes blink, and read while keys arrive;
 * each change redraws only the owl's face. They hold still on a terminal
 * that asks for accessible output or is dumb.
 */
export class Screen {
  private readonly messages: Messages;
  private readonly output: ScreenOutput;
  private readonly input: ScreenInput;
  private readonly palette: Palette;
  private readonly exitEmitter: ExitEmitter;
  private readonly eyes: OwlEyes;
  /** Whether the owl holds still: on a terminal that asks for accessible output or is dumb. */
  private readonly still: boolean;
  private entered = false;
  private stopReading: (() => void) | undefined;
  private failReading: ((error: TerminalTooSmallError) => void) | undefined;
  /** The size a resize shrank the terminal to, below the minimum; undefined while it never did. */
  private shrunkTo: TerminalSize | undefined;
  private lastFrame: ScreenFrame = EMPTY_FRAME;
  /** What the screen shows; undefined while that is unknown — before entering, after leaving and after a resize. */
  private drawn: DrawnSegments | undefined;

  constructor(options: ScreenOptions) {
    this.messages = options.messages;
    this.output = options.output;
    this.input = options.input;
    this.palette = new Palette(options.brandColor, options.output, options.env ?? process.env);
    this.exitEmitter = options.exitEmitter ?? process;
    this.eyes = new OwlEyes(() => this.render(this.lastFrame), options.random);
    this.still = isMotionless(options.env ?? process.env);
  }

  /**
   * Switches to the alternate screen; throws TerminalTooSmallError without
   * writing anything when the terminal is too small or a resize shrank it
   * below the minimum before.
   */
  enter(): void {
    if (this.entered) {
      return;
    }
    this.throwIfTooSmall();
    const tooSmall = this.sizeError();
    if (tooSmall !== undefined) {
      throw tooSmall;
    }
    this.entered = true;
    this.exitEmitter.on('exit', this.leave);
    this.output.on?.('resize', this.handleResize);
    this.output.write(ENTER_ALTERNATE_SCREEN + HIDE_CURSOR + RESET_MARGINS + CLEAR_SCREEN);
    this.drawn = { size: this.size(), segments: [], cursor: undefined };
  }

  get isEntered(): boolean {
    return this.entered;
  }

  /** Stops reading keys and restores the cursor and the normal screen; safe to call any number of times. */
  readonly leave = (): void => {
    this.stopReading?.();
    if (!this.entered) {
      return;
    }
    this.entered = false;
    this.drawn = undefined;
    this.eyes.stop();
    this.exitEmitter.off('exit', this.leave);
    this.output.off?.('resize', this.handleResize);
    this.output.write(SHOW_CURSOR + LEAVE_ALTERNATE_SCREEN);
  };

  /**
   * Throws the size error once a resize shrank the terminal below the
   * minimum, its text filled from template — terminalTooSmall by default —
   * with the minimum and the size the terminal shrank to.
   */
  throwIfTooSmall(template: string = this.messages.terminalTooSmall): void {
    if (this.shrunkTo !== undefined) {
      throw this.tooSmallError(this.shrunkTo, template);
    }
  }

  /**
   * Shows frame by writing only its segments that differ from the ones on
   * screen: a spinner tick writes one content row, an unchanged frame writes
   * nothing. The screen is cleared first only while what it shows is
   * unknown — before entering, after leaving, after a resize or at another
   * size. The cursor shows at the caret a content line names and is hidden
   * otherwise. Draws nothing once a resize shrank the terminal below the
   * minimum. A frame with a pose stops the owl's eyes, one without starts them.
   */
  render(frame: ScreenFrame): void {
    if (this.shrunkTo !== undefined) {
      return;
    }
    this.animateEyes(frame);
    const size = this.size();
    const onScreen = this.drawnAt(size);
    const visible = this.visibleRows(frame.content, size);
    const segments = this.segments(frame, visible, size);
    const cursor = cursorPlacement(visible);
    const changed = segments.filter((segment, index) => segment !== onScreen?.segments[index]);
    const drawing = (onScreen === undefined ? CLEAR_SCREEN : '') + changed.join('');
    this.lastFrame = frame;
    this.drawn = { size, segments, cursor };
    const output = drawing + cursorUpdate(cursor, drawing, onScreen);
    if (output !== '') {
      this.output.write(output);
    }
  }

  /** Redraws the last frame with the owl in pose, which stops its eyes. */
  showPose(pose: OwlFace): void {
    this.render({ ...this.lastFrame, pose });
  }

  /**
   * Calls onKey with every key pressed until the returned function stops
   * reading; the terminal is in raw mode while reading, so ctrl+c arrives
   * as a key, and every key sets the owl reading before onKey sees it.
   * Starting to read again stops the previous reader. A resize
   * below the minimum size stops reading and calls onTooSmall; once it did,
   * reading throws the size error at once.
   */
  readKeys(onKey: (key: Key) => void, onTooSmall?: (error: TerminalTooSmallError) => void): () => void {
    this.stopReading?.();
    this.throwIfTooSmall();
    const listener = (_text: string | undefined, key: Key | undefined): void => {
      if (key !== undefined) {
        this.eyes.read();
        onKey(key);
      }
    };
    emitKeypressEvents(this.input);
    this.input.on('keypress', listener);
    this.setRawMode(true);
    this.input.resume();
    const stop = (): void => {
      if (this.stopReading !== stop) {
        return;
      }
      this.stopReading = undefined;
      this.failReading = undefined;
      this.input.off('keypress', listener);
      this.setRawMode(false);
      this.input.pause();
    };
    this.stopReading = stop;
    this.failReading = onTooSmall;
    return stop;
  }

  /** Clears the screen and redraws the last frame at the new size, or fails closed when the terminal shrank below the minimum. */
  private readonly handleResize = (): void => {
    const tooSmall = this.sizeError();
    if (tooSmall === undefined) {
      this.drawn = undefined;
      this.render(this.lastFrame);
      return;
    }
    this.shrunkTo = this.size();
    const fail = this.failReading;
    this.leave();
    fail?.(tooSmall);
  };

  /** Lets the owl's eyes run while the screen is entered and frame names no pose; stops them otherwise. */
  private animateEyes(frame: ScreenFrame): void {
    if (this.entered && frame.pose === undefined && !this.still) {
      this.eyes.start();
      return;
    }
    this.eyes.stop();
  }

  /** What the screen shows at size; undefined while that is unknown or it was drawn at another size. */
  private drawnAt(size: TerminalSize): DrawnSegments | undefined {
    const drawn = this.drawn;
    return drawn !== undefined && sameSize(drawn.size, size) ? drawn : undefined;
  }

  /** The size error when the terminal is smaller than the minimum, else undefined. */
  private sizeError(): TerminalTooSmallError | undefined {
    const size = this.size();
    if (size.columns >= MIN_COLUMNS && size.rows >= MIN_ROWS) {
      return undefined;
    }
    return this.tooSmallError(size, this.messages.terminalTooSmall);
  }

  /** The size error with template filled with the minimum and size, sanitized like every drawn text. */
  private tooSmallError({ columns, rows }: TerminalSize, template: string): TerminalTooSmallError {
    return new TerminalTooSmallError(
      sanitize(
        fill(template, {
          minColumns: String(MIN_COLUMNS),
          minRows: String(MIN_ROWS),
          columns: String(columns),
          rows: String(rows),
        }),
      ),
    );
  }

  private size(): TerminalSize {
    return { columns: this.output.columns ?? 0, rows: this.output.rows ?? 0 };
  }

  private setRawMode(mode: boolean): void {
    if (this.input.isTTY === true) {
      this.input.setRawMode?.(mode);
    }
  }

  /**
   * The segments of frame in drawing order, each placed by its own cursor
   * move and covering its whole area, so it replaces whatever the segment at
   * the same index drew before: the breadcrumb, the owl lines, a content row
   * for every row of the area — the visible rows, then erased ones — and the
   * help bar.
   */
  private segments(frame: ScreenFrame, visible: readonly ContentRow[], { rows }: TerminalSize): string[] {
    return [
      this.breadcrumbRow(frame.breadcrumb),
      ...this.owlRows(frame.pose === undefined ? this.eyes.frame : SITTING_POSES[frame.pose]),
      ...contentRows(visible, rows),
      this.helpRow(frame.help, rows),
    ];
  }

  private breadcrumbRow(groups: readonly BreadcrumbGroup[]): string {
    const crumbs = groups.map((group) => this.crumb(group));
    const separator = this.palette.muted(BREADCRUMB_SEPARATOR);
    return moveTo(BREADCRUMB_ROW, OWL_COLUMN) + ERASE_TO_END_OF_LINE + crumbs.join(separator);
  }

  /** The current group is highlighted, the upcoming ones are dim; the symbol tells them apart without colour. */
  private crumb(group: BreadcrumbGroup): string {
    const text = `${GROUP_SYMBOLS[group.state]} ${sanitize(group.title)}`;
    if (group.state === 'current') {
      return this.palette.title(text);
    }
    return group.state === 'upcoming' ? this.palette.muted(text) : text;
  }

  /** Every owl frame has as many lines of the same width, so each line covers the one of the frame before. */
  private owlRows(owl: Frame): string[] {
    return owl.map(
      (line, index) => moveTo(PANEL_TOP + index, OWL_COLUMN) + this.palette.brand(line),
    );
  }

  /**
   * The rows the content area shows: the content lines wrapped to the
   * area's width, each padded to it. When the lines do not fit above the
   * help bar, the collapsible rows are shortened first, and only then the
   * top lines are dropped, so the prompt at the bottom stays visible.
   */
  private visibleRows(content: readonly ContentLine[], { columns, rows }: TerminalSize): readonly ContentRow[] {
    const width = columns - CONTENT_COLUMN + 1;
    const height = contentHeight(rows);
    const wrapped = content.flatMap((line) => this.wrappedLine(line, width));
    const fitted = shortened(wrapped, height, this.hiddenTextRow(width));
    return fitted.slice(Math.max(0, fitted.length - height));
  }

  /**
   * The one muted row that takes the place of the collapsible rows left out:
   * it says text is hidden that only a larger terminal shows, unlike a
   * choice list's "more" line, which the arrow keys reveal. A text wider than
   * the area is cut to its first wrapped row, so it never takes a second row.
   */
  private hiddenTextRow(width: number): ContentRow[] {
    return this.wrappedLine({ text: this.messages.screenTextHidden, style: 'muted' }, width).slice(0, 1);
  }

  /**
   * The rows line wraps into; only the text is styled, never its indent or
   * the padding, so an underline ends with the text. The row holding the
   * line's caret names its column, at most the area's last one.
   */
  private wrappedLine(line: ContentLine, width: number): ContentRow[] {
    const indent = ' '.repeat(line.indent ?? 0);
    const text = sanitize(line.text).replaceAll('\t', ' ');
    const parts = wrap(text, Math.max(1, width - indent.length));
    const caret = line.caret === undefined ? undefined : sanitize(line.text.slice(0, line.caret)).length;
    const caretPart = caret === undefined ? undefined : parts.filter((part) => part.start <= caret).at(-1);
    const style = line.style ?? 'plain';
    const marked = style === 'selected' && !this.palette.colors && indent.length > SELECTED_MARKER.length;
    const firstIndent = marked ? SELECTED_MARKER.padEnd(indent.length) : indent;
    return parts.map((part, index) => ({
      text: (index === 0 ? firstIndent : indent) + this.styled(style, part.text) + ' '.repeat(Math.max(0, width - indent.length - part.text.length)),
      collapsible: line.collapsible === true,
      caret:
        caret === undefined || part !== caretPart
          ? undefined
          : Math.min(indent.length + caret - part.start, width - 1),
    }));
  }

  private styled(style: LineStyle, text: string): string {
    switch (style) {
      case 'title':
        return this.palette.title(text);
      case 'heading':
        return this.palette.heading(text);
      case 'selected':
        return this.palette.selected(text);
      case 'muted':
        return this.palette.muted(text);
      case 'warning':
        return this.palette.warning(text);
      default:
        return text;
    }
  }

  /** Plain, never dim: the help bar is the only place that explains the keys, so it keeps full contrast. */
  private helpRow(help: string, rows: number): string {
    const text = sanitize(help).replaceAll(/\s+/g, ' ');
    return moveTo(rows, OWL_COLUMN) + ERASE_TO_END_OF_LINE + text;
  }
}

function moveTo(row: number, column: number): string {
  return `${ESC}[${row};${column}H`;
}

function sameSize(size: TerminalSize, other: TerminalSize): boolean {
  return size.columns === other.columns && size.rows === other.rows;
}

/** How many rows the content area has between the breadcrumb and the help bar. */
function contentHeight(rows: number): number {
  return Math.max(0, rows - RESERVED_ROWS);
}

/** One segment for every row of the content area: the visible rows, and the rows below them erased. */
function contentRows(visible: readonly ContentRow[], rows: number): string[] {
  return Array.from(
    { length: contentHeight(rows) },
    (_, index) => moveTo(PANEL_TOP + index, CONTENT_COLUMN) + (visible[index]?.text ?? ERASE_TO_END_OF_LINE),
  );
}

/** The sequence that moves the cursor to the caret of the visible rows and shows it; undefined while no visible row holds the caret. */
function cursorPlacement(visible: readonly ContentRow[]): string | undefined {
  const row = visible.findIndex((candidate) => candidate.caret !== undefined);
  const caret = visible[row]?.caret;
  return caret === undefined ? undefined : moveTo(PANEL_TOP + row, CONTENT_COLUMN + caret) + SHOW_CURSOR;
}

/**
 * What to write after drawing so the cursor ends up as cursor wants it: a
 * shown cursor is placed again whenever anything was drawn, since drawing
 * moves it, or when it moved; a hidden one is hidden again only when it
 * showed or that is unknown.
 */
function cursorUpdate(cursor: string | undefined, drawing: string, onScreen: DrawnSegments | undefined): string {
  if (cursor === undefined) {
    return onScreen !== undefined && onScreen.cursor === undefined ? '' : HIDE_CURSOR;
  }
  return drawing !== '' || cursor !== onScreen?.cursor ? cursor : '';
}
