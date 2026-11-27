import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { reviewPerspectives } from "../../../lib/yaawn-review-perspectives.js";
import {
  type AgentCommand,
  type AgentSession,
  agentCli,
  agentToolFailure,
  failedStageFields,
  readLaneTimeouts,
  readReviewSettings,
  readStageAgents,
} from "./agent.js";
import {
  type SessionSpec,
  fixSession,
  implementSession,
  repairReviewRetrySession,
  repairReviewSession,
  reviewRetrySession,
  reviewSession,
  summarizeSession,
} from "./session-specs.js";

const { execFileMock, spawnMock, succeedsMock, settings } = vi.hoisted(() => ({
  execFileMock: vi.fn(),
  spawnMock: vi.fn(),
  succeedsMock: vi.fn(),
  settings: { text: null as string | null },
}));

const mainCopyPath = "/project/main";

// git as a lane worktree sees it: the settings file is read from the main
// copy on the default branch, not from the lane.
const gitAnswers = vi.hoisted(
  () =>
    new Map<string, string>([
      [
        "worktree list --porcelain",
        [
          "worktree /project/.git\nbare\n",
          "worktree /project/yaawn-142-lane\nHEAD 1111111111111111111111111111111111111111\nbranch refs/heads/yaawn-142-lane\n",
          "worktree /project/main\nHEAD 2222222222222222222222222222222222222222\nbranch refs/heads/main\n",
        ].join("\n"),
      ],
      ["rev-parse --path-format=absolute --git-common-dir", "/project/.git\n"],
      ["--git-dir /project/.git symbolic-ref --quiet --short HEAD", "main\n"],
    ]),
);

vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  const { join } = await import("node:path");
  const { settingsPath } = await import("../../../lib/yaawn-paths.js");
  return {
    ...fs,
    readFileSync: ((path: unknown, ...rest: unknown[]) => {
      if (path !== join(mainCopyPath, settingsPath))
        return (fs.readFileSync as (...args: unknown[]) => unknown)(path, ...rest);
      if (settings.text === null)
        throw Object.assign(new Error("missing"), { code: "ENOENT" });
      return settings.text;
    }) as typeof fs.readFileSync,
  };
});

vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  function execFileSync(file: unknown, ...rest: unknown[]): unknown {
    const [args] = rest;
    const answer = file === "git" && Array.isArray(args) ? gitAnswers.get(args.join(" ")) : undefined;
    return answer ?? (actual.execFileSync as (...all: unknown[]) => unknown)(file, ...rest);
  }
  return {
    ...actual,
    execFile: execFileMock,
    execFileSync: execFileSync as typeof actual.execFileSync,
    spawn: spawnMock,
  };
});

vi.mock("../../../lib/yaawn-gh.js", () => ({ succeeds: succeedsMock }));

const sessionId = "0f8c2a4e-3b1d-4c5e-9a7f-1e2d3c4b5a69";

const session: AgentSession = {
  kind: "implement",
  prompt: "do the step",
  name: "yaawn-108",
  transcriptPath: "/tmp/transcript",
  usagePath: "/tmp/usage",
  sessionId,
  workingDirectory: "/work/yaawn-108",
};

function valueAfter(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  return index === -1 ? undefined : args[index + 1];
}

