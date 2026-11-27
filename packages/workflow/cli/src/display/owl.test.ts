import { EventEmitter } from "node:events";
import fs from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BLINK_CLOSED_MS,
  BLINK_MAX_INTERVAL_MS,
  BLINK_MIN_INTERVAL_MS,
  FACE_PAUSE_MS,
  isStaticTerminal,
  Owl,
  type OwlFace,
  READING_INTERVAL_MS,
  READING_TIMEOUT_MS,
  SITTING_POSES,
} from "./owl.js";

const ESC = "\u001b";
const RESET_MARGINS = `${ESC}[r`;
const OWL_ROWS = [1, 2, 3, 4];
const DRAWN_ROW = new RegExp(`${ESC}\\[(\\d+);1H${ESC}\\[2K([^${ESC}]*)`, "g");
const SPEECH_COLUMN = 8;
const ROW_DRAW = new RegExp(
  `${ESC}\\[(\\d+);1H${ESC}\\[2K([^${ESC}]*)(?:${ESC}\\[${SPEECH_COLUMN}G([^${ESC}]*))?`,
  "g",
);
const SPEECH_TEXT = "Let me help you setup yaawn.";
const SPEECH_BUBBLE = [
  ` ╭${"─".repeat(SPEECH_TEXT.length + 2)}╮`,
  `< ${SPEECH_TEXT}  │`,
  ` ╰${"─".repeat(SPEECH_TEXT.length + 2)}╯`,
];
const LOVE_SPEECH_TEXT = "All done. Happy coding!";
const LOVE_SPEECH_BUBBLE = [
  ` ╭${"─".repeat(LOVE_SPEECH_TEXT.length + 2)}╮`,
  `< ${LOVE_SPEECH_TEXT}  │`,
  ` ╰${"─".repeat(LOVE_SPEECH_TEXT.length + 2)}╯`,
];
const UNSURE_SPEECH_TEXT = "Are you really sure?";
const UNSURE_SPEECH_BUBBLE = [
  ` ╭${"─".repeat(UNSURE_SPEECH_TEXT.length + 2)}╮`,
  `< ${UNSURE_SPEECH_TEXT}  │`,
  ` ╰${"─".repeat(UNSURE_SPEECH_TEXT.length + 2)}╯`,
];
const OWL_MD = fs.readFileSync(
  new URL("../../../../../owl.md", import.meta.url),
  "utf8",
);

/** The art below the "### name" heading of owl.md, the single source of truth for the owl. */
function pose(name: string): string[] {
  const match = new RegExp(
    `^### ${name}\\n+\`\`\`txt\\n([\\s\\S]*?)\\n\`\`\``,
    "m",
  ).exec(OWL_MD);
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
const HAPPY = pose("happy");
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

  /** The speech bubble rows as the terminal shows them after every write so far. */
  speechScreen(): string[] {
    const lines = new Map<number, string>();
    for (const [, row, , speechLine] of this.text.matchAll(ROW_DRAW)) {
      lines.set(Number(row), speechLine ?? "");
    }
    return [1, 2, 3].map((row) => lines.get(row) ?? "");
  }
}

interface Setup {
  readonly owl: Owl;
  readonly output: FakeOutput;
  readonly input: EventEmitter;
  readonly exit: EventEmitter;
}

