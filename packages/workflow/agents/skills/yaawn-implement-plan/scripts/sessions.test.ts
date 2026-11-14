import type { ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { settingsPath } from "../../../lib/yaawn-paths.js";
import type { SessionHandle, SessionSpec } from "./session-specs.js";
import { type RetryClock, runSession, startStopwatch } from "./sessions.js";

const spawned = vi.hoisted(() => ({
  env: [] as (NodeJS.ProcessEnv | undefined)[],
  args: [] as string[][],
  stdio: [] as unknown[],
  stdin: [] as string[],
  // One per spawn, in order; a spawn past the end exits 0 with no output.
  outcomes: [] as { code: number; stdout?: string; stderr?: string }[],
  labels: [] as string[],
}));

vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  const { EventEmitter } = await import("node:events");
  const { PassThrough } = await import("node:stream");
  return {
    ...actual,
    spawn: (
      _command: string,
      args: string[],
      options: { env?: NodeJS.ProcessEnv; stdio?: unknown },
    ): ChildProcess => {
      spawned.env.push(options.env);
      spawned.args.push(args);
      spawned.stdio.push(options.stdio);
      const stdin = new PassThrough();
      const received: Buffer[] = [];
      stdin.on("data", (chunk: Buffer) => received.push(chunk));
      stdin.on("end", () => spawned.stdin.push(Buffer.concat(received).toString()));
      const child = Object.assign(new EventEmitter(), {
        pid: undefined,
        stdin,
        stdout: new PassThrough(),
        stderr: new PassThrough(),
      });
      const outcome = spawned.outcomes.shift() ?? { code: 0 };
      setImmediate(() => {
        child.stdout.end(outcome.stdout ?? "");
        child.stderr.end(outcome.stderr ?? "");
        child.emit("exit", outcome.code, null);
      });
      return child as unknown as ChildProcess;
    },
  };
});

vi.mock("./prompts.js", () => ({ buildPrompt: () => "do the step" }));

vi.mock("./session-usage.js", () => ({
  clearUsageReport: () => undefined,
  readPeakContext: () => null,
  recordUsage: (spec: { label: string }) => {
    spawned.labels.push(spec.label);
  },
  writeLaneFile: () => undefined,
  writeLaneProgress: () => undefined,
}));

describe("startStopwatch", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-07T01:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("measures the session's wall-clock time in whole milliseconds", () => {
    const elapsed = startStopwatch();
    vi.advanceTimersByTime(12 * 60_000 + 345);
    expect(elapsed()).toBe(12 * 60_000 + 345);
    vi.advanceTimersByTime(1_000);
    expect(elapsed()).toBe(12 * 60_000 + 1_345);
  });

  it("reads 0 when the system clock jumps back during the session", () => {
    const elapsed = startStopwatch();
    vi.advanceTimersByTime(5_000);
    expect(elapsed()).toBe(5_000);
    vi.setSystemTime(new Date("2026-11-07T00:00:00Z"));
    expect(elapsed()).toBe(0);
  });
});

