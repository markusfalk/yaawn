import { EventEmitter } from "node:events";
import fs from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BLINK_CLOSED_MS,
  BLINK_MAX_INTERVAL_MS,
  BLINK_MIN_INTERVAL_MS,
  isStaticTerminal,
  Owl,
  type OwlFace,
  READING_INTERVAL_MS,
} from "./owl.js";

const ESC = "\u001b";
const RESET_MARGINS = `${ESC}[r`;
const OWL_ROWS = [1, 2, 3, 4];
const DRAWN_ROW = new RegExp(`${ESC}\\[(\\d+);1H${ESC}\\[2K([^${ESC}]*)`, "g");
const OWL_MD = fs.readFileSync(new URL("../../../../../owl.md", import.meta.url), "utf8");

/** The art below the "### name" heading of owl.md, the single source of truth for the owl. */
function pose(name: string): string[] {
  const match = new RegExp(`^### ${name}\\n+\`\`\`txt\\n([\\s\\S]*?)\\n\`\`\``, "m").exec(OWL_MD);
  if (match?.[1] === undefined) {
    throw new Error(`owl.md has no pose "${name}"`);
  }
  return match[1].split("\n");
}

const EYES_OPEN = pose("eyes open");
const EYES_CLOSED = pose("eyes closed");
const EYES_LEFT = pose("eyes left");
const EYES_RIGHT = pose("eyes right");
const IN_LOVE = pose("in love");
const SHOCKED = pose("shocked");
const WINGS_SPREAD = pose("wings spread");
const CLEARED = ["", "", "", ""];

class FakeOutput extends EventEmitter {
  isTTY: boolean | undefined = true;
  rows: number | undefined = 24;
  columns: number | undefined = 80;
  text = "";

  write(chunk: string): boolean {
    this.text += chunk;
    return true;
  }

  /** The owl rows as the terminal shows them after every write so far. */
  screen(): string[] {
    const lines = new Map<number, string>();
    for (const [, row, line] of this.text.matchAll(DRAWN_ROW)) {
      lines.set(Number(row), line ?? "");
    }
    return OWL_ROWS.map((row) => lines.get(row) ?? "");
  }
}

interface Setup {
  readonly owl: Owl;
  readonly output: FakeOutput;
  readonly input: EventEmitter;
  readonly exit: EventEmitter;
}

function setup(env: NodeJS.ProcessEnv = {}, random: () => number = () => 0): Setup {
  const output = new FakeOutput();
  const input = new EventEmitter();
  const exit = new EventEmitter();
  const owl = new Owl({ output, input, env, random, exitEmitter: exit });
  return { owl, output, input, exit };
}

function started(random?: () => number): Setup {
  const owl = setup({}, random);
  owl.owl.start();
  return owl;
}

function inline(frame: readonly string[]): string {
  return `${frame.join("\n")}\n`;
}

function listenerCount(owl: Setup): number {
  return owl.input.listenerCount("keypress") + owl.output.listenerCount("resize") + owl.exit.listenerCount("exit");
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Owl: blinking", () => {
  it("starts sitting with open eyes", () => {
    const { output } = started();

    expect(output.screen()).toEqual(EYES_OPEN);
  });

  it("closes its eyes after the blink interval", () => {
    const { output } = started();

    vi.advanceTimersByTime(BLINK_MIN_INTERVAL_MS);

    expect(output.screen()).toEqual(EYES_CLOSED);
  });

  it("opens its eyes again after the closed time", () => {
    const { output } = started();

    vi.advanceTimersByTime(BLINK_MIN_INTERVAL_MS + BLINK_CLOSED_MS);

    expect(output.screen()).toEqual(EYES_OPEN);
  });

  it("keeps its eyes open until the randomized interval has passed", () => {
    const { output } = started(() => 0.5);
    const interval = BLINK_MIN_INTERVAL_MS + (BLINK_MAX_INTERVAL_MS - BLINK_MIN_INTERVAL_MS) / 2;

    vi.advanceTimersByTime(interval - 1);

    expect(output.screen()).toEqual(EYES_OPEN);
  });

  it("blinks once the randomized interval has passed", () => {
    const { output } = started(() => 0.5);
    const interval = BLINK_MIN_INTERVAL_MS + (BLINK_MAX_INTERVAL_MS - BLINK_MIN_INTERVAL_MS) / 2;

    vi.advanceTimersByTime(interval);

    expect(output.screen()).toEqual(EYES_CLOSED);
  });

  it("never waits longer than the maximum interval", () => {
    const { output } = started(() => 0.999_999);

    vi.advanceTimersByTime(BLINK_MAX_INTERVAL_MS);

    expect(output.screen()).toEqual(EYES_CLOSED);
  });
});

