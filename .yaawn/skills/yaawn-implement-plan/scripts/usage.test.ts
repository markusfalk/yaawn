import {
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { TokenCount } from "../../../lib/yaawn-tokens.js";
import {
  claudeUsage,
  copilotUsage,
  readSessionUsage,
  sessionUsageBlock,
  usageBlock,
  vibeUsage,
  watchResultEvent,
} from "./usage.js";

const copilotAgent = (
  usage: Record<string, number>,
): { modelMetrics: Record<string, { usage: Record<string, number> }> } => ({
  modelMetrics: { model: { usage } },
});

const copilotReport = {
  totalNanoAiu: 292_699_500,
  agentMetrics: {
    main: copilotAgent({
      inputTokens: 54_763,
      outputTokens: 155,
      cacheReadTokens: 44_642,
    }),
    "subagent-1": copilotAgent({ inputTokens: 4_529, outputTokens: 5 }),
    "subagent-2": copilotAgent({
      inputTokens: 1_000,
      outputTokens: 20,
      cacheReadTokens: 400,
    }),
  },
};

const claudeResult = {
  type: "result",
  total_cost_usd: 0.5,
  usage: {
    input_tokens: 100,
    output_tokens: 40,
    cache_read_input_tokens: 2_000,
    cache_creation_input_tokens: 300,
  },
  modelUsage: {
    opus: {
      inputTokens: 100,
      outputTokens: 40,
      cacheReadInputTokens: 2_000,
      cacheCreationInputTokens: 300,
    },
    haiku: { inputTokens: 10, outputTokens: 5, cacheReadInputTokens: 50 },
  },
};

const vibeExport = {
  usage: { input_tokens: 7_529, output_tokens: 3, cached_input_tokens: 2_304 },
  cost_usd: 0.0079,
};

const tokens = (
  inputTokens: number,
  cachedTokens: number,
  outputTokens: number,
): TokenCount => ({ inputTokens, cachedTokens, outputTokens });

describe("copilotUsage", () => {
  it("splits the main agent from the summed subagents", () => {
    expect(copilotUsage(copilotReport)).toEqual({
      mainAgent: tokens(54_763, 44_642, 155),
      subagents: tokens(5_529, 400, 25),
    });
  });

  it("counts zero tokens for a session without API calls", () => {
    expect(copilotUsage({ agentMetrics: {} })).toEqual({
      mainAgent: tokens(0, 0, 0),
      subagents: tokens(0, 0, 0),
    });
  });

  it("throws on a token count that is not a number", () => {
    expect(() =>
      copilotUsage({
        agentMetrics: { main: copilotAgent({ outputTokens: 1 }) },
      }),
    ).toThrow("inputTokens is not a non-negative number");
  });
});

describe("claudeUsage", () => {
  it("takes the main agent from usage and the subagents from the rest of modelUsage", () => {
    expect(claudeUsage(claudeResult)).toEqual({
      mainAgent: tokens(2_400, 2_000, 40),
      subagents: tokens(60, 50, 5),
    });
  });
});

describe("vibeUsage", () => {
  it("reads one total for all agents from export.json", () => {
    expect(vibeUsage(vibeExport)).toEqual({
      allAgents: tokens(7_529, 2_304, 3),
    });
  });
});

describe("watchResultEvent", () => {
  it("keeps the last result event and ignores other lines", async () => {
    const stream = new PassThrough();
    const resultEvent = watchResultEvent(stream);
    stream.end(
      [
        '{"type":"assistant"}',
        '{"type":"result","num_turns":1}',
        'not json "type":"result"',
      ].join("\n"),
    );
    await new Promise((resolve) => setImmediate(resolve));
    expect(resultEvent()).toEqual({ type: "result", num_turns: 1 });
  });
});

describe("readSessionUsage", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "yaawn-usage-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("reads Copilot's usage file", () => {
    const file = path.join(dir, "usage.json");
    writeFileSync(file, JSON.stringify(copilotReport));
    expect(readSessionUsage("copilot", file, null)).toEqual(
      copilotUsage(copilotReport),
    );
  });

  it("reads export.json inside Vibe's output directory", () => {
    mkdirSync(path.join(dir, "out"));
    writeFileSync(
      path.join(dir, "out", "export.json"),
      JSON.stringify(vibeExport),
    );
    expect(readSessionUsage("vibe", path.join(dir, "out"), null)).toEqual(
      vibeUsage(vibeExport),
    );
  });

  it("never follows a symlink at the usage path", () => {
    const target = path.join(dir, "real.json");
    writeFileSync(target, JSON.stringify(copilotReport));
    symlinkSync(target, path.join(dir, "usage.json"));
    expect(() =>
      readSessionUsage("copilot", path.join(dir, "usage.json"), null),
    ).toThrow();
  });

  it("throws when Claude printed no result event", () => {
    expect(() => readSessionUsage("claude", dir, null)).toThrow(
      "no result event on stdout",
    );
  });
});

