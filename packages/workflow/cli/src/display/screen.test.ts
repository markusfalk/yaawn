import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../config/index.js";
import {
  BLINK_CLOSED_MS,
  BLINK_MIN_INTERVAL_MS,
  type OwlFace,
  READING_INTERVAL_MS,
  READING_TIMEOUT_MS,
} from "./owl.js";
import { type GroupState, Screen, type ScreenFrame, TerminalTooSmallError } from "./screen.js";
import { FakeTerminal, screenText } from "./virtual-terminal.test-harness.js";

const config = loadConfig(fileURLToPath(new URL("../../..", import.meta.url)));

const LEAVE_ALTERNATE_SCREEN = "\u001b[?1049l";
const CLEAR_SCREEN = "\u001b[2J";
const ESC = "\u001b";
const ERASE_TO_END_OF_LINE = `${ESC}[K`;
const BOLD = `${ESC}[1m`;
const FAINT = `${ESC}[2m`;
const RESET_BOLD_FAINT = `${ESC}[22m`;
const BREADCRUMB_START = `${ESC}[1;3H`;
const OWL_PANEL_START = `${ESC}[3;3H`;
const OWL_FACE_ROW = `${ESC}[4;3H`;
const BOTTOM_ROW = `${ESC}[24;3H`;
const SHOW_CURSOR = `${ESC}[?25h`;
const HIDE_CURSOR = `${ESC}[?25l`;
const GROUP_TITLES = ["Coding agents", "Team content", "Overnight run"];
const HELP = "↑/↓ navigate · space select · enter submit · ctrl+c cancel";
const BELL = "\u0007";
/** A text from disk that tries to clear the screen and ring the bell between its letters. */
const INJECTED = `a${CLEAR_SCREEN}b${BELL}`;

/** A terminal with the 16 basic colours, so bold and faint show without a brand colour code. */
class BasicColourTerminal extends FakeTerminal {
  override hasColors(depth?: number): boolean {
    return depth === undefined;
  }
}

function bold(text: string): string {
  return `${BOLD}${text}${RESET_BOLD_FAINT}`;
}

function faint(text: string): string {
  return `${FAINT}${text}${RESET_BOLD_FAINT}`;
}

/** The breadcrumb row drawn for the three groups in states on a basic-colour terminal. */
function breadcrumbRow(states: readonly GroupState[]): string {
  const { screen, terminal } = enteredScreen(new BasicColourTerminal());
  screen.render({
    breadcrumb: states.map((state, index) => ({ title: GROUP_TITLES[index] ?? "", state })),
    content: [],
    help: "",
  });
  screen.leave();
  return terminal.text.split(BREADCRUMB_START + ERASE_TO_END_OF_LINE).at(-1)?.split(OWL_PANEL_START)[0] ?? "";
}

/** Everything the screen writes for frame on the cleared screen it entered. */
function drawnOnEnteredScreen(frame: ScreenFrame): string {
  const { screen, terminal } = enteredScreen();
  terminal.text = "";
  screen.render(frame);
  const drawn = terminal.text;
  screen.leave();
  return drawn;
}

/** A screen on a fresh fake 80×24 terminal, entered, with content drawn; the terminal's record starts empty after it. */
function drawnScreen(content: readonly string[]): { screen: Screen; terminal: FakeTerminal } {
  const { screen, terminal } = enteredScreen();
  screen.render({ breadcrumb: [], content: content.map((text) => ({ text })), help: HELP });
  terminal.text = "";
  return { screen, terminal };
}

function screenOn(terminal: FakeTerminal, input = new PassThrough(), env: NodeJS.ProcessEnv = {}): Screen {
  return new Screen({
    messages: config.wizard.messages,
    output: terminal,
    input,
    brandColor: config.settings.brandColor,
    env,
    exitEmitter: new EventEmitter(),
    random: () => 0,
  });
}

/** A screen on terminal — a fresh fake 80×24 one by default — entered. */
function enteredScreen(terminal: FakeTerminal = new FakeTerminal()): { screen: Screen; terminal: FakeTerminal } {
  const screen = screenOn(terminal);
  screen.enter();
  return { screen, terminal };
}

