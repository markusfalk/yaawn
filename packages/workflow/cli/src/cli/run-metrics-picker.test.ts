import fs from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fill } from "../config/index.js";
import type { Prompts } from "../wizard/index.js";
import { EXIT_ERROR, EXIT_OK } from "./index.js";
import {
  LIMIT_MARK_WIDTH,
  localMinute,
  METRICS_LOG,
  PickerCall,
  runLine,
  scriptedPicker,
  usageRunLine,
  usageSession,
} from "./run-metrics.test-harness.js";
import {
  acceptingPrompts,
  cancellingPrompts,
  Harness,
  newHarness,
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

describe("run: metrics issue picker", () => {
  it("prints the report, then the picked issue's details and the picker again until Quit", async () => {
    await harness.writeProjectFile(METRICS_LOG, `${usageRunLine(106)}\n`);
    const messages = harness.messages();
    const calls: PickerCall[] = [];

    const outcome = await harness.run(["metrics"], {
      prompts: scriptedPicker(["#106", messages.metricsQuit], calls),
    });

    expect(outcome.stderr).toBe("");
    expect(outcome.code).toBe(EXIT_OK);
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.message).toBe(messages.metricsPickIssue);
      expect(call.names[0]).toContain("#106");
      expect(call.names.at(-1)).toBe(messages.metricsQuit);
    }
    const reportEnd = outcome.stdout.indexOf(messages.metricsLimitTitle.split(" {")[0] ?? "");
    const details = outcome.stdout.indexOf(fill(messages.metricsIssueDetailsTitle, { issue: "#106" }));
    expect(reportEnd).toBeGreaterThanOrEqual(0);
    expect(details).toBeGreaterThan(reportEnd);
  });

  it("lists every issue once, newest latest run first, with its runs by state and total, and scrolls after 10", async () => {
    await harness.writeProjectFile(
      METRICS_LOG,
      [
        usageRunLine(106, { timestamp: "2026-11-01T08:00:00.000Z" }),
        usageRunLine(107, { timestamp: "2026-11-03T08:00:00.000Z", state: "failed" }),
        usageRunLine(106, { timestamp: "2026-11-04T09:30:00.000Z", state: "failed" }),
        usageRunLine(106, { timestamp: "2026-11-02T08:00:00.000Z", state: "stopped" }),
        usageRunLine(106, { timestamp: "2026-11-02T10:00:00.000Z" }),
        runLine({ issue: undefined, timestamp: "2026-11-02T12:00:00.000Z", state: "stopped", sessions: [usageSession("summarize", 1000)] }),
        runLine({ issue: 108, timestamp: "2026-11-02T12:00:00.000Z", state: "stopped", sessions: [{ session: "overnight-session-1" }] }),
      ].join("\n") + "\n",
    );
    const messages = harness.messages();
    const calls: PickerCall[] = [];

    const outcome = await harness.run(["metrics"], {
      prompts: scriptedPicker(["#107", messages.metricsNoIssue, messages.metricsQuit], calls),
    });

    expect(outcome.stderr).toBe("");
    expect(outcome.code).toBe(EXIT_OK);
    expect(calls).toHaveLength(3);
    expect(calls[0]?.names).toEqual([
      `  #106  ${localMinute("2026-11-04T09:30:00.000Z")}  2 done, 1 failed, 1 stopped  8.4k  -`,
      `  #107  ${localMinute("2026-11-03T08:00:00.000Z")}  1 failed  2.1k  -`,
      `  #108  ${localMinute("2026-11-02T12:00:00.000Z")}  1 stopped  no data  -`,
      `  ${messages.metricsNoIssue}  ${localMinute("2026-11-02T12:00:00.000Z")}  1 stopped  1k  -`,
      messages.metricsQuit,
    ]);
    for (const call of calls) {
      expect(call.names).toEqual(calls[0]?.names);
      expect(call.maxItems).toBe(10);
    }
    const names = calls[0]?.names ?? [];
    expect(calls.map((call) => call.cursor)).toEqual([names[0], names[1], names[3]]);
  });

  it("totals all five steps of an issue on its picker row and lists step lines without an issue under no issue", async () => {
    const stepLine = (step: string, issue: number | undefined, timestamp: string, inputTokens: number): string =>
      runLine({ issue, step, timestamp, worktree: undefined, branch: undefined, sessions: [usageSession(step, inputTokens)] });
    await harness.writeProjectFile(
      METRICS_LOG,
      [
        stepLine("prepare", 190, "2026-11-01T08:00:00.000Z", 1000),
        stepLine("prepare", undefined, "2026-11-02T08:00:00.000Z", 300),
        runLine({ issue: 190, timestamp: "2026-11-04T08:00:00.000Z", sessions: [usageSession("overnight-session-1", 2000)] }),
        stepLine("verify", 190, "2026-11-05T08:00:00.000Z", 500),
      ].join("\n") + "\n",
    );
    const messages = harness.messages();
    const calls: PickerCall[] = [];

    const outcome = await harness.run(["metrics"], { prompts: scriptedPicker([messages.metricsQuit], calls) });

    expect(outcome.stderr).toBe("");
    expect(outcome.code).toBe(EXIT_OK);
    expect(calls[0]?.names).toEqual([
      `  #190  ${localMinute("2026-11-05T08:00:00.000Z")}  3 done  3.5k  -`,
      `  ${messages.metricsNoIssue}  ${localMinute("2026-11-02T08:00:00.000Z")}  1 done  300  -`,
      messages.metricsQuit,
    ]);
  });

  it.each([
    ["a red or orange dot on a colour terminal", { colors: true }, "●", "●", "\u001b[31m●\u001b[39m", "\u001b[38;2;255;135;0m●\u001b[39m"],
    ["a plain ! or ~ without colours", { colors: true, env: { NO_COLOR: "1" } }, "!", "~", "!", "~"],
  ])("marks an issue with a recorded peak over or near the limit with %s, the worse winning", async (_name, script, over, near, styledOver, styledNear) => {
    const peaked = (tokens: number | null): Readonly<Record<string, unknown>> => ({
      ...usageSession("overnight-session-1", 1000),
      peakContext: tokens === null ? null : { tokens, kind: "peak" },
    });
    await harness.writeProjectFile(
      METRICS_LOG,
      [
        runLine({ issue: 761, timestamp: "2026-11-04T08:00:00.000Z", sessions: [peaked(110000)] }),
        runLine({ issue: 761, timestamp: "2026-11-03T08:00:00.000Z", state: "failed", sessions: [peaked(130000)] }),
        runLine({ issue: 762, timestamp: "2026-11-02T08:00:00.000Z", sessions: [peaked(108000), peaked(1000)] }),
        runLine({ issue: 763, timestamp: "2026-11-01T08:00:00.000Z", sessions: [peaked(107999), peaked(null)] }),
      ].join("\n") + "\n",
    );
    const messages = harness.messages();
    const calls: PickerCall[] = [];

    const outcome = await harness.run(["metrics"], { prompts: scriptedPicker([messages.metricsQuit], calls), ...script });

    expect(outcome.code).toBe(EXIT_OK);
    const [names = [], styled = []] = [calls[0]?.names, calls[0]?.styled];
    expect(names.map((name) => name.slice(0, LIMIT_MARK_WIDTH + 4))).toEqual([`${over} #761`, `${near} #762`, "  #763", messages.metricsQuit]);
    expect(styled.slice(0, 3).map((name) => name.split(" #")[0])).toEqual([styledOver, styledNear, " "]);
    for (const [index, name] of names.slice(0, 3).entries()) {
      expect(styled[index]?.endsWith(name.slice(LIMIT_MARK_WIDTH))).toBe(true);
    }
  });

  it("ends with exit 0 and no error line when the picker is cancelled with Escape or Ctrl+C", async () => {
    await harness.writeProjectFile(METRICS_LOG, `${usageRunLine(106)}\n`);
    const messages = harness.messages();

    const outcome = await harness.run(["metrics"], { prompts: cancellingPrompts });

    expect(outcome.stderr).toBe("");
    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stdout).toContain(messages.metricsLimitTitle.split(" {")[0] ?? "");
  });

  it("ends with one sanitized error line and exit 1 when the picker fails otherwise", async () => {
    await harness.writeProjectFile(METRICS_LOG, `${usageRunLine(106)}\n`);
    const messages = harness.messages();
    const failingPicker: Prompts = {
      ...acceptingPrompts,
      select: () => Promise.reject(new Error("tty lost\u001b[31m\nreally")),
    };

    const outcome = await harness.run(["metrics"], { prompts: failingPicker });

    expect(outcome.code).toBe(EXIT_ERROR);
    expect(outcome.stderr).toBe(`${fill(messages.metricsPickerFailed, { error: "tty lost really" })}\n`);
  });
});
