import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type StepContext,
  detectAgent,
  finishStep,
  newestClaudeSession,
  newestCopilotSession,
  parseStepCommand,
  runStepUsage,
  startStep,
} from "./step-usage.js";

const sessionId = "0f8fad5b-d9cb-469f-a165-70867728950e";
const startedAt = new Date("2026-11-07T10:00:00.000Z");
const finishedAt = new Date("2026-11-07T10:05:00.000Z");

const usageRecord = (
  timestamp: string,
  usage: { input: number; cached: number; output: number },
  initiator = "agent",
): string =>
  JSON.stringify({
    type: "session.usage_record",
    timestamp,
    data: {
      usage: {
        inputTokens: usage.input,
        cacheReadTokens: usage.cached,
        outputTokens: usage.output,
        initiator,
      },
    },
  });

let dir: string;
let mainCopy: string;
let worktree: string;
let copilotHome: string;
let claudeHome: string;
let vibeHome: string;
let eventsPath: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "yaawn-step-usage-"));
  mainCopy = path.join(dir, "main");
  worktree = path.join(dir, "yaawn-115-worktree");
  copilotHome = path.join(dir, "copilot");
  claudeHome = path.join(dir, "claude");
  vibeHome = path.join(dir, "vibe");
  mkdirSync(mainCopy);
  mkdirSync(worktree);
  const sessionDir = path.join(copilotHome, "session-state", sessionId);
  mkdirSync(sessionDir, { recursive: true });
  eventsPath = path.join(sessionDir, "events.jsonl");
  writeFileSync(eventsPath, "");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const context = (now: Date, issueWorktree: string | null = worktree): StepContext => ({
  mainCopy,
  copilotHome,
  claudeHome,
  vibeHome,
  now,
  issueWorktree: () => Promise.resolve(issueWorktree),
});

describe("step usage", () => {
  it("logs a Copilot step's usage from its start marker to its finish, main agent and subagents together", async () => {
    startStep("create", context(startedAt));
    writeFileSync(
      eventsPath,
      [
        usageRecord("2026-11-07T09:59:59.000Z", { input: 900, cached: 900, output: 900 }),
        usageRecord("2026-11-07T10:01:00.000Z", { input: 1_000, cached: 400, output: 50 }, "user"),
        usageRecord("2026-11-07T10:02:00.000Z", { input: 3_000, cached: 2_000, output: 70 }),
        usageRecord("2026-11-07T10:06:00.000Z", { input: 800, cached: 800, output: 800 }),
      ].join("\n") + "\n",
    );

    await finishStep("create", 115, context(finishedAt));

    const log = readFileSync(
      path.join(worktree, ".yaawn", "metrics", "runs", "yaawn-115.jsonl"),
      "utf-8",
    );
    expect(existsSync(path.join(mainCopy, ".yaawn", "metrics", "runs", "yaawn-115.jsonl"))).toBe(false);
    expect(log.trim().split("\n").map((line) => JSON.parse(line))).toEqual([
      {
        timestamp: finishedAt.toISOString(),
        issue: 115,
        step: "create",
        state: "done",
        agent: "copilot",
        durationMs: 300_000,
        sessions: [
          {
            session: "create",
            usage: {
              allAgents: { inputTokens: 4_000, cachedTokens: 2_400, outputTokens: 120 },
            },
            peakContext: { tokens: 3_000, kind: "peak" },
            durationMs: 300_000,
          },
        ],
      },
    ]);
    const markersDir = path.join(mainCopy, ".yaawn", "metrics", "step-markers");
    expect(existsSync(markersDir) ? readdirSync(markersDir) : []).toEqual([]);
  });
});

const logPath = (): string =>
  path.join(worktree, ".yaawn", "metrics", "runs", "yaawn-115.jsonl");

const markers = (): string[] => {
  const markersDir = path.join(mainCopy, ".yaawn", "metrics", "step-markers");
  return existsSync(markersDir) ? readdirSync(markersDir) : [];
};

const loggedLines = (): unknown[] =>
  existsSync(logPath())
    ? readFileSync(logPath(), "utf-8").trim().split("\n").map((line) => JSON.parse(line))
    : [];

const oneRecordInWindow = (): void =>
  writeFileSync(
    eventsPath,
    `${usageRecord("2026-11-07T10:01:00.000Z", { input: 1_000, cached: 400, output: 50 })}\n`,
  );

