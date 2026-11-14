import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  codexPeak,
  codexWindowPeak,
  copilotEventsPath,
  copilotPeak,
  forEachVibeCallInWindow,
  vibeLastTurn,
  vibeWindowPeak,
  watchClaudePeak,
} from "./peak.js";

const usageRecord = (inputTokens: unknown, initiator?: string): string =>
  JSON.stringify({
    type: "session.usage_record",
    data: { ...(initiator && { initiator }), usage: { inputTokens } },
  });

describe("copilotPeak", () => {
  let dir: string;
  let eventsPath: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "yaawn-peak-"));
    eventsPath = path.join(dir, "events.jsonl");
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("returns the largest inputTokens of main and sub-agent records", () => {
    writeFileSync(
      eventsPath,
      [
        JSON.stringify({ type: "session.start", data: {} }),
        usageRecord(40_000),
        usageRecord(130_000, "sub-agent"),
        usageRecord(90_000),
      ].join("\n") + "\n",
    );

    expect(copilotPeak(eventsPath)).toEqual({ tokens: 130_000, kind: "peak" });
  });

  it("refuses a symlink to an events log", () => {
    const target = path.join(dir, "target.jsonl");
    writeFileSync(target, usageRecord(50_000) + "\n");
    symlinkSync(target, eventsPath);

    expect(() => copilotPeak(eventsPath)).toThrow();
  });

  it("refuses a directory in place of the events log", () => {
    mkdirSync(eventsPath);

    expect(() => copilotPeak(eventsPath)).toThrow(/not a regular file/);
  });

  it("refuses a FIFO in place of the events log without blocking", () => {
    execFileSync("mkfifo", [eventsPath]);

    expect(() => copilotPeak(eventsPath)).toThrow(/not a regular file/);
  });

  it("skips a line over 1 MiB and still counts the lines after it", () => {
    const oversized = JSON.stringify({
      type: "session.usage_record",
      data: { usage: { inputTokens: 999_999 } },
      padding: "x".repeat(1024 * 1024),
    });
    writeFileSync(
      eventsPath,
      [usageRecord(10_000), oversized, usageRecord(20_000)].join("\n") + "\n",
    );

    expect(copilotPeak(eventsPath)).toEqual({ tokens: 20_000, kind: "peak" });
  });

  it("ignores non-numeric, negative and non-finite inputTokens", () => {
    writeFileSync(
      eventsPath,
      [
        usageRecord("900000"),
        usageRecord(-5),
        '{"type":"session.usage_record","data":{"usage":{"inputTokens":1e999}}}',
        usageRecord(null),
        "not json session.usage_record",
        usageRecord(7_000),
      ].join("\n"),
    );

    expect(copilotPeak(eventsPath)).toEqual({ tokens: 7_000, kind: "peak" });
  });

  it("throws when the events log is missing", () => {
    expect(() => copilotPeak(eventsPath)).toThrow();
  });

  it("throws when the events log has no usage records", () => {
    writeFileSync(
      eventsPath,
      JSON.stringify({ type: "session.start", data: {} }) + "\n",
    );

    expect(() => copilotPeak(eventsPath)).toThrow(/no usage records/);
  });
});

describe("copilotEventsPath", () => {
  const sessionId = "0f8fad5b-d9cb-469f-a165-70867728950e";

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("honours COPILOT_HOME", () => {
    vi.stubEnv("COPILOT_HOME", "/tmp/copilot-home");

    expect(copilotEventsPath(sessionId)).toBe(
      path.join("/tmp/copilot-home", "session-state", sessionId, "events.jsonl"),
    );
  });

  it("falls back to ~/.copilot without COPILOT_HOME", () => {
    vi.stubEnv("COPILOT_HOME", "");

    expect(copilotEventsPath(sessionId)).toBe(
      path.join(homedir(), ".copilot", "session-state", sessionId, "events.jsonl"),
    );
  });

  it.each([
    "",
    "../../etc",
    "not-a-uuid",
    `${sessionId}/../x`,
    `${sessionId}\n`,
  ])("rejects the non-UUID session id %j", (badId) => {
    expect(() => copilotEventsPath(badId)).toThrow(/not a UUID/);
  });
});

