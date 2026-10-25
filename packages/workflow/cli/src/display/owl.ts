import process from "node:process";

// The frames are copied from owl.md at the repository root, by pose name.
const SITTING_EYES_OPEN = [",___,", "(◉,◉)", "(   )", '-"-"-'];
const SITTING_EYES_CLOSED = [",___,", "(‿,‿)", "(   )", '-"-"-'];
const READING_EYES_LEFT = [",___,", "(.,.)", "(   )", '-"-"-'];
const READING_EYES_RIGHT = [",___,", "(.⹁.)", "(   )", '-"-"-'];
const SITTING_IN_LOVE = [",___,", "(♥,♥)", "(   )", '-"-"-'];
const SITTING_SHOCKED = [",___,", "(x,x)", "(   )", '-"-"-'];

type Frame = readonly string[];

/** The final face the owl shows when it stops: love on success, shocked on failure. */
export type OwlFace = "love" | "shocked";

const FACES: Readonly<Record<OwlFace, Frame>> = { love: SITTING_IN_LOVE, shocked: SITTING_SHOCKED };

const OWL_HEIGHT = SITTING_EYES_OPEN.length;
/** The owl rows, one blank row, then the scroll region where the prompts render. */
const REGION_TOP = OWL_HEIGHT + 2;
const MIN_PROMPT_ROWS = 10;
const MIN_ROWS = REGION_TOP - 1 + MIN_PROMPT_ROWS;
const MIN_COLUMNS = 20;

export const BLINK_CLOSED_MS = 150;
export const BLINK_MIN_INTERVAL_MS = 2500;
export const BLINK_MAX_INTERVAL_MS = 5000;
export const READING_INTERVAL_MS = 600;

const ESC = "\u001b";
const SAVE_CURSOR = `${ESC}7`;
const RESTORE_CURSOR = `${ESC}8`;
const RESET_MARGINS = `${ESC}[r`;
const CLEAR_LINE = `${ESC}[2K`;
const CURSOR_HOME = `${ESC}[H`;

/** The terminal the owl draws on; NodeJS.WriteStream satisfies it. */
export interface OwlOutput {
  readonly isTTY?: boolean;
  readonly rows?: number;
  readonly columns?: number;
  write(chunk: string): unknown;
  on(event: "resize", listener: () => void): unknown;
  off(event: "resize", listener: () => void): unknown;
}

/** The input the owl watches for the first keystroke; it only observes keypress events and never reads. */
export interface OwlInput {
  on(event: "keypress", listener: () => void): unknown;
  off(event: "keypress", listener: () => void): unknown;
}

/** Where the owl hooks its last-chance teardown when the process exits; process by default. */
export interface ExitEmitter {
  on(event: "exit", listener: () => void): unknown;
  off(event: "exit", listener: () => void): unknown;
}

export interface OwlOptions {
  readonly output: OwlOutput;
  readonly input?: OwlInput;
  readonly env?: NodeJS.ProcessEnv;
  /** Colours each owl line; plain by default. */
  readonly paint?: (text: string) => string;
  /** Returns a number in [0, 1) that spreads the blinks; Math.random by default. */
  readonly random?: () => number;
  readonly exitEmitter?: ExitEmitter;
}

type OwlState = "idle" | "blinking" | "reading" | "waiting" | "stopped";

/**
 * The animated owl mascot at the top of the install terminal. It reserves
 * the top rows with DECSTBM scroll margins, so the prompts render below it
 * untouched, and blinks, reads and waits until it stops with a final face.
 * Without a usable terminal it prints one static frame instead.
 */
