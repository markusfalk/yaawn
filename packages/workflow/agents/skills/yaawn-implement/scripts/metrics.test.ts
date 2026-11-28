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
  type LaneReview,
  type LaneSession,
  type OutcomeMetric,
  type PrOutcomeMetric,
  type RunMetric,
  appendIssueOutcome,
  appendIssueRunMetric,
  appendRunMetric,
  laneMetricsPath,
  parseLaneFailure,
  parseLaneReview,
  parseLaneSessions,
  readLaneRecord,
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
  agent: "vibe",
  debug: false,
  prototype: false,
  worktree: "/tmp/yaawn-106-slug",
  branch: "yaawn/106-slug",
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

describe("appendIssueOutcome", () => {
  const prOutcome: PrOutcomeMetric = {
    type: "outcome",
    timestamp: "2026-11-06T09:00:00.000Z",
    issue: 106,
    kind: "pr",
    number: 412,
    branch: "yaawn/106-slug",
    state: "open",
    openedAt: "2026-11-06T09:00:00.000Z",
    verifyResult: "passed",
  };
  const issueLog = (): string =>
    path.join(dir, ".yaawn", "metrics", "runs", "yaawn-106.jsonl");

  it("appends the outcome to the issue's own log, after its run lines", () => {
    appendIssueRunMetric(dir, 106, record());
    const written = appendIssueOutcome(dir, 106, prOutcome);
    expect(written).toBe(issueLog());
    const lines = readFileSync(written, "utf-8").trim().split("\n");
    expect(lines.map((line) => JSON.parse(line) as unknown)).toEqual([record(), prOutcome]);
  });

  it("appends every outcome kind with only its own fields", () => {
    const outcomes: OutcomeMetric[] = [
      { ...prOutcome, mergedAt: "2026-11-07T10:00:00.000Z", additions: 120, deletions: 4, reviewRounds: 2, comments: 0 },
      {
        type: "outcome",
        timestamp: "2026-11-07T11:00:00.000Z",
        issue: 106,
        kind: "deploy",
        deployedAt: "2026-11-07T11:00:00.000Z",
        environment: "production",
        source: "github-deployments",
      },
      {
        type: "outcome",
        timestamp: "2026-11-05T08:00:00.000Z",
        issue: 106,
        kind: "value-class",
        label: "Yaawn: Value: Efficiency",
      },
      {
        type: "outcome",
        timestamp: "2026-11-07T12:00:00.000Z",
        issue: 106,
        kind: "issue",
        createdAt: "2026-11-01T08:00:00.000Z",
        closedAt: "2026-11-07T12:00:00.000Z",
        labels: ["Yaawn: Story", "Yaawn: Value: Efficiency"],
      },
    ];
    for (const outcome of outcomes) {
      const withSecret = { ...outcome, token: "ghp_secret" };
      appendIssueOutcome(dir, 106, withSecret);
    }
    const lines = readFileSync(issueLog(), "utf-8").trim().split("\n");
    expect(lines.map((line) => JSON.parse(line) as unknown)).toEqual(outcomes);
  });

  it.each<[string, Record<string, unknown>]>([
    ["another issue's number", { ...prOutcome, issue: 107 }],
    ["a non-outcome type", { ...prOutcome, type: "run" }],
    ["an unknown kind", { ...prOutcome, kind: "merge" }],
    ["a non-ISO timestamp", { ...prOutcome, timestamp: "yesterday" }],
    ["a missing PR number", { ...prOutcome, number: undefined }],
    ["a zero PR number", { ...prOutcome, number: 0 }],
    ["a fractional PR number", { ...prOutcome, number: 1.5 }],
    ["an unknown PR state", { ...prOutcome, state: "draft" }],
    ["an unknown verify result", { ...prOutcome, verifyResult: "ok" }],
    ["a non-ISO openedAt", { ...prOutcome, openedAt: "soon" }],
    ["negative additions", { ...prOutcome, additions: -1 }],
    ["infinite comments", { ...prOutcome, comments: Number.POSITIVE_INFINITY }],
    ["an empty branch", { ...prOutcome, branch: "" }],
    ["a branch with a newline", { ...prOutcome, branch: "yaawn/106-slug\n- injected" }],
    ["an overlong branch", { ...prOutcome, branch: "b".repeat(256) }],
    ["a deploy without deployedAt", { ...prOutcome, kind: "deploy", deployedAt: undefined }],
    [
      "a deploy with an overlong environment",
      { ...prOutcome, kind: "deploy", deployedAt: prOutcome.timestamp, environment: "e".repeat(101) },
    ],
    ["a value class without the Yaawn prefix", { ...prOutcome, kind: "value-class", label: "Efficiency" }],
    ["a value class without a label", { ...prOutcome, kind: "value-class", label: undefined }],
    ["an issue with a non-Yaawn label", { ...prOutcome, kind: "issue", labels: ["bug"] }],
    ["an issue with labels as a string", { ...prOutcome, kind: "issue", labels: "Yaawn: Story" }],
    [
      "an issue with too many labels",
      {
        ...prOutcome,
        kind: "issue",
        labels: Array.from({ length: 21 }, (_, index) => `Yaawn: Label ${index}`),
      },
    ],
  ])("refuses an outcome with %s and leaves the log untouched", (_, outcome) => {
    expect(() => appendIssueOutcome(dir, 106, outcome as unknown as OutcomeMetric)).toThrow();
    expect(existsSync(issueLog())).toBe(false);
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

  it("keeps a session's wall-clock startedAt and endedAt", () => {
    const timed = [
      {
        session: "review-1",
        usage: null,
        durationMs: 2_862_000,
        startedAt: "2026-01-01T02:14:05.000Z",
        endedAt: "2026-01-01T03:01:47.000Z",
      },
    ];
    expect(parseLaneSessions({ issue: 106, sessions: timed }, 106)).toEqual([
      {
        session: "review-1",
        usage: null,
        peakContext: null,
        durationMs: 2_862_000,
        startedAt: "2026-01-01T02:14:05.000Z",
        endedAt: "2026-01-01T03:01:47.000Z",
      },
    ]);
  });

  it("drops a malformed startedAt or endedAt and keeps the session", () => {
    const malformed: unknown[] = [
      "",
      "1",
      "yesterday",
      "2026-01-01",
      "2026-01-01T02:14:05Z",
      "2026-13-01T02:14:05.000Z",
      "2026-02-30T02:14:05.000Z",
      "2026-01-01T24:00:00.000Z",
      "2026-01-01T02:14:05.000Z\n",
      ` 2026-01-01T02:14:05.000Z`,
      "2026-01-01T02:14:05.000+01:00",
      `2026-01-01T02:14:05.000Z${"0".repeat(100)}`,
      0,
      1_767_233_645_000,
      null,
      true,
      { at: "2026-01-01T02:14:05.000Z" },
      ["2026-01-01T02:14:05.000Z"],
    ];
    const parsed = parseLaneSessions(
      {
        issue: 106,
        sessions: malformed.map((timestamp) => ({
          session: "review-1",
          usage: null,
          startedAt: timestamp,
          endedAt: timestamp,
        })),
      },
      106,
    );
    expect(parsed).toHaveLength(malformed.length);
    for (const session of parsed) {
      expect(session).not.toHaveProperty("startedAt");
      expect(session).not.toHaveProperty("endedAt");
    }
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

  it("keeps the agent that ran each session and drops one that is no known agent, keeping the session", () => {
    const perStage = [
      { session: "overnight-session-1", usage: null, agent: "vibe" },
      { session: "review-1", usage: null, agent: "claude" },
      { session: "fix-session-blocking", usage: null, agent: "/bin/sh" },
      { session: "verify-fix-1", usage: null, agent: 7 },
    ];
    const parsed = parseLaneSessions({ issue: 106, sessions: perStage }, 106);
    expect(parsed.map((session) => session.agent)).toEqual([
      "vibe",
      "claude",
      undefined,
      undefined,
    ]);
    expect(parsed[2]).not.toHaveProperty("agent");
    expect(parsed[3]).not.toHaveProperty("agent");
  });

  it("keeps an antigravity session with its all-agents usage, no peak, and its agent", () => {
    const antigravity = [
      {
        session: "overnight-session-1",
        usage: {
          allAgents: { inputTokens: 5_000, cachedTokens: 4_000, outputTokens: 100 },
        },
        peakContext: null,
        agent: "antigravity",
      },
    ];
    expect(parseLaneSessions({ issue: 106, sessions: antigravity }, 106)).toEqual(
      antigravity,
    );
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

  it("accepts the label of a retried session next to the session it retried", () => {
    const labels = ["overnight-session-1", "overnight-session-1 retry 1", "review-2 retry 3"];
    const retried = labels.map((session) => ({ session, usage: null }));
    const parsed = parseLaneSessions({ issue: 106, sessions: retried }, 106);
    expect(parsed.map(({ session }) => session)).toEqual(labels);
  });

  it.each([
    ["a space outside the retry suffix", "review 1"],
    ["a retry suffix without a number", "review-1 retry"],
    ["a retry numbered zero", "review-1 retry 0"],
    ["a retry suffix without a label", " retry 1"],
    ["text after the retry suffix", "review-1 retry 1 x"],
  ])("rejects a session label with %s", (_, session) => {
    const bad = [{ session, usage: null }];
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

describe("parseLaneFailure", () => {
  const failedLane = (fields: Record<string, unknown>): Record<string, unknown> => ({
    issue: 106,
    state: "failed",
    agent: "vibe",
    sessions: [],
    ...fields,
  });

  it("keeps a listed cause id with its stage and stage agent", () => {
    expect(
      parseLaneFailure(failedLane({ cause: "agent-outage", stage: "fix", stageAgent: "codex" }), 106),
    ).toEqual({ cause: "agent-outage", stage: "fix", stageAgent: "codex" });
  });

  it.each([
    ["an unlisted id", "agent-exploded"],
    ["unknown", "unknown"],
    ["an inherited name", "constructor"],
    ["no text", 42],
    ["a long text", "x".repeat(10_000)],
  ])("turns %s as the cause into unknown", (_case, cause) => {
    expect(parseLaneFailure(failedLane({ cause, stage: "review" }), 106)).toEqual({
      cause: "unknown",
      stage: "review",
    });
  });

  it("drops an unknown stage and an unknown agent, keeping the cause", () => {
    expect(
      parseLaneFailure(
        failedLane({ cause: "gave-up", stage: "started", stageAgent: "/bin/sh" }),
        106,
      ),
    ).toEqual({ cause: "gave-up" });
  });

  it("reads no failure from a lane that never made its final write", () => {
    expect(parseLaneFailure(failedLane({}), 106)).toBeNull();
  });

  it("reads no failure from a done lane, even one that names a cause", () => {
    expect(
      parseLaneFailure(failedLane({ state: "done", cause: "gave-up", stage: "fix" }), 106),
    ).toBeNull();
  });

  it("reads no failure from a record for another issue or no record at all", () => {
    expect(parseLaneFailure(failedLane({ issue: 107, cause: "gave-up" }), 106)).toBeNull();
    expect(parseLaneFailure(["gave-up"], 106)).toBeNull();
    expect(parseLaneFailure(null, 106)).toBeNull();
  });
});

describe("readLaneRecord", () => {
  it("reads the sessions and the failure the lane wrote in one read", () => {
    const file = path.join(dir, "lane.json");
    writeLaneMetric(file, {
      issue: 106,
      state: "failed",
      agent: "vibe",
      cause: "blocked-step",
      stage: "implement",
      stageAgent: "claude",
      sessions,
    });

    expect(readLaneRecord(file, 106)).toEqual({
      sessions,
      failure: { cause: "blocked-step", stage: "implement", stageAgent: "claude" },
      review: null,
    });
  });

  it("keeps the failure when a session is malformed", () => {
    const file = path.join(dir, "lane.json");
    writeFileSync(
      file,
      JSON.stringify({ issue: 106, state: "failed", cause: "disk-full", sessions: [{ session: 1 }] }),
    );

    expect(readLaneRecord(file, 106)).toEqual({
      sessions: [],
      failure: { cause: "disk-full" },
      review: null,
    });
  });

  it("reads neither from a missing, oversized or symlinked file", () => {
    expect(readLaneRecord(path.join(dir, "missing.json"), 106)).toEqual({
      sessions: [],
      failure: null,
      review: null,
    });
    const big = path.join(dir, "big.json");
    writeFileSync(
      big,
      JSON.stringify({ issue: 106, state: "failed", cause: "gave-up", sessions: [], pad: "x".repeat(1024 * 1024) }),
    );
    expect(readLaneRecord(big, 106)).toEqual({ sessions: [], failure: null, review: null });
    const link = path.join(dir, "link.json");
    const target = path.join(dir, "target.json");
    writeFileSync(target, JSON.stringify({ issue: 106, state: "failed", cause: "gave-up", sessions: [] }));
    symlinkSync(target, link);
    expect(readLaneRecord(link, 106)).toEqual({ sessions: [], failure: null, review: null });
  });
});

// The correctness review raised one blocking finding that its fix applied,
// the security review raised nothing, and the review ended at the configured
// number of cycles.
const finishedReview: LaneReview = {
  cycles: 2,
  cyclesRun: 1,
  ending: "configured",
  parts: 1,
  switchedOff: ["api", "performance"],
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
};

describe("parseLaneReview", () => {
  const laneWith = (review: unknown): Record<string, unknown> => ({
    issue: 106,
    state: "done",
    agent: "vibe",
    sessions: [],
    review,
  });

  it("reads back a finished review the lane wrote", () => {
    const file = path.join(dir, "lane.json");
    writeLaneMetric(file, { issue: 106, state: "done", agent: "vibe", review: finishedReview, sessions });

    expect(readLaneRecord(file, 106).review).toEqual({
      cycles: 2,
      cyclesRun: 1,
      ending: "configured",
      parts: 1,
      switchedOff: ["api", "performance"],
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

  it("drops a turn that names an unknown perspective and keeps the others", () => {
    const review = {
      ...finishedReview,
      turns: [{ ...finishedReview.turns[0], perspective: "rm -rf /" }, finishedReview.turns[1]],
    };

    expect(parseLaneReview(laneWith(review), 106)?.turns).toEqual([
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

  it("drops a turn with a negative count and keeps the others", () => {
    const review = {
      ...finishedReview,
      turns: [finishedReview.turns[0], { ...finishedReview.turns[1], applied: -1 }],
    };

    expect(parseLaneReview(laneWith(review), 106)?.turns.map(({ perspective }) => perspective)).toEqual([
      "correctness",
    ]);
  });

  it("keeps only known switched-off ids, once each, in list order", () => {
    const review = { ...finishedReview, switchedOff: ["performance", "deploy", "api", "api"] };

    expect(parseLaneReview(laneWith(review), 106)?.switchedOff).toEqual(["api", "performance"]);
  });

  it("leaves out an unknown ending and keeps the rest of the review", () => {
    const review = { ...finishedReview, ending: "exploded" };

    expect(parseLaneReview(laneWith(review), 106)).toEqual({
      cycles: 2,
      cyclesRun: 1,
      parts: 1,
      switchedOff: ["api", "performance"],
      turns: finishedReview.turns,
    });
  });

  it("copies no key the review does not have", () => {
    const review = { ...finishedReview, note: "secret" };

    expect(parseLaneReview(laneWith(review), 106)).not.toHaveProperty("note");
  });

  it.each<[string, unknown]>([
    ["no object", ["correctness"]],
    ["cycles of 0", { ...finishedReview, cycles: 0 }],
    ["cycles run that are no whole number", { ...finishedReview, cyclesRun: 1.5 }],
    ["parts that are no number", { ...finishedReview, parts: "1" }],
    ["turns that are no list", { ...finishedReview, turns: {} }],
  ])("reads no review from a review with %s", (_case, review) => {
    expect(parseLaneReview(laneWith(review), 106)).toBeNull();
  });

  it("reads no review from a record for another issue", () => {
    expect(parseLaneReview({ ...laneWith(finishedReview), issue: 107 }, 106)).toBeNull();
  });

  it("reads no review from a lane that recorded none", () => {
    expect(parseLaneReview({ issue: 106, state: "done", agent: "vibe", sessions: [] }, 106)).toBeNull();
  });
});

describe("writeLaneMetric", () => {
  const lane = { issue: 106, state: "done" as const, agent: "vibe" as const, sessions };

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

  it("refuses a review whose turn names an unknown perspective", () => {
    const review = {
      ...finishedReview,
      turns: [{ ...finishedReview.turns[0], perspective: "deploy" }],
    };

    expect(() => writeLaneMetric(path.join(dir, "lane.json"), { ...lane, review })).toThrow(
      "metrics field review.turns[0].perspective is not a review perspective",
    );
  });
});