describe("Screen", () => {
  it("drops the top content lines when the content overflows", () => {
    const { screen, terminal } = enteredScreen();
    const content = Array.from({ length: 30 }, (_, index) => ({ text: `Line ${index + 1}` }));

    screen.render({ breadcrumb: [], content, help: "" });
    screen.leave();

    expect(stripVTControlCharacters(terminal.text)).toContain("Line 30");
  });

  it("shortens the collapsible lines behind one row that says text is hidden before it drops a top line when the content overflows", () => {
    const { screen, terminal } = enteredScreen();
    const content = [
      { text: "Heading" },
      ...Array.from({ length: 10 }, (_, index) => ({ text: `Detail ${index + 1}`, collapsible: true })),
      ...Array.from({ length: 15 }, (_, index) => ({ text: `Line ${index + 1}` })),
    ];

    screen.render({ breadcrumb: [], content, help: "" });
    screen.leave();

    expect(stripVTControlCharacters(terminal.text).replace(/\s+/g, " ")).toContain(
      "Heading Detail 1 Detail 2 Detail 3 … text hidden — enlarge the terminal to see it Line 1 Line 2",
    );
  });

  it("keeps collapsible lines whole when the content fits", () => {
    const { screen, terminal } = enteredScreen();
    const content = [{ text: "Heading" }, { text: "Detail", collapsible: true }, { text: "Question" }];

    screen.render({ breadcrumb: [], content, help: "" });
    screen.leave();

    expect(stripVTControlCharacters(terminal.text).replace(/\s+/g, " ")).toContain("Heading Detail Question");
  });

  it("leaves the alternate screen when the terminal shrinks below 80×24", () => {
    const { screen, terminal } = enteredScreen();
    screen.render({ breadcrumb: [], content: [{ text: "Question" }], help: "" });

    terminal.resize(70, 20);

    expect(terminal.text.endsWith(LEAVE_ALTERNATE_SCREEN)).toBe(true);
  });

  it("fails the key reader with the minimum and the current size when the terminal shrinks below 80×24", () => {
    const { screen, terminal } = enteredScreen();
    const failures: unknown[] = [];
    screen.readKeys(
      () => undefined,
      (error) => failures.push(error),
    );

    terminal.resize(70, 20);

    expect(failures).toEqual([
      new TerminalTooSmallError(
        "The setup needs a terminal of at least 80×24 (columns × rows); this one is 70×20. Enlarge the terminal and run the setup again, or run it with YAAWN_INLINE=1 to set it up inline, without the full-screen view, at any terminal size.",
      ),
    ]);
  });

  it("refuses to enter again once the terminal shrank below 80×24", () => {
    const { screen, terminal } = enteredScreen();
    terminal.resize(70, 20);
    terminal.resize(80, 24);

    expect(() => screen.enter()).toThrow(TerminalTooSmallError);
  });

  it("redraws the last frame when the terminal is resized to at least 80×24", () => {
    const { screen, terminal } = enteredScreen();
    screen.render({ breadcrumb: [], content: [{ text: "Question" }], help: "" });
    terminal.text = "";

    terminal.resize(100, 30);

    expect(stripVTControlCharacters(terminal.text.split(CLEAR_SCREEN).at(-1) ?? "")).toContain("Question");
  });

  it.each<[string, GroupState[], string]>([
    [
      "the first group",
      ["current", "upcoming", "upcoming"],
      `${bold("◆ Coding agents")}${faint("  ›  ")}${faint("○ Team content")}${faint("  ›  ")}${faint("○ Overnight run")}`,
    ],
    [
      "the middle group",
      ["done", "current", "upcoming"],
      `◇ Coding agents${faint("  ›  ")}${bold("◆ Team content")}${faint("  ›  ")}${faint("○ Overnight run")}`,
    ],
    [
      "the last group",
      ["done", "done", "current"],
      `◇ Coding agents${faint("  ›  ")}◇ Team content${faint("  ›  ")}${bold("◆ Overnight run")}`,
    ],
  ])(
    "draws the breadcrumb at %s with the done groups plain, the current one highlighted and the upcoming ones dim",
    (_name, states, expected) => {
      expect(breadcrumbRow(states)).toBe(expected);
    },
  );

  it("draws the help bar on the bottom row", () => {
    const { screen, terminal } = enteredScreen();

    screen.render({ breadcrumb: [], content: [], help: HELP });

    expect(terminal.text).toContain(`${BOTTOM_ROW}${ERASE_TO_END_OF_LINE}${HELP}`);
  });

  it("draws the help bar in full contrast, not faint, on a terminal with colours", () => {
    const { screen, terminal } = enteredScreen(new BasicColourTerminal());

    screen.render({ breadcrumb: [], content: [], help: HELP });

    expect(terminal.text).toContain(`${BOTTOM_ROW}${ERASE_TO_END_OF_LINE}${HELP}`);
  });

  it("shows the cursor at the caret a content line names", () => {
    const { screen, terminal } = drawnScreen(["Question"]);

    screen.render({ breadcrumb: [], content: [{ text: "Question" }, { text: "› abc", caret: 5 }], help: HELP });

    expect(terminal.text.endsWith(`${ESC}[4;19H${SHOW_CURSOR}`)).toBe(true);
  });

  it("shows the cursor on the wrapped row that holds the caret", () => {
    const { screen, terminal } = drawnScreen([]);

    screen.render({
      breadcrumb: [],
      content: [{ text: `${"a".repeat(60)} bbbbbbbbbb`, caret: 71 }],
      help: HELP,
    });

    expect(terminal.text.endsWith(`${ESC}[4;24H${SHOW_CURSOR}`)).toBe(true);
  });

  it("places the cursor again after the next frame redraws another row", () => {
    const content = [{ text: "Question" }, { text: "› abc", caret: 5 }];
    const { screen, terminal } = drawnScreen([]);
    screen.render({ breadcrumb: [], content, help: HELP });
    terminal.text = "";

    screen.render({ breadcrumb: [], content: [{ text: "Changed question" }, ...content.slice(1)], help: HELP });

    expect(terminal.text).toBe(`${ESC}[3;14H${"Changed question".padEnd(67)}${ESC}[4;19H${SHOW_CURSOR}`);
  });

  it("writes nothing when the next frame with a caret is the one on screen", () => {
    const content = [{ text: "› abc", caret: 5 }];
    const { screen, terminal } = drawnScreen([]);
    screen.render({ breadcrumb: [], content, help: HELP });
    terminal.text = "";

    screen.render({ breadcrumb: [], content, help: HELP });

    expect(terminal.text).toBe("");
  });

  it("hides the cursor once the next frame names no caret", () => {
    const { screen, terminal } = drawnScreen([]);
    screen.render({ breadcrumb: [], content: [{ text: "› abc", caret: 5 }], help: HELP });
    terminal.text = "";

    screen.render({ breadcrumb: [], content: [{ text: "› Choice" }], help: HELP });

    expect(terminal.text.endsWith(HIDE_CURSOR)).toBe(true);
  });

  it("keeps the cursor hidden when the caret's line is dropped because the content overflows", () => {
    const { screen, terminal } = drawnScreen([]);
    const content = [
      { text: "› abc", caret: 5 },
      ...Array.from({ length: 30 }, (_, index) => ({ text: `Line ${index + 1}` })),
    ];

    screen.render({ breadcrumb: [], content, help: HELP });

    expect(terminal.text).not.toContain(SHOW_CURSOR);
  });

  it("moves the help bar to the new bottom row when the terminal grows", () => {
    const { screen, terminal } = enteredScreen();
    screen.render({ breadcrumb: [], content: [], help: HELP });

    terminal.resize(100, 30);

    expect(terminal.text).toContain(`${ESC}[30;3H${ERASE_TO_END_OF_LINE}${HELP}`);
  });

  it.each<[OwlFace, string]>([
    ["love", "(♥,♥)"],
    ["shocked", "(x,x)"],
  ])("draws the %s owl in the owl panel", (pose, face) => {
    const { screen, terminal } = enteredScreen();

    screen.render({ breadcrumb: [], content: [], help: "", pose });

    expect(terminal.text).toContain(`${OWL_FACE_ROW}${face}`);
  });

  it("underlines only the text of the focused choice, never its indent or padding, on a terminal with colours", () => {
    const { screen, terminal } = enteredScreen(new BasicColourTerminal());
    terminal.text = "";
    screen.render({ breadcrumb: [], content: [{ text: "Claude Code", indent: 2, style: "selected" }], help: "" });
    screen.leave();

    expect(terminal.text).toContain(`  ${ESC}[4m${bold("Claude Code")}${ESC}[24m `);
  });

  it("marks the focused choice with a pointer in its indent on a terminal without colours", () => {
    const { screen, terminal } = enteredScreen();
    screen.render({ breadcrumb: [], content: [{ text: "Claude Code", indent: 2, style: "selected" }], help: "" });

    expect(screenText(terminal.text, terminal)).toContain("› Claude Code");
  });

  it("draws a heading bold without the brand colour on a terminal with colours", () => {
    const { screen, terminal } = enteredScreen(new BasicColourTerminal());
    terminal.text = "";
    screen.render({ breadcrumb: [], content: [{ text: "implement agent", style: "heading" }], help: "" });
    screen.leave();

    expect(terminal.text).toContain(bold("implement agent"));
  });

  it("draws the owl with open eyes when the frame names no pose", () => {
    const { screen, terminal } = enteredScreen();

    screen.render({ breadcrumb: [], content: [], help: "" });

    expect(terminal.text).toContain(`${OWL_FACE_ROW}(◉,◉)`);
  });

  it("redraws the last frame with the shocked owl", () => {
    const { screen, terminal } = enteredScreen();
    screen.render({ breadcrumb: [], content: [{ text: "Question" }], help: "" });

    screen.showPose("shocked");

    expect(screenText(terminal.text, terminal)).toMatch(/\(x,x\)[\s\S]*Question/);
  });

  it("writes only the content row that changed when the next frame changes one line", () => {
    const { screen, terminal } = drawnScreen(["First line", "Second line", "Third line"]);

    screen.render({
      breadcrumb: [],
      content: [{ text: "First line" }, { text: "Changed line" }, { text: "Third line" }],
      help: HELP,
    });

    expect(terminal.text).toBe(`${ESC}[4;14H${"Changed line".padEnd(67)}`);
  });

  it("writes only the owl's face when the last frame is redrawn with another pose", () => {
    const { screen, terminal } = drawnScreen(["Question"]);

    screen.showPose("shocked");

    expect(terminal.text).toBe(`${OWL_FACE_ROW}(x,x)`);
  });

  it("writes nothing when the next frame is the one on screen", () => {
    const { screen, terminal } = drawnScreen(["Question"]);

    screen.render({ breadcrumb: [], content: [{ text: "Question" }], help: HELP });

    expect(terminal.text).toBe("");
  });

  it("erases the content rows the next frame leaves over", () => {
    const { screen, terminal } = drawnScreen(["First line", "Second line", "Third line"]);

    screen.render({ breadcrumb: [], content: [{ text: "First line" }], help: HELP });

    expect(terminal.text).toBe(`${ESC}[4;14H${ERASE_TO_END_OF_LINE}${ESC}[5;14H${ERASE_TO_END_OF_LINE}`);
  });

  it("shows only the lines of the next frame once it has fewer of them", () => {
    const { screen, terminal } = enteredScreen();
    screen.render({
      breadcrumb: [],
      content: [{ text: "First line" }, { text: "Second line" }, { text: "Third line" }],
      help: HELP,
    });

    screen.render({ breadcrumb: [], content: [{ text: "First line" }], help: HELP });

    expect(screenText(terminal.text, terminal)).not.toMatch(/Second line|Third line/);
  });

  it("clears the screen before it redraws the last frame on a resize", () => {
    const { terminal } = drawnScreen(["Question"]);

    terminal.resize(100, 30);

    expect(terminal.text.startsWith(CLEAR_SCREEN)).toBe(true);
  });

  it("draws the whole frame again after the screen was left and entered again", () => {
    const { screen, terminal } = drawnScreen(["Question"]);
    screen.leave();
    screen.enter();

    screen.render({ breadcrumb: [], content: [{ text: "Question" }], help: HELP });

    expect(stripVTControlCharacters(terminal.text)).toMatch(/\(◉,◉\)[\s\S]*Question[\s\S]*ctrl\+c cancel/);
  });

  it.each<[string, ScreenFrame]>([
    ["content line", { breadcrumb: [], content: [{ text: INJECTED }], help: "" }],
    ["breadcrumb title", { breadcrumb: [{ title: INJECTED, state: "done" }], content: [], help: "" }],
    ["help text", { breadcrumb: [], content: [], help: INJECTED }],
  ])("strips escape sequences and control characters from the %s it draws", (_slot, frame) => {
    const drawn = drawnOnEnteredScreen(frame);

    expect({
      keepsText: drawn.includes("ab"),
      clearsAgain: drawn.includes(CLEAR_SCREEN),
      ringsBell: drawn.includes(BELL),
    }).toEqual({ keepsText: true, clearsAgain: false, ringsBell: false });
  });

  it.each([
    [79, 24],
    [80, 23],
  ])(
    "refuses to enter a %i×%i terminal with an error naming the minimum and the current size",
    (columns, rows) => {
      const terminal = new FakeTerminal();
      terminal.columns = columns;
      terminal.rows = rows;
      const screen = screenOn(terminal);

      expect(() => screen.enter()).toThrow(
        new TerminalTooSmallError(
          `The setup needs a terminal of at least 80×24 (columns × rows); this one is ${columns}×${rows}. Enlarge the terminal and run the setup again, or run it with YAAWN_INLINE=1 to set it up inline, without the full-screen view, at any terminal size.`,
        ),
      );
    },
  );

  it("writes nothing to a terminal smaller than 80×24 it refuses to enter", () => {
    const terminal = new FakeTerminal();
    terminal.columns = 79;
    const screen = screenOn(terminal);

    expect(() => screen.enter()).toThrow(TerminalTooSmallError);
    expect(terminal.text).toBe("");
  });
});

