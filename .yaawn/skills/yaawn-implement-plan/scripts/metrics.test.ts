import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type LaneSession,
  type RunMetric,
  appendIssueRunMetric,
  appendRunMetric,
  laneMetricsPath,
  parseLaneSessions,
  readLaneSessions,
  writeLaneMetric,
} from "./metrics.js";

let dir: string;
let logPath: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "yaawn-metrics-"));
  logPath = path.join(dir, "yaawn-106.jsonl");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const sessions: LaneSession[] = [
  {
    session: "overnight-session-1",
    usage: {
      mainAgent: { inputTokens: 54_763, cachedTokens: 44_642, outputTokens: 155 },
      subagents: { inputTokens: 4_529, cachedTokens: 0, outputTokens: 5 },
    },
    peakContext: { tokens: 31_204, kind: "peak" },
  },
  { session: "review-1", usage: null, peakContext: null },
];

const record = (overrides: Partial<RunMetric> = {}): RunMetric => ({
  timestamp: "2026-11-06T08:12:44.123Z",
  issue: 106,
  step: "implement",
  state: "done",
  agent: "copilot",
  debug: false,
  prototype: false,
  worktree: "/tmp/yaawn-106-slug",
  branch: "yaawn/106",
  sessions,
  ...overrides,
});

const readLines = (file: string): RunMetric[] =>
  readFileSync(file, "utf-8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as RunMetric);

describe("appendRunMetric", () => {
  it("appends one JSON line per record, oldest first", () => {
    appendRunMetric(record(), logPath);
    appendRunMetric(record({ issue: 107, state: "failed" }), logPath);
    const lines = readLines(logPath);
    expect(lines.map((r) => [r.issue, r.state])).toEqual([
      [106, "done"],
      [107, "failed"],
    ]);
    expect(lines[0].sessions).toEqual(sessions);
  });

  it("creates the log directory and appends without truncating", () => {
    const nested = path.join(dir, "metrics", "yaawn-106.jsonl");
    appendRunMetric(record(), nested);
    appendRunMetric(record({ issue: 108 }), nested);
    expect(readLines(nested)).toHaveLength(2);
  });

  it("leaves an older line without peakContext unchanged", () => {
    const olderLine = JSON.stringify({
      ...record({ issue: 90 }),
      sessions: [{ session: "overnight-session-1", usage: null }],
    });
    writeFileSync(logPath, `${olderLine}\n`);
    appendRunMetric(record(), logPath);
    const [first, second] = readFileSync(logPath, "utf-8").trim().split("\n");
    expect(first).toBe(olderLine);
    expect(second).toContain('"peakContext"');
  });

  it("writes peakContext into every session of the line", () => {
    appendRunMetric(record(), logPath);
    const [line] = readFileSync(logPath, "utf-8").trim().split("\n");
    const parsed = JSON.parse(line) as { sessions: Record<string, unknown>[] };
    expect(parsed.sessions.map((session) => session.peakContext)).toEqual([
      { tokens: 31_204, kind: "peak" },
      null,
    ]);
  });

  it("refuses to append through a symlink at the log path", () => {
    const target = path.join(dir, "elsewhere.jsonl");
    writeFileSync(target, "");
    symlinkSync(target, logPath);
    expect(() => appendRunMetric(record(), logPath)).toThrow();
    expect(readFileSync(target, "utf-8")).toBe("");
  });
});

describe("appendIssueRunMetric", () => {
  it("appends to the issue's own log in the worktree", () => {
    const written = appendIssueRunMetric(dir, 106, record());
    expect(written).toBe(path.join(dir, ".yaawn", "metrics", "runs", "yaawn-106.jsonl"));
    expect(readLines(written)).toEqual([record()]);
  });

  it("refuses a symlinked folder on the way to the log", () => {
    const outside = path.join(dir, "outside");
    mkdirSync(outside);
    mkdirSync(path.join(dir, ".yaawn", "metrics"), { recursive: true });
    symlinkSync(outside, path.join(dir, ".yaawn", "metrics", "runs"));
    expect(() => appendIssueRunMetric(dir, 106, record())).toThrow();
    expect(readdirSync(outside)).toEqual([]);
    expect(existsSync(logPath)).toBe(false);
  });
});

describe("parseLaneSessions", () => {
  it("accepts the lane's sessions", () => {
    expect(parseLaneSessions({ issue: 106, sessions }, 106)).toEqual(sessions);
  });

  it("accepts a vibe-style all-agents usage", () => {
    const vibe = [
      {
        session: "summarize",
        usage: {
          allAgents: { inputTokens: 10, cachedTokens: 2, outputTokens: 3 },
        },
        peakContext: { tokens: 9_870, kind: "lastTurn" },
      },
    ];
    expect(parseLaneSessions({ issue: 106, sessions: vibe }, 106)).toEqual(vibe);
  });

  it("turns a malformed peak context into null and keeps usage", () => {
    const usage = sessions[0].usage;
    const malformed: unknown[] = [
      { tokens: -1, kind: "peak" },
      { tokens: 1.5, kind: "peak" },
      { tokens: "100", kind: "peak" },
      { tokens: Infinity, kind: "peak" },
      { tokens: Number.NaN, kind: "peak" },
      { tokens: 100, kind: "total" },
      { tokens: 100 },
      [100, "peak"],
      "peak",
      100,
    ];
    const parsed = parseLaneSessions(
      {
        issue: 106,
        sessions: malformed.map((peakContext) => ({
          session: "review-1",
          usage,
          peakContext,
        })),
      },
      106,
    );
    expect(parsed).toEqual(
      malformed.map(() => ({ session: "review-1", usage, peakContext: null })),
    );
  });

  it("gives a session without peakContext a null peak", () => {
    const old = [{ session: "review-1", usage: null }];
    expect(parseLaneSessions({ issue: 106, sessions: old }, 106)).toEqual([
      { session: "review-1", usage: null, peakContext: null },
    ]);
  });

  it("keeps only the peak context's own fields", () => {
    const extra = [
      {
        session: "review-1",
        usage: null,
        peakContext: { tokens: 5, kind: "peak", note: "x".repeat(10) },
      },
    ];
    expect(parseLaneSessions({ issue: 106, sessions: extra }, 106)).toEqual([
      { session: "review-1", usage: null, peakContext: { tokens: 5, kind: "peak" } },
    ]);
  });

  it("keeps a session's durationMs", () => {
    const timed = [{ session: "review-1", usage: null, durationMs: 725_000 }];
    expect(parseLaneSessions({ issue: 106, sessions: timed }, 106)).toEqual([
      { session: "review-1", usage: null, peakContext: null, durationMs: 725_000 },
    ]);
  });

  it("drops a malformed durationMs and keeps the session", () => {
    const malformed: unknown[] = [
      -1,
      1.5,
      "725000",
      Infinity,
      Number.NaN,
      Number.MAX_SAFE_INTEGER + 1,
      1e300,
      null,
      true,
      { ms: 1 },
      [1],
    ];
    const parsed = parseLaneSessions(
      {
        issue: 106,
        sessions: malformed.map((durationMs) => ({
          session: "review-1",
          usage: null,
          durationMs,
        })),
      },
      106,
    );
    expect(parsed).toHaveLength(malformed.length);
    for (const session of parsed) {
      expect(session).not.toHaveProperty("durationMs");
    }
  });

  it("rejects a record for another issue", () => {
    expect(() => parseLaneSessions({ issue: 107, sessions }, 106)).toThrow(
      "expected #106",
    );
  });

  it("rejects a negative token count", () => {
    const bad = [
      {
        session: "review-1",
        usage: {
          allAgents: { inputTokens: -1, cachedTokens: 0, outputTokens: 0 },
        },
      },
    ];
    expect(() => parseLaneSessions({ issue: 106, sessions: bad }, 106)).toThrow(
      "inputTokens",
    );
  });

  it("rejects a session label with a newline", () => {
    const bad = [{ session: "x\n- injected: 1", usage: null }];
    expect(() => parseLaneSessions({ issue: 106, sessions: bad }, 106)).toThrow(
      "session label",
    );
  });
});

describe("readLaneSessions", () => {
  it("returns no sessions for a missing or malformed file", () => {
    expect(readLaneSessions(path.join(dir, "missing.json"), 106)).toEqual([]);
    const file = path.join(dir, "bad.json");
    writeFileSync(file, '{"issue":106,"sessions":[{"session":1}]}');
    expect(readLaneSessions(file, 106)).toEqual([]);
  });

  it("reads what the lane wrote", () => {
    const file = path.join(dir, laneMetricsPath(106));
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ issue: 106, sessions }));
    expect(readLaneSessions(file, 106)).toEqual(sessions);
  });

  it("reads a malformed peak as null and keeps the session", () => {
    const file = path.join(dir, "lane.json");
    writeFileSync(
      file,
      JSON.stringify({
        issue: 106,
        sessions: [
          { session: "review-1", usage: null, peakContext: { tokens: -3, kind: "peak" } },
        ],
      }),
    );
    expect(readLaneSessions(file, 106)).toEqual([
      { session: "review-1", usage: null, peakContext: null },
    ]);
  });
});

describe("writeLaneMetric", () => {
  const lane = { issue: 106, state: "done" as const, agent: "copilot" as const, sessions };

  it("replaces the file with one JSON line that reads back", () => {
    const file = path.join(dir, "lane.json");
    writeFileSync(file, "x".repeat(4096));
    writeLaneMetric(file, lane);
    const text = readFileSync(file, "utf-8");
    expect(text.endsWith("\n")).toBe(true);
    expect(text.trim().split("\n")).toHaveLength(1);
    expect(readLaneSessions(file, 106)).toEqual(sessions);
  });

  it("refuses to write through a symlink", () => {
    const target = path.join(dir, "elsewhere.json");
    writeFileSync(target, "");
    const file = path.join(dir, "lane.json");
    symlinkSync(target, file);
    expect(() => writeLaneMetric(file, lane)).toThrow();
    expect(readFileSync(target, "utf-8")).toBe("");
  });
});
