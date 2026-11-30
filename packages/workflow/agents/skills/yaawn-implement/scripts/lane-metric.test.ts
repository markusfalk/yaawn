import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { laneDurationOf, recordRunMetric } from "./lane-metric.js";
import { createLanePrinter } from "./lane-output.js";
import { type RunMetric, issueMetricsLogPath, laneMetricsPath } from "./metrics.js";
import type { LaneRun } from "./parallel.js";
import { everyStage, stageAgentsProject } from "./stage-agents.fixture.js";

const vibeEverywhere = everyStage("vibe");

describe("laneDurationOf", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reads the lane's wall-clock time from its start to now", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-07T10:00:00Z"));
    const startedAt = Date.now();

    vi.advanceTimersByTime(12 * 60 * 1000 + 345);

    expect(laneDurationOf(startedAt)).toEqual({ durationMs: 720_345 });
  });

  it("records no duration for a lane that never started", () => {
    expect(laneDurationOf(null)).toEqual({});
  });

  it("reads 0, never a negative duration, when the clock jumps back", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-07T10:00:00Z"));
    const startedAt = Date.now();

    vi.setSystemTime(new Date("2026-11-07T09:59:00Z"));

    expect(laneDurationOf(startedAt)).toEqual({ durationMs: 0 });
  });
});

describe("recordRunMetric: failure cause, stage and stage agent", () => {
  const issue = 165;
  let worktree: string;

  const laneRun = (overrides: Partial<LaneRun> = {}): LaneRun => ({
    lane: { issue, targets: [], title: `Issue ${issue}`, labels: [] },
    agents: vibeEverywhere,
    worktree,
    branch: `yaawn/${issue}-issue`,
    state: "failed",
    stage: "review",
    printer: createLanePrinter(),
    tail: [],
    result: "",
    startedAt: null,
    mainLines: [],
    ...overrides,
  });

  // What the lane child wrote into its metrics file in the worktree.
  const writeLaneFile = (fields: Record<string, unknown>): void => {
    const file = path.join(worktree, laneMetricsPath(issue));
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(
      file,
      JSON.stringify({ issue, state: "failed", agent: "vibe", sessions: [], ...fields }),
    );
  };

  const recordedLine = (): RunMetric => {
    const lines = readFileSync(path.join(worktree, issueMetricsLogPath(issue)), "utf-8")
      .trim()
      .split("\n");
    return JSON.parse(lines.at(-1) ?? "") as RunMetric;
  };

  const failureOf = (line: RunMetric): Partial<RunMetric> => ({
    ...(line.cause === undefined ? {} : { cause: line.cause }),
    ...(line.stage === undefined ? {} : { stage: line.stage }),
    ...(line.stageAgent === undefined ? {} : { stageAgent: line.stageAgent }),
  });

  let scratch: string;
  let previousCwd: string;

  // The parent runs in the main copy, whose settings assign codex to every stage.
  beforeEach(() => {
    previousCwd = process.cwd();
    scratch = mkdtempSync(path.join(tmpdir(), "yaawn-lane-metric-"));
    const project = stageAgentsProject(scratch, "codex");
    worktree = project.laneWorktree;
    process.chdir(project.mainCopy);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.chdir(previousCwd);
    rmSync(scratch, { recursive: true, force: true });
  });

  it("writes the listed cause, stage and stage agent the lane recorded", () => {
    writeLaneFile({ cause: "agent-login", stage: "fix", stageAgent: "claude" });

    recordRunMetric(laneRun());

    expect(failureOf(recordedLine())).toEqual({
      cause: "agent-login",
      stage: "fix",
      stageAgent: "claude",
    });
  });

  it("writes unknown for a cause the list does not hold, never the lane's text", () => {
    writeLaneFile({ cause: "rm -rf / failed", stage: "fix", stageAgent: "claude" });

    recordRunMetric(laneRun());

    expect(failureOf(recordedLine())).toEqual({
      cause: "unknown",
      stage: "fix",
      stageAgent: "claude",
    });
  });

  it("drops a stage that is no known stage and an agent that is no known agent", () => {
    writeLaneFile({ cause: "gave-up", stage: "deploy", stageAgent: "/bin/sh" });

    recordRunMetric(laneRun());

    expect(failureOf(recordedLine())).toEqual({ cause: "gave-up" });
  });

  it("falls back to the parent's cause, the last stage marker and the settings' stage agent for a lane that died", () => {
    writeLaneFile({});

    recordRunMetric(laneRun({ stage: "review" }), "unknown");

    expect(failureOf(recordedLine())).toEqual({
      cause: "unknown",
      stage: "review",
      stageAgent: "codex",
    });
  });

  it("records no stage or agent for a dead lane that reached no stage marker", () => {
    recordRunMetric(laneRun({ stage: "started" }), "unknown");

    expect(failureOf(recordedLine())).toEqual({ cause: "unknown" });
  });

  it("names the cause of the To-unblock line the parent added over the lane's own", () => {
    writeLaneFile({ cause: "gave-up", stage: "implement", stageAgent: "claude" });

    recordRunMetric(laneRun({ stage: "verify" }), "unknown");

    expect(failureOf(recordedLine())).toEqual({
      cause: "unknown",
      stage: "verify",
      stageAgent: "codex",
    });
  });

  it("writes unknown for a failed lane whose own result stands but that recorded no cause", () => {
    writeLaneFile({ state: "done" });

    recordRunMetric(laneRun({ stage: "verify" }), null);

    expect(failureOf(recordedLine())).toEqual({
      cause: "unknown",
      stage: "verify",
      stageAgent: "codex",
    });
  });

  it("writes no cause or stage agent on a done line", () => {
    writeLaneFile({ cause: "gave-up", stage: "fix", stageAgent: "claude" });

    recordRunMetric(laneRun({ state: "done", stage: "verify" }));

    expect(failureOf(recordedLine())).toEqual({});
  });

  it("writes only the stop stage on a stopped line", () => {
    writeLaneFile({ cause: "gave-up", stage: "fix", stageAgent: "claude" });

    recordRunMetric(laneRun({ state: "stopped", stage: "review" }), "unknown");

    expect(failureOf(recordedLine())).toEqual({ stage: "review" });
  });
});

