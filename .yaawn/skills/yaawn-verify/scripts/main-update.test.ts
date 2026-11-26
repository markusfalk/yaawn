import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { MainMergeLane } from "../../../lib/yaawn-main-merge.js";
import {
  gitIn,
  head,
  initGitRepo,
  initRemote,
  pushedHead,
  rejectPushes,
} from "../../yaawn-implement/scripts/temp-git.fixture.js";
import {
  abortMainConflict,
  resolveMainConflict,
  updateFromMain,
} from "./main-update.js";

const branch = "yaawn/80-verify-executed-plan-works-from-any-worktree";

let dir: string;
let mainCopy: string;
let worktree: string;
let lane: MainMergeLane;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "yaawn-main-update-"));
  mainCopy = path.join(dir, "main");
  worktree = path.join(dir, "yaawn-80-worktree");
  lane = { worktree, issue: 80, mainCopyOf: () => mainCopy, wait: () => {} };
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const remote = (): string => `${mainCopy}.git`;

const commitIn = (repo: string, file: string, content: string): void => {
  writeFileSync(path.join(repo, file), content);
  gitIn(repo, ["add", "-A"]);
  gitIn(repo, ["commit", "-q", "-m", `change ${file}`]);
};

// The issue's worktree on its own pushed branch, next to the main copy.
const issueWorktree = (withRemote = true): void => {
  initGitRepo(mainCopy, { "shared.md": "base\n" });
  gitIn(mainCopy, ["branch", "-M", "main"]);
  if (withRemote) {
    initRemote(mainCopy);
    gitIn(remote(), ["symbolic-ref", "HEAD", "refs/heads/main"]);
  }
  gitIn(mainCopy, ["worktree", "add", "-q", "-b", branch, worktree]);
  commitIn(worktree, "own.md", "own work\n");
  if (withRemote) gitIn(worktree, ["push", "-q", "-u", "origin", branch]);
};

// Another issue's pull request lands on main while this one is in flight.
const mainMovesAhead = (file: string, content: string): void => {
  const other = path.join(dir, "other");
  execFileSync("git", ["clone", "-q", "-b", "main", remote(), other], {
    stdio: "ignore",
  });
  gitIn(other, ["config", "user.name", "someone else"]);
  gitIn(other, ["config", "user.email", "else@example.invalid"]);
  gitIn(other, ["config", "commit.gpgsign", "false"]);
  gitIn(other, ["config", "core.hooksPath", path.join(other, ".git", "hooks")]);
  commitIn(other, file, content);
  gitIn(other, ["push", "-q", "origin", "main"]);
};

const parents = (): string[] =>
  gitIn(worktree, ["log", "-1", "--format=%P"]).trim().split(" ");

const read = (file: string): string =>
  readFileSync(path.join(worktree, file), "utf-8");

const mergeInProgress = (): boolean =>
  existsSync(
    path.resolve(
      worktree,
      gitIn(worktree, ["rev-parse", "--git-path", "MERGE_HEAD"]).trim(),
    ),
  );

const conflictWithMain = (): string => {
  issueWorktree();
  commitIn(worktree, "shared.md", "ours\n");
  mainMovesAhead("shared.md", "theirs\n");
  return head(worktree);
};

const resolve = (): void =>
  writeFileSync(path.join(worktree, "shared.md"), "ours and theirs\n");