describe("Owl: reading", () => {
  it("reads with eyes left on the first keystroke", () => {
    const { output, input } = started();

    input.emit("keypress");

    expect(output.screen()).toEqual(EYES_LEFT);
  });

  it("looks right after the reading interval", () => {
    const { output, input } = started();
    input.emit("keypress");

    vi.advanceTimersByTime(READING_INTERVAL_MS);

    expect(output.screen()).toEqual(EYES_RIGHT);
  });

  it("looks left again after another reading interval", () => {
    const { output, input } = started();
    input.emit("keypress");

    vi.advanceTimersByTime(READING_INTERVAL_MS * 2);

    expect(output.screen()).toEqual(EYES_LEFT);
  });

  it("stops listening for keystrokes after the first one", () => {
    const { input } = started();

    input.emit("keypress");

    expect(input.listenerCount("keypress")).toBe(0);
  });

  it("keeps one reading timer after more keystrokes", () => {
    const { input } = started();
    input.emit("keypress");

    input.emit("keypress");

    expect(vi.getTimerCount()).toBe(1);
  });
});

describe("Owl: waiting", () => {
  it("sits with open eyes while waiting", () => {
    const { owl, output, input } = started();
    input.emit("keypress");

    owl.wait();

    expect(output.screen()).toEqual(EYES_OPEN);
  });

  it("blinks while waiting", () => {
    const { owl, output, input } = started();
    input.emit("keypress");
    owl.wait();

    vi.advanceTimersByTime(BLINK_MIN_INTERVAL_MS);

    expect(output.screen()).toEqual(EYES_CLOSED);
  });

  it("never spreads its wings while waiting", () => {
    const { owl, output } = started();
    owl.wait();

    vi.advanceTimersByTime(BLINK_MAX_INTERVAL_MS * 4);

    expect(output.text).not.toContain(WINGS_SPREAD[2]);
  });

  it("ignores keystrokes while waiting", () => {
    const { owl, output, input } = started();
    owl.wait();

    input.emit("keypress");

    expect(output.screen()).toEqual(EYES_OPEN);
  });

  it("stops listening for keystrokes while waiting", () => {
    const { owl, input } = started();

    owl.wait();

    expect(input.listenerCount("keypress")).toBe(0);
  });

  it("does nothing when waiting before it started", () => {
    const { owl, output } = setup();

    owl.wait();

    expect(output.text).toBe("");
  });
});

describe("Owl: final faces", () => {
  it.each<[OwlFace, string[]]>([
    ["love", IN_LOVE],
    ["shocked", SHOCKED],
  ])("shows the %s face when it stops", (face, frame) => {
    const { owl, output } = started();

    owl.stop(face);

    expect(output.screen()).toEqual(frame);
  });

  it("shows the shocked face when it stops during the install", () => {
    const { owl, output } = started();
    owl.wait();

    owl.stop("shocked");

    expect(output.screen()).toEqual(SHOCKED);
  });

  it("clears its rows when it stops without a face", () => {
    const { owl, output } = started();

    owl.stop();

    expect(output.screen()).toEqual(CLEARED);
  });
});

describe("Owl: scroll region", () => {
  it("reserves the rows below the owl as the scroll region", () => {
    const { output } = started();

    expect(output.text).toContain(`${ESC}[6;24r`);
  });

  it("places the cursor at the top of the scroll region", () => {
    const { output } = started();

    expect(output.text).toContain(`${ESC}[6;24r${ESC}[6;1H`);
  });

  it("claims the region only once when started twice", () => {
    const { owl, output } = started();

    owl.start();

    expect(output.text.split(`${ESC}[6;24r`)).toHaveLength(2);
  });

  it.each<[string, OwlFace | undefined]>([
    ["love", "love"],
    ["shocked", "shocked"],
    ["no", undefined],
  ])("resets the scroll margins when it stops with %s face", (_name, face) => {
    const { owl, output } = started();

    owl.stop(face);

    expect(output.text.endsWith(`${RESET_MARGINS}${ESC}8`)).toBe(true);
  });

  it("resets the scroll margins when it stops while reading", () => {
    const { owl, output, input } = started();
    input.emit("keypress");

    owl.stop();

    expect(output.text).toContain(RESET_MARGINS);
  });

  it("redraws nothing after it stopped", () => {
    const { owl, output } = started();
    owl.stop("love");
    const written = output.text;

    vi.advanceTimersByTime(BLINK_MAX_INTERVAL_MS * 2);

    expect(output.text).toBe(written);
  });
});

describe("Owl: teardown", () => {
  it("removes every listener when it stops", () => {
    const owl = started();

    owl.owl.stop();

    expect(listenerCount(owl)).toBe(0);
  });

  it("clears its timer when it stops", () => {
    const { owl } = started();

    owl.stop("love");

    expect(vi.getTimerCount()).toBe(0);
  });

  it("writes nothing when stopped twice", () => {
    const { owl, output } = started();
    owl.stop("love");
    const written = output.text;

    owl.stop("shocked");

    expect(output.text).toBe(written);
  });

  it("writes nothing when stopped before it started", () => {
    const { owl, output } = setup();

    owl.stop("love");

    expect(output.text).toBe("");
  });

  it("does not start after it was stopped", () => {
    const { owl, output } = setup();
    owl.stop();

    owl.start();

    expect(output.text).toBe("");
  });

  it("resets the scroll margins when the process exits", () => {
    const { output, exit } = started();

    exit.emit("exit");

    expect(output.text).toContain(RESET_MARGINS);
  });

  it("removes the exit hook when the process exits", () => {
    const owl = started();

    owl.exit.emit("exit");

    expect(listenerCount(owl)).toBe(0);
  });

  it("removes the exit hook when it stops", () => {
    const { owl, exit } = started();

    owl.stop();

    expect(exit.listenerCount("exit")).toBe(0);
  });
});