describe("Screen: the owl's eyes", () => {
  const CARET_PLACEMENT = `${ESC}[3;20H${SHOW_CURSOR}`;
  const QUESTION: ScreenFrame = { breadcrumb: [], content: [{ text: "Name: abc", caret: 6 }], help: HELP };

  afterEach(() => {
    vi.useRealTimers();
  });

  /** A screen on a fake 80×24 terminal reading keys from input, entered and showing QUESTION; the terminal's record starts empty after it. */
  function askingScreen(env: NodeJS.ProcessEnv = {}): { screen: Screen; terminal: FakeTerminal; pressKey: () => void } {
    vi.useFakeTimers();
    const terminal = new FakeTerminal();
    const input = new PassThrough();
    const screen = screenOn(terminal, input, env);
    screen.enter();
    screen.readKeys(() => undefined);
    screen.render(QUESTION);
    terminal.text = "";
    return { screen, terminal, pressKey: () => input.emit("keypress", "a", { name: "a" }) };
  }

  it("redraws only the owl's face with closed eyes, then puts the caret back, when it blinks", () => {
    const { terminal } = askingScreen();

    vi.advanceTimersByTime(BLINK_MIN_INTERVAL_MS);

    expect(terminal.text).toBe(`${OWL_FACE_ROW}(‿,‿)${CARET_PLACEMENT}`);
  });

  it("opens the eyes again after a blink", () => {
    const { terminal } = askingScreen();
    vi.advanceTimersByTime(BLINK_MIN_INTERVAL_MS);
    terminal.text = "";

    vi.advanceTimersByTime(BLINK_CLOSED_MS);

    expect(terminal.text).toBe(`${OWL_FACE_ROW}(◉,◉)${CARET_PLACEMENT}`);
  });

  it("reads left, then right, while keys arrive", () => {
    const { terminal, pressKey } = askingScreen();

    pressKey();
    const left = terminal.text;
    terminal.text = "";
    vi.advanceTimersByTime(READING_INTERVAL_MS);

    expect([left, terminal.text]).toEqual([
      `${OWL_FACE_ROW}(.,.)${CARET_PLACEMENT}`,
      `${OWL_FACE_ROW}(.⹁.)${CARET_PLACEMENT}`,
    ]);
  });

  it("keeps reading while keys keep arriving within the timeout", () => {
    const { terminal, pressKey } = askingScreen();
    pressKey();
    vi.advanceTimersByTime(READING_TIMEOUT_MS - 1);
    pressKey();
    terminal.text = "";

    vi.advanceTimersByTime(READING_TIMEOUT_MS - 1);

    expect(terminal.text).not.toContain("(◉,◉)");
  });

  it("opens the eyes again once no key arrived for the timeout", () => {
    const { terminal, pressKey } = askingScreen();
    pressKey();
    terminal.text = "";

    vi.advanceTimersByTime(READING_TIMEOUT_MS);

    expect(terminal.text.endsWith(`${OWL_FACE_ROW}(◉,◉)${CARET_PLACEMENT}`)).toBe(true);
  });

  it.each<OwlFace>(["love", "shocked"])("holds still once the owl shows its %s face", (pose) => {
    const { screen, terminal, pressKey } = askingScreen();
    screen.showPose(pose);
    terminal.text = "";

    pressKey();
    vi.advanceTimersByTime(READING_TIMEOUT_MS + BLINK_MIN_INTERVAL_MS * 2);

    expect(terminal.text).toBe("");
  });

  it("stops the eyes when the screen is left", () => {
    const { screen } = askingScreen();

    screen.leave();

    expect(vi.getTimerCount()).toBe(0);
  });

  it("holds the eyes still on a terminal that asks for accessible output", () => {
    const { terminal, pressKey } = askingScreen({ ACCESSIBLE: "1" });

    pressKey();
    vi.advanceTimersByTime(BLINK_MIN_INTERVAL_MS * 2);

    expect(vi.getTimerCount()).toBe(0);
    expect(terminal.text).toBe("");
  });
});