const codexUsage = (input: number, cached: number, output: number) => ({
  input_tokens: input,
  cached_input_tokens: cached,
  output_tokens: output,
  reasoning_output_tokens: 0,
  total_tokens: input + output,
});

const codexTokenCount = (
  last: ReturnType<typeof codexUsage>,
  total: ReturnType<typeof codexUsage>,
): string =>
  JSON.stringify({
    timestamp: "2026-11-14T09:10:00.000Z",
    type: "event_msg",
    payload: {
      type: "token_count",
      info: { total_token_usage: total, last_token_usage: last },
      rate_limits: null,
    },
  });

const pad = (value: number): string => String(value).padStart(2, "0");

describe("readSessionUsage for Codex", () => {
  const rolloutIds = [
    "0f8fad5b-d9cb-469f-a165-70867728950e",
    "1a9fbe6c-eadc-4a7f-b276-81978839a61f",
  ];
  const startedAt = new Date(2026, 10, 14, 10, 0, 0);
  const now = new Date(2026, 10, 14, 10, 30, 0);
  let dir: string;
  let codexHome: string;
  let worktree: string;

  // Codex files a rollout under sessions/YYYY/MM/DD in local time.
  const writeRollout = (
    id: string,
    at: Date,
    cwd: string,
    lines: string[],
  ): string => {
    const day = path.join(
      codexHome,
      "sessions",
      String(at.getFullYear()),
      pad(at.getMonth() + 1),
      pad(at.getDate()),
    );
    mkdirSync(day, { recursive: true });
    const stamp = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}-${pad(at.getMinutes())}-${pad(at.getSeconds())}`;
    const file = path.join(day, `rollout-${stamp}-${id}.jsonl`);
    const meta = JSON.stringify({
      timestamp: at.toISOString(),
      type: "session_meta",
      payload: { id, timestamp: at.toISOString(), cwd, originator: "codex_exec" },
    });
    writeFileSync(file, [meta, ...lines].join("\n") + "\n");
    return file;
  };

  const context = () => ({
    codexHome,
    workingDirectory: worktree,
    startedAt,
    now,
  });

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "yaawn-codex-usage-"));
    codexHome = path.join(dir, "codex");
    worktree = path.join(dir, "yaawn-134-worktree");
    mkdirSync(worktree);
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("sums the token usage of the rollout the session started in its working directory", () => {
    writeRollout(rolloutIds[0], new Date(2026, 10, 14, 10, 0, 2), worktree, [
      codexTokenCount(codexUsage(1_000, 400, 50), codexUsage(1_000, 400, 50)),
      codexTokenCount(codexUsage(3_000, 2_000, 70), codexUsage(4_000, 2_400, 120)),
    ]);

    expect(readSessionUsage("codex", "", null, context())).toEqual({
      allAgents: tokens(4_000, 2_400, 120),
    });
  });

  it("never reads a parallel lane's rollout from another worktree, even a newer one", () => {
    const otherWorktree = path.join(dir, "yaawn-135-worktree");
    mkdirSync(otherWorktree);
    writeRollout(rolloutIds[0], new Date(2026, 10, 14, 10, 0, 2), worktree, [
      codexTokenCount(codexUsage(1_000, 400, 50), codexUsage(1_000, 400, 50)),
    ]);
    writeRollout(rolloutIds[1], new Date(2026, 10, 14, 10, 5, 0), otherWorktree, [
      codexTokenCount(codexUsage(9_000, 9, 9), codexUsage(9_000, 9, 9)),
    ]);

    expect(readSessionUsage("codex", "", null, context())).toEqual({
      allAgents: tokens(1_000, 400, 50),
    });
  });

  it("throws when only a rollout from before the session's start is found", () => {
    writeRollout(rolloutIds[0], new Date(2026, 10, 14, 9, 0, 0), worktree, [
      codexTokenCount(codexUsage(1_000, 400, 50), codexUsage(1_000, 400, 50)),
    ]);

    expect(() => readSessionUsage("codex", "", null, context())).toThrow(
      "no Codex rollout",
    );
  });

  it("never reads a symlinked rollout", () => {
    const real = writeRollout(rolloutIds[0], new Date(2026, 10, 14, 10, 0, 2), worktree, [
      codexTokenCount(codexUsage(1_000, 400, 50), codexUsage(1_000, 400, 50)),
    ]);
    const outside = path.join(dir, "outside.jsonl");
    renameSync(real, outside);
    symlinkSync(outside, real);

    expect(() => readSessionUsage("codex", "", null, context())).toThrow(
      "no Codex rollout",
    );
  });

  it("throws naming the file, not its content, on an unparsable token_count line", () => {
    const rollout = writeRollout(rolloutIds[0], new Date(2026, 10, 14, 10, 0, 2), worktree, [
      '{"type":"event_msg","payload":{"type":"token_count","secret prompt',
    ]);

    expect(() => readSessionUsage("codex", "", null, context())).toThrow(
      `${rollout} has a token_count line that is not valid JSON`,
    );
  });
});

describe("usageBlock", () => {
  const split = {
    mainAgent: tokens(1_000, 500, 100),
    subagents: tokens(58_000, 0, 60),
  };

  it("is null when no session ran", () => {
    expect(usageBlock("tokens", [])).toBeNull();
  });

  it("lists the main agent and the subagents separately, summed over sessions", () => {
    expect(usageBlock("tokens", [split, split])).toBe(
      [
        "tokens:",
        "- main agent: 2K input (1K cached), 200 output",
        "- subagents: 116K input (0 cached), 120 output",
      ].join("\n"),
    );
  });

  it("lists one all-agents line when a session reported no split", () => {
    expect(
      usageBlock("tokens", [split, { allAgents: tokens(1_000, 0, 40) }]),
    ).toBe(
      "tokens:\n- all agents: 60K input (500 cached), 200 output (no subagent split reported)",
    );
  });

  it("notes sessions that reported no usage", () => {
    expect(usageBlock("run tokens", [split, null])).toBe(
      [
        "run tokens:",
        "- main agent: 1K input (500 cached), 100 output",
        "- subagents: 58K input (0 cached), 60 output",
        "- 1 of 2 sessions reported no usage",
      ].join("\n"),
    );
  });

  it("says so when no session reported usage", () => {
    expect(usageBlock("tokens", [null, null])).toBe(
      "tokens:\n- 2 of 2 sessions reported no usage",
    );
  });
});

describe("sessionUsageBlock", () => {
  const split = {
    mainAgent: tokens(1_000, 500, 100),
    subagents: tokens(58_000, 0, 60),
  };

  it("is null when no session ran", () => {
    expect(sessionUsageBlock("tokens", [])).toBeNull();
  });

  it("lists one named entry per session in run order, then the summed total", () => {
    expect(
      sessionUsageBlock("tokens", [
        { session: "overnight-session-1", usage: split },
        { session: "review-1", usage: split },
      ]),
    ).toBe(
      [
        "tokens:",
        "- overnight-session-1:",
        "  - main agent: 1K input (500 cached), 100 output",
        "  - subagents: 58K input (0 cached), 60 output",
        "- review-1:",
        "  - main agent: 1K input (500 cached), 100 output",
        "  - subagents: 58K input (0 cached), 60 output",
        "- total:",
        "  - main agent: 2K input (1K cached), 200 output",
        "  - subagents: 116K input (0 cached), 120 output",
      ].join("\n"),
    );
  });

  it("marks a session that reported no usage and counts it in the total", () => {
    expect(
      sessionUsageBlock("tokens", [
        { session: "overnight-session-1", usage: split },
        { session: "fix-session-blocking", usage: null },
      ]),
    ).toBe(
      [
        "tokens:",
        "- overnight-session-1:",
        "  - main agent: 1K input (500 cached), 100 output",
        "  - subagents: 58K input (0 cached), 60 output",
        "- fix-session-blocking: no usage reported",
        "- total:",
        "  - main agent: 1K input (500 cached), 100 output",
        "  - subagents: 58K input (0 cached), 60 output",
        "  - 1 of 2 sessions reported no usage",
      ].join("\n"),
    );
  });

  it("totals all agents when a session reported no subagent split", () => {
    expect(
      sessionUsageBlock("tokens", [
        { session: "overnight-session-1", usage: split },
        { session: "summarize", usage: { allAgents: tokens(1_000, 0, 40) } },
      ]),
    ).toBe(
      [
        "tokens:",
        "- overnight-session-1:",
        "  - main agent: 1K input (500 cached), 100 output",
        "  - subagents: 58K input (0 cached), 60 output",
        "- summarize:",
        "  - all agents: 1K input (0 cached), 40 output (no subagent split reported)",
        "- total:",
        "  - all agents: 60K input (500 cached), 200 output (no subagent split reported)",
      ].join("\n"),
    );
  });

  it("says so in the total when no session reported usage", () => {
    expect(
      sessionUsageBlock("tokens", [
        { session: "overnight-session-1", usage: null },
        { session: "review-1", usage: null },
      ]),
    ).toBe(
      [
        "tokens:",
        "- overnight-session-1: no usage reported",
        "- review-1: no usage reported",
        "- total:",
        "  - 2 of 2 sessions reported no usage",
      ].join("\n"),
    );
  });

  it("leaves the lane's run tokens a single total without session entries", () => {
    const sessions = [
      { session: "overnight-session-1", usage: split },
      { session: "review-1", usage: split },
    ];

    expect(
      usageBlock(
        "run tokens",
        sessions.map((named) => named.usage),
      ),
    ).toBe(
      [
        "run tokens:",
        "- main agent: 2K input (1K cached), 200 output",
        "- subagents: 116K input (0 cached), 120 output",
      ].join("\n"),
    );
  });
});
