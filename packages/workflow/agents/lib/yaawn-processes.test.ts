import type { ChildProcess } from "node:child_process";
import { PassThrough } from "node:stream";
import { afterEach, describe, it, expect, vi } from "vitest";
import {
  type CommandRunner,
  drainOutput,
  findLeftoverAgentSessions,
  killProcessGroup,
  killProcessGroupByPid,
} from "./yaawn-processes.js";
import { agentNames } from "./yaawn-agents.js";

function fakeChild(pid?: number): ChildProcess {
  return {
    pid,
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  } as unknown as ChildProcess;
}

function closeStreams(child: ChildProcess): void {
  [child.stdout, child.stderr].forEach((stream) => {
    stream?.resume();
    (stream as PassThrough | null)?.end();
  });
}

const pendingTimerCount = (): number =>
  process
    .getActiveResourcesInfo()
    .filter((resource) => resource === "Timeout").length;

function errorWithCode(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error(code), { code });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("drainOutput", () => {
  it("leaves no timer pending after the streams close", async () => {
    const child = fakeChild();
    const timersBefore = pendingTimerCount();
    const draining = drainOutput(child, 60_000);

    closeStreams(child);
    await draining;

    expect(pendingTimerCount()).toBe(timersBefore);
  });

  it("stops waiting after the timeout when a stream stays open", async () => {
    const child = fakeChild();

    await drainOutput(child, 10);

    expect(child.stdout?.destroyed).toBe(true);
  });
});

describe("killProcessGroup", () => {
  it("signals the whole process group of the child", () => {
    const kill = vi.spyOn(process, "kill").mockImplementation(() => true);

    killProcessGroup(fakeChild(4242), "SIGTERM");

    expect(kill).toHaveBeenCalledWith(-4242, "SIGTERM");
  });

  it("does nothing for a child without a pid", () => {
    const kill = vi.spyOn(process, "kill").mockImplementation(() => true);

    killProcessGroup(fakeChild(), "SIGTERM");

    expect(kill).not.toHaveBeenCalled();
  });

  it("ignores a process group that is already gone", () => {
    vi.spyOn(process, "kill").mockImplementation(() => {
      throw errorWithCode("ESRCH");
    });

    expect(() => killProcessGroup(fakeChild(4242), "SIGTERM")).not.toThrow();
  });

  it("rethrows any other error", () => {
    vi.spyOn(process, "kill").mockImplementation(() => {
      throw errorWithCode("EPERM");
    });

    expect(() => killProcessGroup(fakeChild(4242), "SIGTERM")).toThrow("EPERM");
  });
});

describe("killProcessGroupByPid", () => {
  it("signals the whole process group of the pid", () => {
    const kill = vi.spyOn(process, "kill").mockImplementation(() => true);

    killProcessGroupByPid(4242, "SIGTERM");

    expect(kill).toHaveBeenCalledWith(-4242, "SIGTERM");
  });

  it("ignores a process group that is already gone", () => {
    vi.spyOn(process, "kill").mockImplementation(() => {
      throw errorWithCode("ESRCH");
    });

    expect(() => killProcessGroupByPid(4242, "SIGTERM")).not.toThrow();
  });

  it("signals the process itself when it leads no process group", () => {
    const kill = vi.spyOn(process, "kill").mockImplementation((pid) => {
      if (pid === -4242) throw errorWithCode("ESRCH");
      return true;
    });

    killProcessGroupByPid(4242, "SIGTERM");

    expect(kill).toHaveBeenLastCalledWith(4242, "SIGTERM");
  });

  it("rethrows any other error", () => {
    vi.spyOn(process, "kill").mockImplementation(() => {
      throw errorWithCode("EPERM");
    });

    expect(() => killProcessGroupByPid(4242, "SIGTERM")).toThrow("EPERM");
  });

  it.each([0, 1, -5, 1.5, Number.NaN])("refuses the invalid pid %s", (pid) => {
    const kill = vi.spyOn(process, "kill").mockImplementation(() => true);

    expect(() => killProcessGroupByPid(pid, "SIGTERM")).toThrow("invalid pid");
    expect(kill).not.toHaveBeenCalled();
  });
});

const agents = ["claude", "vibe"] as const;

interface FakeSystem {
  ps?: string;
  psExitCode?: number;
  cwds?: Record<number, string>;
  lsofError?: Error;
}

function fakeRunner(system: FakeSystem): CommandRunner {
  return async (command, args) => {
    if (command === "ps") {
      return { exitCode: system.psExitCode ?? 0, stdout: system.ps ?? "" };
    }
    if (system.lsofError) throw system.lsofError;
    const pid = Number(args[args.indexOf("-p") + 1]);
    const cwd = system.cwds?.[pid];
    return cwd === undefined
      ? { exitCode: 1, stdout: "" }
      : { exitCode: 0, stdout: `p${pid}\nfcwd\nn${cwd}\n` };
  };
}