describe("agentCli", () => {
  afterEach(() => {
    settings.text = null;
  });

  it("runs a session on the model configured for its stage", () => {
    settings.text = JSON.stringify({ models: { review: "my-review-model" } });

    const { args } = agentCli("copilot", { ...session, kind: "review" });

    expect(valueAfter(args, "--model")).toBe("my-review-model");
  });

  it("passes the effort configured for the session's model to copilot", () => {
    settings.text = JSON.stringify({
      models: { review: "my-review-model" },
      effort: { review: { default: "low", models: { "my-review-model": "xhigh" } } },
    });

    const { args } = agentCli("copilot", { ...session, kind: "review" });

    expect(valueAfter(args, "--effort")).toBe("xhigh");
  });

  it("falls back to the stage's effort when the session's model has none", () => {
    settings.text = JSON.stringify({
      models: { review: "my-review-model" },
      effort: { review: { default: "low", models: { "other-model": "xhigh" } } },
    });

    const { args } = agentCli("copilot", { ...session, kind: "review" });

    expect(valueAfter(args, "--effort")).toBe("low");
  });

  it("falls back to the defaults file when no effort is configured", () => {
    settings.text = JSON.stringify({ effort: { review: { default: "low" } } });

    expect(valueAfter(agentCli("copilot", session).args, "--effort")).toBe("high");
    expect(valueAfter(agentCli("claude", session).args, "--effort")).toBe("high");
  });

  it("treats a non-string effort entry as absent", () => {
    settings.text = JSON.stringify({
      effort: { implement: { default: "low", models: { "claude-opus-5.5": 7 } } },
    });

    const { args } = agentCli("copilot", session);

    expect(valueAfter(args, "--effort")).toBe("low");
  });

  it("treats an empty model name as absent and runs on the default model", () => {
    settings.text = JSON.stringify({ models: { implement: "" } });

    const { args } = agentCli("copilot", session);

    expect(valueAfter(args, "--model")).toBe("claude-opus-5.5");
  });

  it("treats an empty effort entry as absent", () => {
    settings.text = JSON.stringify({
      effort: { implement: { default: "low", models: { "claude-opus-5.5": "" } } },
    });

    const { args } = agentCli("copilot", session);

    expect(valueAfter(args, "--effort")).toBe("low");
  });

  it("passes an unsupported effort through unchanged", () => {
    settings.text = JSON.stringify({ effort: { implement: { default: "warp-speed" } } });

    const { args } = agentCli("copilot", session);

    expect(valueAfter(args, "--effort")).toBe("warp-speed");
  });

  it("passes the effort configured for the stage to claude", () => {
    settings.text = JSON.stringify({ effort: { fix: { default: "max" } } });

    const { args } = agentCli("claude", { ...session, kind: "fix" });

    expect(valueAfter(args, "--effort")).toBe("max");
  });

  it("keys the per-model effort by the model resolved for the session", () => {
    settings.text = JSON.stringify({
      effort: { review: { default: "low", models: { sonnet: "xhigh", opus: "max" } } },
    });

    const { args } = agentCli("claude", { ...session, kind: "review" });

    expect(valueAfter(args, "--model")).toBe("sonnet");
    expect(valueAfter(args, "--effort")).toBe("xhigh");
  });

  it("starts vibe unchanged by configured efforts", () => {
    const unconfigured = agentCli("vibe", session);
    settings.text = JSON.stringify({
      effort: {
        implement: { default: "max", models: { "mistral-large-latest": "max" } },
      },
    });

    const configured = agentCli("vibe", session);

    expect(configured).toEqual(unconfigured);
    expect(configured.args).not.toContain("--effort");
  });

  it("gives a changed effort only to sessions started afterwards", () => {
    settings.text = JSON.stringify({ effort: { implement: { default: "low" } } });
    const running = agentCli("copilot", session);

    settings.text = JSON.stringify({ effort: { implement: { default: "high" } } });
    const started = agentCli("copilot", session);

    expect(valueAfter(running.args, "--effort")).toBe("low");
    expect(valueAfter(started.args, "--effort")).toBe("high");
  });

  it("passes the session id to copilot", () => {
    const { args } = agentCli("copilot", session);

    expect(valueAfter(args, "--session-id")).toBe(sessionId);
  });

  it("forwards subagent text from claude", () => {
    const { args } = agentCli("claude", session);

    expect(args).toContain("--forward-subagent-text");
    expect(args).not.toContain("--session-id");
  });

  it("gives vibe neither the session id nor subagent forwarding", () => {
    const { args } = agentCli("vibe", session);

    expect(args).not.toContain("--session-id");
    expect(args).not.toContain("--forward-subagent-text");
  });
});

