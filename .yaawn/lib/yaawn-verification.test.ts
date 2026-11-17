import { execFileSync } from "node:child_process";
import { spawn } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  awaitCommand,
  runCommand,
  workingTreeFingerprint,
} from "./yaawn-verification.js";

describe("workingTreeFingerprint", () => {
  let dir: string;

  const git = (...args: string[]): void => {
    execFileSync(
      "git",
      [
        "-c",
        "user.name=yaawn",
        "-c",
        "user.email=yaawn@example.com",
        "-c",
        "commit.gpgsign=false",
        ...args,
      ],
      { cwd: dir, stdio: "ignore" },
    );
  };
  const write = (file: string, content: string): void => {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  };

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "yaawn-fingerprint-"));
    git("init", "-q");
    write("src/app.ts", "export const app = 1;\n");
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("is unchanged after a commit of the same content", () => {
    const before = workingTreeFingerprint(dir);
    git("add", "-A");
    git("commit", "-q", "--no-verify", "-m", "same content");

    expect(workingTreeFingerprint(dir)).toBe(before);
  });

  it("changes after an edit", () => {
    const before = workingTreeFingerprint(dir);
    write("src/app.ts", "export const app = 2;\n");

    expect(workingTreeFingerprint(dir)).not.toBe(before);
  });

  it("changes after a new untracked file", () => {
    const before = workingTreeFingerprint(dir);
    write("src/new.ts", "export const added = true;\n");

    expect(workingTreeFingerprint(dir)).not.toBe(before);
  });

  it("ignores files under .yaawn/plans and .yaawn/metrics", () => {
    const before = workingTreeFingerprint(dir);
    write(".yaawn/plans/yaawn-1-progress.md", "- [x] Step 1\n");
    write(".yaawn/metrics/yaawn-1.json", "{}\n");

    expect(workingTreeFingerprint(dir)).toBe(before);
  });

  it("still excludes .yaawn/plans when it is gitignored", () => {
    write(".gitignore", ".yaawn/plans\n");
    const before = workingTreeFingerprint(dir);
    write(".yaawn/plans/yaawn-1-progress.md", "- [x] Step 1\n");

    expect(workingTreeFingerprint(dir)).toBe(before);
  });

  it("leaves the repository's own index untouched", () => {
    workingTreeFingerprint(dir);
    const staged = execFileSync("git", ["diff", "--cached", "--name-only"], {
      cwd: dir,
      encoding: "utf-8",
    });

    expect(staged).toBe("");
  });
});

describe("runCommand", () => {
  let dir: string;
  let log: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "yaawn-runner-"));
    log = path.join(dir, "step-1.log");
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("passes a command that exits 0 within its timeout", async () => {
    const run = await runCommand("true", log, { timeoutMs: 5_000 });

    expect(run).toEqual({ outcome: "passed" });
  });

  it("fails an own failure without a cause", async () => {
    const run = await runCommand("exit 1", log, { timeoutMs: 5_000 });

    expect(run).toEqual({ outcome: "failed" });
  });

  it("kills a command that runs past its timeout and fails it", async () => {
    const started = Date.now();
    const run = await runCommand("sleep 30", log, { timeoutMs: 200 });

    expect(run).toEqual({ outcome: "failed", cause: "timed-out" });
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(readFileSync(log, "utf-8")).toContain("timed out after 200 ms");
  });

  it("kills a command that ignores the stop signal after the grace period", async () => {
    const run = await runCommand("trap '' TERM; sleep 30", log, {
      timeoutMs: 200,
      killGraceMs: 200,
    });

    expect(run).toEqual({ outcome: "failed", cause: "timed-out" });
  });

  it("reports a command the shell cannot find as a tool error", async () => {
    const run = await runCommand("yaawn-no-such-tool-120", log, {
      timeoutMs: 5_000,
    });

    expect(run).toEqual({ outcome: "failed", cause: "tool-error" });
    expect(readFileSync(log, "utf-8")).toContain("tool error: exit 127");
  });

  it("reports a command that cannot be executed as a tool error", async () => {
    const script = path.join(dir, "not-executable.sh");
    writeFileSync(script, "#!/bin/sh\nexit 0\n");
    chmodSync(script, 0o644);

    const run = await runCommand(script, log, { timeoutMs: 5_000 });

    expect(run).toEqual({ outcome: "failed", cause: "tool-error" });
  });

  it("never records an interrupted command as a pass", async () => {
    const run = await runCommand("kill -TERM $$", log, { timeoutMs: 5_000 });

    expect(run.outcome).toBe("interrupted");
  });
});

describe("awaitCommand", () => {
  it("reports a spawn error as a tool error", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "yaawn-runner-"));
    const log = path.join(dir, "step-1.log");
    try {
      const child = spawn("yaawn-no-such-binary-120", { detached: true });

      const run = await awaitCommand(child, log);

      expect(run).toEqual({ outcome: "failed", cause: "tool-error" });
      expect(readFileSync(log, "utf-8")).toContain("failed to start");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
