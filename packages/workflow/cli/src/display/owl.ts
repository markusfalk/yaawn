import process from "node:process";

// The frames are copied from owl.md at the repository root, by pose name.
const SITTING_EYES_OPEN = [",___,", "(◉,◉)", "(   )", '-"-"-'];
const SITTING_EYES_CLOSED = [",___,", "(‿,‿)", "(   )", '-"-"-'];
const READING_EYES_LEFT = [",___,", "(.,.)", "(   )", '-"-"-'];
const READING_EYES_RIGHT = [",___,", "(.⹁.)", "(   )", '-"-"-'];

/** The lines of one owl drawing, top to bottom. */
export type Frame = readonly string[];

/** The final face the owl shows when it stops: love on success, shocked on failure. */
export type OwlFace = "love" | "shocked";

/** The sitting owl of every final face. */
export const SITTING_POSES: Readonly<Record<OwlFace, Frame>> = {
  love: [",___,", "(♥,♥)", "(   )", '-"-"-'],
  shocked: [",___,", "(x,x)", "(   )", '-"-"-'],
};

const OWL_HEIGHT = SITTING_EYES_OPEN.length;
/** The owl rows, one blank row, then the scroll region where the prompts render. */
const REGION_TOP = OWL_HEIGHT + 2;
const MIN_PROMPT_ROWS = 10;
const MIN_ROWS = REGION_TOP - 1 + MIN_PROMPT_ROWS;
const MIN_COLUMNS = 40;

export const BLINK_CLOSED_MS = 150;
export const BLINK_MIN_INTERVAL_MS = 2500;
export const BLINK_MAX_INTERVAL_MS = 5000;
export const READING_INTERVAL_MS = 600;
/** How long the owl keeps reading after the last keystroke before it goes back to blinking. */
export const READING_TIMEOUT_MS = 1500;
/** How long the final face stays visible before the region is released. */
export const FACE_PAUSE_MS = 1500;

const ESC = "\u001b";
const SAVE_CURSOR = `${ESC}7`;
const RESTORE_CURSOR = `${ESC}8`;
const RESET_MARGINS = `${ESC}[r`;
const CLEAR_LINE = `${ESC}[2K`;
const CLEAR_SCREEN = `${ESC}[2J`;
const CURSOR_HOME = `${ESC}[H`;

/** The welcome speech bubble drawn next to the owl on the welcome screen. */
const SPEECH_TEXT = "Let me help you setup yaawn.";
const SPEECH_BUBBLE: readonly string[] = [
  ` ╭${"─".repeat(SPEECH_TEXT.length + 2)}╮`,
  `< ${SPEECH_TEXT}  │`,
  ` ╰${"─".repeat(SPEECH_TEXT.length + 2)}╯`,
];
/** The speech bubble drawn next to the owl's love face on success. */
const LOVE_SPEECH_TEXT = "Start your first story with /yaawn-refine";
const LOVE_SPEECH_BUBBLE: readonly string[] = [
  ` ╭${"─".repeat(LOVE_SPEECH_TEXT.length + 2)}╮`,
  `< ${LOVE_SPEECH_TEXT}  │`,
  ` ╰${"─".repeat(LOVE_SPEECH_TEXT.length + 2)}╯`,
];
/** The speech bubble drawn next to the owl's shocked face when the user picks uninstall. */
const UNSURE_SPEECH_TEXT = "Are you really sure?";
const UNSURE_SPEECH_BUBBLE: readonly string[] = [
  ` ╭${"─".repeat(UNSURE_SPEECH_TEXT.length + 2)}╮`,
  `< ${UNSURE_SPEECH_TEXT}  │`,
  ` ╰${"─".repeat(UNSURE_SPEECH_TEXT.length + 2)}╯`,
];
/** The column where the speech bubble starts (after the 5-char owl and a gap). */
const SPEECH_COLUMN = 8;
const SPEECH_GAP = "   ";

/** The terminal the owl draws on; NodeJS.WriteStream satisfies it. */
export interface OwlOutput {
  readonly isTTY?: boolean;
  readonly rows?: number;
  readonly columns?: number;
  write(chunk: string): unknown;
  on(event: "resize", listener: () => void): unknown;
  off(event: "resize", listener: () => void): unknown;
}