describe("agentCli: codex", () => {
  afterEach(() => {
    settings.text = null;
  });

  it("runs codex exec in the session's worktree, sandboxed, with the prompt on stdin", () => {
    const command = agentCli("codex", session);

    expect(command).toEqual({
      binary: "codex",
      args: [
        "exec",
        "--cd",
        "/work/yaawn-108",
        "--sandbox",
        "workspace-write",
        "-c",
        'approval_policy="never"',
        "-m",
        "gpt-6.1-sol",
        "-c",
        "model_reasoning_effort=high",
        "-",
      ],
      transcriptFromStdout: true,
      env: {},
      stdin: "do the step",
    });
  });

  it("never puts the prompt into codex's arguments", () => {
    const prompt = "$(touch pwned) --sandbox danger-full-access";

    const { args, stdin } = agentCli("codex", { ...session, prompt });

    expect(args.some((arg) => arg.includes("pwned"))).toBe(false);
    expect(args.filter((arg) => arg === "--sandbox")).toHaveLength(1);
    expect(stdin).toBe(prompt);
  });

  it("reviews with a different default model than the one that implements", () => {
    const implement = agentCli("codex", session).args;
    const review = agentCli("codex", { ...session, kind: "review" }).args;

    expect(valueAfter(implement, "-m")).toBe("gpt-6.1-sol");
    expect(valueAfter(review, "-m")).toBe("gpt-6.1-terra");
    expect(review).toContain("model_reasoning_effort=high");
  });

  it("passes codex the model and effort configured for its stage", () => {
    settings.text = JSON.stringify({
      models: { fix: "my-codex-model" },
      effort: { fix: { default: "low", models: { "my-codex-model": "xhigh" } } },
    });

    const { args } = agentCli("codex", { ...session, kind: "fix" });

    expect(valueAfter(args, "-m")).toBe("my-codex-model");
    expect(args).toContain("model_reasoning_effort=xhigh");
  });

  it("refuses an effort that would be read as more than a plain word in codex's config", () => {
    settings.text = JSON.stringify({
      effort: { implement: { default: '"high"\nsandbox_mode = "danger-full-access"' } },
    });

    expect(() => agentCli("codex", session)).toThrow(
      /codex effort must be a plain word/,
    );
  });

  it("gives the other agents no stdin", () => {
    expect(agentCli("copilot", session).stdin).toBeNull();
    expect(agentCli("claude", session).stdin).toBeNull();
    expect(agentCli("vibe", session).stdin).toBeNull();
  });
});

describe("per-stage agent", () => {
  const target = { number: 142, title: "t", body: "", labels: [], blockedBy: [] };

  afterEach(() => {
    settings.text = null;
  });

  function commandOf(spec: SessionSpec): AgentCommand {
    return agentCli(spec.agent, { ...session, kind: spec.kind });
  }

  it("starts each stage with the agent and model saved for that stage", () => {
    settings.text = JSON.stringify({
      agents: {
        implement: "claude",
        summarize: "copilot",
        review: "codex",
        fix: "vibe",
        verify: "copilot",
      },
      models: { implement: "impl-model", review: "review-model" },
    });

    const implement = commandOf(
      implementSession(target, { index: 1, step: "Step 1" }),
    );
    const review = commandOf(
      reviewSession(
        target,
        { perspective: reviewPerspectives()[0], cycle: 1 },
        { index: 1, count: 1, files: [] },
        { chunks: [], base: "HEAD" },
      ),
    );

    expect(implement.binary).toBe("claude");
    expect(valueAfter(implement.args, "--model")).toBe("impl-model");
    expect(review.binary).toBe("codex");
    expect(valueAfter(review.args, "-m")).toBe("review-model");
    expect(commandOf(summarizeSession(target, "HEAD")).binary).toBe("copilot");
    expect(
      commandOf(
        fixSession(
          target,
          {
            perspective: reviewPerspectives()[0],
            cycle: 1,
            numbers: [1],
            blockingNumbers: [1],
            fixLinesBefore: [0],
          },
          "blocking",
        ),
      ).binary,
    ).toBe("vibe");
  });

  it.each([
    ["missing", { review: "claude" }],
    ["not an allow-listed agent", { implement: "/bin/sh" }],
  ])("stops a stage whose saved agent is %s, with a hint to re-run the setup", (_case, agents) => {
    settings.text = JSON.stringify({ agents });

    expect(() => implementSession(target, { index: 1, step: "Step 1" })).toThrow(
      /implement stage.*re-run the setup/,
    );
  });
});