describe("recordRunMetric: the lane's review", () => {
  const issue = 165;
  let worktree: string;

  const correctnessTurn = {
    cycle: 1,
    perspective: "correctness",
    state: "reviewed",
    blocking: 1,
    nonBlocking: 0,
    applied: 1,
    rejected: 0,
  };

  const securityTurn = {
    cycle: 1,
    perspective: "security",
    state: "reviewed",
    blocking: 0,
    nonBlocking: 0,
    applied: 0,
    rejected: 0,
  };

  const doneRun = (): LaneRun => ({
    lane: { issue, targets: [], title: `Issue ${issue}`, labels: [] },
    agents: vibeEverywhere,
    worktree,
    branch: `yaawn/${issue}-issue`,
    state: "done",
    stage: "verify",
    printer: createLanePrinter(),
    tail: [],
    result: "",
    startedAt: null,
    mainLines: [],
  });

  // What the lane child wrote into its metrics file in the worktree.
  const writeLaneFile = (fields: Record<string, unknown>): void => {
    const file = path.join(worktree, laneMetricsPath(issue));
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(
      file,
      JSON.stringify({ issue, state: "done", agent: "vibe", sessions: [], ...fields }),
    );
  };

  const recordedLine = (): RunMetric => {
    const lines = readFileSync(path.join(worktree, issueMetricsLogPath(issue)), "utf-8")
      .trim()
      .split("\n");
    return JSON.parse(lines.at(-1) ?? "") as RunMetric;
  };

  beforeEach(() => {
    worktree = mkdtempSync(path.join(tmpdir(), "yaawn-lane-review-metric-"));
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(worktree, { recursive: true, force: true });
  });

  it("records debug: false on every new run line", () => {
    writeLaneFile({});

    recordRunMetric(doneRun());

    expect(recordedLine().debug).toBe(false);
  });

  it("appends the review the lane recorded", () => {
    writeLaneFile({
      review: {
        cycles: 2,
        cyclesRun: 1,
        ending: "configured",
        parts: 1,
        switchedOff: ["api"],
        turns: [correctnessTurn, securityTurn],
      },
    });

    recordRunMetric(doneRun());

    expect(recordedLine().review).toEqual({
      cycles: 2,
      cyclesRun: 1,
      ending: "configured",
      parts: 1,
      switchedOff: ["api"],
      turns: [
        {
          cycle: 1,
          perspective: "correctness",
          state: "reviewed",
          blocking: 1,
          nonBlocking: 0,
          applied: 1,
          rejected: 0,
        },
        {
          cycle: 1,
          perspective: "security",
          state: "reviewed",
          blocking: 0,
          nonBlocking: 0,
          applied: 0,
          rejected: 0,
        },
      ],
    });
  });

  it("drops a review entry that names an unknown perspective from the appended line", () => {
    writeLaneFile({
      review: {
        cycles: 1,
        cyclesRun: 1,
        ending: "clean",
        parts: 1,
        switchedOff: [],
        turns: [{ ...correctnessTurn, perspective: "$(whoami)" }, securityTurn],
      },
    });

    recordRunMetric(doneRun());

    expect(recordedLine().review?.turns).toEqual([
      {
        cycle: 1,
        perspective: "security",
        state: "reviewed",
        blocking: 0,
        nonBlocking: 0,
        applied: 0,
        rejected: 0,
      },
    ]);
  });

  it("appends no review when the lane recorded none", () => {
    writeLaneFile({});

    recordRunMetric(doneRun());

    expect(recordedLine()).not.toHaveProperty("review");
  });
});