export class Owl {
  private readonly output: OwlOutput;
  private readonly input: OwlInput | undefined;
  private readonly env: NodeJS.ProcessEnv;
  private readonly paint: (text: string) => string;
  private readonly random: () => number;
  private readonly exitEmitter: ExitEmitter;
  private state: OwlState = "idle";
  private animated = false;
  private frame: Frame = SITTING_EYES_OPEN;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: OwlOptions) {
    this.output = options.output;
    this.input = options.input;
    this.env = options.env ?? process.env;
    this.paint = options.paint ?? ((text) => text);
    this.random = options.random ?? Math.random;
    this.exitEmitter = options.exitEmitter ?? process;
  }

  /** Whether the owl prints static frames instead of animating. */
  get isStatic(): boolean {
    return isStaticTerminal(this.output, this.env);
  }

  /** Shows the owl blinking until the first keystroke, then reading; static terminals get one frame. */
  start(): void {
    if (this.state !== "idle") {
      return;
    }
    this.state = "blinking";
    if (this.isStatic) {
      this.printInline(SITTING_EYES_OPEN);
      return;
    }
    this.animated = true;
    this.attachListeners();
    this.claimRegion();
    this.animate();
  }

  /** Switches to sitting and blinking while the install runs. */
  wait(): void {
    if (this.state !== "blinking" && this.state !== "reading") {
      return;
    }
    this.removeKeypressListener();
    this.enter("waiting");
  }

  /** Tears the owl down, showing face when given; safe to call any number of times. */
  stop(face?: OwlFace): void {
    if (this.state === "idle" || this.state === "stopped") {
      this.state = "stopped";
      return;
    }
    this.state = "stopped";
    if (!this.animated) {
      if (face !== undefined) {
        this.printInline(FACES[face]);
      }
      return;
    }
    this.animated = false;
    this.clearTimer();
    this.detachListeners();
    this.releaseRegion(face === undefined ? undefined : FACES[face]);
  }

  private readonly handleKeypress = (): void => {
    this.removeKeypressListener();
    if (this.state === "blinking") {
      this.enter("reading");
    }
  };

  private readonly handleResize = (): void => {
    if (this.isStatic) {
      this.stop();
      return;
    }
    this.output.write(SAVE_CURSOR + scrollMargins(this.rows()) + RESTORE_CURSOR);
    this.draw(this.frame);
  };

  private readonly handleExit = (): void => {
    this.stop();
  };

  private enter(state: "reading" | "waiting"): void {
    this.state = state;
    this.clearTimer();
    this.animate();
  }

  private animate(): void {
    if (this.state === "reading") {
      this.readLeft();
      return;
    }
    this.openEyes();
  }

  private openEyes(): void {
    this.draw(SITTING_EYES_OPEN);
    this.schedule(() => this.closeEyes(), this.blinkInterval());
  }

  private closeEyes(): void {
    this.draw(SITTING_EYES_CLOSED);
    this.schedule(() => this.openEyes(), BLINK_CLOSED_MS);
  }

  private readLeft(): void {
    this.draw(READING_EYES_LEFT);
    this.schedule(() => this.readRight(), READING_INTERVAL_MS);
  }

  private readRight(): void {
    this.draw(READING_EYES_RIGHT);
    this.schedule(() => this.readLeft(), READING_INTERVAL_MS);
  }

  private blinkInterval(): number {
    return BLINK_MIN_INTERVAL_MS + Math.floor(this.random() * (BLINK_MAX_INTERVAL_MS - BLINK_MIN_INTERVAL_MS));
  }

  /** Schedules the next frame on an unref'd timer, so the animation never keeps the process alive. */
  private schedule(next: () => void, delay: number): void {
    this.timer = setTimeout(next, delay);
    this.timer.unref?.();
  }

  private clearTimer(): void {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }

  private attachListeners(): void {
    this.input?.on("keypress", this.handleKeypress);
    this.output.on("resize", this.handleResize);
    this.exitEmitter.on("exit", this.handleExit);
  }

  private detachListeners(): void {
    this.removeKeypressListener();
    this.output.off("resize", this.handleResize);
    this.exitEmitter.off("exit", this.handleExit);
  }

  private removeKeypressListener(): void {
    this.input?.off("keypress", this.handleKeypress);
  }

  /** Scrolls the visible screen into the scrollback, then reserves the top rows and places the cursor below them. */
  private claimRegion(): void {
    const rows = this.rows();
    this.output.write("\n".repeat(rows) + CURSOR_HOME + scrollMargins(rows) + moveTo(REGION_TOP));
  }

  /** Draws the final frame, or clears the owl rows, and frees the whole screen for scrolling again. */
  private releaseRegion(face: Frame | undefined): void {
    const rows = face === undefined ? clearedRows() : this.paintedRows(face);
    this.output.write(SAVE_CURSOR + rows + RESET_MARGINS + RESTORE_CURSOR);
  }

  /** Redraws the owl rows without moving the cursor the prompts rely on. */
  private draw(frame: Frame): void {
    this.frame = frame;
    this.output.write(SAVE_CURSOR + this.paintedRows(frame) + RESTORE_CURSOR);
  }

  private paintedRows(frame: Frame): string {
    return frame.map((line, index) => moveTo(index + 1) + CLEAR_LINE + this.paint(line)).join("");
  }

  private printInline(frame: Frame): void {
    this.output.write(`${frame.map((line) => this.paint(line)).join("\n")}\n`);
  }

  private rows(): number {
    return this.output.rows ?? 0;
  }
}

/** Static when the user asks for accessible output, the terminal is dumb, or its size is unknown or too small. */
export function isStaticTerminal(output: OwlOutput, env: NodeJS.ProcessEnv): boolean {
  if (isTruthy(env["ACCESSIBLE"]) || env["TERM"] === "dumb" || output.isTTY !== true) {
    return true;
  }
  const rows = output.rows ?? 0;
  const columns = output.columns ?? 0;
  return rows < MIN_ROWS || columns < MIN_COLUMNS;
}

function isTruthy(value: string | undefined): boolean {
  return value !== undefined && value !== "" && value !== "0" && value.toLowerCase() !== "false";
}

function scrollMargins(rows: number): string {
  return `${ESC}[${REGION_TOP};${rows}r`;
}

function moveTo(row: number): string {
  return `${ESC}[${row};1H`;
}

function clearedRows(): string {
  return Array.from({ length: OWL_HEIGHT }, (_, index) => moveTo(index + 1) + CLEAR_LINE).join("");
}