describe("vibeLastTurn", () => {
  let outputDir: string;
  let sessionDir: string;

  const meta = (lastTurnPromptTokens: unknown): string =>
    JSON.stringify({ stats: { last_turn_prompt_tokens: lastTurnPromptTokens } });

  const writeSubagentMeta = (id: string, content: string): void => {
    const dir = path.join(sessionDir, "subagents", id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "meta.json"), content);
  };

  beforeEach(() => {
    outputDir = mkdtempSync(path.join(tmpdir(), "yaawn-vibe-"));
    sessionDir = path.join(outputDir, "session");
    mkdirSync(sessionDir);
  });

  afterEach(() => {
    rmSync(outputDir, { recursive: true, force: true });
  });

  it("returns the largest last turn of the root and subagent metas", () => {
    writeFileSync(path.join(sessionDir, "meta.json"), meta(60_000));
    writeSubagentMeta("explore-1", meta(110_000));
    writeSubagentMeta("task-2", meta(30_000));

    expect(vibeLastTurn(outputDir)).toEqual({
      tokens: 110_000,
      kind: "lastTurn",
    });
  });

  it("uses the root meta alone when there are no subagents", () => {
    writeFileSync(path.join(sessionDir, "meta.json"), meta(45_000));

    expect(vibeLastTurn(outputDir)).toEqual({
      tokens: 45_000,
      kind: "lastTurn",
    });
  });

  it("throws when the root meta is missing", () => {
    writeSubagentMeta("explore-1", meta(110_000));

    expect(() => vibeLastTurn(outputDir)).toThrow();
  });

  it("refuses a symlink in place of the root meta", () => {
    const target = path.join(outputDir, "target.json");
    writeFileSync(target, meta(50_000));
    symlinkSync(target, path.join(sessionDir, "meta.json"));

    expect(() => vibeLastTurn(outputDir)).toThrow();
  });

  it("refuses a symlinked session directory", () => {
    const elsewhere = mkdtempSync(path.join(tmpdir(), "yaawn-vibe-elsewhere-"));
    writeFileSync(path.join(elsewhere, "meta.json"), meta(50_000));
    rmSync(sessionDir, { recursive: true });
    symlinkSync(elsewhere, sessionDir);

    try {
      expect(() => vibeLastTurn(outputDir)).toThrow();
    } finally {
      rmSync(elsewhere, { recursive: true, force: true });
    }
  });

  it("refuses a root meta over 8 MiB", () => {
    writeFileSync(
      path.join(sessionDir, "meta.json"),
      JSON.stringify({
        stats: { last_turn_prompt_tokens: 50_000 },
        padding: "x".repeat(8 * 1024 * 1024),
      }),
    );

    expect(() => vibeLastTurn(outputDir)).toThrow(/limit/);
  });

  it("throws when no meta has a valid last turn", () => {
    writeFileSync(path.join(sessionDir, "meta.json"), meta("50000"));

    expect(() => vibeLastTurn(outputDir)).toThrow(/no last turn/);
  });

  it("ignores non-numeric, negative and non-finite last turns", () => {
    writeFileSync(path.join(sessionDir, "meta.json"), meta(20_000));
    writeSubagentMeta("a", meta("900000"));
    writeSubagentMeta("b", meta(-5));
    writeSubagentMeta(
      "c",
      '{"stats":{"last_turn_prompt_tokens":1e999}}',
    );
    writeSubagentMeta("d", meta(null));

    expect(vibeLastTurn(outputDir)).toEqual({
      tokens: 20_000,
      kind: "lastTurn",
    });
  });

  it("skips unreadable or malformed subagent metas", () => {
    writeFileSync(path.join(sessionDir, "meta.json"), meta(20_000));
    writeSubagentMeta("broken", "{not json");
    mkdirSync(path.join(sessionDir, "subagents", "empty"));
    mkdirSync(path.join(sessionDir, "subagents", "dir-meta", "meta.json"), {
      recursive: true,
    });

    expect(vibeLastTurn(outputDir)).toEqual({
      tokens: 20_000,
      kind: "lastTurn",
    });
  });

  it("skips symlinked subagent directories and metas", () => {
    writeFileSync(path.join(sessionDir, "meta.json"), meta(20_000));
    const elsewhere = path.join(outputDir, "elsewhere");
    mkdirSync(elsewhere);
    writeFileSync(path.join(elsewhere, "meta.json"), meta(900_000));
    mkdirSync(path.join(sessionDir, "subagents"));
    symlinkSync(elsewhere, path.join(sessionDir, "subagents", "linked-dir"));
    mkdirSync(path.join(sessionDir, "subagents", "linked-meta"));
    symlinkSync(
      path.join(elsewhere, "meta.json"),
      path.join(sessionDir, "subagents", "linked-meta", "meta.json"),
    );

    expect(vibeLastTurn(outputDir)).toEqual({
      tokens: 20_000,
      kind: "lastTurn",
    });
  });

  it("skips subagent directories whose name is not a plain id", () => {
    writeFileSync(path.join(sessionDir, "meta.json"), meta(20_000));
    writeSubagentMeta(".hidden", meta(900_000));
    writeSubagentMeta("with space", meta(900_000));

    expect(vibeLastTurn(outputDir)).toEqual({
      tokens: 20_000,
      kind: "lastTurn",
    });
  });
});