describe("review base placeholder", () => {
  const target = { number: 142, title: "t", body: "", labels: [], blockedBy: [] };
  const chunk = { index: 1, count: 1, files: [{ path: "src/a.ts", size: 10 }] };
  const base = "0123456789abcdef0123456789abcdef01234567";
  const turn = () => ({ perspective: reviewPerspectives()[0], cycle: 1 });

  beforeEach(() => {
    settings.text = JSON.stringify({
      agents: {
        implement: "claude",
        summarize: "claude",
        review: "claude",
        fix: "claude",
        verify: "claude",
      },
    });
  });

  afterEach(() => {
    settings.text = null;
  });

  it("fills <review-base> in a review session with the given base", () => {
    expect(reviewSession(target, turn(), chunk, { chunks: [chunk], base }).placeholders?.["<review-base>"]).toBe(
      base,
    );
  });

  it("fills <review-base> in a review retry session with the given base", () => {
    const spec = reviewRetrySession(target, turn(), chunk, { chunks: [chunk], base }, {
      retry: 1,
      reason: "unreadable",
    });

    expect(spec.placeholders?.["<review-base>"]).toBe(base);
  });

  it("fills <review-base> in the summarize session with the given base", () => {
    expect(summarizeSession(target, base).placeholders?.["<review-base>"]).toBe(base);
  });
});

describe("repair review sessions", () => {
  const target = { number: 142, title: "t", body: "", labels: [], blockedBy: [] };
  const diffs = [".yaawn/plans/yaawn-142-fix-repair-1.diff"];

  beforeEach(() => {
    settings.text = JSON.stringify({
      agents: {
        implement: "copilot",
        summarize: "copilot",
        review: "copilot",
        fix: "copilot",
        verify: "claude",
      },
    });
  });

  afterEach(() => {
    settings.text = null;
  });

  it("runs a stage's repair review as <stage>-repair-review on that stage's agent", () => {
    const { agent, kind, label, transcriptPath } = repairReviewSession(
      target,
      "verify",
      diffs,
    );

    expect({ agent, kind, label, transcriptPath }).toEqual({
      agent: "claude",
      kind: "verify",
      label: "verify-repair-review",
      transcriptPath: ".yaawn/plans/yaawn-142-verify-repair-review-session.jsonl",
    });
  });

  it("runs a fix turn's repair review rerun as fix-<id>-c<cycle>-repair-review retry <r>, told why in one line", () => {
    const { label, transcriptPath, retryReason } = repairReviewRetrySession(
      target,
      { perspective: reviewPerspectives()[0], cycle: 1 },
      diffs,
      { retry: 1, reason: "no weakened: N line\nunder `## Verdict`" },
    );

    expect({ label, transcriptPath, retryReason }).toEqual({
      label: "fix-correctness-c1-repair-review retry 1",
      transcriptPath: ".yaawn/plans/yaawn-142-fix-correctness-c1-repair-review-retry-1.md",
      retryReason: "no weakened: N line under '## Verdict'",
    });
  });
});

describe("readStageAgents", () => {
  afterEach(() => {
    settings.text = null;
  });

  it("names every stage without a usable saved agent in one failure with the re-run-setup hint", () => {
    settings.text = JSON.stringify({
      agents: { implement: "claude", summarize: "copilot", fix: "/bin/sh", verify: "codex" },
    });

    expect(readStageAgents()).toEqual({
      ok: false,
      failure:
        '.yaawn/yaawn-settings.json: no agent saved for the review stage; unknown agent "/bin/sh" for the fix stage (expected one of: copilot, claude, vibe, codex) — re-run the setup (npx @yaawn/workflow)',
    });
  });
});