describe("updateFromMain", () => {
  it("leaves a branch alone that already holds main", () => {
    issueWorktree();
    const before = head(worktree);

    expect([updateFromMain(lane, "keep"), head(worktree)]).toEqual([
      { kind: "up-to-date" },
      before,
    ]);
  });

  it("merges main into a branch behind it and pushes the merge", () => {
    issueWorktree();
    mainMovesAhead("fix.md", "the fix\n");

    const update = updateFromMain(lane, "keep");

    expect([
      update,
      parents().length,
      read("fix.md"),
      pushedHead(worktree),
    ]).toEqual([
      {
        kind: "merged",
        main: "origin/main",
        push: { pushed: true, failure: null },
      },
      2,
      "the fix\n",
      head(worktree),
    ]);
  });

  it("keeps the merge and names why when the push is rejected", () => {
    issueWorktree();
    mainMovesAhead("fix.md", "the fix\n");
    rejectPushes(mainCopy, "push rejected by hook");

    const update = updateFromMain(lane, "keep");

    expect(update.kind === "merged" && update.push).toEqual({
      pushed: false,
      failure: expect.stringContaining("push rejected by hook"),
    });
    expect(parents()).toHaveLength(2);
  });

  it("keeps a conflicting merge waiting for its resolution", () => {
    const before = conflictWithMain();

    const update = updateFromMain(lane, "keep");

    expect([update, head(worktree), mergeInProgress()]).toEqual([
      {
        kind: "conflict",
        main: "origin/main",
        files: ["shared.md"],
        merge: "waiting",
      },
      before,
      true,
    ]);
  });

  it("reports a waiting conflict again instead of merging anew", () => {
    conflictWithMain();
    updateFromMain(lane, "keep");

    expect(updateFromMain(lane, "keep")).toEqual({
      kind: "conflict",
      main: "origin/main",
      files: ["shared.md"],
      merge: "waiting",
    });
  });

  it("aborts a conflicting merge when asked to", () => {
    const before = conflictWithMain();

    const update = updateFromMain(lane, "abort");

    expect([update, head(worktree), mergeInProgress(), read("shared.md")]).toEqual([
      {
        kind: "conflict",
        main: "origin/main",
        files: ["shared.md"],
        merge: { kind: "aborted" },
      },
      before,
      false,
      "ours\n",
    ]);
  });

  it("does not merge into a worktree with uncommitted changes", () => {
    issueWorktree();
    mainMovesAhead("fix.md", "the fix\n");
    writeFileSync(path.join(worktree, "own.md"), "unsaved work\n");
    const before = head(worktree);

    expect([updateFromMain(lane, "keep"), head(worktree), read("own.md")]).toEqual([
      {
        kind: "not-merged",
        main: "origin/main",
        reason: "uncommitted changes in the worktree",
        inProgress: false,
      },
      before,
      "unsaved work\n",
    ]);
  });

  it("never aborts a merge the developer started by hand", () => {
    conflictWithMain();
    gitIn(worktree, ["fetch", "-q", "origin"]);
    try {
      gitIn(worktree, ["merge", "-q", "origin/main"]);
    } catch {
      // The developer's own merge stops on the conflict.
    }

    const update = updateFromMain(lane, "keep");

    expect([update.kind === "not-merged" && update.inProgress, mergeInProgress()]).toEqual([
      true,
      true,
    ]);
  });

  it("refuses the main copy", () => {
    issueWorktree();
    mainMovesAhead("fix.md", "the fix\n");

    const update = updateFromMain({ ...lane, worktree: mainCopy }, "keep");

    expect(update.kind === "not-merged" && update.reason).toBe(
      "refusing the main copy",
    );
  });

  it("cannot check main without a remote", () => {
    issueWorktree(false);

    expect(updateFromMain(lane, "keep")).toEqual({
      kind: "not-checked",
      reason: "no remote",
    });
  });
});

describe("resolveMainConflict", () => {
  it("commits the resolved merge with the run's message and pushes it", () => {
    conflictWithMain();
    updateFromMain(lane, "keep");
    resolve();

    const resolution = resolveMainConflict(lane);

    expect([
      resolution,
      parents().length,
      gitIn(worktree, ["log", "-1", "--format=%s"]).trim(),
      pushedHead(worktree),
      mergeInProgress(),
    ]).toEqual([
      {
        kind: "resolved",
        main: "origin/main",
        files: ["shared.md"],
        push: { pushed: true, failure: null },
      },
      2,
      "chore(yaawn): merge origin/main for #80",
      head(worktree),
      false,
    ]);
  });

  it("refuses while conflict markers remain, and the merge still waits", () => {
    conflictWithMain();
    updateFromMain(lane, "keep");

    expect([resolveMainConflict(lane), mergeInProgress()]).toEqual([
      { kind: "markers-remain", files: ["shared.md"] },
      true,
    ]);
  });

  it("refuses a resolution that changed another file", () => {
    conflictWithMain();
    updateFromMain(lane, "keep");
    resolve();
    writeFileSync(path.join(worktree, "own.md"), "changed on the side\n");

    expect(resolveMainConflict(lane)).toEqual({
      kind: "other-files-changed",
      files: ["own.md"],
    });
  });

  it("has nothing to resolve without a kept conflict", () => {
    issueWorktree();

    expect(resolveMainConflict(lane)).toEqual({ kind: "none" });
  });

  it("drops a kept conflict whose merge was concluded elsewhere", () => {
    conflictWithMain();
    updateFromMain(lane, "keep");
    gitIn(worktree, ["merge", "--abort"]);

    expect(resolveMainConflict(lane)).toEqual({ kind: "none" });
  });
});

describe("abortMainConflict", () => {
  it("aborts the kept merge and forgets it", () => {
    const before = conflictWithMain();
    updateFromMain(lane, "keep");

    expect([
      abortMainConflict(lane),
      head(worktree),
      mergeInProgress(),
      abortMainConflict(lane),
    ]).toEqual([{ kind: "aborted" }, before, false, { kind: "none" }]);
  });
});