describe("watchClaudePeak", () => {
  const assistantEvent = (
    usage: Record<string, unknown>,
    extra: Record<string, unknown> = {},
  ): string =>
    JSON.stringify({
      type: "assistant",
      message: { id: "msg_1", usage },
      parent_tool_use_id: null,
      ...extra,
    });

  const peakOf = async (
    chunks: (string | Buffer)[],
  ): Promise<ReturnType<ReturnType<typeof watchClaudePeak>>> => {
    const stream = Readable.from(chunks, { objectMode: false });
    const peak = watchClaudePeak(stream);
    await new Promise((resolve) => stream.on("end", resolve));
    await new Promise((resolve) => setImmediate(resolve));
    return peak();
  };

  it("returns the largest call of main and subagent events, cache included", async () => {
    const peak = await peakOf([
      assistantEvent({
        input_tokens: 10,
        cache_read_input_tokens: 40_000,
        cache_creation_input_tokens: 2_000,
      }) + "\n",
      assistantEvent(
        {
          input_tokens: 5,
          cache_read_input_tokens: 100_000,
          cache_creation_input_tokens: 30_000,
        },
        { parent_tool_use_id: "toolu_1" },
      ) + "\n",
      assistantEvent({ input_tokens: 1_000, cache_read_input_tokens: 50_000 }) +
        "\n",
    ]);

    expect(peak).toEqual({ tokens: 130_005, kind: "peak" });
  });

  it("does not sum repeated usage of the same message id", async () => {
    const usage = { input_tokens: 3, cache_read_input_tokens: 60_000 };
    const peak = await peakOf([
      `${assistantEvent(usage)}\n${assistantEvent(usage)}\n${assistantEvent(usage)}\n`,
    ]);

    expect(peak).toEqual({ tokens: 60_003, kind: "peak" });
  });

  it("joins a line split across chunks", async () => {
    const line = assistantEvent({ input_tokens: 70_000 });
    const peak = await peakOf([line.slice(0, 20), line.slice(20), "\n"]);

    expect(peak).toEqual({ tokens: 70_000, kind: "peak" });
  });

  it("ignores malformed lines and invalid token counts", async () => {
    const peak = await peakOf([
      [
        "not json",
        "[1,2]",
        JSON.stringify({ type: "assistant" }),
        JSON.stringify({ type: "user", message: { usage: { input_tokens: 9e9 } } }),
        assistantEvent({ input_tokens: -5, cache_read_input_tokens: 900_000 }),
        assistantEvent({ input_tokens: "900000" }),
        assistantEvent({ input_tokens: 1, cache_read_input_tokens: Infinity }),
        assistantEvent({ input_tokens: 20_000 }),
      ].join("\n") + "\n",
    ]);

    expect(peak).toEqual({ tokens: 20_000, kind: "peak" });
  });

  it("skips lines over 1 MiB and still counts later lines", async () => {
    const giant = assistantEvent(
      { input_tokens: 900_000 },
      { padding: "x".repeat(1024 * 1024) },
    );
    const peak = await peakOf([
      giant.slice(0, 600_000),
      giant.slice(600_000) + "\n",
      assistantEvent({ input_tokens: 15_000 }) + "\n",
    ]);

    expect(peak).toEqual({ tokens: 15_000, kind: "peak" });
  });

  it("counts a last line without a trailing newline", async () => {
    const peak = await peakOf([assistantEvent({ input_tokens: 42_000 })]);

    expect(peak).toEqual({ tokens: 42_000, kind: "peak" });
  });

  it("returns null when no assistant call was seen", async () => {
    const peak = await peakOf([
      JSON.stringify({ type: "system", subtype: "init" }) + "\n",
      JSON.stringify({ type: "result", usage: { input_tokens: 5 } }) + "\n",
    ]);

    expect(peak).toBeNull();
  });

  it("returns null for a null stream", () => {
    expect(watchClaudePeak(null)()).toBeNull();
  });
});

