import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EXIT_ERROR, EXIT_OK, helpText } from "./index.js";
import {
  METRICS_LOG,
  PickerCall,
  quittingPicker,
  runLine,
  scriptedPicker,
  usageRunLine,
} from "./run-metrics.test-harness.js";
import {
  FIXTURE_VERSION,
  Harness,
  newHarness,
  SETTINGS_PATH,
  tempDirs,
} from "./run.test-harness.js";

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

describe("run: metrics", () => {
  it("prints the trend of a single done run in a terminal", async () => {
    await harness.writeProjectFile(
      METRICS_LOG,
      `${runLine({
        sessions: [
          {
            session: "overnight-session-1",
            usage: {
              mainAgent: {
                inputTokens: 54763,
                cachedTokens: 44642,
                outputTokens: 155,
              },
              subagents: {
                inputTokens: 4529,
                cachedTokens: 0,
                outputTokens: 5,
              },
            },
            peakContext: { tokens: 31200, kind: "peak" },
          },
        ],
      })}\n`,
    );

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    expect(outcome.stderr).toBe("");
    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stdout).toContain("#106");
    expect(outcome.stdout).toContain("59.5k");
    expect(outcome.stdout).toContain("nothing to compare yet");
  });

  it.each([
    ["a log with token data", `${usageRunLine(106)}\n`],
    ["an empty log", "\n"],
    ["a missing log", undefined],
  ])("stops without a terminal and prints no report for %s", async (_name, content) => {
    if (content !== undefined) {
      await harness.writeProjectFile(METRICS_LOG, content);
    }
    const calls: PickerCall[] = [];

    const outcome = await harness.run(["metrics"], {
      terminal: false,
      prompts: scriptedPicker([], calls),
    });

    expect(outcome.code).toBe(EXIT_ERROR);
    expect(outcome.stdout).toBe("");
    expect(outcome.stderr).toBe(`${harness.messages().metricsNoTerminal}\n`);
    expect(calls).toHaveLength(0);
  });

  it("checks for a terminal before reading the limit setting", async () => {
    await harness.writeProjectFile(METRICS_LOG, `${usageRunLine(106)}\n`);
    await harness.writeProjectFile(SETTINGS_PATH, "not json");

    const outcome = await harness.run(["metrics"], { terminal: false });

    expect(outcome.code).toBe(EXIT_ERROR);
    expect(outcome.stdout).toBe("");
    expect(outcome.stderr).toBe(`${harness.messages().metricsNoTerminal}\n`);
  });

  it.each([
    [["metrics", "--help"]],
    [["metrics", "extra"]],
    [["metrics", "-y"]],
    [["metrics", "metrics"]],
  ])(
    "rejects the extra argument in %j with a how-to-run hint",
    async (args) => {
      const outcome = await harness.run(args, { terminal: false });

      expect(outcome.code).toBe(EXIT_ERROR);
      expect(outcome.stdout).toBe("");
      expect(outcome.stderr).toBe(`${harness.messages().metricsUsage}\n`);
      expect(outcome.stderr).toContain("npx @yaawn/workflow metrics");
      await harness.expectProjectEmpty();
    },
  );

  it("keeps today's behavior when metrics is not the first argument", async () => {
    const outcome = await harness.run(["--help", "metrics"]);

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stdout).toBe(
      `${helpText(harness.messages(), FIXTURE_VERSION)}\n`,
    );
  });

  it("lists the metrics command in the help", async () => {
    const outcome = await harness.run(["--help"]);

    expect(outcome.stdout).toContain("npx @yaawn/workflow metrics");
  });
});

