import fs from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EXIT_OK } from "./index.js";
import {
  limitCheckLines,
  lineWith,
  METRICS_LOG,
  quittingPicker,
  reportSection,
  runLine,
  usageRunLine,
  usageSession,
} from "./run-metrics.test-harness.js";
import { Harness, newHarness, tempDirs } from "./run.test-harness.js";

let harness: Harness;

beforeEach(async () => {
  harness = await newHarness();
});

afterEach(async () => {
  await Promise.all(
    tempDirs
      .splice(0)
      .map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

describe("run: metrics statistics and trend", () => {
  it("summarizes the runs by state, token data, peaks and unreadable lines", async () => {
    const lines = [
      "garbage",
      runLine({
        issue: 301,
        sessions: [{ ...usageSession("overnight-session-1", 2000, 500, 100), peakContext: null }],
      }),
      runLine({ issue: 302, state: "failed", sessions: [{ session: "overnight-session-1" }] }),
      runLine({
        issue: 303,
        state: "stopped",
        sessions: [usageSession("overnight-session-1", 1000)],
      }),
      runLine({ issue: 304, sessions: [{ session: "overnight-session-1" }] }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join("\n")}\n`);

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stderr).toBe("");
    expect(outcome.stdout).toContain("Runs: 4 (2 done, 1 failed, 1 stopped)");
    expect(outcome.stdout).toContain("Runs with token data: 2");
    expect(outcome.stdout).toContain("Runs with peaks: 1");
    expect(outcome.stdout).toContain("Unreadable lines: 1 (line numbers: yaawn-1.jsonl:1)");
    expect(outcome.stdout).toContain("#301");
    for (const issue of [302, 303, 304]) {
      // The run list names every run once; the trend and the limit check leave these out.
      expect(outcome.stdout.split(`#${issue}`)).toHaveLength(2);
    }
  });

  it("lists at most 10 unreadable line numbers", async () => {
    const lines = [...Array.from({ length: 12 }, () => "garbage"), usageRunLine(106)];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join("\n")}\n`);

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    expect(outcome.stdout).toContain(
      `Unreadable lines: 12 (line numbers: ${Array.from({ length: 10 }, (_line, index) => `yaawn-1.jsonl:${String(index + 1)}`).join(", ")} and 2 more)`,
    );
  });

  it("orders the done runs by time and keeps the file order on ties", async () => {
    const lines = [
      usageRunLine(402, { timestamp: "2026-11-03T08:00:00.000Z" }),
      usageRunLine(401, { timestamp: "2026-11-01T08:00:00.000Z" }),
      usageRunLine(403, { timestamp: "2026-11-03T08:00:00.000Z" }),
      usageRunLine(404, {
        timestamp: "2026-11-02T08:00:00.000Z",
        state: "failed",
        sessions: [{ ...usageSession("overnight-session-1", 2000), peakContext: { tokens: 130000, kind: "peak" } }],
      }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join("\n")}\n`);

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    for (const title of ["Total per run:", "Total per plan step:"]) {
      const rows = reportSection(outcome.stdout, title).slice(1);
      expect(rows.map((row) => row.slice(0, "2026-11-01 #401".length))).toEqual([
        "2026-11-01 #401",
        "2026-11-03 #402",
        "2026-11-03 #403",
      ]);
    }
    // A failed run stays out of the trend but is still checked against the limit: its only rows are
    // the run list row and the limit check row.
    expect(outcome.stdout.split("#404")).toHaveLength(3);
    expect(lineWith(limitCheckLines(outcome.stdout).join("\n"), "#404")).toContain("over limit");
  });

  it.each([
    [1500, "▲ up +50% vs. the average of earlier runs"],
    [500, "▼ down -50% vs. the average of earlier runs"],
    [1050, "→ flat +5% vs. the average of earlier runs"],
    [1100, "→ flat +10% vs. the average of earlier runs"],
  ])("compares a latest run of %i tokens with the earlier average on both lines", async (latest, verdict) => {
    const lines = [1000, 1000, latest].map((tokens, index) =>
      runLine({
        issue: 500 + index,
        timestamp: `2026-11-0${index + 1}T08:00:00.000Z`,
        sessions: [usageSession("overnight-session-1", tokens)],
      }),
    );
    await harness.writeProjectFile(METRICS_LOG, `${lines.join("\n")}\n`);

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    expect(outcome.stdout).toContain(`Total per run: ${verdict}`);
    expect(outcome.stdout).toContain(`Total per plan step: ${verdict}`);
  });

  it("divides the run total by its plan steps and leaves runs without steps out of that line", async () => {
    const lines = [
      runLine({
        issue: 501,
        timestamp: "2026-11-01T08:00:00.000Z",
        sessions: [
          usageSession("overnight-session-1", 1000),
          usageSession("overnight-session-2", 1000),
          usageSession("overnight-review", 1000),
        ],
      }),
      runLine({
        issue: 502,
        timestamp: "2026-11-02T08:00:00.000Z",
        sessions: [usageSession("run", 4000)],
      }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join("\n")}\n`);

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    const perRun = reportSection(outcome.stdout, "Total per run:");
    expect(perRun[0]).toBe("Total per run: ▲ up +33% vs. the average of earlier runs");
    expect(perRun[1]).toMatch(/#501 .* 3k\s+-$/);
    expect(perRun[2]).toMatch(/#502 .* 4k\s+-$/);
    const perStep = reportSection(outcome.stdout, "Total per plan step:");
    expect(perStep).toHaveLength(2);
    expect(perStep[0]).toBe("Total per plan step: nothing to compare yet");
    expect(perStep[1]).toMatch(/#501 .* 1\.5k\s+-$/);
  });

  it("marks a run with sessions without usage as partial and keeps rows within 80 columns", async () => {
    await harness.writeProjectFile(
      METRICS_LOG,
      `${runLine({
        issue: 601,
        sessions: [
          usageSession("overnight-session-1", 2000, 1000, 1000),
          { session: "overnight-session-2" },
          { session: "overnight-review" },
        ],
      })}\n`,
    );

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    const row = reportSection(outcome.stdout, "Total per run:")[1] ?? "";
    expect(row).toContain("#601");
    expect(row).toMatch(/█+▓+░+/);
    expect(row).toContain("3k");
    expect(row).toContain("partial, 2 of 3 sessions without usage");
    expect(row.length).toBeLessThanOrEqual(80);
    const stepRow = reportSection(outcome.stdout, "Total per plan step:")[1] ?? "";
    expect(stepRow).toContain("1.5k");
    expect(stepRow).toContain("partial, 2 of 3 sessions without usage");
  });

  it("merges a resumed run into one row of its issue dated by the latest run", async () => {
    const lines = [
      runLine({
        issue: 107,
        branch: "yaawn/107-slug",
        timestamp: "2026-11-01T08:00:00.000Z",
        sessions: [usageSession("overnight-session-1", 1000)],
      }),
      runLine({
        issue: 108,
        branch: "yaawn/108-slug",
        timestamp: "2026-11-02T08:00:00.000Z",
        sessions: [usageSession("overnight-session-1", 1000), usageSession("overnight-session-2", 1000)],
      }),
      runLine({
        issue: 108,
        branch: "yaawn/108-slug",
        timestamp: "2026-11-03T08:00:00.000Z",
        sessions: [usageSession("overnight-session-3", 1000)],
      }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join("\n")}\n`);

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    const perRun = reportSection(outcome.stdout, "Total per run:");
    expect(perRun).toHaveLength(3);
    expect(perRun[0]).toBe("Total per run: ▲ up +200% vs. the average of earlier runs");
    expect(perRun[1]).toMatch(/^2026-11-01 #107 .* 1k\s+-$/);
    expect(perRun[2]).toMatch(/^2026-11-03 #108 .* 3k\s+-$/);
    const perStep = reportSection(outcome.stdout, "Total per plan step:");
    expect(perStep[0]).toBe("Total per plan step: → flat 0% vs. the average of earlier runs");
    expect(perStep[2]).toMatch(/^2026-11-03 #108 .* 1k\s+-$/);
    expect(outcome.stdout).toContain("Runs: 3 (3 done, 0 failed, 0 stopped)");
  });

  it("counts a plan step retried in a resumed run once", async () => {
    const lines = [
      runLine({
        issue: 108,
        branch: "yaawn/108-slug",
        timestamp: "2026-11-02T08:00:00.000Z",
        sessions: [usageSession("overnight-session-1", 1500), usageSession("overnight-session-2", 1500)],
      }),
      runLine({
        issue: 108,
        branch: "yaawn/108-slug",
        timestamp: "2026-11-03T08:00:00.000Z",
        sessions: [usageSession("overnight-session-2", 1500), usageSession("overnight-session-3", 1500)],
      }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join("\n")}\n`);

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    const perRun = reportSection(outcome.stdout, "Total per run:");
    expect(perRun).toHaveLength(2);
    expect(perRun[1]).toMatch(/#108 .* 6k\s+-$/);
    const perStep = reportSection(outcome.stdout, "Total per plan step:");
    expect(perStep).toHaveLength(2);
    expect(perStep[1]).toMatch(/#108 .* 2k\s+-$/);
  });

  it("adds the failed and stopped runs before a done run to its issue's row", async () => {
    const lines = [
      runLine({
        issue: 108,
        branch: "yaawn/108-slug",
        state: "failed",
        timestamp: "2026-11-01T08:00:00.000Z",
        sessions: [usageSession("overnight-session-1", 2000), { session: "overnight-session-2" }],
      }),
      runLine({
        issue: 108,
        branch: "yaawn/108-slug",
        state: "stopped",
        timestamp: "2026-11-02T08:00:00.000Z",
        sessions: [usageSession("overnight-session-2", 500)],
      }),
      runLine({
        issue: 108,
        branch: "yaawn/108-slug",
        timestamp: "2026-11-03T08:00:00.000Z",
        sessions: [usageSession("overnight-session-2", 1000)],
      }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join("\n")}\n`);

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    const perRun = reportSection(outcome.stdout, "Total per run:");
    expect(perRun).toHaveLength(2);
    expect(perRun[1]).toMatch(/^2026-11-03 #108 .* 3\.5k/);
    expect(perRun[1]).toContain("partial, 1 of 4 sessions without usage");
    expect(reportSection(outcome.stdout, "Total per plan step:")[1]).toMatch(/#108 .* 1\.8k/);
    expect(outcome.stdout).toContain("Runs: 3 (1 done, 1 failed, 1 stopped)");
  });
});

/** Two done runs with token usage and peaks, so every section of the report has rows. */
async function writeTwoPeakRuns(label = "overnight-session-1"): Promise<void> {
  const lines = [
    runLine({
      issue: 801,
      timestamp: "2026-11-01T08:00:00.000Z",
      sessions: [{ ...usageSession(label, 2000, 1000, 500), peakContext: { tokens: 110000, kind: "peak" } }],
    }),
    runLine({
      issue: 802,
      timestamp: "2026-11-02T08:00:00.000Z",
      sessions: [
        { ...usageSession("overnight-session-1", 4000, 1000, 500), peakContext: { tokens: 130000, kind: "peak" } },
      ],
    }),
  ];
  await harness.writeProjectFile(METRICS_LOG, `${lines.join("\n")}\n`);
}

describe("run: metrics output", () => {
  it.each([
    ["an unknown width", undefined, 80],
    ["a wide terminal", 120, 120],
    ["a narrow terminal", 20, 40],
    ["a zero width", 0, 80],
  ])("fits the bars into %s", async (_name, columns, expected) => {
    await writeTwoPeakRuns();

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker, ...(columns === undefined ? {} : { columns }) });

    expect(outcome.code).toBe(EXIT_OK);
    const trendRows = reportSection(outcome.stdout, "Total per run:").slice(1);
    expect(Math.max(...trendRows.map((row) => row.length))).toBe(expected);
    const sessionRows = limitCheckLines(outcome.stdout);
    expect(sessionRows).toHaveLength(2);
    for (const row of sessionRows) {
      expect(row).toMatch(/^#80\d \d{4}-\d\d-\d\d \d\d:\d\d \S/);
    }
    for (const row of [...trendRows, ...sessionRows]) {
      expect(row.length).toBeLessThanOrEqual(expected);
    }
  });

  it.each([
    ["a colour terminal", { colors: true }, true],
    ["NO_COLOR", { colors: true, env: { NO_COLOR: "1" } }, false],
    ["a terminal without colours", { colors: false }, false],
    ["a stdout of unknown colour support", {}, false],
  ])("colours the report only for %s and keeps the text markers", async (_name, script, colored) => {
    await writeTwoPeakRuns();

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker, ...script });

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stdout.includes("\u001b")).toBe(colored);
    expect(outcome.stdout).toContain("over limit");
    expect(outcome.stdout).toContain("Peak context vs. limit of 120k tokens");
  });

  it("prints a session label with escape sequences sanitized and shortened to fit the width", async () => {
    await writeTwoPeakRuns(`evil\u001b]0;pwned\u0007\u001b[31m${"x".repeat(200)}\nnext`);

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_OK);
    // eslint-disable-next-line no-control-regex -- the report must contain no control characters
    expect(outcome.stdout).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/);
    const row = lineWith(outcome.stdout, "evilxxx");
    expect(row).toContain("110k");
    expect(row.length).toBeLessThanOrEqual(80);
  });
});
