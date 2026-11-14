import { afterEach, describe, it, expect, vi } from "vitest";
import { type AgentSession, agentCli, agentToolFailure } from "./agent.js";

const { execFileMock, succeedsMock, settings } = vi.hoisted(() => ({
  execFileMock: vi.fn(),
  succeedsMock: vi.fn(),
  settings: { text: null as string | null },
}));

vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  const { settingsPath } = await import("../../../lib/yaawn-paths.js");
  return {
    ...fs,
    readFileSync: ((path: unknown, ...rest: unknown[]) => {
      if (path !== settingsPath)
        return (fs.readFileSync as (...args: unknown[]) => unknown)(path, ...rest);
      if (settings.text === null)
        throw Object.assign(new Error("missing"), { code: "ENOENT" });
      return settings.text;
    }) as typeof fs.readFileSync,
  };
});

vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:child_process")>()),
  execFile: execFileMock,
}));

vi.mock("../../../lib/yaawn-gh.js", () => ({ succeeds: succeedsMock }));

const sessionId = "0f8c2a4e-3b1d-4c5e-9a7f-1e2d3c4b5a69";

const session: AgentSession = {
  kind: "implement",
  prompt: "do the step",
  name: "yaawn-108",
  transcriptPath: "/tmp/transcript",
  usagePath: "/tmp/usage",
  sessionId,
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

describe("agentToolFailure", () => {
  afterEach(() => {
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

    expect(await agentToolFailure({ ok: true, agent: "claude" })).toBe(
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

    expect(await agentToolFailure({ ok: true, agent: "claude" })).toBeNull();
  });

  it("fails an unparsable claude version", async () => {
    claudeVersion("Claude Code nightly\n");

    expect(await agentToolFailure({ ok: true, agent: "claude" })).toMatch(
      /unreadable claude version/,
    );
  });

  it("fails an agent that is not installed", async () => {
    succeedsMock.mockResolvedValue(false);

    expect(await agentToolFailure({ ok: true, agent: "vibe" })).toBe("vibe not installed");
    expect(succeedsMock).toHaveBeenCalledWith("which", ["vibe"]);
  });

  it("never probes the version of copilot or vibe", async () => {
    installed();

    expect(await agentToolFailure({ ok: true, agent: "copilot" })).toBeNull();
    expect(await agentToolFailure({ ok: true, agent: "vibe" })).toBeNull();
    expect(execFileMock).not.toHaveBeenCalled();
  });
});