const coreInput = (
  actionId: string,
  timeMs: number,
  inputTokens: unknown,
  cachedInputTokens = 0,
): string =>
  JSON.stringify({
    type: "core_input",
    payload: {
      input: {
        command: {
          type: "completion_succeeded",
          action_id: actionId,
          result: {
            usage: {
              input_tokens: inputTokens,
              cached_input_tokens: cachedInputTokens,
              output_tokens: 1,
            },
          },
        },
        determinism: { time_unix_ms: timeMs },
      },
    },
  });

describe("forEachVibeCallInWindow", () => {
  let sessionDir: string;

  beforeEach(() => {
    sessionDir = mkdtempSync(path.join(tmpdir(), "yaawn-vibe-unified-"));
    mkdirSync(path.join(sessionDir, "journal"));
  });

  afterEach(() => {
    rmSync(sessionDir, { recursive: true, force: true });
  });

  it("reports a call journaled twice under one action_id once", () => {
    writeFileSync(
      path.join(sessionDir, "journal", "a.jsonl"),
      [coreInput("act-1", 1_000, 10), coreInput("act-2", 1_000, 20)].join("\n") + "\n",
    );
    writeFileSync(
      path.join(sessionDir, "journal", "b.jsonl"),
      coreInput("act-1", 1_000, 10) + "\n",
    );
    const actionIds: string[] = [];

    forEachVibeCallInWindow(sessionDir, new Date(0), new Date(2_000), (call) =>
      actionIds.push(call.actionId),
    );

    expect(actionIds).toEqual(["act-1", "act-2"]);
  });
});

