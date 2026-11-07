import { describe, expect, it } from "vitest";
import type { GitRunner } from "./yaawn-git.js";
import {
  type RemovalFacts,
  type WorktreeState,
  classifyRemoval,
  readWorktreeState,
  removeIssueWorktree,
} from "./yaawn-worktree-removal.js";

const mainCopy = "/home/dev/repo/main";

const ownWorktree = "/home/dev/repo/yaawn-25-move-worktree-creation-inside-project";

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

const cleanState: WorktreeState = {
  untracked: [],
  uncommitted: [],
  hasUpstream: true,
  unpushed: 0,
};

const removalFacts = (overrides: Partial<RemovalFacts>): RemovalFacts => ({
  issue: 25,
  check: { status: "ok", path: ownWorktree, message: "" },
  mainCopy,
  toplevel: mainCopy,
  state: cleanState,
  ...overrides,
});

const removalWith = (state: Partial<WorktreeState>) =>
  classifyRemoval(removalFacts({ state: { ...cleanState, ...state } }));

describe("classifyRemoval", () => {
  it("offers a clean, pushed worktree for removal", () => {
    expect(classifyRemoval(removalFacts({}))).toEqual({
      kind: "removable",
      worktree: { path: ownWorktree, branch: "yaawn/25", mainCopy },
    });
  });

  it("keeps the main copy", () => {
    const result = classifyRemoval(
      removalFacts({ check: { status: "warn", path: mainCopy, message: "" }, state: null }),
    );
    expect(result).toEqual({
      kind: "stays",
      reason: `#25 has no worktree of its own — the main copy ${mainCopy} stays`,
    });
  });

  it("keeps the worktree when the check failed", () => {
    const result = classifyRemoval(
      removalFacts({ check: { status: "fail", path: null, message: "is locked" }, state: null }),
    );
    expect(result).toEqual({ kind: "stays", reason: "is locked" });
  });

  it("keeps the worktree the session runs in and points to the main copy", () => {
    const result = classifyRemoval(removalFacts({ toplevel: ownWorktree }));
    expect(result).toEqual({
      kind: "stays",
      reason: `this session runs inside #25's worktree ${ownWorktree} — run from the main copy ${mainCopy} to be offered its removal`,
    });
  });

  it("keeps the worktree when the session runs in a subdirectory of it", () => {
    const result = classifyRemoval(removalFacts({ toplevel: `${ownWorktree}/packages` }));
    expect(result.kind).toBe("stays");
  });

  it("names every blocking untracked file", () => {
    expect(removalWith({ untracked: ["notes.md", "draft/idea.ts"] })).toEqual({
      kind: "stays",
      reason: `worktree ${ownWorktree} stays — untracked files would be lost: notes.md, draft/idea.ts`,
    });
  });

  it("keeps a worktree with uncommitted changes", () => {
    expect(removalWith({ uncommitted: ["src/app.ts"] })).toEqual({
      kind: "stays",
      reason: `worktree ${ownWorktree} stays — it has uncommitted changes: src/app.ts`,
    });
  });

  it("keeps a worktree whose branch has no upstream", () => {
    expect(removalWith({ hasUpstream: false })).toEqual({
      kind: "stays",
      reason: `worktree ${ownWorktree} stays — branch yaawn/25 has no upstream, so its commits exist only here`,
    });
  });

  it("keeps a worktree with unpushed commits", () => {
    expect(removalWith({ unpushed: 2 })).toEqual({
      kind: "stays",
      reason: `worktree ${ownWorktree} stays — branch yaawn/25 has 2 commits not pushed yet`,
    });
  });

  it("keeps the worktree when its state could not be read", () => {
    expect(classifyRemoval(removalFacts({ state: null })).kind).toBe("stays");
  });
});

describe("readWorktreeState", () => {
  it("lists untracked files and uncommitted changes", () => {
    const run = fakeGit({
      "ls-files": "notes.md\0draft/idea.ts\0",
      status: " M src/app.ts\nA  src/new.ts\n",
      "rev-list": "0\n",
    });
    expect(readWorktreeState(ownWorktree, run)).toEqual({
      untracked: ["notes.md", "draft/idea.ts"],
      uncommitted: ["src/app.ts", "src/new.ts"],
      hasUpstream: true,
      unpushed: 0,
    });
  });

  it("asks git only for files that are not ignored", () => {
    const calls: string[][] = [];
    readWorktreeState(ownWorktree, fakeGit({ "rev-list": "0" }, calls));
    expect(calls).toContainEqual([
      "-C", ownWorktree, "ls-files", "--others", "--exclude-standard", "-z",
    ]);
  });

  it("counts unpushed commits", () => {
    expect(readWorktreeState(ownWorktree, fakeGit({ "rev-list": "3\n" })).unpushed).toBe(3);
  });

  it("notices a missing upstream without counting commits", () => {
    const calls: string[][] = [];
    const state = readWorktreeState(
      ownWorktree,
      fakeGit({ "rev-parse": gitFailure(128) }, calls),
    );
    expect(state.hasUpstream).toBe(false);
    expect(calls.some((args) => args.includes("rev-list"))).toBe(false);
  });
});

describe("removeIssueWorktree", () => {
  const target = { path: ownWorktree, mainCopy };

  it("removes the worktree and its branch from the main copy", () => {
    const calls: string[][] = [];
    expect(removeIssueWorktree(25, target, fakeGit({}, calls))).toEqual({
      kind: "removed",
      worktree: ownWorktree,
      branch: "yaawn/25",
    });
    expect(calls).toEqual([
      ["-C", mainCopy, "worktree", "remove", ownWorktree],
      ["-C", mainCopy, "branch", "-d", "yaawn/25"],
    ]);
  });

  it("never forces the removal", () => {
    const calls: string[][] = [];
    removeIssueWorktree(25, target, fakeGit({}, calls));
    const flags = calls.flat();
    expect(flags).not.toContain("--force");
    expect(flags).not.toContain("-f");
    expect(flags).not.toContain("-D");
  });

  it("removes nothing when git refuses to remove the worktree", () => {
    const calls: string[][] = [];
    const run = fakeGit(
      { worktree: gitFailure(128, "fatal: contains modified or untracked files") },
      calls,
    );
    expect(removeIssueWorktree(25, target, run)).toEqual({
      kind: "worktree-kept",
      worktree: ownWorktree,
      branch: "yaawn/25",
      reason: "fatal: contains modified or untracked files",
    });
    expect(calls.some((args) => args.includes("branch"))).toBe(false);
  });

  it("reports the kept branch when git refuses to delete it", () => {
    const run = fakeGit({ branch: gitFailure(1, "error: the branch is not fully merged") });
    expect(removeIssueWorktree(25, target, run)).toEqual({
      kind: "branch-kept",
      worktree: ownWorktree,
      branch: "yaawn/25",
      reason: "error: the branch is not fully merged",
    });
  });

  it("refuses to remove the main copy", () => {
    const calls: string[][] = [];
    const result = removeIssueWorktree(25, { path: mainCopy, mainCopy }, fakeGit({}, calls));
    expect(result.kind).toBe("worktree-kept");
    expect(calls).toEqual([]);
  });

  it("refuses a relative worktree path", () => {
    const calls: string[][] = [];
    const result = removeIssueWorktree(25, { path: "yaawn-25", mainCopy }, fakeGit({}, calls));
    expect(result.kind).toBe("worktree-kept");
    expect(calls).toEqual([]);
  });

  it("rejects an issue that is not a positive integer", () => {
    expect(() => removeIssueWorktree(0, target, fakeGit({}))).toThrow();
  });
});