describe("step usage hardening", () => {
  it("records nothing when the step has no start marker", async () => {
    oneRecordInWindow();

    expect(await finishStep("save", 115, context(finishedAt))).toBeNull();

    expect(loggedLines()).toEqual([]);
  });

  it("records nothing on a second finish without a new start", async () => {
    startStep("save", context(startedAt));
    oneRecordInWindow();
    await finishStep("save", 115, context(finishedAt));

    expect(await finishStep("save", 115, context(finishedAt))).toBeNull();

    expect(loggedLines()).toHaveLength(1);
  });

  it("counts from the newest start when a stale marker is left behind", async () => {
    startStep("verify", context(new Date("2026-11-06T08:00:00.000Z")));
    startStep("verify", context(startedAt));
    writeFileSync(
      eventsPath,
      [
        usageRecord("2026-11-06T09:00:00.000Z", { input: 900, cached: 900, output: 900 }),
        usageRecord("2026-11-07T10:01:00.000Z", { input: 1_000, cached: 400, output: 50 }),
      ].join("\n") + "\n",
    );

    const record = await finishStep("verify", 115, context(finishedAt));

    expect(record?.durationMs).toBe(300_000);
    expect(record?.sessions[0]?.usage).toEqual({
      allAgents: { inputTokens: 1_000, cachedTokens: 400, outputTokens: 50 },
    });
  });

  it("logs no data and skips malformed lines when the window holds no usable record", async () => {
    startStep("prepare", context(startedAt));
    writeFileSync(
      eventsPath,
      [
        "not json",
        '{"type":"session.usage_record","timestamp":"2026-11-07T10:01:00.000Z","data":{"usage":{"inputTokens":-5,"outputTokens":"many"}}}',
        '{"type":"session.usage_record","timestamp":"garbage","data":{"usage":{"inputTokens":5,"outputTokens":5}}}',
      ].join("\n") + "\n",
    );

    const record = await finishStep("prepare", 115, context(finishedAt));

    expect(record?.sessions[0]).toMatchObject({ usage: null, peakContext: null });
    expect(loggedLines()).toHaveLength(1);
  });

  it("records nothing without an issue and still clears the marker", async () => {
    startStep("prepare", context(startedAt));
    oneRecordInWindow();

    expect(await finishStep("prepare", undefined, context(finishedAt))).toBeNull();

    expect(loggedLines()).toEqual([]);
    expect(markers()).toEqual([]);
  });

  it("records nothing when the issue has no worktree and still clears the marker", async () => {
    startStep("verify", context(startedAt));
    oneRecordInWindow();

    expect(await finishStep("verify", 115, context(finishedAt, null))).toBeNull();

    expect(loggedLines()).toEqual([]);
    expect(markers()).toEqual([]);
  });

  it.skipIf(process.getuid?.() === 0)(
    "logs no data and warns when the session log cannot be read",
    async () => {
      const stderr = vi.spyOn(console, "error").mockImplementation(() => {});
      startStep("create", context(startedAt));
      oneRecordInWindow();
      chmodSync(eventsPath, 0o000);

      const record = await finishStep("create", 115, context(finishedAt));

      expect(record?.sessions[0]).toMatchObject({ usage: null, peakContext: null });
      expect(loggedLines()).toHaveLength(1);
      expect(stderr).toHaveBeenCalledWith(
        expect.stringMatching(/^step-usage: could not read the Copilot usage .*no data$/),
      );
      stderr.mockRestore();
    },
  );

  it("logs no data and warns when no session log is found", async () => {
    const stderr = vi.spyOn(console, "error").mockImplementation(() => {});
    rmSync(copilotHome, { recursive: true });
    startStep("create", context(startedAt));

    const record = await finishStep("create", 115, context(finishedAt));

    expect(record?.sessions[0]).toMatchObject({ usage: null, peakContext: null });
    expect(stderr).toHaveBeenCalledWith(
      "step-usage: no Copilot, Claude or Vibe session log found; recorded as no data",
    );
    stderr.mockRestore();
  },
  );

  it("ignores session directories that are not UUIDs", async () => {
    const planted = path.join(copilotHome, "session-state", "..evil");
    mkdirSync(planted);
    writeFileSync(path.join(planted, "events.jsonl"), "");
    utimesSync(eventsPath, new Date(0), new Date(0));

    expect(newestCopilotSession(copilotHome)?.sessionId).toBe(sessionId);
  });

  it("ignores a session whose events log is a symlink", async () => {
    const target = path.join(dir, "elsewhere.jsonl");
    writeFileSync(target, "");
    rmSync(eventsPath);
    symlinkSync(target, eventsPath);

    expect(newestCopilotSession(copilotHome)).toBeNull();
  });

  it("refuses to write a marker through a symlinked marker file", async () => {
    const outside = path.join(dir, "outside.json");
    writeFileSync(outside, "keep");
    const markers = path.join(mainCopy, ".yaawn", "metrics", "step-markers");
    mkdirSync(markers, { recursive: true });
    symlinkSync(outside, path.join(markers, `copilot-${sessionId}-save.json`));

    expect(() => startStep("save", context(startedAt))).toThrow();

    expect(readFileSync(outside, "utf-8")).toBe("keep");
  });

  it("refuses to write a marker into a symlinked marker folder", async () => {
    const outside = path.join(dir, "outside");
    mkdirSync(outside);
    mkdirSync(path.join(mainCopy, ".yaawn", "metrics"), { recursive: true });
    symlinkSync(outside, path.join(mainCopy, ".yaawn", "metrics", "step-markers"));

    expect(() => startStep("save", context(startedAt))).toThrow();

    expect(readdirSync(outside)).toEqual([]);
  });

  it("refuses to append through a symlinked log and still clears the marker", async () => {
    const outside = path.join(dir, "outside.jsonl");
    writeFileSync(outside, "");
    startStep("save", context(startedAt));
    oneRecordInWindow();
    mkdirSync(path.dirname(logPath()), { recursive: true });
    symlinkSync(outside, logPath());

    await expect(finishStep("save", 115, context(finishedAt))).rejects.toThrow();

    expect(readFileSync(outside, "utf-8")).toBe("");
    expect(await finishStep("save", 115, context(finishedAt))).toBeNull();
  });

  it.each([
    [["begin", "save"]],
    [["start", "implement"]],
    [["start", "save", "--issue", "5"]],
    [["finish", "save", "--issue", "0"]],
    [["finish", "save", "--issue", "-3"]],
    [["finish", "save", "--issue", "1e3"]],
    [["finish", "save", "--issue", "../5"]],
    [["finish", "save", "--issue"]],
    [["finish", "save", "--issue", "5", "6"]],
  ])("rejects the command %j", (args) => {
    expect(() => parseStepCommand(args)).toThrow();
  });

  it("parses a finish with an issue", async () => {
    expect(parseStepCommand(["finish", "verify", "--issue", "115"])).toEqual({
      command: "finish",
      step: "verify",
      issue: 115,
    });
  });

  it("never throws from the command line, even on invalid input or a failing write", async () => {
    const stderr = vi.spyOn(console, "error").mockImplementation(() => {});
    startStep("save", context(startedAt));
    mkdirSync(path.dirname(logPath()), { recursive: true });
    symlinkSync(path.join(dir, "outside.jsonl"), logPath());

    await expect(runStepUsage(["finish", "save", "--issue", "x"], () => context(finishedAt))).resolves.toBeUndefined();
    await expect(runStepUsage(["finish", "save", "--issue", "115"], () => context(finishedAt))).resolves.toBeUndefined();

    expect(stderr).toHaveBeenCalledTimes(2);
    expect(existsSync(path.join(dir, "outside.jsonl"))).toBe(false);
    stderr.mockRestore();
  });
});