describe("failedStageFields", () => {
  afterEach(() => {
    settings.text = null;
  });

  it("names the failed stage with the agent the settings assign to it", () => {
    settings.text = JSON.stringify({ agents: { review: "codex" } });

    expect(failedStageFields("review")).toEqual({ stage: "review", stageAgent: "codex" });
  });

  it("keeps the stage and leaves out an agent the settings cannot name", () => {
    settings.text = JSON.stringify({ agents: { review: "/bin/sh" } });

    expect(failedStageFields("review")).toEqual({ stage: "review" });
  });

  it("records neither stage nor agent when no stage started", () => {
    settings.text = JSON.stringify({ agents: { review: "codex" } });

    expect(failedStageFields(undefined)).toEqual({});
  });
});

describe("readLaneTimeouts", () => {
  afterEach(() => {
    settings.text = null;
  });

  it("uses 60 minutes per verification command and 120 minutes per session without settings", () => {
    expect(readLaneTimeouts()).toEqual({
      timeouts: { verifyCommandMs: 3_600_000, sessionMs: 7_200_000 },
      warnings: [],
    });
  });

  it("reads both timeouts in whole minutes from the settings", () => {
    settings.text = JSON.stringify({
      verifyCommandTimeoutMinutes: 5,
      sessionTimeoutMinutes: 30,
    });

    expect(readLaneTimeouts().timeouts).toEqual({
      verifyCommandMs: 300_000,
      sessionMs: 1_800_000,
    });
  });

  it.each([
    ["a string", '"abc"'],
    ["zero", "0"],
    ["a negative number", "-3"],
    ["a fraction", "1.5"],
    ["more minutes than a timer can wait", "35792"],
  ])("falls back to the default with one warning when the command timeout is %s", (_case, value) => {
    settings.text = `{"verifyCommandTimeoutMinutes": ${value}}`;

    expect(readLaneTimeouts()).toEqual({
      timeouts: { verifyCommandMs: 3_600_000, sessionMs: 7_200_000 },
      warnings: [
        expect.stringMatching(
          /^verifyCommandTimeoutMinutes in \.yaawn\/yaawn-settings\.json is not a whole number of minutes from 1 to 35791 .* using the default of 60 min$/,
        ),
      ],
    });
  });

  it("names the session timeout in its own warning and keeps a valid command timeout", () => {
    settings.text = JSON.stringify({
      verifyCommandTimeoutMinutes: 10,
      sessionTimeoutMinutes: "two hours",
    });

    expect(readLaneTimeouts()).toEqual({
      timeouts: { verifyCommandMs: 600_000, sessionMs: 7_200_000 },
      warnings: [
        'sessionTimeoutMinutes in .yaawn/yaawn-settings.json is not a whole number of minutes from 1 to 35791 (got "two hours") — using the default of 120 min',
      ],
    });
  });
});

describe("agentToolFailure", () => {
  beforeEach(() => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    vi.stubEnv("COPILOT_GITHUB_TOKEN", "test-token");
    vi.stubEnv("MISTRAL_API_KEY", "test-key");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    execFileMock.mockReset();
    succeedsMock.mockReset();
  });

  const installed = () => succeedsMock.mockResolvedValue(true);

  const claudeVersion = (stdout: string) => {
    installed();
    execFileMock.mockImplementation(
      (_command: string, _args: string[], _options: unknown, callback: (error: Error | null, result: { stdout: string; stderr: string }) => void) =>
        callback(null, { stdout, stderr: "" }),
    );
  };

  it("fails a claude older than 2.1.211", async () => {
    claudeVersion("2.1.210 (Claude Code)\n");

    expect(await agentToolFailure("claude")).toBe(
      "claude 2.1.211+ needed (found 2.1.210)",
    );
    expect(execFileMock).toHaveBeenCalledWith(
      "claude",
      ["--version"],
      expect.not.objectContaining({ shell: true }),
      expect.any(Function),
    );
  });

  it("passes claude 2.1.211", async () => {
    claudeVersion("2.1.211 (Claude Code)\n");

    expect(await agentToolFailure("claude")).toBeNull();
  });

  it("fails an unparsable claude version", async () => {
    claudeVersion("Claude Code nightly\n");

    expect(await agentToolFailure("claude")).toMatch(
      /unreadable claude version/,
    );
  });

  it("fails an agent that is not installed", async () => {
    succeedsMock.mockResolvedValue(false);

    expect(await agentToolFailure("vibe")).toBe("vibe not installed");
    expect(succeedsMock).toHaveBeenCalledWith("which", ["vibe"]);
  });

  it("never probes the version of copilot or vibe", async () => {
    installed();

    expect(await agentToolFailure("copilot")).toBeNull();
    expect(await agentToolFailure("vibe")).toBeNull();
    expect(execFileMock).not.toHaveBeenCalled();
  });
});

