import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable, Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig, type Messages } from "../config/index.js";
import type { Prompts, SelectChoice } from "../wizard/index.js";
import { CLEAR_SCREEN, runMetrics } from "./index.js";
import { readMetricsLog } from "./log-reader.js";
import { localMinute } from "./names.js";
import { formatDuration } from "./render.js";

const realPackageRoot = fileURLToPath(new URL("../../..", import.meta.url));
const METRICS_LOG = path.join(".yaawn", "metrics", "yaawn-runs.jsonl");

class TextSink extends Writable {
  text = "";

  readonly isTTY: boolean;

  constructor(
    readonly columns = 100,
    private readonly colors = false,
  ) {
    super();
    this.isTTY = colors;
  }

  hasColors(): boolean {
    return this.colors;
  }

  override _write(chunk: unknown, _encoding: BufferEncoding, done: (error?: Error | null) => void): void {
    this.text += String(chunk);
    done();
  }
}

/** The limit mark and the gap after it in front of every issue option's name. */
const LIMIT_MARK_WIDTH = 2;

/** Picks the option whose name starts with "<answer>  " after its limit mark for each answer, then Quit. */
function pickingThenQuitting(answers: readonly string[]): Prompts {
  const remaining = [...answers];
  const unused = (): never => {
    throw new Error("unexpected prompt");
  };
  return {
    select: async <Value>(config: { choices: readonly SelectChoice<Value>[] }) => {
      const answer = remaining.shift();
      const choice =
        answer === undefined
          ? config.choices.at(-1)
          : config.choices.find((option) => option.name.slice(LIMIT_MARK_WIDTH).startsWith(`${answer}  `));
      if (choice === undefined) {
        throw new Error(`no option for ${String(answer)}`);
      }
      return choice.value;
    },
    input: unused,
    checkbox: unused,
  };
}

/** One logged run of the given issue, state, time, sessions and agent. */
function runLine(
  issue: number,
  state: string,
  timestamp: string,
  sessions: readonly unknown[],
  agent: unknown = "copilot",
): string {
  return JSON.stringify({
    timestamp,
    issue,
    state,
    agent,
    worktree: `/path/yaawn-${String(issue)}-slug`,
    branch: `yaawn/${String(issue)}`,
    sessions,
  });
}

function session(label: unknown, inputTokens: number, cachedTokens: number, outputTokens: number): unknown {
  return { session: label, usage: { allAgents: { inputTokens, cachedTokens, outputTokens } }, peakContext: null };
}

function sessionWithoutUsage(label: unknown): unknown {
  return { session: label, peakContext: null };
}

const LOG_LINES = [
  runLine(106, "done", "2026-11-01T12:00:00.000Z", [
    session("overnight-session-1", 1000, 400, 100),
    session("review-1", 450, 0, 50),
    sessionWithoutUsage("summarize"),
  ]),
  runLine(106, "failed", "2026-11-03T12:00:00.000Z", [
    {
      session: "overnight-session-1",
      usage: {
        mainAgent: { inputTokens: 2000, cachedTokens: 1000, outputTokens: 150 },
        subagents: { inputTokens: 700, cachedTokens: 200, outputTokens: 50 },
      },
      peakContext: null,
    },
    sessionWithoutUsage("overnight-session-2"),
    sessionWithoutUsage("review-1"),
  ], "claude\u001b[31m\nred"),
  runLine(106, "stopped", "2026-11-05T12:00:00.000Z", [session("fix-session-blocking", 450, 0, 50)], null),
  runLine(107, "done", "2026-11-06T12:00:00.000Z", [
    session("my\u001b[31m red\nlabel", 100, 0, 0),
    session(undefined, 30, 0, 20),
    session(42, 20, 0, 30),
  ]),
  runLine(108, "done", "2026-11-06T13:00:00.000Z", [sessionWithoutUsage("overnight-session-1")]),
  runLine(109, "done", "2026-11-06T14:00:00.000Z", [
    session(`overnight-session-1`, 1_234_567, 234_567, 99_999),
    session("a-very-long-session-label-from-the-log-that-never-fits", 100, 0, 0),
  ]),
];

let projectRoot = "";
let messages: Messages;

beforeEach(async () => {
  projectRoot = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "yaawn-metrics-")));
  await fs.mkdir(path.join(projectRoot, path.dirname(METRICS_LOG)), { recursive: true });
  await fs.writeFile(path.join(projectRoot, METRICS_LOG), `${LOG_LINES.join("\n")}\n`);
  messages = loadConfig(realPackageRoot).wizard.messages;
});