const claudeSessionId = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

const claudeMessage = (
  timestamp: string,
  id: string,
  usage: { input: number; creation: number; read: number; output: number },
  isSidechain = false,
): string =>
  JSON.stringify({
    type: "assistant",
    timestamp,
    isSidechain,
    message: {
      id,
      content: [{ type: "text", text: "never logged" }],
      usage: {
        input_tokens: usage.input,
        cache_creation_input_tokens: usage.creation,
        cache_read_input_tokens: usage.read,
        output_tokens: usage.output,
      },
    },
  });

const claudeProject = (): string => {
  const project = path.join(claudeHome, "projects", "-Users-dev-yaawn");
  mkdirSync(project, { recursive: true });
  return project;
};

const vibeSession = (stats: unknown): string => {
  const sessionDir = path.join(vibeHome, "logs", "session", "session_20261107_100000_ab12");
  mkdirSync(sessionDir, { recursive: true });
  writeFileSync(path.join(sessionDir, "meta.json"), JSON.stringify({ stats }));
  return sessionDir;
};

const markerNames = (): string[] =>
  readdirSync(path.join(mainCopy, ".yaawn", "metrics", "step-markers"));

describe("step usage for Claude and Vibe", () => {
  beforeEach(() => {
    utimesSync(eventsPath, new Date(0), new Date(0));
  });

  it("logs a Claude step's usage over the window, each message once, subagent transcripts included", async () => {
    const project = claudeProject();
    const transcript = path.join(project, `${claudeSessionId}.jsonl`);
    writeFileSync(transcript, "");
    startStep("create", context(startedAt));
    expect(markerNames()).toEqual([`claude-${claudeSessionId}-create.json`]);
    writeFileSync(
      transcript,
      [
        claudeMessage("2026-11-07T09:59:00.000Z", "msg_old", { input: 9, creation: 9, read: 9, output: 9 }),
        claudeMessage("2026-11-07T10:01:00.000Z", "msg_1", { input: 10, creation: 100, read: 1_000, output: 5 }),
        claudeMessage("2026-11-07T10:01:00.000Z", "msg_1", { input: 10, creation: 100, read: 1_000, output: 5 }),
        claudeMessage("2026-11-07T10:02:00.000Z", "msg_2", { input: 20, creation: 0, read: 3_000, output: 7 }, true),
        claudeMessage("2026-11-07T10:06:00.000Z", "msg_new", { input: 9, creation: 9, read: 9, output: 9 }),
      ].join("\n") + "\n",
    );
    const subagents = path.join(project, claudeSessionId, "subagents");
    mkdirSync(subagents, { recursive: true });
    writeFileSync(
      path.join(subagents, "agent-a1.jsonl"),
      [
        claudeMessage("2026-11-07T10:02:00.000Z", "msg_2", { input: 20, creation: 0, read: 3_000, output: 7 }, true),
        claudeMessage("2026-11-07T10:03:00.000Z", "msg_3", { input: 30, creation: 200, read: 500, output: 11 }, true),
      ].join("\n") + "\n",
    );

    const record = await finishStep("create", 115, context(finishedAt));

    expect(record).toMatchObject({ agent: "claude", step: "create", issue: 115 });
    expect(record?.sessions[0]).toEqual({
      session: "create",
      usage: {
        allAgents: { inputTokens: 4_860, cachedTokens: 4_500, outputTokens: 23 },
      },
      peakContext: { tokens: 3_020, kind: "peak" },
      durationMs: 300_000,
    });
    expect(readFileSync(logPath(), "utf-8")).not.toContain("never logged");
  });

  it("logs a Vibe step with no usage and the peak from the session meta", async () => {
    vibeSession({ last_turn_prompt_tokens: 12_345 });
    startStep("verify", context(startedAt));
    expect(markerNames()).toEqual(["vibe-verify.json"]);

    const record = await finishStep("verify", 115, context(finishedAt));

    expect(record).toMatchObject({ agent: "vibe", durationMs: 300_000 });
    expect(record?.sessions[0]).toMatchObject({
      usage: null,
      peakContext: { tokens: 12_345, kind: "lastTurn" },
    });
  });

  it("detects the agent from the newest session, then the settings, then unknown", async () => {
    writeFileSync(path.join(claudeProject(), `${claudeSessionId}.jsonl`), "");
    expect(detectAgent(context(finishedAt))).toBe("claude");

    rmSync(claudeHome, { recursive: true });
    rmSync(copilotHome, { recursive: true });
    mkdirSync(path.join(mainCopy, ".yaawn"), { recursive: true });
    const settings = path.join(mainCopy, ".yaawn", "yaawn-settings.json");
    writeFileSync(settings, JSON.stringify({ agent: "vibe" }));
    expect(detectAgent(context(finishedAt))).toBe("vibe");

    writeFileSync(settings, JSON.stringify({ agent: "../bash" }));
    expect(detectAgent(context(finishedAt))).toBe("unknown");
  });

  it("ignores a symlinked or non-UUID Claude transcript", async () => {
    const project = claudeProject();
    const outside = path.join(dir, "outside.jsonl");
    writeFileSync(outside, "");
    symlinkSync(outside, path.join(project, `${claudeSessionId}.jsonl`));
    writeFileSync(path.join(project, "not-a-uuid.jsonl"), "");

    expect(newestClaudeSession(claudeHome)).toBeNull();
  });
});
