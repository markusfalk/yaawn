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
  agentHomes,
  detectAgent,
  finishStep,
  newestClaudeSession,
  newestCodexSession,
  newestCopilotSession,
  newestVibeSession,
  parseStepCommand,
  runStepUsage,
  startStep,
} from "./step-usage.js";
import {
  committedFiles,
  gitIn,
  head,
  initGitRepo,
  initRemote,
  lastMessage,
  pushedHead,
  warnings,
} from "./temp-git.fixture.js";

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
let codexHome: string;
let eventsPath: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "yaawn-step-usage-"));
  mainCopy = path.join(dir, "main");
  worktree = path.join(dir, "yaawn-115-worktree");
  copilotHome = path.join(dir, "copilot");
  claudeHome = path.join(dir, "claude");
  vibeHome = path.join(dir, "vibe");
  codexHome = path.join(dir, "codex");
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
  codexHome,
  now,
  issueWorktree: () => Promise.resolve(issueWorktree),
});

describe("step usage", () => {
  it("logs a Copilot step's usage from its start marker to its finish, main agent and subagents together", async () => {
    startStep("design", context(startedAt));
    writeFileSync(
      eventsPath,
      [
        usageRecord("2026-11-07T09:59:59.000Z", { input: 900, cached: 900, output: 900 }),
        usageRecord("2026-11-07T10:01:00.000Z", { input: 1_000, cached: 400, output: 50 }, "user"),
        usageRecord("2026-11-07T10:02:00.000Z", { input: 3_000, cached: 2_000, output: 70 }),
        usageRecord("2026-11-07T10:06:00.000Z", { input: 800, cached: 800, output: 800 }),
      ].join("\n") + "\n",
    );

    await finishStep("design", 115, context(finishedAt));

    const log = readFileSync(
      path.join(worktree, ".yaawn", "metrics", "runs", "yaawn-115.jsonl"),
      "utf-8",
    );
    expect(existsSync(path.join(mainCopy, ".yaawn", "metrics", "runs", "yaawn-115.jsonl"))).toBe(false);
    expect(log.trim().split("\n").map((line) => JSON.parse(line))).toEqual([
      {
        timestamp: finishedAt.toISOString(),
        issue: 115,
        step: "design",
        state: "done",
        agent: "copilot",
        durationMs: 300_000,
        sessions: [
          {
            session: "design",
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

// A second Copilot session whose log changed after the first one's: from
// now on it is the newest agent session on the machine.
const newerCopilotSession = (): void => {
  utimesSync(eventsPath, new Date(0), new Date(0));
  const newerDir = path.join(
    copilotHome,
    "session-state",
    "9b7e6a5f-4d3c-4b2a-8f1e-d9c8b7a69584",
  );
  mkdirSync(newerDir, { recursive: true });
  writeFileSync(path.join(newerDir, "events.jsonl"), "");
};

describe("agent homes", () => {
  it("reads Claude's sessions from the folder CLAUDE_CONFIG_DIR names", () => {
    expect(agentHomes({ CLAUDE_CONFIG_DIR: "/custom/claude" }, "/home/dev").claudeHome).toBe(
      "/custom/claude",
    );
  });

  it("falls back to each agent's default folder below the home folder", () => {
    expect(agentHomes({}, "/home/dev")).toEqual({
      copilotHome: "/home/dev/.copilot",
      claudeHome: "/home/dev/.claude",
      vibeHome: "/home/dev/.vibe",
    });
  });
});

describe("step usage hardening", () => {
  it("records nothing when the step has no start marker", async () => {
    oneRecordInWindow();

    expect(await finishStep("document", 115, context(finishedAt))).toBeNull();

    expect(loggedLines()).toEqual([]);
  });

  it("records nothing on a second finish without a new start", async () => {
    startStep("document", context(startedAt));
    oneRecordInWindow();
    await finishStep("document", 115, context(finishedAt));

    expect(await finishStep("document", 115, context(finishedAt))).toBeNull();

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
    startStep("refine", context(startedAt));
    writeFileSync(
      eventsPath,
      [
        "not json",
        '{"type":"session.usage_record","timestamp":"2026-11-07T10:01:00.000Z","data":{"usage":{"inputTokens":-5,"outputTokens":"many"}}}',
        '{"type":"session.usage_record","timestamp":"garbage","data":{"usage":{"inputTokens":5,"outputTokens":5}}}',
      ].join("\n") + "\n",
    );

    const record = await finishStep("refine", 115, context(finishedAt));

    expect(record?.sessions[0]).toMatchObject({ usage: null, peakContext: null });
    expect(loggedLines()).toHaveLength(1);
  });

  it("records nothing without an issue and still clears the marker", async () => {
    startStep("refine", context(startedAt));
    oneRecordInWindow();

    expect(await finishStep("refine", undefined, context(finishedAt))).toBeNull();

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

  it("says so when another agent session became the newest since the step started", async () => {
    const stderr = vi.spyOn(console, "error").mockImplementation(() => {});
    startStep("document", context(startedAt));
    newerCopilotSession();

    await finishStep("document", 115, context(finishedAt));

    expect(stderr).toHaveBeenCalledWith(
      expect.stringMatching(/^step-usage: not recorded \(the document step was started in another session/),
    );
    stderr.mockRestore();
  });

  it("stays silent on a finish when no session started the step", async () => {
    const stderr = vi.spyOn(console, "error").mockImplementation(() => {});
    startStep("design", context(startedAt));
    newerCopilotSession();

    await finishStep("document", 115, context(finishedAt));

    expect(stderr).not.toHaveBeenCalled();
    stderr.mockRestore();
  });

  it("stays silent about a marker another session left more than twelve hours ago", async () => {
    const stderr = vi.spyOn(console, "error").mockImplementation(() => {});
    startStep("document", context(new Date("2026-11-06T22:04:59.000Z")));
    newerCopilotSession();

    await finishStep("document", 115, context(finishedAt));

    expect(stderr).not.toHaveBeenCalled();
    stderr.mockRestore();
  });

  it.skipIf(process.getuid?.() === 0)(
    "logs no data and warns when the session log cannot be read",
    async () => {
      const stderr = vi.spyOn(console, "error").mockImplementation(() => {});
      startStep("design", context(startedAt));
      oneRecordInWindow();
      chmodSync(eventsPath, 0o000);

      const record = await finishStep("design", 115, context(finishedAt));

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
    startStep("design", context(startedAt));

    const record = await finishStep("design", 115, context(finishedAt));

    expect(record?.sessions[0]).toMatchObject({ usage: null, peakContext: null });
    expect(stderr).toHaveBeenCalledWith(
      "step-usage: no Copilot, Claude, Vibe or Codex session log found; recorded as no data",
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
    symlinkSync(outside, path.join(markers, `copilot-${sessionId}-document.json`));

    expect(() => startStep("document", context(startedAt))).toThrow();

    expect(readFileSync(outside, "utf-8")).toBe("keep");
  });

  it("refuses to write a marker into a symlinked marker folder", async () => {
    const outside = path.join(dir, "outside");
    mkdirSync(outside);
    mkdirSync(path.join(mainCopy, ".yaawn", "metrics"), { recursive: true });
    symlinkSync(outside, path.join(mainCopy, ".yaawn", "metrics", "step-markers"));

    expect(() => startStep("document", context(startedAt))).toThrow();

    expect(readdirSync(outside)).toEqual([]);
  });

  it("refuses to append through a symlinked log and still clears the marker", async () => {
    const outside = path.join(dir, "outside.jsonl");
    writeFileSync(outside, "");
    startStep("document", context(startedAt));
    oneRecordInWindow();
    mkdirSync(path.dirname(logPath()), { recursive: true });
    symlinkSync(outside, logPath());

    await expect(finishStep("document", 115, context(finishedAt))).rejects.toThrow();

    expect(readFileSync(outside, "utf-8")).toBe("");
    expect(await finishStep("document", 115, context(finishedAt))).toBeNull();
  });

  it.each([
    [["begin", "document"]],
    [["start", "implement"]],
    [["start", "document", "--issue", "5"]],
    [["finish", "document", "--issue", "0"]],
    [["finish", "document", "--issue", "-3"]],
    [["finish", "document", "--issue", "1e3"]],
    [["finish", "document", "--issue", "../5"]],
    [["finish", "document", "--issue"]],
    [["finish", "document", "--issue", "5", "6"]],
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
    startStep("document", context(startedAt));
    mkdirSync(path.dirname(logPath()), { recursive: true });
    symlinkSync(path.join(dir, "outside.jsonl"), logPath());

    await expect(runStepUsage(["finish", "document", "--issue", "x"], () => context(finishedAt))).resolves.toBeUndefined();
    await expect(
      runStepUsage(["finish", "document", "--issue", "115", "--outcome", "failed"], () => context(finishedAt)),
    ).resolves.toBeUndefined();

    expect(stderr).toHaveBeenCalledTimes(2);
    expect(existsSync(path.join(dir, "outside.jsonl"))).toBe(false);
    stderr.mockRestore();
  });
});

describe("step usage auto-commit", () => {
  it("commits the appended run line as a metrics-only commit in the issue worktree and pushes it", async () => {
    const stderr = vi.spyOn(console, "error").mockImplementation(() => {});
    initGitRepo(worktree);
    initRemote(worktree);
    writeFileSync(path.join(worktree, "notes.md"), "the human's work\n");
    startStep("design", context(startedAt));
    oneRecordInWindow();

    await finishStep("design", 115, context(finishedAt));

    expect(loggedLines()).toHaveLength(1);
    expect(lastMessage(worktree)).toBe("chore(yaawn): record design usage for #115\n\nrefs #115");
    expect(committedFiles(worktree)).toBe(".yaawn/metrics/runs/yaawn-115.jsonl");
    expect(gitIn(worktree, ["status", "--porcelain"])).toBe("?? notes.md\n");
    expect(pushedHead(worktree)).toBe(head(worktree));
    expect(stderr).not.toHaveBeenCalled();
    stderr.mockRestore();
  });

  it("commits all changes of a green step and pushes the issue branch, setting its upstream", async () => {
    const stdout = vi.spyOn(console, "log").mockImplementation(() => {});
    const branch = "yaawn/115-auto-push";
    initGitRepo(mainCopy);
    initRemote(mainCopy);
    gitIn(mainCopy, ["worktree", "add", "-q", "-b", branch, worktree]);
    writeFileSync(path.join(worktree, "notes.md"), "the step's work\n");
    startStep("design", context(startedAt));
    oneRecordInWindow();

    await runStepUsage(
      ["finish", "design", "--issue", "115", "--outcome", "done"],
      () => context(finishedAt),
    );

    const remote = `${mainCopy}.git`;
    const remoteBranch = `refs/heads/${branch}`;
    const pushed = (args: string[]): string =>
      gitIn(remote, args.map((arg) => arg.replace("BRANCH", remoteBranch))).trim();
    expect(pushed(["for-each-ref", "--format=%(refname)", "BRANCH"])).toBe(remoteBranch);
    expect(pushed(["log", "--format=%s", `${head(mainCopy)}..BRANCH`])).toBe("chore(yaawn): design step for #115");
    expect(pushed(["log", "-1", "--format=%b", "BRANCH"])).toBe("Refs #115");
    expect(pushed(["show", "--name-only", "--format=", "BRANCH"]).split("\n").sort()).toEqual([
      ".yaawn/metrics/runs/yaawn-115.jsonl",
      "notes.md",
    ]);
    expect(pushed(["rev-parse", "BRANCH"])).toBe(head(worktree));
    expect(gitIn(worktree, ["rev-parse", "--abbrev-ref", "@{u}"]).trim()).toBe(`origin/${branch}`);
    expect(gitIn(worktree, ["status", "--porcelain"])).toBe("");
    const shortSha = gitIn(worktree, ["rev-parse", "--short", "HEAD"]).trim();
    expect(stdout).toHaveBeenCalledWith(`step-push: pushed design for #115 to ${branch} (${shortSha})`);
    stdout.mockRestore();
  });
});

describe("step usage on a step that did not end green", () => {
  const outcomeMissing = "step-usage: --outcome missing — treated as failed";

  const finishDesign = (outcomeFlags: string[]): Promise<void> =>
    runStepUsage(["finish", "design", "--issue", "115", ...outcomeFlags], () => context(finishedAt));

  const expectMetricsOnlyCommit = (): void => {
    expect(loggedLines()).toHaveLength(1);
    expect(lastMessage(worktree)).toBe("chore(yaawn): record design usage for #115\n\nrefs #115");
    expect(committedFiles(worktree)).toBe(".yaawn/metrics/runs/yaawn-115.jsonl");
    expect(gitIn(worktree, ["status", "--porcelain"])).toBe("?? notes.md\n");
    expect(pushedHead(worktree)).toBe(head(worktree));
  };

  it("commits and pushes only the metrics of a failed step and leaves its other changes uncommitted", async () => {
    const stdout = vi.spyOn(console, "log").mockImplementation(() => {});
    const stderr = vi.spyOn(console, "error").mockImplementation(() => {});
    initGitRepo(worktree);
    initRemote(worktree);
    writeFileSync(path.join(worktree, "notes.md"), "the failed step's work\n");
    startStep("design", context(startedAt));
    oneRecordInWindow();

    await finishDesign(["--outcome", "failed"]);

    expectMetricsOnlyCommit();
    expect(stdout).not.toHaveBeenCalled();
    expect(stderr).not.toHaveBeenCalled();
    stdout.mockRestore();
    stderr.mockRestore();
  });

  it("keeps the metrics local and warns once when the failed step's agent committed its work", async () => {
    const stderr = vi.spyOn(console, "error").mockImplementation(() => {});
    initGitRepo(worktree);
    initRemote(worktree);
    const remoteBefore = pushedHead(worktree);
    writeFileSync(path.join(worktree, "notes.md"), "the failed step's work\n");
    gitIn(worktree, ["add", "notes.md"]);
    gitIn(worktree, ["commit", "-q", "-m", "the failed step's work"]);
    startStep("design", context(startedAt));
    oneRecordInWindow();

    await finishDesign(["--outcome", "failed"]);

    expect(lastMessage(worktree)).toBe("chore(yaawn): record design usage for #115\n\nrefs #115");
    expect(pushedHead(worktree)).toBe(remoteBefore);
    expect(warnings()).toEqual([
      "metrics-commit: auto-push skipped (unpushed commits outside the metrics folder; metrics kept locally)",
    ]);
    stderr.mockRestore();
  });

  it.each([
    ["no --outcome", []],
    ["an --outcome without a value", ["--outcome"]],
    ["an unknown --outcome", ["--outcome", "green"]],
  ])("treats %s as failed and warns", async (_case, outcomeFlags) => {
    const stdout = vi.spyOn(console, "log").mockImplementation(() => {});
    const stderr = vi.spyOn(console, "error").mockImplementation(() => {});
    initGitRepo(worktree);
    initRemote(worktree);
    writeFileSync(path.join(worktree, "notes.md"), "the step's work\n");
    startStep("design", context(startedAt));
    oneRecordInWindow();

    await finishDesign(outcomeFlags);

    expectMetricsOnlyCommit();
    expect(stdout).not.toHaveBeenCalled();
    expect(warnings()).toEqual([outcomeMissing]);
    stdout.mockRestore();
    stderr.mockRestore();
  });

  it.each([
    ["done", ["--outcome", "done"]],
    ["failed", ["--outcome", "failed"]],
    ["missing", []],
  ])("never commits or pushes the main copy on a %s outcome", async (_case, outcomeFlags) => {
    const stdout = vi.spyOn(console, "log").mockImplementation(() => {});
    const stderr = vi.spyOn(console, "error").mockImplementation(() => {});
    initGitRepo(mainCopy);
    initRemote(mainCopy);
    writeFileSync(path.join(mainCopy, "notes.md"), "the human's work\n");
    const before = head(mainCopy);
    startStep("design", context(startedAt));
    oneRecordInWindow();

    await runStepUsage(
      ["finish", "design", "--issue", "115", ...outcomeFlags],
      () => context(finishedAt, mainCopy),
    );

    expect(head(mainCopy)).toBe(before);
    expect(pushedHead(mainCopy)).toBe(before);
    expect(gitIn(mainCopy, ["diff", "--cached", "--name-only"])).toBe("");
    expect(gitIn(mainCopy, ["status", "--porcelain"])).toContain("?? notes.md");
    stdout.mockRestore();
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

const vibeSessionId = "3b241101-e2bb-4255-8caf-4136c566a962";

const unifiedVibeSession = (): string => {
  const sessionDir = path.join(vibeHome, "logs", "session", "unified", vibeSessionId);
  mkdirSync(path.join(sessionDir, "journal"), { recursive: true });
  writeFileSync(
    path.join(sessionDir, "meta.json"),
    JSON.stringify({ session_id: vibeSessionId, parent_session_id: null, child_sessions: [], stats: null }),
  );
  return sessionDir;
};

const vibeCall = (
  timestamp: string,
  actionId: string,
  usage: { input: number; cached: number; output: number },
): string =>
  JSON.stringify({
    type: "core_input",
    sequence: 1,
    payload: {
      input: {
        command: {
          type: "completion_succeeded",
          action_id: actionId,
          result: {
            finish_reason: "stop",
            parts: [{ type: "text", text: "never logged" }],
            usage: {
              input_tokens: usage.input,
              cached_input_tokens: usage.cached,
              output_tokens: usage.output,
              cache_write_tokens: 0,
              reasoning_tokens: 0,
            },
          },
        },
        determinism: { random_seed: 1, time_unix_ms: Date.parse(timestamp) },
      },
    },
  });

// An older unified session beside the parent, so it is never the newest one.
const childVibeSession = (id: string, parentId: string | null, calls: string[]): string => {
  const childDir = path.join(vibeHome, "logs", "session", "unified", id);
  mkdirSync(path.join(childDir, "journal"), { recursive: true });
  writeFileSync(
    path.join(childDir, "meta.json"),
    JSON.stringify({ session_id: id, parent_session_id: parentId, child_sessions: [] }),
  );
  writeFileSync(path.join(childDir, "journal", "000001.jsonl"), calls.join("\n") + "\n");
  utimesSync(path.join(childDir, "meta.json"), new Date(0), new Date(0));
  utimesSync(childDir, new Date(0), new Date(0));
  return childDir;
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
    startStep("design", context(startedAt));
    expect(markerNames()).toEqual([`claude-${claudeSessionId}-design.json`]);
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

    const record = await finishStep("design", 115, context(finishedAt));

    expect(record).toMatchObject({ agent: "claude", step: "design", issue: 115 });
    expect(record?.sessions[0]).toEqual({
      session: "design",
      usage: {
        allAgents: { inputTokens: 4_860, cachedTokens: 4_500, outputTokens: 23 },
      },
      peakContext: { tokens: 3_020, kind: "peak" },
      durationMs: 300_000,
    });
    expect(readFileSync(logPath(), "utf-8")).not.toContain("never logged");
  });

  it("logs a unified Vibe step's usage and peak over the window from the session journal", async () => {
    const sessionDir = unifiedVibeSession();
    startStep("verify", context(startedAt));
    writeFileSync(
      path.join(sessionDir, "journal", "000001.jsonl"),
      [
        vibeCall("2026-11-07T09:59:00.000Z", "act-old", { input: 9_000, cached: 9, output: 9 }),
        vibeCall("2026-11-07T10:01:00.000Z", "act-1", { input: 2_000, cached: 500, output: 40 }),
        vibeCall("2026-11-07T10:03:00.000Z", "act-2", { input: 5_000, cached: 3_000, output: 60 }),
        vibeCall("2026-11-07T10:06:00.000Z", "act-new", { input: 9_000, cached: 9, output: 9 }),
      ].join("\n") + "\n",
    );

    const record = await finishStep("verify", 115, context(finishedAt));

    expect(record).toMatchObject({ agent: "vibe", durationMs: 300_000 });
    expect(record?.sessions[0]).toEqual({
      session: "verify",
      usage: {
        allAgents: { inputTokens: 7_000, cachedTokens: 3_500, outputTokens: 100 },
      },
      peakContext: { tokens: 5_000, kind: "peak" },
      durationMs: 300_000,
    });
    expect(readFileSync(logPath(), "utf-8")).not.toContain("never logged");
  });

  it("adds the windowed usage of a unified Vibe session's child sessions to the step total", async () => {
    const sessionDir = unifiedVibeSession();
    const listedChildId = "5d3a2c1b-0f9e-4d8c-b7a6-958473625140";
    const linkedChildId = "6e4b3d2c-1a0f-4e9d-c8b7-a69584736251";
    const grandchildId = "7f5c4e3d-2b1a-4f0e-d9c8-b7a695847362";
    const strangerId = "8a6d5f4e-3c2b-4a1f-e0d9-c8b7a6958473";
    writeFileSync(
      path.join(sessionDir, "meta.json"),
      JSON.stringify({ session_id: vibeSessionId, parent_session_id: null, child_sessions: [listedChildId] }),
    );
    childVibeSession(listedChildId, null, [
      vibeCall("2026-11-07T10:02:00.000Z", "act-listed", { input: 300, cached: 100, output: 3 }),
      vibeCall("2026-11-07T10:07:00.000Z", "act-listed-late", { input: 9_000, cached: 9, output: 9 }),
    ]);
    childVibeSession(linkedChildId, vibeSessionId, [
      vibeCall("2026-11-07T10:02:30.000Z", "act-linked", { input: 400, cached: 200, output: 4 }),
    ]);
    childVibeSession(grandchildId, linkedChildId, [
      vibeCall("2026-11-07T10:03:30.000Z", "act-grandchild", { input: 500, cached: 0, output: 5 }),
    ]);
    childVibeSession(strangerId, null, [
      vibeCall("2026-11-07T10:02:00.000Z", "act-stranger", { input: 9_000, cached: 9, output: 9 }),
    ]);
    startStep("refine", context(startedAt));
    writeFileSync(
      path.join(sessionDir, "journal", "000001.jsonl"),
      vibeCall("2026-11-07T10:01:00.000Z", "act-1", { input: 2_000, cached: 500, output: 40 }) + "\n",
    );

    const record = await finishStep("refine", 115, context(finishedAt));

    expect(record?.sessions[0]?.usage).toEqual({
      allAgents: { inputTokens: 3_200, cachedTokens: 800, outputTokens: 52 },
    });
  });

  it("detects a Vibe session only with a real meta.json and names its marker after the session", () => {
    const sessionsDir = path.join(vibeHome, "logs", "session");
    mkdirSync(path.join(sessionsDir, "continue-pointers"), { recursive: true });
    mkdirSync(path.join(sessionsDir, "unified", "not-a-uuid"), { recursive: true });
    writeFileSync(path.join(sessionsDir, "unified", "not-a-uuid", "meta.json"), "{}");
    expect(newestVibeSession(vibeHome)).toBeNull();

    const legacyDir = path.join(sessionsDir, "session_20261107_095000_abcd1234");
    mkdirSync(legacyDir);
    writeFileSync(path.join(legacyDir, "meta.json"), "{}");
    utimesSync(legacyDir, new Date(0), new Date(0));
    utimesSync(path.join(legacyDir, "meta.json"), new Date(0), new Date(0));
    expect(newestVibeSession(vibeHome)).toMatchObject({
      format: "legacy",
      sessionId: "session_20261107_095000_abcd1234",
    });

    unifiedVibeSession();
    expect(newestVibeSession(vibeHome)).toMatchObject({ format: "unified", sessionId: vibeSessionId });
    startStep("document", context(startedAt));
    expect(markerNames()).toEqual([`vibe-${vibeSessionId}-document.json`]);
  });

  it("detects the agent from the newest session", () => {
    writeFileSync(path.join(claudeProject(), `${claudeSessionId}.jsonl`), "");

    expect(detectAgent(context(finishedAt))).toBe("claude");
  });

  it("names the agent unknown when no session log is found", () => {
    rmSync(copilotHome, { recursive: true });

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

const writeVibeJournal = (sessionDir: string, name: string, lines: string[]): void =>
  writeFileSync(path.join(sessionDir, "journal", name), lines.join("\n") + "\n");

const withSessionMeta = (sessionDir: string, childIds: string[]): void =>
  writeFileSync(
    path.join(sessionDir, "meta.json"),
    JSON.stringify({ session_id: vibeSessionId, parent_session_id: null, child_sessions: childIds }),
  );

describe("unified Vibe step usage hardening", () => {
  const childId = "5d3a2c1b-0f9e-4d8c-b7a6-958473625140";

  beforeEach(() => {
    utimesSync(eventsPath, new Date(0), new Date(0));
  });

  it("counts a call journaled twice under one action_id once", async () => {
    const sessionDir = unifiedVibeSession();
    startStep("design", context(startedAt));
    const call = vibeCall("2026-11-07T10:01:00.000Z", "act-1", { input: 2_000, cached: 500, output: 40 });
    writeVibeJournal(sessionDir, "000001.jsonl", [call]);
    writeVibeJournal(sessionDir, "000002.jsonl", [call]);

    const record = await finishStep("design", 115, context(finishedAt));

    expect(record?.sessions[0]?.usage).toEqual({
      allAgents: { inputTokens: 2_000, cachedTokens: 500, outputTokens: 40 },
    });
  });

  it("counts calls exactly at the step's start and finish, and none a millisecond outside", async () => {
    const sessionDir = unifiedVibeSession();
    startStep("design", context(startedAt));
    writeVibeJournal(sessionDir, "000001.jsonl", [
      vibeCall("2026-11-07T09:59:59.999Z", "act-before", { input: 9_000, cached: 9, output: 9 }),
      vibeCall("2026-11-07T10:00:00.000Z", "act-start", { input: 100, cached: 10, output: 1 }),
      vibeCall("2026-11-07T10:05:00.000Z", "act-finish", { input: 200, cached: 20, output: 2 }),
      vibeCall("2026-11-07T10:05:00.001Z", "act-after", { input: 9_000, cached: 9, output: 9 }),
    ]);

    const record = await finishStep("design", 115, context(finishedAt));

    expect(record?.sessions[0]).toMatchObject({
      usage: { allAgents: { inputTokens: 300, cachedTokens: 30, outputTokens: 3 } },
      peakContext: { tokens: 200, kind: "peak" },
    });
  });

  it("logs no data when the window holds no call", async () => {
    const sessionDir = unifiedVibeSession();
    startStep("document", context(startedAt));
    writeVibeJournal(sessionDir, "000001.jsonl", [
      vibeCall("2026-11-07T09:59:00.000Z", "act-old", { input: 9_000, cached: 9, output: 9 }),
    ]);

    const record = await finishStep("document", 115, context(finishedAt));

    expect(record?.sessions[0]).toMatchObject({ usage: null, peakContext: null });
    expect(loggedLines()).toHaveLength(1);
  });

  it("skips malformed and oversized journal lines and still counts the lines after them", async () => {
    const sessionDir = unifiedVibeSession();
    startStep("document", context(startedAt));
    const oversized = JSON.stringify({
      ...JSON.parse(vibeCall("2026-11-07T10:01:00.000Z", "act-giant", { input: 9_000, cached: 9, output: 9 })),
      padding: "x".repeat(1024 * 1024),
    });
    writeVibeJournal(sessionDir, "000001.jsonl", [
      "not json core_input",
      oversized,
      '{"type":"core_input","payload":{"input":{"command":{"action_id":"act-bad","result":{"usage":{"input_tokens":-5}}},"determinism":{"time_unix_ms":"soon"}}}}',
      vibeCall("2026-11-07T10:02:00.000Z", "act-1", { input: 1_000, cached: 400, output: 50 }),
    ]);

    const record = await finishStep("document", 115, context(finishedAt));

    expect(record?.sessions[0]).toMatchObject({
      usage: { allAgents: { inputTokens: 1_000, cachedTokens: 400, outputTokens: 50 } },
      peakContext: { tokens: 1_000, kind: "peak" },
    });
  });

  it.each([
    [
      "a symlinked journal folder",
      (sessionDir: string): void => {
        const outside = path.join(dir, "outside-journal");
        mkdirSync(outside);
        writeFileSync(
          path.join(outside, "000001.jsonl"),
          vibeCall("2026-11-07T10:01:00.000Z", "act-outside", { input: 9_000, cached: 9, output: 9 }) + "\n",
        );
        rmSync(path.join(sessionDir, "journal"), { recursive: true });
        symlinkSync(outside, path.join(sessionDir, "journal"));
      },
    ],
    [
      "a child session without a journal",
      (sessionDir: string): void => {
        withSessionMeta(sessionDir, [childId]);
        const childDir = childVibeSession(childId, null, []);
        rmSync(path.join(childDir, "journal"), { recursive: true });
        utimesSync(childDir, new Date(0), new Date(0));
      },
    ],
  ])("logs no data, warns and clears the marker with %s", async (_case, breakJournal) => {
    const stderr = vi.spyOn(console, "error").mockImplementation(() => {});
    const sessionDir = unifiedVibeSession();
    startStep("verify", context(startedAt));
    breakJournal(sessionDir);

    const record = await finishStep("verify", 115, context(finishedAt));

    expect(record?.sessions[0]).toMatchObject({ usage: null, peakContext: null });
    expect(loggedLines()).toHaveLength(1);
    expect(markers()).toEqual([]);
    expect(stderr).toHaveBeenCalledWith(
      expect.stringMatching(/^step-usage: could not read the Vibe usage .*no data$/),
    );
    expect(stderr).toHaveBeenCalledWith(
      expect.stringMatching(/^step-usage: could not read the Vibe peak context .*no data$/),
    );
    stderr.mockRestore();
  });

  it("records nothing when a newer session takes over mid-step", async () => {
    const sessionDir = unifiedVibeSession();
    startStep("refine", context(startedAt));
    utimesSync(path.join(sessionDir, "meta.json"), new Date(0), new Date(0));
    utimesSync(sessionDir, new Date(0), new Date(0));
    const newerId = "9b7e6a5f-4d3c-4b2a-8f1e-d9c8b7a69584";
    const newerDir = path.join(path.dirname(sessionDir), newerId);
    mkdirSync(path.join(newerDir, "journal"), { recursive: true });
    writeFileSync(path.join(newerDir, "meta.json"), JSON.stringify({ session_id: newerId }));

    expect(await finishStep("refine", 115, context(finishedAt))).toBeNull();

    expect(loggedLines()).toEqual([]);
    expect(markers()).toEqual([`vibe-${vibeSessionId}-refine.json`]);
  });

  it("takes a child session's larger call as the step's peak context", async () => {
    const sessionDir = unifiedVibeSession();
    withSessionMeta(sessionDir, [childId]);
    childVibeSession(childId, vibeSessionId, [
      vibeCall("2026-11-07T10:02:00.000Z", "act-child", { input: 8_000, cached: 6_000, output: 20 }),
    ]);
    startStep("design", context(startedAt));
    writeVibeJournal(sessionDir, "000001.jsonl", [
      vibeCall("2026-11-07T10:01:00.000Z", "act-1", { input: 2_000, cached: 500, output: 40 }),
    ]);

    const record = await finishStep("design", 115, context(finishedAt));

    expect(record?.sessions[0]?.peakContext).toEqual({ tokens: 8_000, kind: "peak" });
  });
});

const codexRolloutId = "3c1e9f7a-2b4d-4e6f-8a0b-1c2d3e4f5a6b";

const codexUsage = (input: number, cached: number, output: number) => ({
  input_tokens: input,
  cached_input_tokens: cached,
  output_tokens: output,
});

const codexTokenCount = (
  timestamp: string,
  last: ReturnType<typeof codexUsage>,
  total: ReturnType<typeof codexUsage>,
): string =>
  JSON.stringify({
    timestamp,
    type: "event_msg",
    payload: {
      type: "token_count",
      info: { total_token_usage: total, last_token_usage: last },
    },
  });

const codexRollout = (day: string, id: string): string => {
  const dayDir = path.join(codexHome, "sessions", ...day.split("-"));
  mkdirSync(dayDir, { recursive: true });
  const rollout = path.join(dayDir, `rollout-${day}T10-00-00-${id}.jsonl`);
  writeFileSync(rollout, "");
  return rollout;
};

describe("step usage for Codex", () => {
  beforeEach(() => {
    utimesSync(eventsPath, new Date(0), new Date(0));
  });

  it("logs a Codex step's usage and peak over the window from the newest rollout, a repeated event once", async () => {
    const rollout = codexRollout("2026-11-07", codexRolloutId);
    startStep("design", context(startedAt));
    writeFileSync(
      rollout,
      [
        codexTokenCount("2026-11-07T09:59:00.000Z", codexUsage(9_000, 9, 9), codexUsage(9_000, 9, 9)),
        codexTokenCount("2026-11-07T10:01:00.000Z", codexUsage(1_000, 400, 50), codexUsage(10_000, 409, 59)),
        codexTokenCount("2026-11-07T10:01:01.000Z", codexUsage(1_000, 400, 50), codexUsage(10_000, 409, 59)),
        codexTokenCount("2026-11-07T10:02:00.000Z", codexUsage(3_000, 2_000, 70), codexUsage(13_000, 2_409, 129)),
        codexTokenCount("2026-11-07T10:06:00.000Z", codexUsage(8_000, 8, 8), codexUsage(21_000, 2_417, 137)),
      ].join("\n") + "\n",
    );

    const record = await finishStep("design", 115, context(finishedAt));

    expect(record?.sessions[0]).toEqual({
      session: "design",
      usage: {
        allAgents: { inputTokens: 4_000, cachedTokens: 2_400, outputTokens: 120 },
      },
      peakContext: { tokens: 3_000, kind: "peak" },
      durationMs: 300_000,
    });
  });

  it("detects the newest real Codex rollout across date folders, never a symlinked or misnamed one", () => {
    const older = codexRollout("2026-10-31", codexRolloutId);
    utimesSync(older, new Date(1_000), new Date(1_000));
    const newerDay = path.join(codexHome, "sessions", "2026", "11", "07");
    mkdirSync(newerDay, { recursive: true });
    symlinkSync(older, path.join(newerDay, `rollout-2026-11-07T10-00-00-${sessionId}.jsonl`));
    writeFileSync(path.join(newerDay, "rollout-not-a-uuid.jsonl"), "");

    expect(newestCodexSession(codexHome)).toMatchObject({
      agent: "codex",
      sessionId: codexRolloutId,
      rolloutPath: older,
    });
  });
});