afterEach(async () => {
  await fs.rm(projectRoot, { recursive: true, force: true });
});

/** The local date of a timestamp as YYYY-MM-DD. */
function localDate(timestamp: string): string {
  const date = new Date(timestamp);
  const two = (value: number): string => String(value).padStart(2, "0");
  return `${String(date.getFullYear())}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

const COLUMN_TITLES = /^\S.*\s+(fresh\s+cached\s+output\s+)?total\s+share\s+duration$/;
const BAR_CELLS = /[█▓░]/g;

/** Runs the metrics report, answering the picker with each answer, then Quit; returns everything on stdout. */
async function stdoutPicking(
  answers: readonly string[],
  columns = 100,
  colors: { readonly colors?: boolean; readonly env?: NodeJS.ProcessEnv } = {},
): Promise<string> {
  const stdout = new TextSink(columns, colors.colors);
  await runMetrics(
    messages,
    {
      stdin: Readable.from([]),
      stdout,
      stderr: new TextSink(),
      env: { INIT_CWD: projectRoot, ...colors.env },
      cwd: () => projectRoot,
      isTTY: () => true,
      prompts: pickingThenQuitting(answers),
    },
    {
      settingsPathOf: (root) => path.join(root, ".yaawn", "yaawn-settings.json"),
      brandColor: "#000000",
    },
  );
  return stdout.text;
}

/**
 * The details of the picked issue as shown after the screen is cleared: the header lines between its title and
 * the column titles, the table rows below the column titles, and the same rows with the bars blanked out.
 */
async function detailsOf(
  issue: string,
  columns = 100,
): Promise<{ stdout: string; header: string[]; lines: string[]; cells: string[] }> {
  const stdout = await stdoutPicking([issue], columns);
  const screen = stdout.split(CLEAR_SCREEN).at(-1)?.split("\n") ?? [];
  expect(screen[0]).toBe(`Issue details: ${issue}`);
  const below = screen.slice(1);
  const titles = below.findIndex((line) => COLUMN_TITLES.test(line));
  expect(titles).toBeGreaterThanOrEqual(0);
  const lines = below.slice(titles + 1).filter((line) => line.trim() !== "");
  return {
    stdout,
    header: below.slice(0, titles),
    lines,
    cells: lines.map((line) => line.replace(BAR_CELLS, " ")),
  };
}

describe("runMetrics: run statistics", () => {
  it("lists each run with its duration in the run statistics", async () => {
    await fs.writeFile(
      path.join(projectRoot, METRICS_LOG),
      `${JSON.stringify({
        ...(JSON.parse(runLine(130, "done", "2026-11-06T12:00:00.000Z", [session("overnight-session-1", 100, 0, 0)])) as object),
        durationMs: 720_000,
      })}\n`,
    );

    const stdout = await stdoutPicking([]);

    const statistics = stdout.split("Token trend")[0] ?? "";
    expect(statistics).toMatch(/#130\b.*\s12m$/m);
  });

  it("lists every run newest first with its local date and time, issue, state word and duration, legacy runs as -", async () => {
    const timed = (issue: number, state: string, timestamp: string, durationMs?: number): string => {
      const line = JSON.parse(runLine(issue, state, timestamp, [session("overnight-session-1", 100, 0, 0)])) as object;
      return JSON.stringify(durationMs === undefined ? line : { ...line, durationMs });
    };
    await fs.writeFile(
      path.join(projectRoot, METRICS_LOG),
      `${[
        timed(131, "done", "2026-11-03T12:00:00.000Z", 3_900_000),
        timed(132, "failed", "2026-11-05T12:00:00.000Z", 42_000),
        timed(133, "stopped", "2026-11-04T12:00:00.000Z", 93_900_000),
        timed(134, "done", "2026-11-02T12:00:00.000Z"),
      ].join("\n")}\n`,
    );

    const stdout = await stdoutPicking([]);

    const statistics = (stdout.split("Token trend")[0] ?? "").split("\n");
    const rows = statistics.filter((line) => /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}\s/.test(line));
    expect(statistics[statistics.indexOf(rows[0] ?? "") - 1]).toBe("Every run, newest first");
    expect(rows.map((row) => row.split(/\s+/).slice(2))).toEqual([
      ["#132", "failed", "42s"],
      ["#133", "stopped", "26h", "05m"],
      ["#131", "done", "1h", "05m"],
      ["#134", "done", "-"],
    ]);
    expect(rows[0]?.startsWith(localMinute(Date.parse("2026-11-05T12:00:00.000Z")))).toBe(true);
    expect(new Set(rows.map((row) => row.length)).size).toBe(1);
  });
});

describe("runMetrics: token trend", () => {
  it("shows the summed duration of an issue's runs on both trend lines, per plan step divided by the steps, - without any", async () => {
    const timed = (issue: number, state: string, timestamp: string, durationMs?: number): string => {
      const line = JSON.parse(
        runLine(issue, state, timestamp, [
          session("overnight-session-1", 100, 0, 0),
          session("overnight-session-2", 100, 0, 0),
        ]),
      ) as object;
      return JSON.stringify(durationMs === undefined ? line : { ...line, durationMs });
    };
    await fs.writeFile(
      path.join(projectRoot, METRICS_LOG),
      `${[
        timed(140, "failed", "2026-11-03T12:00:00.000Z", 1_200_000),
        timed(140, "stopped", "2026-11-04T12:00:00.000Z"),
        timed(140, "done", "2026-11-05T12:00:00.000Z", 2_400_000),
        timed(141, "done", "2026-11-06T12:00:00.000Z"),
      ].join("\n")}\n`,
    );

    const stdout = await stdoutPicking([]);

    const trend = stdout.split("Peak context vs. limit")[0]?.split("Total per run:")[1] ?? "";
    const [perRun = "", perPlanStep = ""] = trend.split("Total per plan step:");
    expect(perRun).toMatch(/#140\b.*\s1h 00m$/m);
    expect(perRun).toMatch(/#141\b.*\s-$/m);
    expect(perPlanStep).toMatch(/#140\b.*\s30m$/m);
    expect(perPlanStep).toMatch(/#141\b.*\s-$/m);
  });
});

describe("formatDuration", () => {
  it.each([
    [undefined, "-"],
    [0, "0s"],
    [999, "0s"],
    [42_000, "42s"],
    [59_999, "59s"],
    [60_000, "1m"],
    [779_999, "12m"],
    [3_600_000, "1h 00m"],
    [3_900_000, "1h 05m"],
    [93_900_000, "26h 05m"],
  ])("formats %s ms as %s", (durationMs, expected) => {
    expect(formatDuration(durationMs)).toBe(expected);
  });

  it("caps a bogus huge duration and shows - for a negative or non-finite one", () => {
    expect(formatDuration(Number.MAX_SAFE_INTEGER)).toBe("9999h 59m");
    expect(formatDuration(-1)).toBe("-");
    expect(formatDuration(Number.NaN)).toBe("-");
    expect(formatDuration(Number.POSITIVE_INFINITY)).toBe("-");
  });
});

describe("readMetricsLog: durationMs", () => {
  /** One logged run of issue 140 whose run and only session carry the given durationMs values. */
  function timedLine(runDurationMs: unknown, sessionDurationMs: unknown): string {
    const line = JSON.parse(runLine(140, "done", "2026-11-06T12:00:00.000Z", [])) as object;
    return JSON.stringify({
      ...line,
      durationMs: runDurationMs,
      sessions: [{ ...(session("overnight-session-1", 100, 0, 0) as object), durationMs: sessionDurationMs }],
    });
  }

  async function runsOf(lines: readonly string[]): Promise<Awaited<ReturnType<typeof readMetricsLog>>> {
    const logPath = path.join(projectRoot, METRICS_LOG);
    await fs.writeFile(logPath, `${lines.join("\n")}\n`);
    return readMetricsLog(logPath);
  }

  it("reads durationMs on the run line and on each session entry", async () => {
    const log = await runsOf([timedLine(720_000, 300_000), timedLine(0, 0)]);

    expect(log.unreadableLines).toEqual([]);
    expect(log.runs).toMatchObject([
      { durationMs: 720_000, sessions: [{ durationMs: 300_000 }] },
      { durationMs: 0, sessions: [{ durationMs: 0 }] },
    ]);
  });

  it("reads legacy lines without durationMs as runs and sessions with no duration", async () => {
    const log = await runsOf([runLine(141, "failed", "2026-11-06T12:00:00.000Z", [session("review-1", 100, 0, 0)])]);

    expect(log.unreadableLines).toEqual([]);
    expect(log.runs).toHaveLength(1);
    expect(log.runs[0]?.durationMs).toBeUndefined();
    expect(log.runs[0]?.sessions).toMatchObject([{ label: "review-1", durationMs: undefined }]);
  });

  it("keeps lines with a negative, fractional, oversized or non-number durationMs readable and treats it as absent", async () => {
    const malformed: readonly unknown[] = [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, 1e300, "720000", null, true, {}, []];

    const log = await runsOf(malformed.map((value) => timedLine(value, value)));

    expect(log.unreadableLines).toEqual([]);
    expect(log.runs).toHaveLength(malformed.length);
    for (const run of log.runs) {
      expect(run.durationMs).toBeUndefined();
      expect(run.sessions).toMatchObject([{ label: "overnight-session-1", durationMs: undefined }]);
      expect(run.sessions[0]?.usage).toBeDefined();
    }
  });
});

describe("runMetrics: issue picker", () => {
  it("clears the screen before each picked issue, so only its details show after the report", async () => {
    const stdout = await stdoutPicking(["#106", "#107"]);

    const screens = stdout.split(CLEAR_SCREEN);
    expect(screens).toHaveLength(3);
    expect(screens[0]).toContain("Peak context vs. limit");
    expect(screens[0]).not.toContain("Issue details:");
    expect(screens[1]).toMatch(/^Issue details: #106\n/);
    expect(screens[2]).toMatch(/^Issue details: #107\n/);
    expect(screens[2]).not.toContain("#106");
    expect(screens[2]).not.toContain("Peak context vs. limit");
  });

  it("shows the issue's total duration next to its token total on its picker row, - when no run has one", async () => {
    const timed = (issue: number, state: string, timestamp: string, durationMs?: number): string => {
      const line = JSON.parse(runLine(issue, state, timestamp, [session("overnight-session-1", 1000, 0, 0)])) as object;
      return JSON.stringify(durationMs === undefined ? line : { ...line, durationMs });
    };
    await fs.writeFile(
      path.join(projectRoot, METRICS_LOG),
      `${[
        timed(150, "failed", "2026-11-03T12:00:00.000Z", 1_200_000),
        timed(150, "stopped", "2026-11-04T12:00:00.000Z"),
        timed(150, "done", "2026-11-05T12:00:00.000Z", 2_700_000),
        timed(151, "done", "2026-11-06T12:00:00.000Z"),
      ].join("\n")}\n`,
    );
    const names: string[] = [];
    const prompts = pickingThenQuitting([]);
    const capturing: Prompts = {
      ...prompts,
      select: async (config) => {
        names.push(...config.choices.map((choice) => choice.name));
        return prompts.select(config);
      },
    };
    const stdout = new TextSink();

    await runMetrics(
      messages,
      {
        stdin: Readable.from([]),
        stdout,
        stderr: new TextSink(),
        env: { INIT_CWD: projectRoot },
        cwd: () => projectRoot,
        isTTY: () => true,
        prompts: capturing,
      },
      { settingsPathOf: (root) => path.join(root, ".yaawn", "yaawn-settings.json"), brandColor: "#000000" },
    );

    expect(names.find((name) => name.includes("#150"))).toMatch(/\s3k\s+1h 05m$/);
    expect(names.find((name) => name.includes("#151"))).toMatch(/\s1k\s+-$/);
  });

  it("prints no clear before the first pick", async () => {
    const stdout = await stdoutPicking([]);

    expect(stdout).toContain("Peak context vs. limit");
    expect(stdout).not.toContain(CLEAR_SCREEN);
  });
});

describe("runMetrics: issue details", () => {
  it("merges a session label across done, failed and stopped runs, main agent and subagents added", async () => {
    const { cells: lines } = await detailsOf("#106");

    expect(lines).toContainEqual(expect.stringMatching(/^\s+plan step 1\s+2\.1k\s+1\.6k\s+300\s+4k\s+80%\s+-$/));
  });

  it("lists the non-empty stages in order with their subtotals and shares", async () => {
    const { cells: lines } = await detailsOf("#106");

    expect(lines.filter((line) => !line.startsWith(" "))).toEqual([
      expect.stringMatching(/^implement\s+2\.1k\s+1\.6k\s+300\s+4k\s+80%\s+-$/),
      expect.stringMatching(/^summarize\s+no data\s+-$/),
      expect.stringMatching(/^review\s+450\s+0\s+50\s+500\s+10%\s+-$/),
      expect.stringMatching(/^fix\s+450\s+0\s+50\s+500\s+10%\s+-$/),
      expect.stringMatching(/^total\s+3k\s+1\.6k\s+400\s+5k\b/),
    ]);
  });

  it("marks a label partial when only some runs holding it have usage", async () => {
    const { cells: lines } = await detailsOf("#106");

    expect(lines).toContainEqual(expect.stringMatching(/^\s+review 1\s+partial\s+450\s+0\s+50\s+500\s+10%\s+-$/));
  });

  it("shows no data for labels without usage in any run and keeps them as rows", async () => {
    const { cells: lines } = await detailsOf("#106");

    expect(lines.filter((line) => /^\s+\S.*no data\s+-$/.test(line))).toEqual([
      expect.stringMatching(/^\s+plan step 2\s+no data\s+-$/),
      expect.stringMatching(/^\s+summary\s+no data\s+-$/),
    ]);
  });

  it("names the fix session in plain words", async () => {
    const { cells: lines } = await detailsOf("#106");

    expect(lines).toContainEqual(expect.stringMatching(/^\s+fix blocking findings\s+450\s+0\s+50\s+500\s+10%\s+-$/));
  });

  it("lists other labels sanitized on one line and labels that are missing or not text as one unnamed row", async () => {
    const { stdout, cells: lines } = await detailsOf("#107");

    expect(stdout.replaceAll(CLEAR_SCREEN, "")).not.toContain("\u001b");
    expect(lines).toEqual([
      expect.stringMatching(/^other\s+150\s+0\s+50\s+200\s+100%\s+-$/),
      expect.stringMatching(/^\s+my red label\s+100\s+0\s+0\s+100\s+50%\s+-$/),
      expect.stringMatching(/^\s+unnamed\s+50\s+0\s+50\s+100\s+50%\s+-$/),
      expect.stringMatching(/^total\s+150\s+0\s+50\s+200\b/),
    ]);
  });

  it("shows no data totals for an issue without any usage", async () => {
    const { cells: lines } = await detailsOf("#108");

    expect(lines.at(-1)).toMatch(/^total\s+no data\s+-$/);
  });

  it("heads the details with the first and latest run date, the runs by state and the agents used", async () => {
    const { header } = await detailsOf("#106");

    expect(header).toEqual([
      `Runs from ${localDate("2026-11-01T12:00:00.000Z")} to ${localDate("2026-11-05T12:00:00.000Z")}: 1 done, 1 failed, 1 stopped`,
      "Agents: copilot, claude red, unknown",
      "█ fresh  ▓ cached  ░ output",
    ]);
  });

  it("fits every line of the details into a narrow terminal, cutting long names and keeping bar, total and share", async () => {
    const { header, lines } = await detailsOf("#109", 40);

    for (const line of [...header, ...lines]) {
      expect(Array.from(line).length).toBeLessThanOrEqual(40);
    }
    expect(lines).toContainEqual(expect.stringMatching(/^\s+a-ve.*…\s+100\s+0%\s+-$/));
    // The duration column narrows the name column, so "plan step 1" is cut to "plan …" here.
    expect(lines).toContainEqual(expect.stringMatching(/^\s+plan.*…\s+█+▓+░+\s+1\.3M\s+100%\s+-$/));
  });

  it("draws a stacked fresh, cached and output bar on every stage and session row with usage, the largest filling the bar", async () => {
    const { lines } = await detailsOf("#106");

    const barOf = (name: string): string => {
      const line = lines.find((row) => row.trimStart().startsWith(`${name} `)) ?? "";
      return line.match(/[█▓░]+/)?.[0] ?? "";
    };
    expect(barOf("implement")).toMatch(/^█+▓+░+$/);
    expect(barOf("plan step 1")).toBe(barOf("implement"));
    expect(barOf("review")).toMatch(/^█+░*$/);
    expect(barOf("review").length).toBeLessThan(barOf("implement").length);
    expect(barOf("fix blocking findings")).toBe(barOf("review"));
    for (const name of ["summarize", "summary", "plan step 2", "total"]) {
      expect(barOf(name)).toBe("");
    }
  });

  it("colours session bars by their recorded peak against the limit, never by their summed tokens", async () => {
    const peaked = (label: string, fresh: number, cached: number, peak: number): unknown => ({
      ...(session(label, fresh + cached, cached, 0) as object),
      peakContext: { tokens: peak, kind: "peak" },
    });
    await fs.writeFile(
      path.join(projectRoot, METRICS_LOG),
      `${runLine(120, "done", "2026-11-06T12:00:00.000Z", [
        peaked("overnight-session-2", 200_000, 800_000, 130_000),
        peaked("overnight-session-3", 68_600, 1_500_000, 60_000),
        peaked("overnight-session-4", 200_000, 800_000, 110_000),
        session("summarize", 300_000, 0, 0),
        sessionWithoutUsage("fix-session-blocking"),
      ])}\n`,
    );

    const screen = (await stdoutPicking(["#120"], 100, { colors: true })).split(CLEAR_SCREEN).at(-1) ?? "";

    const rowOf = (name: string): string =>
      screen.split("\n").find((line) => stripVTControlCharacters(line).trimStart().startsWith(`${name} `)) ?? "";
    /** The colour code that opens the row's bar, checked to be closed right after the bar. */
    const barColour = (name: string): string => {
      const row = rowOf(name);
      const start = row.search(/[█▓░]/);
      const code = row.slice(row.lastIndexOf("\u001b[", start), start);
      expect(start).toBeGreaterThan(0);
      expect(row.slice(start).replace(/^[█▓░]+/, "").startsWith("\u001b[39m")).toBe(true);
      return code;
    };
    const brand = "\u001b[38;2;0;0;0m";
    expect(barColour("plan step 2")).toBe("\u001b[31m");
    expect(barColour("plan step 3")).toBe(brand);
    expect(rowOf("plan step 3")).not.toContain("\u001b[31m");
    expect(barColour("plan step 4")).toBe("\u001b[38;2;255;135;0m");
    expect(barColour("summary")).toBe(brand);
    for (const stage of ["implement", "summarize"]) {
      expect(barColour(stage)).toBe(brand);
    }
    expect(rowOf("fix")).not.toMatch(/[█▓░]/);
  });

  it("shows the summed duration after share on session, stage subtotal and totals rows, - without any, also when narrow", async () => {
    const timed = (session: unknown, durationMs: number): unknown => ({ ...(session as object), durationMs });
    await fs.writeFile(
      path.join(projectRoot, METRICS_LOG),
      `${[
        runLine(160, "done", "2026-11-05T12:00:00.000Z", [
          timed(session("overnight-session-1", 1000, 0, 0), 600_000),
          timed(session("review-1", 1000, 0, 0), 120_000),
          timed(sessionWithoutUsage("summarize"), 42_000),
        ]),
        runLine(160, "failed", "2026-11-06T12:00:00.000Z", [
          timed(session("overnight-session-1", 2000, 0, 0), 3_300_000),
          session("overnight-session-2", 1000, 0, 0),
        ]),
      ].join("\n")}\n`,
    );

    const { cells: lines } = await detailsOf("#160");

    expect(lines).toEqual([
      expect.stringMatching(/^implement\s+4k\s+0\s+0\s+4k\s+80%\s+1h 05m$/),
      expect.stringMatching(/^\s+plan step 1\s+3k\s+0\s+0\s+3k\s+60%\s+1h 05m$/),
      expect.stringMatching(/^\s+plan step 2\s+1k\s+0\s+0\s+1k\s+20%\s+-$/),
      expect.stringMatching(/^summarize\s+no data\s+42s$/),
      expect.stringMatching(/^\s+summary\s+no data\s+42s$/),
      expect.stringMatching(/^review\s+1k\s+0\s+0\s+1k\s+20%\s+2m$/),
      expect.stringMatching(/^\s+review 1\s+1k\s+0\s+0\s+1k\s+20%\s+2m$/),
      expect.stringMatching(/^total\s+5k\s+0\s+0\s+5k\s+1h 07m$/),
    ]);
    const narrow = await detailsOf("#160", 40);
    for (const line of [...narrow.header, ...narrow.lines]) {
      expect(Array.from(line).length).toBeLessThanOrEqual(40);
    }
    expect(narrow.lines).toContainEqual(expect.stringMatching(/^\s+plan.*…\s+█+\s+3k\s+60%\s+1h 05m$/));
    expect(narrow.lines.at(-1)).toMatch(/^total\s+5k\s+1h 07m$/);
  });

  it("colours no bar of the details without a colour palette", async () => {
    const stdout = await stdoutPicking(["#109"], 100, { colors: true, env: { NO_COLOR: "1" } });

    const screen = stdout.split(CLEAR_SCREEN).at(-1) ?? "";
    expect(screen).toMatch(/█/);
    expect(screen).not.toContain("\u001b");
  });
});