describe("agentToolFailure: codex", () => {
  let codexHome: string;

  beforeEach(() => {
    codexHome = mkdtempSync(path.join(tmpdir(), "yaawn-codex-home-"));
    vi.stubEnv("CODEX_HOME", codexHome);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(codexHome, { recursive: true, force: true });
    execFileMock.mockReset();
    succeedsMock.mockReset();
  });

  const signIn = () =>
    writeFileSync(
      path.join(codexHome, "auth.json"),
      JSON.stringify({ tokens: { access_token: "secret-token" } }),
    );

  it("fails codex until it is signed in, then passes it with no version probe", async () => {
    succeedsMock.mockResolvedValue(true);

    expect(await agentToolFailure("codex")).toBe(
      `codex not signed in: no readable ${path.join(codexHome, "auth.json")} (run codex login)`,
    );

    signIn();

    expect(await agentToolFailure("codex")).toBeNull();
    expect(succeedsMock).toHaveBeenCalledWith("which", ["codex"]);
    expect(execFileMock).not.toHaveBeenCalled();
  });

  it("names both missing pieces when codex is neither installed nor signed in", async () => {
    succeedsMock.mockResolvedValue(false);

    expect(await agentToolFailure("codex")).toBe(
      `codex not installed; codex not signed in: no readable ${path.join(codexHome, "auth.json")} (run codex login)`,
    );
  });

  it("does not count a folder named auth.json as signed in", async () => {
    succeedsMock.mockResolvedValue(true);
    mkdirSync(path.join(codexHome, "auth.json"));

    expect(await agentToolFailure("codex")).toMatch(
      /^codex not signed in/,
    );
  });

  it("looks for the auth file in ~/.codex when CODEX_HOME is not set", async () => {
    succeedsMock.mockResolvedValue(true);
    vi.stubEnv("CODEX_HOME", "");
    vi.stubEnv("HOME", codexHome);

    expect(await agentToolFailure("codex")).toBe(
      `codex not signed in: no readable ${path.join(codexHome, ".codex", "auth.json")} (run codex login)`,
    );
  });
});