/** The input the owl watches for keystrokes; it only observes keypress events and never reads. */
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
  private readingTimer: ReturnType<typeof setTimeout> | undefined;
  private pendingRelease:
    | { readonly face: Frame; readonly timer: ReturnType<typeof setTimeout> }
    | undefined;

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

  /** Shows the owl blinking with a welcome speech bubble until the first keystroke, then reading; static terminals get one frame. */
  start(): void {
    if (this.state !== "idle") {
      return;
    }
    this.state = "blinking";
    if (this.isStatic) {
      this.printInline(SITTING_EYES_OPEN, SPEECH_BUBBLE);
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
    this.enter("waiting");
  }

  /** Tears the owl down, showing face when given; safe to call any number of times. When pauseMs is given with a face, the face stays visible for that long before the region is released. The bubble overrides the face's default speech bubble. */
  stop(face?: OwlFace, pauseMs = 0, bubble?: readonly string[]): void {
    const resolvedBubble = bubble ?? (face === "love" ? LOVE_SPEECH_BUBBLE : undefined);
    if (this.state === "idle" || this.state === "stopped") {
      this.state = "stopped";
      return;
    }
    if (!this.animated) {
      this.state = "stopped";
      if (face !== undefined) {
        this.printInline(SITTING_POSES[face], resolvedBubble);
      }
      return;
    }
    this.clearTimer();
    if (face !== undefined && pauseMs > 0) {
      this.removeKeypressListener();
      this.output.off("resize", this.handleResize);
      const frame = SITTING_POSES[face];
      this.draw(frame, resolvedBubble);
      this.state = "stopped";
      this.animated = false;
      this.pendingRelease = {
        face: frame,
        timer: setTimeout(() => {
          this.pendingRelease = undefined;
          this.exitEmitter.off("exit", this.handleExit);
          this.releaseRegion(frame);
        }, pauseMs),
      };
      this.pendingRelease.timer.unref?.();
      return;
    }
    this.detachListeners();
    this.state = "stopped";
    this.animated = false;
    this.releaseRegion(face === undefined ? undefined : SITTING_POSES[face]);
  }

  /**
   * Shows face with its speech bubble as the owl's last word: stops a
   * running owl with it, holding it for pauseMs, or prints it as one static
   * frame when the owl never started — as after the full-screen setup.
   */
  finish(face: OwlFace, pauseMs = 0): void {
    if (this.state !== "idle") {
      this.stop(face, pauseMs);
      return;
    }
    this.state = "stopped";
    this.printInline(SITTING_POSES[face], face === "love" ? LOVE_SPEECH_BUBBLE : undefined);
  }

  /** Shows the shocked face with an "Are you really sure?" speech bubble and stops animating, but keeps the region so prompts render below. Call stop() to tear down. */
  unsure(): void {
    if (this.state === "idle" || this.state === "stopped") {
      return;
    }
    if (!this.animated) {
      this.state = "waiting";
      this.printInline(SITTING_POSES.shocked, UNSURE_SPEECH_BUBBLE);
      return;
    }
    this.clearTimer();
    this.removeKeypressListener();
    this.output.off("resize", this.handleResize);
    this.state = "waiting";
    this.draw(SITTING_POSES.shocked, UNSURE_SPEECH_BUBBLE);
  }

  /** Shows the in-love face with its "Start your first story" speech bubble and stops animating, but keeps the region so the summary renders below. Call stop() to tear down. */
  showLove(): void {
    if (this.state === "idle" || this.state === "stopped") {
      return;
    }
    if (!this.animated) {
      this.state = "waiting";
      this.printInline(SITTING_POSES.love, LOVE_SPEECH_BUBBLE);
      return;
    }
    this.clearTimer();
    this.removeKeypressListener();
    this.output.off("resize", this.handleResize);
    this.state = "waiting";
    this.draw(SITTING_POSES.love, LOVE_SPEECH_BUBBLE);
  }

  private readonly handleKeypress = (): void => {
    if (this.state === "blinking") {
      this.enter("reading");
      return;
    }
    if (this.state === "reading") {
      this.resetReadingTimeout();
    }
  };

  private readonly handleResize = (): void => {
    if (this.isStatic) {
      this.stop();
      return;
    }
    this.output.write(
      SAVE_CURSOR + scrollMargins(this.rows()) + RESTORE_CURSOR,
    );
    this.draw(
      this.frame,
      this.state === "blinking" ? SPEECH_BUBBLE : undefined,
    );
  };

  private readonly handleExit = (): void => {
    if (this.pendingRelease !== undefined) {
      clearTimeout(this.pendingRelease.timer);
      const { face } = this.pendingRelease;
      this.pendingRelease = undefined;
      this.releaseRegion(face);
      return;
    }
    this.stop();
  };

  private enter(state: "blinking" | "reading" | "waiting"): void {
    this.state = state;
    this.clearTimer();
    if (state === "reading") {
      this.resetReadingTimeout();
    }
    this.animate();
  }

  /** Resets the reading timeout; when it expires the owl goes back to blinking. */
  private resetReadingTimeout(): void {
    if (this.readingTimer !== undefined) {
      clearTimeout(this.readingTimer);
    }
    this.readingTimer = setTimeout(() => {
      this.readingTimer = undefined;
      if (this.state === "reading") {
        this.enter("blinking");
      }
    }, READING_TIMEOUT_MS);
    this.readingTimer.unref?.();
  }

  private animate(): void {
    if (this.state === "reading") {
      this.readLeft();
      return;
    }
    this.openEyes();
  }

  private openEyes(): void {
    this.draw(
      SITTING_EYES_OPEN,
      this.state === "blinking" ? SPEECH_BUBBLE : undefined,
    );
    this.schedule(() => this.closeEyes(), this.blinkInterval());
  }

  private closeEyes(): void {
    this.draw(
      SITTING_EYES_CLOSED,
      this.state === "blinking" ? SPEECH_BUBBLE : undefined,
    );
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
    return (
      BLINK_MIN_INTERVAL_MS +
      Math.floor(
        this.random() * (BLINK_MAX_INTERVAL_MS - BLINK_MIN_INTERVAL_MS),
      )
    );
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
    if (this.readingTimer !== undefined) {
      clearTimeout(this.readingTimer);
      this.readingTimer = undefined;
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

  /** Clears the screen, then reserves the top rows and places the cursor below them. */
  private claimRegion(): void {
    const rows = this.rows();
    this.output.write(
      CLEAR_SCREEN + CURSOR_HOME + scrollMargins(rows) + moveTo(REGION_TOP),
    );
  }

  /** Draws the final frame, or clears the owl rows, and frees the whole screen for scrolling again. */
  private releaseRegion(face: Frame | undefined): void {
    const rows = face === undefined ? clearedRows() : this.paintedRows(face);
    this.output.write(SAVE_CURSOR + rows + RESET_MARGINS + RESTORE_CURSOR);
  }

  /** Redraws the owl rows without moving the cursor the prompts rely on; the given speech bubble is drawn next to the owl when provided. */
  private draw(frame: Frame, bubble?: readonly string[]): void {
    this.frame = frame;
    this.output.write(
      SAVE_CURSOR + this.paintedRows(frame, bubble) + RESTORE_CURSOR,
    );
  }

  private paintedRows(frame: Frame, bubble?: readonly string[]): string {
    let result = "";
    for (let index = 0; index < frame.length; index++) {
      result += moveTo(index + 1) + CLEAR_LINE + this.paint(frame[index]);
      if (bubble !== undefined && index < bubble.length) {
        result += moveToColumn(SPEECH_COLUMN) + this.paint(bubble[index]);
      }
    }
    return result;
  }

  private printInline(frame: Frame, bubble?: readonly string[]): void {
    const lines = frame.map((line, index) => {
      if (bubble !== undefined && index < bubble.length) {
        return `${this.paint(line)}${SPEECH_GAP}${this.paint(bubble[index])}`;
      }
      return this.paint(line);
    });
    this.output.write(`${lines.join("\n")}\n`);
  }

  private rows(): number {
    return this.output.rows ?? 0;
  }
}

/**
 * The eyes of the owl the full-screen setup pins: open and blinking while
 * idle, reading left and right while keys arrive, until READING_TIMEOUT_MS
 * pass without one. Every frame change is reported to onChange; the timers
 * are unref'd, so the eyes never keep the process alive.
 */
export class OwlEyes {
  private current: Frame = SITTING_EYES_OPEN;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readingTimer: ReturnType<typeof setTimeout> | undefined;
  private running = false;

  /** random returns a number in [0, 1) that spreads the blinks; Math.random by default. */
  constructor(
    private readonly onChange: () => void,
    private readonly random: () => number = Math.random,
  ) {}

  /** The frame the eyes show now. */
  get frame(): Frame {
    return this.current;
  }

  /** Starts blinking with the eyes open; does nothing while the eyes run. */
  start(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    this.scheduleBlink();
  }

  /** Reads, or keeps reading, until READING_TIMEOUT_MS pass without another call; does nothing while stopped. */
  read(): void {
    if (!this.running) {
      return;
    }
    if (this.readingTimer === undefined) {
      this.look(READING_EYES_LEFT);
    }
    clearTimeout(this.readingTimer);
    this.readingTimer = unrefd(() => {
      this.readingTimer = undefined;
      this.show(SITTING_EYES_OPEN);
      this.scheduleBlink();
    }, READING_TIMEOUT_MS);
  }

  /** Stops every timer and opens the eyes for the next start, without reporting a change. */
  stop(): void {
    this.running = false;
    clearTimeout(this.timer);
    clearTimeout(this.readingTimer);
    this.timer = undefined;
    this.readingTimer = undefined;
    this.current = SITTING_EYES_OPEN;
  }

  /** Closes the eyes after a random blink interval and opens them BLINK_CLOSED_MS later, over and over. */
  private scheduleBlink(): void {
    this.after(this.blinkInterval(), () => {
      this.show(SITTING_EYES_CLOSED);
      this.after(BLINK_CLOSED_MS, () => {
        this.show(SITTING_EYES_OPEN);
        this.scheduleBlink();
      });
    });
  }

  /** Shows frame, then the other reading frame every READING_INTERVAL_MS. */
  private look(frame: Frame): void {
    this.show(frame);
    const next = frame === READING_EYES_LEFT ? READING_EYES_RIGHT : READING_EYES_LEFT;
    this.after(READING_INTERVAL_MS, () => this.look(next));
  }

  private show(frame: Frame): void {
    this.current = frame;
    this.onChange();
  }

  /** Replaces the scheduled frame change with next after delay. */
  private after(delay: number, next: () => void): void {
    clearTimeout(this.timer);
    this.timer = unrefd(next, delay);
  }

  private blinkInterval(): number {
    return BLINK_MIN_INTERVAL_MS + Math.floor(this.random() * (BLINK_MAX_INTERVAL_MS - BLINK_MIN_INTERVAL_MS));
  }
}

/** A timer that never keeps the process alive. */
function unrefd(callback: () => void, delay: number): ReturnType<typeof setTimeout> {
  const timer = setTimeout(callback, delay);
  timer.unref?.();
  return timer;
}

/** Whether the user asks for accessible output or the terminal is dumb, so the owl must not move. */
export function isMotionless(env: NodeJS.ProcessEnv): boolean {
  return isTruthy(env["ACCESSIBLE"]) || env["TERM"] === "dumb";
}

/** Static when the user asks for accessible output, the terminal is dumb, or its size is unknown or too small. */
export function isStaticTerminal(
  output: OwlOutput,
  env: NodeJS.ProcessEnv,
): boolean {
  if (isMotionless(env) || output.isTTY !== true) {
    return true;
  }
  const rows = output.rows ?? 0;
  const columns = output.columns ?? 0;
  return rows < MIN_ROWS || columns < MIN_COLUMNS;
}

function isTruthy(value: string | undefined): boolean {
  return (
    value !== undefined &&
    value !== "" &&
    value !== "0" &&
    value.toLowerCase() !== "false"
  );
}

function scrollMargins(rows: number): string {
  return `${ESC}[${REGION_TOP};${rows}r`;
}

function moveTo(row: number): string {
  return `${ESC}[${row};1H`;
}

function moveToColumn(column: number): string {
  return `${ESC}[${column}G`;
}

function clearedRows(): string {
  return Array.from(
    { length: OWL_HEIGHT },
    (_, index) => moveTo(index + 1) + CLEAR_LINE,
  ).join("");
}