describe("runSession", () => {
  let dir: string;
  let previousCwd: string;

  beforeEach(() => {
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), "yaawn-sessions-"));
    process.chdir(dir);
    mkdirSync(path.dirname(settingsPath), { recursive: true });
    spawned.env = [];
    spawned.args = [];
    spawned.stdio = [];
    spawned.stdin = [];
    spawned.outcomes = [];
    spawned.labels = [];
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  it("gives a vibe session the model configured for its stage through VIBE_ACTIVE_MODEL", async () => {
    writeFileSync(
      settingsPath,
      JSON.stringify({ models: { implement: "my-vibe-model" } }),
    );
    const spec: SessionSpec = {
      agent: "vibe",
      target: { number: 126, title: "t", body: "", labels: [], blockedBy: [] },
      promptPath: "unused",
      kind: "implement",
      nameSuffix: "",
      sessionId: "0f8c2a4e-3b1d-4c5e-9a7f-1e2d3c4b5a69",
      label: "implement",
      transcriptPath: path.join(dir, "transcript"),
      usagePath: path.join(dir, "usage"),
    };
    const handle: SessionHandle = {
      agent: "vibe",
      laneIssue: 126,
      usage: new Map(),
      current: null,
      inFlight: null,
    };

    await runSession(spec, [], handle);

    expect(spawned.env[0]?.VIBE_ACTIVE_MODEL).toBe("my-vibe-model");
  });

  it("pipes a codex session's prompt to its stdin and runs it in the lane's worktree", async () => {
    const spec: SessionSpec = {
      agent: "codex",
      target: { number: 134, title: "t", body: "", labels: [], blockedBy: [] },
      promptPath: "unused",
      kind: "implement",
      nameSuffix: "",
      sessionId: "0f8c2a4e-3b1d-4c5e-9a7f-1e2d3c4b5a69",
      label: "implement",
      transcriptPath: path.join(dir, "transcript.md"),
      usagePath: path.join(dir, "usage"),
    };
    const handle: SessionHandle = {
      agent: "codex",
      laneIssue: 134,
      usage: new Map(),
      current: null,
      inFlight: null,
    };

    await runSession(spec, [], handle);

    expect(spawned.stdio[0]).toEqual(["pipe", "pipe", "pipe"]);
    expect(spawned.stdin).toEqual(["do the step"]);
    expect(spawned.args[0]).not.toContain("do the step");
    const args = spawned.args[0] ?? [];
    expect(args[args.indexOf("--cd") + 1]).toBe(process.cwd());
  });

  describe("codex failures", () => {
    const now = new Date(2026, 10, 14, 1, 0).getTime();
    const rateLimited = "stream error: exceeded retry limit, last status: 429 Too Many Requests";
    const authExpired =
      "Your access token could not be refreshed because your refresh token has expired. Please log out and sign in again.";
    let waits: number[];
    let clock: RetryClock;

    const sessionOf = (agent: SessionSpec["agent"]): SessionSpec => ({
      agent,
      target: { number: 134, title: "t", body: "", labels: [], blockedBy: [] },
      promptPath: "unused",
      kind: "implement",
      nameSuffix: "",
      sessionId: "0f8c2a4e-3b1d-4c5e-9a7f-1e2d3c4b5a69",
      label: "implement",
      transcriptPath: path.join(dir, "transcript.md"),
      usagePath: path.join(dir, "usage"),
    });
    const handleOf = (agent: SessionSpec["agent"]): SessionHandle => ({
      agent,
      laneIssue: 134,
      usage: new Map(),
      current: null,
      inFlight: null,
    });

    beforeEach(() => {
      waits = [];
      clock = {
        now: () => now,
        wait: (ms) => {
          waits.push(ms);
          return Promise.resolve();
        },
      };
    });

    it("retries a rate-limited codex session 3 times with growing waits, then reports the failure", async () => {
      spawned.outcomes = Array.from({ length: 4 }, () => ({
        code: 1,
        stderr: rateLimited,
      }));
      const tail: string[] = [];

      const code = await runSession(sessionOf("codex"), tail, handleOf("codex"), clock);

      expect(code).toBe(1);
      expect(spawned.args).toHaveLength(4);
      expect(waits).toEqual([60_000, 120_000, 240_000]);
      expect(spawned.labels).toEqual([
        "implement",
        "implement retry 1",
        "implement retry 2",
        "implement retry 3",
      ]);
      expect(tail.at(-1)).toMatch(/implement failed after 3 retries/);
    });

    it("waits until the reset time a codex rate-limit error states, then runs again", async () => {
      spawned.outcomes = [
        {
          code: 1,
          stderr:
            "You've hit your usage limit. Upgrade to Pro or try again at Nov 14th, 2026 3:45 AM.",
        },
        { code: 1, stderr: "You've hit your usage limit. Try again in 1 hour 5 minutes." },
        { code: 0 },
      ];

      const code = await runSession(sessionOf("codex"), [], handleOf("codex"), clock);

      expect(code).toBe(0);
      expect(spawned.args).toHaveLength(3);
      expect(waits).toEqual([
        new Date(2026, 10, 14, 3, 45).getTime() - now + 30_000,
        65 * 60_000 + 30_000,
      ]);
    });

    it("fails at once when the stated reset is more than 5 hours away", async () => {
      spawned.outcomes = [
        { code: 1, stderr: "You've hit your usage limit. Try again in 2 days 3 hours." },
      ];
      const tail: string[] = [];

      await runSession(sessionOf("codex"), tail, handleOf("codex"), clock);

      expect(spawned.args).toHaveLength(1);
      expect(waits).toEqual([]);
      expect(tail.at(-1)).toMatch(/implement failed: codex's limit resets .* not retried/);
    });

    it("fails the lane with a re-authentication message when codex's sign-in expired, never retrying", async () => {
      spawned.outcomes = [{ code: 1, stderr: authExpired }];
      const handle = handleOf("codex");
      const tail: string[] = [];

      await runSession(sessionOf("codex"), tail, handle, clock);
      const later = await runSession(sessionOf("codex"), tail, handle, clock);

      expect(spawned.args).toHaveLength(1);
      expect(waits).toEqual([]);
      expect(later).not.toBe(0);
      expect(tail.join("\n")).toMatch(
        /codex authentication expired — re-authentication needed: run `codex login`/,
      );
    });

    it("retries only a failed codex session whose error output names a recoverable cause", async () => {
      spawned.outcomes = [
        { code: 1, stderr: rateLimited },
        { code: 0, stderr: rateLimited },
        { code: 1, stdout: "the report mentions a rate limit" },
        { code: 1, stderr: "error: the model refused" },
        { code: 1, stderr: rateLimited },
        { code: 0 },
      ];

      await runSession(sessionOf("claude"), [], handleOf("claude"), clock);
      await runSession(sessionOf("codex"), [], handleOf("codex"), clock);
      await runSession(sessionOf("codex"), [], handleOf("codex"), clock);
      await runSession(sessionOf("codex"), [], handleOf("codex"), clock);
      expect(spawned.args).toHaveLength(4);
      await runSession(sessionOf("codex"), [], handleOf("codex"), clock);

      expect(spawned.args).toHaveLength(6);
      expect(waits).toEqual([60_000]);
    });
  });
});
