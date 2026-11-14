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
const METRICS_LOG = path.join(".yaawn", "metrics", "runs", "yaawn-1.jsonl");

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
    step: "implement",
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

  it("totals all five steps of an issue with a done implement run, per plan step implement only, step-only issues left out", async () => {
    const stepLine = (step: string, issue: number | undefined, timestamp: string, durationMs: number): string =>
      JSON.stringify({
        timestamp,
        ...(issue === undefined ? {} : { issue }),
        step,
        state: "done",
        agent: "claude",
        durationMs,
        sessions: [{ ...(session(step, 100, 0, 10) as object), durationMs }],
      });
    const implement = JSON.stringify({
      ...(JSON.parse(
        runLine(160, "done", "2026-11-04T12:00:00.000Z", [
          session("overnight-session-1", 100, 0, 0),
          session("overnight-session-2", 100, 0, 0),
        ]),
      ) as object),
      durationMs: 2_400_000,
    });
    await fs.writeFile(
      path.join(projectRoot, METRICS_LOG),
      `${[
        stepLine("prepare", 160, "2026-11-01T12:00:00.000Z", 600_000),
        stepLine("create", 160, "2026-11-02T12:00:00.000Z", 300_000),
        stepLine("save", 160, "2026-11-03T12:00:00.000Z", 60_000),
        implement,
        stepLine("verify", 160, "2026-11-05T12:00:00.000Z", 1_200_000),
        stepLine("prepare", 161, "2026-11-05T13:00:00.000Z", 600_000),
        stepLine("verify", 161, "2026-11-05T14:00:00.000Z", 600_000),
        stepLine("prepare", undefined, "2026-11-05T15:00:00.000Z", 600_000),
      ].join("\n")}\n`,
    );

    const stdout = await stdoutPicking([]);

    const trend = stdout.split("Peak context vs. limit")[0]?.split("Total per run:")[1] ?? "";
    const [perRun = "", perPlanStep = ""] = trend.split("Total per plan step:");
    const rowsOf = (line: string): string[] => line.split("\n").filter((row) => /^\d{4}-\d{2}-\d{2} #/.test(row));
    expect(rowsOf(perRun)).toHaveLength(1);
    expect(rowsOf(perRun)[0]).toMatch(/^2026-11-05 #160\b.*\s1h 16m$/);
    expect(rowsOf(perPlanStep)).toHaveLength(1);
    expect(rowsOf(perPlanStep)[0]).toMatch(/#160\b.*\s20m$/);
  });

  it("keeps an implement run whose branch is followed by a step line and another branch of the same issue", async () => {
    const implementOn = (branch: string, timestamp: string, durationMs: number): string =>
      JSON.stringify({
        ...(JSON.parse(runLine(170, "done", timestamp, [session("overnight-session-1", 100, 0, 0)])) as object),
        branch,
        durationMs,
      });
    const verify = JSON.stringify({
      timestamp: "2026-11-02T12:00:00.000Z",
      issue: 170,
      step: "verify",
      state: "done",
      agent: "claude",
      durationMs: 60_000,
      sessions: [session("verify", 100, 0, 10)],
    });
    await fs.writeFile(
      path.join(projectRoot, METRICS_LOG),
      `${[
        implementOn("yaawn/170-a", "2026-11-01T12:00:00.000Z", 600_000),
        verify,
        implementOn("yaawn/170-b", "2026-11-03T12:00:00.000Z", 1_200_000),
      ].join("\n")}\n`,
    );

    const stdout = await stdoutPicking([]);

    const perRun = stdout.split("Total per run:")[1]?.split("Total per plan step:")[0] ?? "";
    expect(perRun).toMatch(/#170\b.*\s11m$/m);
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

  it("reads lines without durationMs as runs and sessions with no duration", async () => {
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

describe("readMetricsLog: step", () => {
  /** One logged step line of issue 150 without worktree and branch, or of no issue when withIssue is false. */
  function stepLine(step: unknown, withIssue = true): string {
    return JSON.stringify({
      timestamp: "2026-11-06T12:00:00.000Z",
      ...(withIssue ? { issue: 150 } : {}),
      step,
      state: "done",
      agent: "claude",
      durationMs: 60_000,
      sessions: [{ ...(session(step, 100, 0, 10) as object), durationMs: 60_000 }],
    });
  }

  async function runsOf(lines: readonly string[]): Promise<Awaited<ReturnType<typeof readMetricsLog>>> {
    const logPath = path.join(projectRoot, METRICS_LOG);
    await fs.writeFile(logPath, `${lines.join("\n")}\n`);
    return readMetricsLog(logPath);
  }

  it("reads the step of each of the five steps and a step line without an issue", async () => {
    const steps = ["prepare", "create", "save", "implement", "verify"] as const;

    const log = await runsOf([...steps.map((step) => stepLine(step)), stepLine("prepare", false)]);

    expect(log.unreadableLines).toEqual([]);
    expect(log.runs.map((run) => run.step)).toEqual([...steps, "prepare"]);
    expect(log.runs[5]).toMatchObject({ issue: undefined, branch: undefined, agent: "claude", durationMs: 60_000 });
  });

  it("marks a line with a missing, unknown or non-text step unreadable, never counting it as another step", async () => {
    const malformed: readonly unknown[] = [undefined, "Prepare", "deploy", "", null, 1, true, {}, []];

    const log = await runsOf([...malformed.map((step) => stepLine(step)), stepLine("save")]);

    expect(log.unreadableLines).toEqual(malformed.map((_step, index) => index + 1));
    expect(log.runs).toMatchObject([{ step: "save" }]);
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

    expect(lines.filter((line) => /^ {2}\S/.test(line))).toEqual([
      expect.stringMatching(/^ {2}implement\s+2\.1k\s+1\.6k\s+300\s+4k\s+80%\s+-$/),
      expect.stringMatching(/^ {2}summarize\s+no data\s+-$/),
      expect.stringMatching(/^ {2}review\s+450\s+0\s+50\s+500\s+10%\s+-$/),
      expect.stringMatching(/^ {2}fix\s+450\s+0\s+50\s+500\s+10%\s+-$/),
    ]);
    expect(lines.at(-1)).toMatch(/^total\s+3k\s+1\.6k\s+400\s+5k\b/);
  });

  it("marks a label partial when only some runs holding it have usage", async () => {
    const { cells: lines } = await detailsOf("#106");

    expect(lines).toContainEqual(expect.stringMatching(/^\s+review 1\s+partial\s+450\s+0\s+50\s+500\s+10%\s+-$/));
  });

  it("shows no data for labels without usage in any run and keeps them as rows", async () => {
    const { cells: lines } = await detailsOf("#106");

    expect(lines.filter((line) => /^ {4}\S.*no data\s+-$/.test(line))).toEqual([
      expect.stringMatching(/^ {4}plan step 2\s+no data\s+-$/),
      expect.stringMatching(/^ {4}summary\s+no data\s+-$/),
    ]);
  });

  it("names the fix session in plain words", async () => {
    const { cells: lines } = await detailsOf("#106");

    expect(lines).toContainEqual(expect.stringMatching(/^\s+fix blocking findings\s+450\s+0\s+50\s+500\s+10%\s+-$/));
  });

  it("shows a codex run's usage, its retried sessions added to the session they retried", async () => {
    await fs.writeFile(
      path.join(projectRoot, METRICS_LOG),
      `${runLine(
        130,
        "done",
        "2026-11-07T12:00:00.000Z",
        [
          session("overnight-session-1", 1000, 400, 100),
          session("overnight-session-1 retry 1", 2000, 1000, 200),
          session("review-1", 450, 0, 50),
        ],
        "codex",
      )}\n`,
    );

    const { header, cells: lines } = await detailsOf("#130");

    expect(header).toContain("Agents: codex");
    expect(lines.filter((line) => /^ {2}\S/.test(line))).toEqual([
      expect.stringMatching(/^ {2}implement\s+1\.6k\s+1\.4k\s+300\s+3\.3k\s+87%\s+-$/),
      expect.stringMatching(/^ {2}review\s+450\s+0\s+50\s+500\s+13%\s+-$/),
    ]);
    expect(lines).toContainEqual(expect.stringMatching(/^ {4}plan step 1\s+1\.6k\s+1\.4k\s+300\s+3\.3k\s+87%\s+-$/));
    expect(lines.join("\n")).not.toContain("retry");
  });

  it("lists other labels sanitized on one line and labels that are missing or not text as one unnamed row", async () => {
    const { stdout, cells: lines } = await detailsOf("#107");

    expect(stdout.replaceAll(CLEAR_SCREEN, "")).not.toContain("\u001b");
    expect(lines).toEqual([
      expect.stringMatching(/^prepare\s+no data\s+-$/),
      expect.stringMatching(/^create\s+no data\s+-$/),
      expect.stringMatching(/^save\s+no data\s+-$/),
      expect.stringMatching(/^implement\s+150\s+0\s+50\s+200\s+100%\s+-$/),
      expect.stringMatching(/^ {2}other\s+150\s+0\s+50\s+200\s+100%\s+-$/),
      expect.stringMatching(/^ {4}my red label\s+100\s+0\s+0\s+100\s+50%\s+-$/),
      expect.stringMatching(/^ {4}unnamed\s+50\s+0\s+50\s+100\s+50%\s+-$/),
      expect.stringMatching(/^verify\s+no data\s+-$/),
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
    expect(lines).toContainEqual(expect.stringMatching(/^ {4}a-v…\s+100\s+0%\s+-$/));
    // The duration column and the session indent narrow the name, so "plan step 1" is cut to "pla…" here.
    expect(lines).toContainEqual(expect.stringMatching(/^ {4}pla…\s+█+▓+░+\s+1\.3M\s+100%\s+-$/));
  });

  it("draws a stacked fresh, cached and output bar on every stage and session row with usage, the largest filling the bar", async () => {
    const { lines } = await detailsOf("#106");

    const barOf = (name: string): string => {
      const line = lines.find((row) => row.startsWith(`${name} `)) ?? "";
      return line.match(/[█▓░]+/)?.[0] ?? "";
    };
    expect(barOf("implement")).toMatch(/^█+▓+░+$/);
    expect(barOf("  implement")).toMatch(/^█+▓+░+$/);
    expect(barOf("  implement").length).toBeLessThan(barOf("implement").length);
    expect(barOf("    plan step 1")).toBe(barOf("  implement"));
    expect(barOf("  review")).toMatch(/^█+░*$/);
    expect(barOf("  review").length).toBeLessThan(barOf("  implement").length);
    expect(barOf("    fix blocking findings")).toBe(barOf("  review"));
    for (const name of ["prepare", "create", "save", "verify", "  summarize", "    summary", "    plan step 2", "total"]) {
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
      expect.stringMatching(/^prepare\s+no data\s+-$/),
      expect.stringMatching(/^create\s+no data\s+-$/),
      expect.stringMatching(/^save\s+no data\s+-$/),
      expect.stringMatching(/^implement\s+5k\s+0\s+0\s+5k\s+100%\s+1h 07m$/),
      expect.stringMatching(/^ {2}implement\s+4k\s+0\s+0\s+4k\s+80%\s+1h 05m$/),
      expect.stringMatching(/^ {4}plan step 1\s+3k\s+0\s+0\s+3k\s+60%\s+1h 05m$/),
      expect.stringMatching(/^ {4}plan step 2\s+1k\s+0\s+0\s+1k\s+20%\s+-$/),
      expect.stringMatching(/^ {2}summarize\s+no data\s+42s$/),
      expect.stringMatching(/^ {4}summary\s+no data\s+42s$/),
      expect.stringMatching(/^ {2}review\s+1k\s+0\s+0\s+1k\s+20%\s+2m$/),
      expect.stringMatching(/^ {4}review 1\s+1k\s+0\s+0\s+1k\s+20%\s+2m$/),
      expect.stringMatching(/^verify\s+no data\s+-$/),
      expect.stringMatching(/^total\s+5k\s+0\s+0\s+5k\s+1h 07m$/),
    ]);
    const narrow = await detailsOf("#160", 40);
    for (const line of [...narrow.header, ...narrow.lines]) {
      expect(Array.from(line).length).toBeLessThanOrEqual(40);
    }
    expect(narrow.lines).toContainEqual(expect.stringMatching(/^ {4}pla…\s+█+\s+3k\s+60%\s+1h 05m$/));
    expect(narrow.lines.at(-1)).toMatch(/^total\s+5k\s+1h 07m$/);
  });

  it("colours no bar of the details without a colour palette", async () => {
    const stdout = await stdoutPicking(["#109"], 100, { colors: true, env: { NO_COLOR: "1" } });

    const screen = stdout.split(CLEAR_SCREEN).at(-1) ?? "";
    expect(screen).toMatch(/█/);
    expect(screen).not.toContain("\u001b");
  });
});

describe("runMetrics: issue details steps", () => {
  /** One logged step line of the issue with one session of the given usage, none when usage is undefined. */
  function stepLine(
    step: string,
    issue: number,
    timestamp: string,
    usage: readonly [fresh: number, cached: number, output: number] | undefined,
    durationMs: number,
  ): string {
    const stepSession =
      usage === undefined ? sessionWithoutUsage(step) : session(step, usage[0] + usage[1], usage[1], usage[2]);
    return JSON.stringify({
      timestamp,
      issue,
      step,
      state: "done",
      agent: "claude",
      durationMs,
      sessions: [{ ...(stepSession as object), durationMs }],
    });
  }

  function timed(loggedSession: unknown, durationMs: number): unknown {
    return { ...(loggedSession as object), durationMs };
  }

  /** The table row of a run of the step at the ISO timestamp: its name, then the given cells pattern. */
  function runRow(step: string, timestamp: string, cells: string): RegExp {
    return new RegExp(`^ {2}${step} ${localMinute(Date.parse(timestamp))}\\s+${cells}$`);
  }

  async function writeLog(lines: readonly string[]): Promise<void> {
    await fs.writeFile(path.join(projectRoot, METRICS_LOG), `${lines.join("\n")}\n`);
  }

  it("lists the five steps in workflow order, implement's stages and sessions underneath, and the total over all five steps", async () => {
    await writeLog([
      stepLine("verify", 170, "2026-11-05T12:00:00.000Z", [400, 0, 100], 120_000),
      stepLine("create", 170, "2026-11-02T12:00:00.000Z", [500, 0, 0], 60_000),
      runLine(170, "done", "2026-11-04T12:00:00.000Z", [
        timed(session("overnight-session-1", 1000, 0, 0), 600_000),
        timed(session("overnight-session-2", 1000, 0, 0), 600_000),
      ]),
    ]);

    const { cells: lines } = await detailsOf("#170");

    expect(lines).toEqual([
      expect.stringMatching(/^prepare\s+no data\s+-$/),
      expect.stringMatching(/^create\s+500\s+0\s+0\s+500\s+17%\s+1m$/),
      expect.stringMatching(runRow("create", "2026-11-02T12:00:00.000Z", "500\\s+0\\s+0\\s+500\\s+17%\\s+1m")),
      expect.stringMatching(/^save\s+no data\s+-$/),
      expect.stringMatching(/^implement\s+2k\s+0\s+0\s+2k\s+67%\s+20m$/),
      expect.stringMatching(/^ {2}implement\s+2k\s+0\s+0\s+2k\s+67%\s+20m$/),
      expect.stringMatching(/^ {4}plan step 1\s+1k\s+0\s+0\s+1k\s+33%\s+10m$/),
      expect.stringMatching(/^ {4}plan step 2\s+1k\s+0\s+0\s+1k\s+33%\s+10m$/),
      expect.stringMatching(/^verify\s+400\s+0\s+100\s+500\s+17%\s+2m$/),
      expect.stringMatching(runRow("verify", "2026-11-05T12:00:00.000Z", "400\\s+0\\s+100\\s+500\\s+17%\\s+2m")),
      expect.stringMatching(/^total\s+2\.9k\s+0\s+100\s+3k\s+23m$/),
    ]);
  });

  it("lists each run of a step that ran more than once with its date and time, added to the step's subtotal", async () => {
    await writeLog([
      stepLine("create", 171, "2026-11-03T12:00:00.000Z", [300, 0, 30], 120_000),
      stepLine("create", 171, "2026-11-02T12:00:00.000Z", [100, 0, 10], 60_000),
      runLine(171, "done", "2026-11-04T12:00:00.000Z", [session("overnight-session-1", 560, 0, 0)]),
    ]);

    const { cells: lines } = await detailsOf("#171");

    const create = lines.findIndex((line) => /^create\s/.test(line));
    expect(lines.slice(create, create + 4)).toEqual([
      expect.stringMatching(/^create\s+400\s+0\s+40\s+440\s+44%\s+3m$/),
      expect.stringMatching(runRow("create", "2026-11-02T12:00:00.000Z", "100\\s+0\\s+10\\s+110\\s+11%\\s+1m")),
      expect.stringMatching(runRow("create", "2026-11-03T12:00:00.000Z", "300\\s+0\\s+30\\s+330\\s+33%\\s+2m")),
      expect.stringMatching(/^save\s+no data\s+-$/),
    ]);
  });

  it("shows no data for a step without records and a run without usage, leaving them out of totals and shares", async () => {
    await writeLog([
      stepLine("create", 172, "2026-11-02T12:00:00.000Z", [500, 0, 0], 60_000),
      runLine(172, "done", "2026-11-04T12:00:00.000Z", [session("overnight-session-1", 500, 0, 0)]),
      stepLine("verify", 172, "2026-11-05T12:00:00.000Z", undefined, 60_000),
    ]);

    const { cells: lines } = await detailsOf("#172");

    expect(lines.filter((line) => !/^ {4}/.test(line))).toEqual([
      expect.stringMatching(/^prepare\s+no data\s+-$/),
      expect.stringMatching(/^create\s+500\s+0\s+0\s+500\s+50%\s+1m$/),
      expect.stringMatching(runRow("create", "2026-11-02T12:00:00.000Z", "500\\s+0\\s+0\\s+500\\s+50%\\s+1m")),
      expect.stringMatching(/^save\s+no data\s+-$/),
      expect.stringMatching(/^implement\s+500\s+0\s+0\s+500\s+50%\s+-$/),
      expect.stringMatching(/^ {2}implement\s+500\s+0\s+0\s+500\s+50%\s+-$/),
      expect.stringMatching(/^verify\s+no data\s+1m$/),
      expect.stringMatching(runRow("verify", "2026-11-05T12:00:00.000Z", "no data\\s+1m")),
      expect.stringMatching(/^total\s+1k\s+0\s+0\s+1k\s/),
    ]);
  });

  it("shows a legacy issue's implement usage and no data for the other four steps", async () => {
    await writeLog([runLine(173, "done", "2026-11-04T12:00:00.000Z", [session("overnight-session-1", 1000, 0, 0)])]);

    const { cells: lines } = await detailsOf("#173");

    expect(lines.filter((line) => !line.startsWith(" "))).toEqual([
      expect.stringMatching(/^prepare\s+no data\s+-$/),
      expect.stringMatching(/^create\s+no data\s+-$/),
      expect.stringMatching(/^save\s+no data\s+-$/),
      expect.stringMatching(/^implement\s+1k\s+0\s+0\s+1k\s+100%\s+-$/),
      expect.stringMatching(/^verify\s+no data\s+-$/),
      expect.stringMatching(/^total\s+1k\s+0\s+0\s+1k\s+-$/),
    ]);
  });

  it("names each verification fix session and sorts them into a verify stage after the fix stage", async () => {
    await writeLog([
      runLine(174, "done", "2026-11-04T12:00:00.000Z", [
        session("overnight-session-1", 1000, 0, 0),
        session("verify-fix-1", 1000, 0, 0),
        session("verify-fix-2", 500, 0, 0),
        session("fix-session-blocking", 500, 0, 0),
        session("some-other-label", 1000, 0, 0),
      ]),
    ]);

    const { cells: lines } = await detailsOf("#174");

    expect(lines.filter((line) => line.startsWith("  "))).toEqual([
      expect.stringMatching(/^ {2}implement\s+1k\s+0\s+0\s+1k\s+25%\s+-$/),
      expect.stringMatching(/^ {4}plan step 1\s+1k\s+0\s+0\s+1k\s+25%\s+-$/),
      expect.stringMatching(/^ {2}fix\s+500\s+0\s+0\s+500\s+13%\s+-$/),
      expect.stringMatching(/^ {4}fix blocking findings\s+500\s+0\s+0\s+500\s+13%\s+-$/),
      expect.stringMatching(/^ {2}verify\s+1\.5k\s+0\s+0\s+1\.5k\s+38%\s+-$/),
      expect.stringMatching(/^ {4}verification fix 1\s+1k\s+0\s+0\s+1k\s+25%\s+-$/),
      expect.stringMatching(/^ {4}verification fix 2\s+500\s+0\s+0\s+500\s+13%\s+-$/),
      expect.stringMatching(/^ {2}other\s+1k\s+0\s+0\s+1k\s+25%\s+-$/),
      expect.stringMatching(/^ {4}some-other-label\s+1k\s+0\s+0\s+1k\s+25%\s+-$/),
    ]);
  });
});
