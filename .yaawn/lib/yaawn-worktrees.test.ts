import { describe, expect, it } from "vitest";
import type { GitRunner } from "./yaawn-git.js";
import { fastForwardWorktree } from "./yaawn-worktrees.js";

describe("fastForwardWorktree", () => {
  const notAncestor = Object.assign(new Error("not ancestor"), { status: 1 });
  const fakeGit = (facts: {
    head: string;
    ancestors: string[];
    changes?: string;
  }): { run: GitRunner; calls: string[][] } => {
    const calls: string[][] = [];
    const run: GitRunner = (args) => {
      calls.push(args);
      if (args[0] === "rev-parse") return "main\n";
      if (args[2] === "rev-parse") return `${facts.head}\n`;
      if (args[0] === "merge-base") {
        if (facts.ancestors.includes(`${args[2]}..${args[3]}`)) return "";
        throw notAncestor;
      }
      if (args[2] === "status") return facts.changes ?? "";
      return "";
    };
    return { run, calls };
  };
  const merged = (calls: string[][]): boolean =>
    calls.some((args) => args.includes("--ff-only"));

  it("fast-forwards a clean worktree that lags the main copy", () => {
    const { run, calls } = fakeGit({ head: "old", ancestors: ["old..main"] });
    expect(fastForwardWorktree("/wt", run)).toBeNull();
    expect(merged(calls)).toBe(true);
  });

  it("leaves an up-to-date worktree alone", () => {
    const { run, calls } = fakeGit({ head: "main", ancestors: [] });
    expect(fastForwardWorktree("/wt", run)).toBeNull();
    expect(merged(calls)).toBe(false);
  });

  it("keeps a branch with commits of its own on its base", () => {
    const { run, calls } = fakeGit({ head: "own", ancestors: [] });
    expect(fastForwardWorktree("/wt", run)).toMatch(/commits of its own/);
    expect(merged(calls)).toBe(false);
  });

  it("keeps a worktree with changes outside the plans on its base", () => {
    const { run, calls } = fakeGit({
      head: "old",
      ancestors: ["old..main"],
      changes: " M src/index.ts",
    });
    expect(fastForwardWorktree("/wt", run)).toMatch(/uncommitted changes/);
    expect(merged(calls)).toBe(false);
  });
});