describe("findLeftoverAgentSessions", () => {
  it("finds only agent processes, also when comm is a full path", async () => {
    const run = fakeRunner({
      ps: [
        "  101 /usr/local/bin/claude",
        "  102 vibe",
        "  103 node",
        "  104 /bin/zsh",
      ].join("\n"),
      cwds: { 101: "/wt/a", 102: "/wt/a/src", 103: "/wt/a", 104: "/wt/a" },
    });

    const sessions = await findLeftoverAgentSessions(["/wt/a"], agents, run);

    expect(sessions).toEqual([
      { pid: 101, agent: "claude", cwd: "/wt/a", worktree: "/wt/a" },
      { pid: 102, agent: "vibe", cwd: "/wt/a/src", worktree: "/wt/a" },
    ]);
  });

  it("finds a leftover codex session, run as codex or as its release binary", async () => {
    const run = fakeRunner({
      ps: [
        "  501 /usr/local/lib/node_modules/@openai/codex/vendor/aarch64-apple-darwin/codex/codex",
        "  502 node",
        "  503 /opt/homebrew/Caskroom/codex/0.80.0/codex-aarch64-apple-darwin",
        "  504 codex-x86_64-un",
        "  505 codex-helper",
      ].join("\n"),
      cwds: { 501: "/wt/a", 502: "/wt/a", 503: "/wt/a", 504: "/wt/a", 505: "/wt/a" },
    });

    const sessions = await findLeftoverAgentSessions(["/wt/a"], agentNames, run);

    expect(sessions).toEqual([501, 503, 504].map((pid) => (
      { pid, agent: "codex", cwd: "/wt/a", worktree: "/wt/a" }
    )));
    expect(await findLeftoverAgentSessions(["/wt/a"], agents, run)).toEqual([]);
  });

  it("finds a leftover antigravity session, run as its agy binary", async () => {
    const run = fakeRunner({
      ps: [
        "  601 /usr/local/bin/agy",
        "  602 agy",
        "  603 antigravity",
        "  604 agy-helper",
      ].join("\n"),
      cwds: { 601: "/wt/a", 602: "/wt/a", 603: "/wt/a", 604: "/wt/a" },
    });

    const sessions = await findLeftoverAgentSessions(["/wt/a"], agentNames, run);

    expect(sessions).toEqual([601, 602].map((pid) => (
      { pid, agent: "antigravity", cwd: "/wt/a", worktree: "/wt/a" }
    )));
  });

  it("does not report an agy session when antigravity is not a listed agent", async () => {
    const run = fakeRunner({ ps: "  701 agy", cwds: { 701: "/wt/a" } });

    expect(await findLeftoverAgentSessions(["/wt/a"], agents, run)).toEqual([]);
  });

  it("skips sessions outside the worktrees, including a prefix collision", async () => {
    const run = fakeRunner({
      ps: "  201 vibe\n  202 vibe\n  203 vibe",
      cwds: { 201: "/wt/ab", 202: "/elsewhere", 203: "/wt/b" },
    });

    const sessions = await findLeftoverAgentSessions(
      ["/wt/a", "/wt/b"],
      agents,
      run,
    );

    expect(sessions).toEqual([
      { pid: 203, agent: "vibe", cwd: "/wt/b", worktree: "/wt/b" },
    ]);
  });

  it("includes a session whose working directory cannot be read", async () => {
    const run = fakeRunner({ ps: "  301 claude" });

    const sessions = await findLeftoverAgentSessions(["/wt/a"], agents, run);

    expect(sessions).toEqual([
      { pid: 301, agent: "claude", cwd: null, worktree: null },
    ]);
  });

  it("skips its own process", async () => {
    const run = fakeRunner({
      ps: `  ${process.pid} claude`,
      cwds: { [process.pid]: "/wt/a" },
    });

    expect(await findLeftoverAgentSessions(["/wt/a"], agents, run)).toEqual([]);
  });

  it("throws when ps fails", async () => {
    const run = fakeRunner({ psExitCode: 1 });

    await expect(
      findLeftoverAgentSessions(["/wt/a"], agents, run),
    ).rejects.toThrow("ps exited with code 1");
  });

  it("throws when lsof cannot run", async () => {
    const run = fakeRunner({
      ps: "  401 vibe",
      lsofError: errorWithCode("ENOENT"),
    });

    await expect(
      findLeftoverAgentSessions(["/wt/a"], agents, run),
    ).rejects.toThrow("ENOENT");
  });
});
