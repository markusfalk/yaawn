import { describe, expect, it } from "vitest";
import type { GitRunner } from "./yaawn-git.js";
import {
  type StartPointFacts,
  decideStartPoint,
  readStartPointFacts,
  worktreeAddArgs,
} from "./yaawn-start-point.js";

const ownWorktree = "/home/dev/repo/yaawn-25-move-worktree-creation-inside-project";
const ownBranch = "yaawn/25-move-worktree-creation-inside-project";

const gitFailure = (status: number, stderr = ""): Error =>
  Object.assign(new Error("Command failed"), { status, stderr });

// Answers each git call by its subcommand; an Error answer is thrown.
const fakeGit = (
  answers: Record<string, string | Error>,
  calls: string[][] = [],
): GitRunner => (args) => {
  calls.push(args);
  const subcommand = args[0] === "-C" ? args[2] : args[0];
  const answer = answers[subcommand] ?? "";
  if (answer instanceof Error) throw answer;
  return answer;
};

const startFacts = (overrides: Partial<StartPointFacts>): StartPointFacts => ({
  branch: ownBranch,
  localBranchExists: false,
  remote: "origin",
  lookup: { exitCode: 0, reason: "" },
  ...overrides,
});

describe("decideStartPoint", () => {
  it("reuses an existing local branch", () => {
    expect(decideStartPoint(startFacts({ localBranchExists: true }))).toEqual({ kind: "reuse" });
  });

  it("tracks the branch the remote has", () => {
    expect(decideStartPoint(startFacts({}))).toEqual({
      kind: "track",
      remote: "origin",
      upstream: `origin/${ownBranch}`,
    });
  });

  it("starts from HEAD when the remote lacks the branch", () => {
    const facts = startFacts({ lookup: { exitCode: 2, reason: "" } });
    expect(decideStartPoint(facts)).toEqual({ kind: "head" });
  });

  it("starts from HEAD when no remote is configured", () => {
    expect(decideStartPoint(startFacts({ remote: null, lookup: null }))).toEqual({ kind: "head" });
  });

  it("fails when the remote cannot be reached", () => {
    const facts = startFacts({ lookup: { exitCode: 128, reason: "fatal: could not read from remote" } });
    expect(decideStartPoint(facts)).toEqual({
      kind: "fail",
      reason: `could not reach origin to look up ${ownBranch} — remote unreachable: fatal: could not read from remote`,
    });
  });

  it("fails when a remote was not looked up", () => {
    expect(decideStartPoint(startFacts({ lookup: null })).kind).toBe("fail");
  });
});

describe("worktreeAddArgs", () => {
  it("checks out an existing branch", () => {
    expect(worktreeAddArgs(ownWorktree, ownBranch, { kind: "reuse" })).toEqual([
      "worktree", "add", ownWorktree, ownBranch,
    ]);
  });

  it("creates the branch tracking the remote one", () => {
    const start = { kind: "track", remote: "origin", upstream: `origin/${ownBranch}` } as const;
    expect(worktreeAddArgs(ownWorktree, ownBranch, start)).toEqual([
      "worktree", "add", "--track", "-b", ownBranch, ownWorktree, `origin/${ownBranch}`,
    ]);
  });

  it("creates the branch from HEAD", () => {
    expect(worktreeAddArgs(ownWorktree, ownBranch, { kind: "head" })).toEqual([
      "worktree", "add", "-b", ownBranch, ownWorktree, "HEAD",
    ]);
  });
});

describe("readStartPointFacts", () => {
  const missingLocally = { "show-ref": gitFailure(1) };

  it("skips the remote when the local branch exists", () => {
    const calls: string[][] = [];
    expect(readStartPointFacts(ownBranch, fakeGit({}, calls)).localBranchExists).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it("looks the branch up on the main copy's upstream remote", () => {
    const calls: string[][] = [];
    const run = fakeGit({ ...missingLocally, "symbolic-ref": "main\n", config: "origin\n" }, calls);
    expect(readStartPointFacts(ownBranch, run)).toEqual(
      startFacts({ lookup: { exitCode: 0, reason: "" } }),
    );
    expect(calls).toContainEqual(["ls-remote", "--exit-code", "origin", `refs/heads/${ownBranch}`]);
  });

  it("records the exit code of a failed lookup", () => {
    const run = fakeGit({
      ...missingLocally,
      "symbolic-ref": "main",
      config: "origin",
      "ls-remote": gitFailure(2),
    });
    expect(readStartPointFacts(ownBranch, run).lookup?.exitCode).toBe(2);
  });

  it("looks up no remote when the main copy has no upstream", () => {
    const run = fakeGit({ ...missingLocally, "symbolic-ref": "main", config: gitFailure(1) });
    expect(readStartPointFacts(ownBranch, run).remote).toBeNull();
  });

  it("refuses a remote name that could pass for an option", () => {
    const run = fakeGit({ ...missingLocally, "symbolic-ref": "main", config: "--upload-pack=x" });
    expect(() => readStartPointFacts(ownBranch, run)).toThrow();
  });

  it("refuses an unexpected branch name", () => {
    expect(() => readStartPointFacts("--force", fakeGit({}))).toThrow();
  });
});