describe("Owl: resize", () => {
  it("re-asserts the scroll region for the new height", () => {
    const { output } = started();
    output.rows = 30;

    output.emit("resize");

    expect(output.text).toContain(`${ESC}[6;30r`);
  });

  it("redraws the current frame", () => {
    const { output, input } = started();
    input.emit("keypress");
    output.text = "";

    output.emit("resize");

    expect(output.screen()).toEqual(EYES_LEFT);
  });

  it("tears down when the terminal becomes too small", () => {
    const { output } = started();
    output.rows = 10;

    output.emit("resize");

    expect(output.text.endsWith(`${RESET_MARGINS}${ESC}8`)).toBe(true);
  });

  it("clears its timer when the terminal becomes too small", () => {
    const { output } = started();
    output.rows = 10;

    output.emit("resize");

    expect(vi.getTimerCount()).toBe(0);
  });

  it("removes the resize listener when it stops", () => {
    const { owl, output } = started();

    owl.stop();

    expect(output.listenerCount("resize")).toBe(0);
  });
});

describe("Owl: static terminals", () => {
  const staticCases: [string, NodeJS.ProcessEnv, Partial<Pick<FakeOutput, "isTTY" | "rows" | "columns">>][] = [
    ["ACCESSIBLE is set", { ACCESSIBLE: "1" }, {}],
    ["TERM is dumb", { TERM: "dumb" }, {}],
    ["the output is no terminal", {}, { isTTY: false }],
    ["the height is unknown", {}, { rows: undefined }],
    ["the width is unknown", {}, { columns: undefined }],
    ["the terminal is too short", {}, { rows: 14 }],
    ["the terminal is too narrow", {}, { columns: 19 }],
  ];

  function startedStatic(env: NodeJS.ProcessEnv, terminal: Partial<FakeOutput>): Setup {
    const owl = setup(env);
    Object.assign(owl.output, terminal);
    owl.owl.start();
    return owl;
  }

  it.each(staticCases)("prints one frame when %s", (_name, env, terminal) => {
    const { output } = startedStatic(env, terminal);

    expect(output.text).toBe(inline(EYES_OPEN));
  });

  it.each(staticCases)("starts no timer when %s", (_name, env, terminal) => {
    startedStatic(env, terminal);

    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(staticCases)("attaches no listener when %s", (_name, env, terminal) => {
    const owl = startedStatic(env, terminal);

    expect(listenerCount(owl)).toBe(0);
  });

  it.each<[OwlFace, string[]]>([
    ["love", IN_LOVE],
    ["shocked", SHOCKED],
  ])("prints the %s face inline when it stops", (face, frame) => {
    const { owl, output } = startedStatic({ ACCESSIBLE: "1" }, {});

    owl.stop(face);

    expect(output.text).toBe(inline(EYES_OPEN) + inline(frame));
  });

  it("prints nothing more when it stops without a face", () => {
    const { owl, output } = startedStatic({ ACCESSIBLE: "1" }, {});

    owl.stop();

    expect(output.text).toBe(inline(EYES_OPEN));
  });

  it("prints the face only once when stopped twice", () => {
    const { owl, output } = startedStatic({ ACCESSIBLE: "1" }, {});
    owl.stop("love");

    owl.stop("love");

    expect(output.text).toBe(inline(EYES_OPEN) + inline(IN_LOVE));
  });

  it("paints every line of the static frame", () => {
    const output = new FakeOutput();
    const owl = new Owl({ output, env: { ACCESSIBLE: "1" }, paint: (text) => `<${text}>`, exitEmitter: new EventEmitter() });

    owl.start();

    expect(output.text).toBe(inline(EYES_OPEN.map((line) => `<${line}>`)));
  });
});

describe("isStaticTerminal", () => {
  const terminal = { isTTY: true, rows: 15, columns: 20, write: () => true, on: () => true, off: () => true };

  it("animates on the smallest terminal that fits", () => {
    expect(isStaticTerminal(terminal, {})).toBe(false);
  });

  it.each(["", "0", "false", "FALSE"])("animates when ACCESSIBLE is %j", (value) => {
    expect(isStaticTerminal(terminal, { ACCESSIBLE: value })).toBe(false);
  });

  it.each(["1", "true", "yes"])("stays static when ACCESSIBLE is %j", (value) => {
    expect(isStaticTerminal(terminal, { ACCESSIBLE: value })).toBe(true);
  });
});
