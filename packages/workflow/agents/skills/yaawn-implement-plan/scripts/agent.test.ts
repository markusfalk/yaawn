import { afterEach, describe, it, expect, vi } from "vitest";
import { type AgentSession, agentCli, agentToolCheck } from "./agent.js";

const { execFileSyncMock, spawnSyncMock } = vi.hoisted(() => ({
  execFileSyncMock: vi.fn(),
  spawnSyncMock: vi.fn(),
}));

vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:child_process")>()),
  execFileSync: execFileSyncMock,
  spawnSync: spawnSyncMock,
}));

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

describe("agentToolCheck", () => {
  afterEach(() => {
    execFileSyncMock.mockReset();
    spawnSyncMock.mockReset();
  });

  const claudeVersion = (stdout: string) =>
    spawnSyncMock.mockReturnValue({ status: 0, stdout });

  it("fails a claude older than 2.1.211", () => {
    claudeVersion("2.1.210 (Claude Code)\n");

    expect(agentToolCheck({ ok: true, agent: "claude" })).toEqual([
      "claude 2.1.211+ needed (found 2.1.210)",
      false,
    ]);
    expect(spawnSyncMock).toHaveBeenCalledWith(
      "claude",
      ["--version"],
      expect.not.objectContaining({ shell: true }),
    );
  });

  it("passes claude 2.1.211", () => {
    claudeVersion("2.1.211 (Claude Code)\n");

    expect(agentToolCheck({ ok: true, agent: "claude" })[1]).toBe(true);
  });

  it("fails an unparsable claude version", () => {
    claudeVersion("Claude Code nightly\n");

    const [failure, ok] = agentToolCheck({ ok: true, agent: "claude" });

    expect(ok).toBe(false);
    expect(failure).toMatch(/unreadable claude version/);
  });

  it("never probes the version of copilot or vibe", () => {
    expect(agentToolCheck({ ok: true, agent: "copilot" })[1]).toBe(true);
    expect(agentToolCheck({ ok: true, agent: "vibe" })[1]).toBe(true);
    expect(spawnSyncMock).not.toHaveBeenCalled();
  });
});
