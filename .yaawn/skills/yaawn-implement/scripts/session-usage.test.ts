import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { laneMetricsPath } from "./metrics.js";
import type { SessionHandle, SessionSpec } from "./session-specs.js";
import { recordUsage, reportLaneMetric } from "./session-usage.js";
import type { RunOutcome } from "./target-run.js";

const rolloutId = "0f8fad5b-d9cb-469f-a165-70867728950e";
const pad = (value: number): string => String(value).padStart(2, "0");

const tokenCount = (input: number, cached: number, output: number): string =>
  JSON.stringify({
    timestamp: new Date().toISOString(),
    type: "event_msg",
    payload: {
      type: "token_count",
      info: {
        total_token_usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: output },
        last_token_usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: output },
      },
    },
  });

// A rollout as `codex exec --cd <worktree>` files it: under the local date,
// with the session's working directory in its first line.
const writeRollout = (codexHome: string, startedAt: Date, lines: string[]): void => {
  const dayDir = path.join(
    codexHome,
    "sessions",
    String(startedAt.getFullYear()),
    pad(startedAt.getMonth() + 1),
    pad(startedAt.getDate()),
  );
  mkdirSync(dayDir, { recursive: true });
  const meta = JSON.stringify({
    timestamp: startedAt.toISOString(),
    type: "session_meta",
    payload: { id: rolloutId, timestamp: startedAt.toISOString(), cwd: process.cwd() },
  });
  writeFileSync(
    path.join(dayDir, `rollout-2026-11-14T10-00-00-${rolloutId}.jsonl`),
    [meta, ...lines].join("\n") + "\n",
  );
};

describe("recordUsage", () => {
  let codexHome: string;

  beforeEach(() => {
    codexHome = mkdtempSync(path.join(tmpdir(), "yaawn-codex-home-"));
    vi.stubEnv("CODEX_HOME", codexHome);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(codexHome, { recursive: true, force: true });
  });

  it("records a Codex session's rollout usage and peak for its lane's metrics", () => {
    const durationMs = 60_000;
    writeRollout(codexHome, new Date(Date.now() - 30_000), [
      tokenCount(30_000, 20_000, 400),
      tokenCount(50_000, 45_000, 600),
    ]);
    const spec = {
      agent: "codex",
      target: { number: 134, title: "Codex", body: "", labels: [], blockedBy: [] },
      label: "overnight-session-1",
      usagePath: "",
    } as unknown as SessionSpec;
    const handle: SessionHandle = {
      laneAgent: "codex",
      laneIssue: 134,
      usage: new Map(),
      current: null,
      inFlight: null,
      timeouts: { verifyCommandMs: 60 * 60_000, sessionMs: 120 * 60_000 },
      stop: new AbortController(),
      outOfIssue: new Map(),
      blockers: new Map(),
    };

    recordUsage(spec, null, () => null, durationMs, [], handle);

    expect(handle.usage.get(134)).toEqual([
      {
        session: "overnight-session-1",
        usage: {
          allAgents: { inputTokens: 80_000, cachedTokens: 65_000, outputTokens: 1_000 },
        },
        peakContext: { tokens: 50_000, kind: "peak" },
        durationMs,
        agent: "codex",
      },
    ]);
  });

  it("records the agent of the session's own stage, not the lane's agent, also without usage", () => {
    const spec = {
      agent: "claude",
      target: { number: 134, title: "Review", body: "", labels: [], blockedBy: [] },
      label: "review-1",
      usagePath: path.join(codexHome, "missing-usage.json"),
    } as unknown as SessionSpec;
    const handle: SessionHandle = {
      laneAgent: "copilot",
      laneIssue: 134,
      usage: new Map(),
      current: null,
      inFlight: null,
      timeouts: { verifyCommandMs: 60 * 60_000, sessionMs: 120 * 60_000 },
      stop: new AbortController(),
      outOfIssue: new Map(),
      blockers: new Map(),
    };

    recordUsage(spec, null, () => null, 1_000, [], handle);

    expect(handle.usage.get(134)).toEqual([
      expect.objectContaining({ session: "review-1", usage: null, agent: "claude" }),
    ]);
  });
});

describe("reportLaneMetric", () => {
  let previousCwd: string;
  let dir: string;

  const outcome = (state: "done" | "failed"): RunOutcome => ({
    states: new Map([[134, state]]),
    usage: new Map(),
    progress: new Map(),
    outOfIssue: new Map(),
    blockers: new Map(),
    prototypes: new Set(),
    lastStages: new Map(),
  });

  const laneFile = (): Record<string, unknown> =>
    JSON.parse(readFileSync(laneMetricsPath(134), "utf-8")) as Record<string, unknown>;

  beforeEach(() => {
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), "yaawn-lane-metric-file-"));
    process.chdir(dir);
    mkdirSync(".yaawn/plans", { recursive: true });
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  it("adds a failed lane's cause, stage and stage agent to its metrics file", () => {
    reportLaneMetric(134, outcome("failed"), "copilot", {
      cause: "weakened-test",
      stage: "fix",
      stageAgent: "claude",
    });

    expect(laneFile()).toEqual({
      issue: 134,
      state: "failed",
      agent: "copilot",
      cause: "weakened-test",
      stage: "fix",
      stageAgent: "claude",
      sessions: [],
    });
  });

  it("adds no failure to a done lane's metrics file", () => {
    reportLaneMetric(134, outcome("done"), "copilot", null);

    expect(laneFile()).toEqual({ issue: 134, state: "done", agent: "copilot", sessions: [] });
  });
});