describe("vibeWindowPeak", () => {
  let root: string;
  let sessionDir: string;
  let childDir: string;
  const from = new Date(1_000);
  const to = new Date(2_000);

  const writeJournal = (dir: string, lines: string[]): void =>
    writeFileSync(path.join(dir, "journal", "000001.jsonl"), lines.join("\n") + "\n");

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), "yaawn-vibe-peak-"));
    sessionDir = path.join(root, "parent");
    childDir = path.join(root, "child");
    mkdirSync(path.join(sessionDir, "journal"), { recursive: true });
    mkdirSync(path.join(childDir, "journal"), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("returns the largest in-window input, whose cached tokens are already included", () => {
    writeJournal(sessionDir, [
      coreInput("act-1", 1_000, 30_000, 25_000),
      coreInput("act-2", 2_000, 40_000, 39_000),
      coreInput("act-late", 2_001, 900_000),
    ]);

    expect(vibeWindowPeak([sessionDir], from, to)).toEqual({ tokens: 40_000, kind: "peak" });
  });

  it("includes the child sessions", () => {
    writeJournal(sessionDir, [coreInput("act-1", 1_500, 30_000)]);
    writeJournal(childDir, [coreInput("act-child", 1_500, 70_000)]);

    expect(vibeWindowPeak([sessionDir, childDir], from, to)).toEqual({ tokens: 70_000, kind: "peak" });
  });

  it("returns null when the window holds no call", () => {
    writeJournal(sessionDir, [coreInput("act-early", 999, 50_000)]);

    expect(vibeWindowPeak([sessionDir], from, to)).toBeNull();
  });

  it("ignores malformed lines, invalid token counts and lines over 1 MiB", () => {
    const oversized = JSON.stringify({
      ...JSON.parse(coreInput("act-giant", 1_500, 900_000)),
      padding: "x".repeat(1024 * 1024),
    });
    writeJournal(sessionDir, [
      "not json core_input",
      oversized,
      coreInput("act-negative", 1_500, -5),
      coreInput("act-text", 1_500, "900000"),
      coreInput("act-1", 1_500, 20_000),
    ]);

    expect(vibeWindowPeak([sessionDir], from, to)).toEqual({ tokens: 20_000, kind: "peak" });
  });

  it("throws when a session's journal folder is a symlink", () => {
    rmSync(path.join(childDir, "journal"), { recursive: true });
    symlinkSync(path.join(sessionDir, "journal"), path.join(childDir, "journal"));

    expect(() => vibeWindowPeak([sessionDir, childDir], from, to)).toThrow(/not a directory/);
  });
});

const codexTokenCount = (timestamp: string, inputTokens: unknown): string =>
  JSON.stringify({
    timestamp,
    type: "event_msg",
    payload: {
      type: "token_count",
      info: {
        total_token_usage: { input_tokens: 1, cached_input_tokens: 0, output_tokens: 1 },
        last_token_usage: { input_tokens: inputTokens, cached_input_tokens: 0, output_tokens: 1 },
      },
    },
  });

describe("codexPeak", () => {
  let dir: string;
  let rolloutPath: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "yaawn-codex-peak-"));
    rolloutPath = path.join(dir, "rollout.jsonl");
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("returns the largest single call's input, cached tokens included", () => {
    writeFileSync(
      rolloutPath,
      [
        JSON.stringify({ type: "session_meta", payload: { cwd: "/work" } }),
        codexTokenCount("2026-11-14T10:01:00.000Z", 40_000),
        codexTokenCount("2026-11-14T10:02:00.000Z", 130_000),
        codexTokenCount("2026-11-14T10:03:00.000Z", -5),
        codexTokenCount("2026-11-14T10:04:00.000Z", 90_000),
      ].join("\n") + "\n",
    );

    expect(codexPeak(rolloutPath)).toEqual({ tokens: 130_000, kind: "peak" });
  });

  it("throws when the rollout has no token_count event", () => {
    writeFileSync(rolloutPath, JSON.stringify({ type: "session_meta", payload: {} }) + "\n");

    expect(() => codexPeak(rolloutPath)).toThrow(/no token_count events/);
  });

  it("takes only the calls in the window for a step's peak", () => {
    writeFileSync(
      rolloutPath,
      [
        codexTokenCount("2026-11-14T09:59:59.999Z", 900_000),
        codexTokenCount("2026-11-14T10:01:00.000Z", 40_000),
        codexTokenCount("2026-11-14T10:05:00.001Z", 800_000),
      ].join("\n") + "\n",
    );

    expect(
      codexWindowPeak(
        rolloutPath,
        new Date("2026-11-14T10:00:00.000Z"),
        new Date("2026-11-14T10:05:00.000Z"),
      ),
    ).toEqual({ tokens: 40_000, kind: "peak" });
  });
});