describe("agentToolFailure: claude, copilot and vibe sign-in", () => {
  let home: string;

  // Every probe the check spawns exits with this code unless a test says otherwise.
  const probesExit = (exitCode: (command: string, args: string[]) => number) =>
    spawnMock.mockImplementation((command: string, args: string[]) => {
      const probe = new EventEmitter();
      queueMicrotask(() => probe.emit("close", exitCode(command, args)));
      return probe;
    });

  beforeEach(() => {
    home = mkdtempSync(path.join(tmpdir(), "yaawn-agent-home-"));
    vi.stubEnv("HOME", home);
    [
      "CLAUDE_CONFIG_DIR", "COPILOT_HOME", "VIBE_HOME",
      "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN",
      "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY",
      "COPILOT_GITHUB_TOKEN", "GH_TOKEN", "GITHUB_TOKEN", "MISTRAL_API_KEY",
    ].forEach((name) => vi.stubEnv(name, ""));
    succeedsMock.mockResolvedValue(true);
    execFileMock.mockImplementation(
      (_command: string, _args: string[], _options: unknown, callback: (error: Error | null, result: { stdout: string; stderr: string }) => void) =>
        callback(null, { stdout: "2.1.211 (Claude Code)\n", stderr: "" }),
    );
    probesExit(() => 1);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(home, { recursive: true, force: true });
    execFileMock.mockReset();
    spawnMock.mockReset();
    succeedsMock.mockReset();
  });

  const writeHomeFile = (relativePath: string, text: string) => {
    mkdirSync(path.dirname(path.join(home, relativePath)), { recursive: true });
    writeFileSync(path.join(home, relativePath), text);
  };

  it("fails a signed-out claude naming where it looked and how to sign in", async () => {
    expect(await agentToolFailure("claude")).toBe(
      `claude not signed in: no ANTHROPIC_API_KEY or CLAUDE_CODE_OAUTH_TOKEN, no readable ${path.join(home, ".claude", ".credentials.json")}, no keychain login and claude auth status fails (run claude, then /login)`,
    );
  });

  it("passes claude once claude auth status reports a login", async () => {
    probesExit((command, args) => (command === "claude" && args.join(" ") === "auth status" ? 0 : 1));

    expect(await agentToolFailure("claude")).toBeNull();
  });

  it("fails a signed-out copilot naming where it looked and how to sign in", async () => {
    expect(await agentToolFailure("copilot")).toBe(
      `copilot not signed in: no COPILOT_GITHUB_TOKEN, GH_TOKEN or GITHUB_TOKEN, no logged-in user in ${path.join(home, ".copilot", "config.json")} and no gh login (run copilot login)`,
    );
  });

  it("passes copilot with a logged-in user in its config", async () => {
    writeHomeFile(
      ".copilot/config.json",
      '// written by copilot\n{ "lastLoggedInUser": { "host": "https://github.com", "login": "octocat" } }\n',
    );

    expect(await agentToolFailure("copilot")).toBeNull();
  });

  it("does not count copilot's empty login-user list as signed in", async () => {
    writeHomeFile(".copilot/config.json", '{ "loggedInUsers": [] }\n');

    expect(await agentToolFailure("copilot")).toMatch(/^copilot not signed in/);
  });

  it("fails a signed-out vibe naming where it looked and how to sign in", async () => {
    expect(await agentToolFailure("vibe")).toBe(
      `vibe not signed in: no MISTRAL_API_KEY, no readable ${path.join(home, ".vibe", ".env")} and no keychain key (run vibe --setup)`,
    );
  });

  it("passes vibe with the key variable its provider config names", async () => {
    writeHomeFile(".vibe/config.toml", '[[providers]]\napi_key_env_var = "OTHER_PROVIDER_KEY"\n');
    vi.stubEnv("OTHER_PROVIDER_KEY", "test-key");

    expect(await agentToolFailure("vibe")).toBeNull();
  });

  it("discards the output of every sign-in probe, so no credential reaches the run", async () => {
    await Promise.all([agentToolFailure("claude"), agentToolFailure("copilot"), agentToolFailure("vibe")]);

    expect(spawnMock.mock.calls.map(([, , options]) => options)).toEqual(
      spawnMock.mock.calls.map(() => expect.objectContaining({ stdio: "ignore" })),
    );
  });
});