function setup(
  env: NodeJS.ProcessEnv = {},
  random: () => number = () => 0,
): Setup {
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

function inlineWithSpeech(
  frame: readonly string[],
  bubble: readonly string[] = SPEECH_BUBBLE,
  paint: (text: string) => string = (text) => text,
): string {
  const lines = frame.map((line, index) => {
    if (index < bubble.length) {
      return `${line}   ${paint(bubble[index])}`;
    }
    return line;
  });
  return `${lines.join("\n")}\n`;
}

function listenerCount(owl: Setup): number {
  return (
    owl.input.listenerCount("keypress") +
    owl.output.listenerCount("resize") +
    owl.exit.listenerCount("exit")
  );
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
    const interval =
      BLINK_MIN_INTERVAL_MS +
      (BLINK_MAX_INTERVAL_MS - BLINK_MIN_INTERVAL_MS) / 2;

    vi.advanceTimersByTime(interval - 1);

    expect(output.screen()).toEqual(EYES_OPEN);
  });

  it("blinks once the randomized interval has passed", () => {
    const { output } = started(() => 0.5);
    const interval =
      BLINK_MIN_INTERVAL_MS +
      (BLINK_MAX_INTERVAL_MS - BLINK_MIN_INTERVAL_MS) / 2;

    vi.advanceTimersByTime(interval);

    expect(output.screen()).toEqual(EYES_CLOSED);
  });

  it("never waits longer than the maximum interval", () => {
    const { output } = started(() => 0.999_999);

    vi.advanceTimersByTime(BLINK_MAX_INTERVAL_MS);

    expect(output.screen()).toEqual(EYES_CLOSED);
  });

  it("shows the welcome speech bubble next to the owl", () => {
    const { output } = started();

    expect(output.speechScreen()).toEqual(SPEECH_BUBBLE);
  });

  it("keeps the speech bubble while blinking", () => {
    const { output } = started();

    vi.advanceTimersByTime(BLINK_MIN_INTERVAL_MS + BLINK_CLOSED_MS);

    expect(output.speechScreen()).toEqual(SPEECH_BUBBLE);
  });

  it("clears the speech bubble when it starts reading", () => {
    const { output, input } = started();

    input.emit("keypress");

    expect(output.speechScreen()).toEqual(["", "", ""]);
  });

  it("clears the speech bubble when it waits", () => {
    const { owl, output } = started();

    owl.wait();

    expect(output.speechScreen()).toEqual(["", "", ""]);
  });

  it("clears the speech bubble when it stops with a face", () => {
    const { owl, output } = started();

    owl.stop("love");

    expect(output.speechScreen()).toEqual(["", "", ""]);
  });

  it("shows the speech bubble again after the reading timeout", () => {
    const { output, input } = started();
    input.emit("keypress");
    vi.advanceTimersByTime(READING_TIMEOUT_MS);

    expect(output.speechScreen()).toEqual(SPEECH_BUBBLE);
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

  it("keeps listening for keystrokes while reading", () => {
    const { input } = started();

    input.emit("keypress");

    expect(input.listenerCount("keypress")).toBe(1);
  });

  it("keeps one animation timer and one timeout after more keystrokes", () => {
    const { input } = started();
    input.emit("keypress");

    input.emit("keypress");

    expect(vi.getTimerCount()).toBe(2);
  });

  it("returns to blinking after the reading timeout", () => {
    const { output, input } = started();
    input.emit("keypress");

    vi.advanceTimersByTime(READING_TIMEOUT_MS);

    expect(output.screen()).toEqual(EYES_OPEN);
  });

  it("resets the reading timeout on each keystroke", () => {
    const { output, input } = started();
    input.emit("keypress");
    vi.advanceTimersByTime(READING_TIMEOUT_MS - 100);

    input.emit("keypress");
    vi.advanceTimersByTime(100);

    expect(output.screen()).toEqual(EYES_LEFT);
  });

  it("goes back to reading when a keystroke arrives after the timeout", () => {
    const { output, input } = started();
    input.emit("keypress");
    vi.advanceTimersByTime(READING_TIMEOUT_MS);

    input.emit("keypress");

    expect(output.screen()).toEqual(EYES_LEFT);
  });

  it("clears the reading timeout when waiting", () => {
    const { owl, input } = started();
    input.emit("keypress");
    owl.wait();

    vi.advanceTimersByTime(READING_TIMEOUT_MS * 2);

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

  it("keeps listening for keystrokes while waiting", () => {
    const { owl, input } = started();

    owl.wait();

    expect(input.listenerCount("keypress")).toBe(1);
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

  it("keeps the love face visible for the pause before releasing the region", () => {
    const { owl, output } = started();

    owl.stop("love", FACE_PAUSE_MS);

    expect(output.screen()).toEqual(IN_LOVE);
    expect(output.text.endsWith(`${RESET_MARGINS}${ESC}8`)).toBe(false);
  });

  it("releases the region after the pause", () => {
    const { owl, output } = started();

    owl.stop("love", FACE_PAUSE_MS);
    vi.advanceTimersByTime(FACE_PAUSE_MS);

    expect(output.text.endsWith(`${RESET_MARGINS}${ESC}8`)).toBe(true);
  });

  it("releases the region immediately on exit during the pause", () => {
    const { owl, output, exit } = started();

    owl.stop("love", FACE_PAUSE_MS);
    exit.emit("exit");

    expect(output.text.endsWith(`${RESET_MARGINS}${ESC}8`)).toBe(true);
  });

  it("does not pause when stopping without a face", () => {
    const { owl, output } = started();

    owl.stop(undefined, FACE_PAUSE_MS);

    expect(output.text.endsWith(`${RESET_MARGINS}${ESC}8`)).toBe(true);
  });

  it("releases immediately when the pause is zero", () => {
    const { owl, output } = started();

    owl.stop("shocked", 0);

    expect(output.text.endsWith(`${RESET_MARGINS}${ESC}8`)).toBe(true);
  });

  it("shows the love speech bubble during the pause", () => {
    const { owl, output } = started();

    owl.stop("love", FACE_PAUSE_MS);

    expect(output.speechScreen()).toEqual(LOVE_SPEECH_BUBBLE);
  });

  it("clears the love speech bubble when the region is released", () => {
    const { owl, output } = started();

    owl.stop("love", FACE_PAUSE_MS);
    vi.advanceTimersByTime(FACE_PAUSE_MS);

    expect(output.speechScreen()).toEqual(["", "", ""]);
  });

  it("shows no speech bubble for the shocked face", () => {
    const { owl, output } = started();

    owl.stop("shocked", FACE_PAUSE_MS);

    expect(output.speechScreen()).toEqual(["", "", ""]);
  });

  it("unsure shows the shocked face with the unsure speech bubble", () => {
    const { owl, output } = started();

    owl.unsure();

    expect(output.screen()).toEqual(SHOCKED);
    expect(output.speechScreen()).toEqual(UNSURE_SPEECH_BUBBLE);
  });

  it("unsure keeps the region claimed so prompts render below", () => {
    const { owl, output } = started();

    owl.unsure();

    expect(output.text.endsWith(`${RESET_MARGINS}${ESC}8`)).toBe(false);
  });

  it("unsure stops animating but stays visible until stop is called", () => {
    const { owl, output } = started();

    owl.unsure();
    vi.advanceTimersByTime(BLINK_MAX_INTERVAL_MS * 4);

    expect(output.screen()).toEqual(SHOCKED);
    expect(output.speechScreen()).toEqual(UNSURE_SPEECH_BUBBLE);
  });

  it("stop after unsure releases the region and clears the bubble", () => {
    const { owl, output } = started();

    owl.unsure();
    owl.stop();

    expect(output.text.endsWith(`${RESET_MARGINS}${ESC}8`)).toBe(true);
    expect(output.speechScreen()).toEqual(["", "", ""]);
  });

  it("showLove shows the in-love face with the love speech bubble", () => {
    const { owl, output } = started();

    owl.showLove();

    expect(output.screen()).toEqual(IN_LOVE);
    expect(output.speechScreen()).toEqual(LOVE_SPEECH_BUBBLE);
  });

  it("showLove keeps the region claimed so the summary renders below", () => {
    const { owl, output } = started();

    owl.showLove();

    expect(output.text.endsWith(`${RESET_MARGINS}${ESC}8`)).toBe(false);
  });

  it("showLove stops animating but stays visible until stop is called", () => {
    const { owl, output } = started();

    owl.showLove();
    vi.advanceTimersByTime(BLINK_MAX_INTERVAL_MS * 4);

    expect(output.screen()).toEqual(IN_LOVE);
    expect(output.speechScreen()).toEqual(LOVE_SPEECH_BUBBLE);
  });

  it("stop after showLove releases the region and clears the bubble", () => {
    const { owl, output } = started();

    owl.showLove();
    owl.stop();

    expect(output.text.endsWith(`${RESET_MARGINS}${ESC}8`)).toBe(true);
    expect(output.speechScreen()).toEqual(["", "", ""]);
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
  const staticCases: [
    string,
    NodeJS.ProcessEnv,
    Partial<Pick<FakeOutput, "isTTY" | "rows" | "columns">>,
  ][] = [
    ["ACCESSIBLE is set", { ACCESSIBLE: "1" }, {}],
    ["TERM is dumb", { TERM: "dumb" }, {}],
    ["the output is no terminal", {}, { isTTY: false }],
    ["the height is unknown", {}, { rows: undefined }],
    ["the width is unknown", {}, { columns: undefined }],
    ["the terminal is too short", {}, { rows: 14 }],
    ["the terminal is too narrow", {}, { columns: 19 }],
  ];

  function startedStatic(
    env: NodeJS.ProcessEnv,
    terminal: Partial<FakeOutput>,
  ): Setup {
    const owl = setup(env);
    Object.assign(owl.output, terminal);
    owl.owl.start();
    return owl;
  }

  it.each(staticCases)(
    "prints one frame with the speech bubble when %s",
    (_name, env, terminal) => {
      const { output } = startedStatic(env, terminal);

      expect(output.text).toBe(inlineWithSpeech(EYES_OPEN));
    },
  );

  it.each(staticCases)("starts no timer when %s", (_name, env, terminal) => {
    startedStatic(env, terminal);

    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(staticCases)(
    "attaches no listener when %s",
    (_name, env, terminal) => {
      const owl = startedStatic(env, terminal);

      expect(listenerCount(owl)).toBe(0);
    },
  );

  it.each<[OwlFace, string[], readonly string[] | undefined]>([
    ["love", IN_LOVE, LOVE_SPEECH_BUBBLE],
    ["shocked", SHOCKED, undefined],
  ])("prints the %s face inline when it stops", (face, frame, bubble) => {
    const { owl, output } = startedStatic({ ACCESSIBLE: "1" }, {});

    owl.stop(face);

    expect(output.text).toBe(
      inlineWithSpeech(EYES_OPEN) + inlineWithSpeech(frame, bubble ?? []),
    );
  });

  it("prints nothing more when it stops without a face", () => {
    const { owl, output } = startedStatic({ ACCESSIBLE: "1" }, {});

    owl.stop();

    expect(output.text).toBe(inlineWithSpeech(EYES_OPEN));
  });

  it("prints the shocked face with the unsure speech bubble when unsure", () => {
    const { owl, output } = startedStatic({ ACCESSIBLE: "1" }, {});

    owl.unsure();

    expect(output.text).toBe(inlineWithSpeech(EYES_OPEN) + inlineWithSpeech(SHOCKED, UNSURE_SPEECH_BUBBLE));
  });

  it("prints the in-love face with the love speech bubble when showLove", () => {
    const { owl, output } = startedStatic({ ACCESSIBLE: "1" }, {});

    owl.showLove();

    expect(output.text).toBe(inlineWithSpeech(EYES_OPEN) + inlineWithSpeech(IN_LOVE, LOVE_SPEECH_BUBBLE));
  });

  it("prints the face only once when stopped twice", () => {
    const { owl, output } = startedStatic({ ACCESSIBLE: "1" }, {});
    owl.stop("love");

    owl.stop("love");

    expect(output.text).toBe(
      inlineWithSpeech(EYES_OPEN) +
        inlineWithSpeech(IN_LOVE, LOVE_SPEECH_BUBBLE),
    );
  });

  it("paints every line of the static frame and speech bubble", () => {
    const output = new FakeOutput();
    const paint = (text: string): string => `<${text}>`;
    const owl = new Owl({
      output,
      env: { ACCESSIBLE: "1" },
      paint,
      exitEmitter: new EventEmitter(),
    });

    owl.start();

    expect(output.text).toBe(
      inlineWithSpeech(EYES_OPEN.map(paint), SPEECH_BUBBLE, paint),
    );
  });
});

describe("isStaticTerminal", () => {
  const terminal = {
    isTTY: true,
    rows: 15,
    columns: 40,
    write: () => true,
    on: () => true,
    off: () => true,
  };

  it("animates on the smallest terminal that fits", () => {
    expect(isStaticTerminal(terminal, {})).toBe(false);
  });

  it.each(["", "0", "false", "FALSE"])(
    "animates when ACCESSIBLE is %j",
    (value) => {
      expect(isStaticTerminal(terminal, { ACCESSIBLE: value })).toBe(false);
    },
  );

  it.each(["1", "true", "yes"])(
    "stays static when ACCESSIBLE is %j",
    (value) => {
      expect(isStaticTerminal(terminal, { ACCESSIBLE: value })).toBe(true);
    },
  );
});

describe("Owl: poses of the full-screen setup", () => {
  it("draws the happy owl of owl.md while asking", () => {
    expect([...SITTING_POSES.happy]).toEqual(HAPPY);
  });

  it("draws the in-love owl of owl.md on success", () => {
    expect([...SITTING_POSES.love]).toEqual(IN_LOVE);
  });

  it("draws the shocked owl of owl.md on cancel or error", () => {
    expect([...SITTING_POSES.shocked]).toEqual(SHOCKED);
  });
});