describe("run: metrics log reader", () => {
  it.each([
    ["a missing log", undefined],
    ["an empty log", "\n  \n"],
  ])("hints to run /yaawn-implement-plan first in a terminal and shows no picker for %s", async (_name, content) => {
    if (content !== undefined) {
      await harness.writeProjectFile(METRICS_LOG, content);
    }
    const calls: PickerCall[] = [];

    const outcome = await harness.run(["metrics"], { prompts: scriptedPicker([], calls) });

    expect(calls).toHaveLength(0);
    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stderr).toBe("");
    expect(outcome.stdout).toBe(`${harness.messages().metricsNoData}\n`);
    expect(outcome.stdout).toContain("/yaawn-implement-plan");
  });

  it("refuses a symlinked log with an error and prints nothing", async () => {
    await harness.writeProjectFile("elsewhere.jsonl", `${usageRunLine(106)}\n`);
    await fs.mkdir(path.join(harness.projectRoot, path.dirname(METRICS_LOG)), { recursive: true });
    await fs.symlink(
      path.join(harness.projectRoot, "elsewhere.jsonl"),
      path.join(harness.projectRoot, METRICS_LOG),
    );

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_ERROR);
    expect(outcome.stdout).toBe("");
    expect(outcome.stderr).toContain(METRICS_LOG);
    expect(outcome.stderr).toContain("not a regular file");
  });

  it("refuses a log that is a folder with an error and prints nothing", async () => {
    await fs.mkdir(path.join(harness.projectRoot, METRICS_LOG), { recursive: true });

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_ERROR);
    expect(outcome.stdout).toBe("");
    expect(outcome.stderr).toContain("not a regular file");
  });

  it("reads every issue's own log and names their unreadable lines", async () => {
    await harness.writeProjectFile(".yaawn/metrics/runs/yaawn-106.jsonl", `${usageRunLine(106)}\n`);
    await harness.writeProjectFile(
      ".yaawn/metrics/runs/yaawn-115.jsonl",
      `${usageRunLine(115)}\nnot json\n`,
    );
    await harness.writeProjectFile(".yaawn/metrics/runs/notes.jsonl", `${usageRunLine(301)}\n`);

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stdout).toContain("#106");
    expect(outcome.stdout).toContain("#115");
    expect(outcome.stdout).not.toContain("#301");
    expect(outcome.stdout).toContain("Unreadable lines: 1 (line numbers: yaawn-115.jsonl:2)");
  });

  it("refuses an issue-log folder that is a symbolic link", async () => {
    const outside = path.join(harness.projectRoot, "outside");
    await fs.mkdir(outside, { recursive: true });
    await fs.writeFile(path.join(outside, "yaawn-115.jsonl"), `${usageRunLine(115)}\n`);
    await fs.mkdir(path.join(harness.projectRoot, ".yaawn", "metrics"), { recursive: true });
    await fs.symlink(outside, path.join(harness.projectRoot, ".yaawn", "metrics", "runs"));

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_ERROR);
    expect(outcome.stdout).toBe("");
    expect(outcome.stderr).toContain("not a regular file");
  });

  it("skips unreadable lines and reports the readable runs", async () => {
    const lines = [
      "not json",
      "[1,2,3]",
      usageRunLine(201, { timestamp: "yesterday" }),
      usageRunLine(202, { state: "running" }),
      usageRunLine(203, { sessions: "none" }),
      usageRunLine(204, { worktree: "x".repeat(1024 * 1024) }),
      "",
      usageRunLine(106),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join("\n")}\n`);

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stderr).toBe("");
    expect(outcome.stdout).toContain("#106");
    expect(outcome.stdout).toContain("2.1k");
    expect(outcome.stdout).toContain(`Unreadable lines: 6 (line numbers: ${[1, 2, 3, 4, 5, 6].map((line) => `yaawn-1.jsonl:${String(line)}`).join(", ")})`);
    for (const issue of [201, 202, 203, 204]) {
      expect(outcome.stdout).not.toContain(`#${issue}`);
    }
  });

  it.each([
    ["a negative count", { allAgents: { inputTokens: -1, cachedTokens: 0, outputTokens: 1 } }],
    ["a decimal count", { allAgents: { inputTokens: 1.5, cachedTokens: 0, outputTokens: 1 } }],
    ["a string count", { allAgents: { inputTokens: "10", cachedTokens: 0, outputTokens: 1 } }],
    [
      "a count beyond the safe integers",
      { allAgents: { inputTokens: Number.MAX_SAFE_INTEGER + 1, cachedTokens: 0, outputTokens: 1 } },
    ],
    ["more cached than input", { allAgents: { inputTokens: 10, cachedTokens: 11, outputTokens: 1 } }],
    [
      "a main agent without subagents",
      { mainAgent: { inputTokens: 10, cachedTokens: 0, outputTokens: 1 } },
    ],
    [
      "an invalid subagent count",
      {
        mainAgent: { inputTokens: 10, cachedTokens: 0, outputTokens: 1 },
        subagents: { inputTokens: 10, cachedTokens: 20, outputTokens: 1 },
      },
    ],
  ])("counts usage with %s as missing", async (_name, usage) => {
    await harness.writeProjectFile(
      METRICS_LOG,
      `${runLine({ sessions: [{ session: "overnight-session-1", usage, peakContext: null }] })}\n`,
    );

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stderr).toBe("");
    expect(outcome.stdout).toBe(`${harness.messages().metricsNoData}\n`);
  });

  it("counts usage with an infinite count as missing", async () => {
    // JSON.stringify writes Infinity as null, so the overflowing literal goes into the raw line.
    const line = runLine({
      sessions: [
        {
          session: "overnight-session-1",
          usage: { allAgents: { inputTokens: 0, cachedTokens: 0, outputTokens: 1 } },
          peakContext: null,
        },
      ],
    }).replace('"inputTokens":0', '"inputTokens":1e999');
    await harness.writeProjectFile(METRICS_LOG, `${line}\n`);

    const outcome = await harness.run(["metrics"], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stderr).toBe("");
    expect(outcome.stdout).toBe(`${harness.messages().metricsNoData}\n`);
  });
});