describe("readReviewSettings", () => {
  const allIds = ["correctness", "security", "api", "performance", "accessibility", "maintainability"];
  const idsOf = (): string[] => readReviewSettings().perspectives.map(({ id }) => id);

  afterEach(() => {
    settings.text = null;
  });

  it("switches every perspective on for one cycle without settings", () => {
    expect(readReviewSettings()).toEqual({
      perspectives: reviewPerspectives(),
      cycles: 1,
      warnings: [],
    });
  });

  it("leaves out a switched-off perspective and keeps the list order", () => {
    settings.text = JSON.stringify({
      reviewPerspectives: { maintainability: true, security: false, correctness: true },
      reviewCycles: 3,
    });

    expect(readReviewSettings()).toEqual({
      perspectives: reviewPerspectives().filter(({ id }) => id !== "security"),
      cycles: 3,
      warnings: [],
    });
  });

  it("counts a missing id as switched on", () => {
    settings.text = JSON.stringify({ reviewPerspectives: { api: false } });

    expect(idsOf()).toEqual(allIds.filter((id) => id !== "api"));
  });

  it("switches every perspective off when the map says so", () => {
    settings.text = JSON.stringify({
      reviewPerspectives: Object.fromEntries(allIds.map((id) => [id, false])),
    });

    expect(readReviewSettings()).toEqual({ perspectives: [], cycles: 1, warnings: [] });
  });

  it("keeps a perspective with a value that is not true or false switched on, with one warning", () => {
    settings.text = JSON.stringify({ reviewPerspectives: { security: "no", api: false } });

    expect(readReviewSettings()).toEqual({
      perspectives: reviewPerspectives().filter(({ id }) => id !== "api"),
      cycles: 1,
      warnings: [
        'reviewPerspectives.security in .yaawn/yaawn-settings.json is not true or false (got "no") — keeping the perspective switched on',
      ],
    });
  });

  it("warns about an unknown id without echoing more than a cut of it", () => {
    const longId = `x${"y".repeat(500)}`;
    settings.text = JSON.stringify({ reviewPerspectives: { [longId]: false } });

    const { perspectives, warnings } = readReviewSettings();

    expect(perspectives.map(({ id }) => id)).toEqual(allIds);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(
      /^reviewPerspectives in \.yaawn\/yaawn-settings\.json names an unknown perspective "xy+" \(expected one of: correctness, security, api, performance, accessibility, maintainability\) — ignoring it$/,
    );
    expect(warnings[0]).not.toContain(longId);
  });

  it.each([
    ["a list", "[]"],
    ["a string", '"all"'],
    ["null", "null"],
  ])("switches every perspective on with one warning when the map is %s", (_case, value) => {
    settings.text = `{"reviewPerspectives": ${value}}`;

    expect(readReviewSettings()).toEqual({
      perspectives: reviewPerspectives(),
      cycles: 1,
      warnings: [
        expect.stringMatching(
          /^reviewPerspectives in \.yaawn\/yaawn-settings\.json is not a map of perspective ids to true or false \(got .*\) — keeping every perspective switched on$/,
        ),
      ],
    });
  });

  it.each([
    ["zero", "0", "0"],
    ["a negative number", "-2", "-2"],
    ["a fraction", "1.5", "1.5"],
    ["a string", '"three"', '"three"'],
    ["an unsafe whole number", "9007199254740993", "9007199254740992"],
  ])("runs one cycle with one warning when reviewCycles is %s", (_case, value, shown) => {
    settings.text = `{"reviewCycles": ${value}}`;

    expect(readReviewSettings()).toEqual({
      perspectives: reviewPerspectives(),
      cycles: 1,
      warnings: [
        `reviewCycles in .yaawn/yaawn-settings.json is not a whole number from 1 (got ${shown}) — using 1 cycle`,
      ],
    });
  });

  it("runs more than 5 cycles as set, with one warning that each cycle may run every perspective again", () => {
    settings.text = '{"reviewCycles": 100}';

    expect(readReviewSettings()).toEqual({
      perspectives: reviewPerspectives(),
      cycles: 100,
      warnings: [
        "reviewCycles in .yaawn/yaawn-settings.json is 100, more than 5 — each cycle may run every switched-on perspective's review and fix again; running up to 100 cycles",
      ],
    });
  });

  it("runs 5 cycles without a warning", () => {
    settings.text = '{"reviewCycles": 5}';

    expect(readReviewSettings()).toEqual({
      perspectives: reviewPerspectives(),
      cycles: 5,
      warnings: [],
    });
  });

  it("switches every perspective on for one cycle when the settings file is not valid JSON", () => {
    settings.text = "{ not json";

    expect(readReviewSettings()).toEqual({
      perspectives: reviewPerspectives(),
      cycles: 1,
      warnings: [],
    });
  });
});
