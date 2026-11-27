import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  gitIn,
  head,
  initGitRepo,
  initRemote,
} from "../skills/yaawn-implement/scripts/temp-git.fixture.js";
import { gitFetchUnattended } from "./yaawn-git.js";
import {
  type MainMergeConflict,
  type MainMergeLane,
  abortLeftoverMerge,
  abortMerge,
  checkResolution,
  commitLaneWork,
  commitResolvedMerge,
  fetchMain,
  isBehindMain,
  mergeMain,
} from "./yaawn-main-merge.js";

const branch = "yaawn/164-main-merge";
const mainRef = "refs/remotes/origin/main";
const conflicted =
  "<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> refs/remotes/origin/main\n";

let dir: string;
let mainCopy: string;
let worktree: string;
let lane: MainMergeLane;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "yaawn-main-merge-"));
  mainCopy = path.join(dir, "main");
  worktree = path.join(dir, "yaawn-164-worktree");
  lane = { worktree, issue: 164, mainCopyOf: () => mainCopy, wait: () => {} };
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const remote = (): string => `${mainCopy}.git`;

const issueWorktree = (withRemote = true): void => {
  initGitRepo(mainCopy, { "shared.md": "base\n", "other.md": "other\n" });
  gitIn(mainCopy, ["branch", "-M", "main"]);
  if (withRemote) {
    initRemote(mainCopy);
    gitIn(remote(), ["symbolic-ref", "HEAD", "refs/heads/main"]);
  }
  gitIn(mainCopy, ["worktree", "add", "-q", "-b", branch, worktree]);
};

const commitIn = (
  repo: string,
  file: string,
  content: string,
  subject: string,
): string => {
  writeFileSync(path.join(repo, file), content);
  gitIn(repo, ["add", "-A"]);
  gitIn(repo, ["commit", "-q", "-m", subject]);
  return head(repo);
};

const mainMovesAhead = (file: string, content: string): string => {
  const other = path.join(dir, "other");
  execFileSync("git", ["clone", "-q", "-b", "main", remote(), other], {
    stdio: "ignore",
  });
  gitIn(other, ["config", "user.name", "someone else"]);
  gitIn(other, ["config", "user.email", "else@example.invalid"]);
  gitIn(other, ["config", "commit.gpgsign", "false"]);
  gitIn(other, ["config", "core.hooksPath", path.join(other, ".git", "hooks")]);
  const sha = commitIn(other, file, content, "fix on main");
  gitIn(other, ["push", "-q", "origin", "main"]);
  return sha;
};

const parents = (): string[] =>
  gitIn(worktree, ["log", "-1", "--format=%P"]).trim().split(" ");

const subjectOf = (revision: string): string =>
  gitIn(worktree, ["log", "-1", "--format=%s", revision]).trim();

const mergeInProgress = (): boolean =>
  existsSync(
    path.resolve(
      worktree,
      gitIn(worktree, ["rev-parse", "--git-path", "MERGE_HEAD"]).trim(),
    ),
  );

const fetchedRef = (): string => {
  const fetched = fetchMain(lane);
  return fetched.kind === "fetched" ? fetched.ref : mainRef;
};

const behindWithLaneWork = (): { own: string; ref: string } => {
  issueWorktree();
  const own = commitIn(worktree, "own.md", "own work\n", "own commit");
  writeFileSync(path.join(worktree, "work.md"), "lane work\n");
  mainMovesAhead("fix.md", "the fix\n");
  return { own, ref: fetchedRef() };
};

const mergedBehindLane = (): { own: string; laneCommit: string } => {
  const { own, ref } = behindWithLaneWork();
  commitLaneWork(lane);
  const laneCommit = head(worktree);
  mergeMain(lane, ref);
  return { own, laneCommit };
};

const conflictWithMain = (): MainMergeConflict => {
  issueWorktree();
  commitIn(worktree, "shared.md", "ours\n", "own change");
  mainMovesAhead("shared.md", "theirs\n");
  const merge = mergeMain(lane, fetchedRef());
  expect(merge.kind).toBe("conflict");
  return merge as MainMergeConflict;
};

const resolve = (): void =>
  writeFileSync(path.join(worktree, "shared.md"), "ours and theirs\n");

const withAttributes = (attributes: string): void => {
  const file = path.resolve(
    worktree,
    gitIn(worktree, ["rev-parse", "--git-path", "info/attributes"]).trim(),
  );
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, attributes);
};

describe("fetchMain", () => {
  it("fetches the remote default branch into the shared repository", () => {
    issueWorktree();
    const fix = mainMovesAhead("fix.md", "the fix\n");

    const fetched = fetchMain(lane);

    expect([fetched, gitIn(mainCopy, ["rev-parse", mainRef]).trim()]).toEqual([
      { kind: "fetched", ref: mainRef },
      fix,
    ]);
  });

  it("fetches the branch the remote advertises, not a stale cached remote HEAD", () => {
    issueWorktree();
    gitIn(mainCopy, ["push", "-q", "origin", "main:old"]);
    gitIn(mainCopy, ["fetch", "-q", "origin"]);
    gitIn(mainCopy, ["remote", "set-head", "origin", "old"]);

    expect(fetchMain(lane)).toEqual({ kind: "fetched", ref: mainRef });
  });

  it("skips the check without a remote", () => {
    issueWorktree(false);

    expect(fetchMain(lane)).toEqual({ kind: "skip", reason: "no remote" });
  });

  it("skips the check when the fetch fails", () => {
    issueWorktree();
    gitIn(mainCopy, [
      "remote",
      "set-url",
      "origin",
      path.join(dir, "missing.git"),
    ]);

    const fetched = fetchMain(lane);

    expect(fetched.kind === "skip" && fetched.reason).toMatch(
      /^fetch failed: \S/,
    );
  });

  it("retries a fetch that failed on a ref lock held by a parallel lane", () => {
    issueWorktree();
    const calls: string[][] = [];
    const lockedOnce = (folder: string, args: string[]): string => {
      calls.push(args);
      if (calls.length === 1) {
        throw Object.assign(new Error("fetch failed"), {
          status: 1,
          stderr: `error: cannot lock ref '${mainRef}': Unable to create '${remote()}/${mainRef}.lock': File exists.`,
        });
      }
      return gitFetchUnattended(folder, args);
    };

    const fetched = fetchMain({ ...lane, fetch: lockedOnce });

    expect([fetched, calls.length]).toEqual([
      { kind: "fetched", ref: mainRef },
      2,
    ]);
  });
});

describe("isBehindMain", () => {
  it("tells a branch behind main from one that is not", () => {
    issueWorktree();
    const before = isBehindMain(lane, fetchedRef());
    mainMovesAhead("fix.md", "the fix\n");

    expect([before, isBehindMain(lane, fetchedRef())]).toEqual([false, true]);
  });
});

describe("commitLaneWork", () => {
  it("commits the lane's work with the before-merge message", () => {
    behindWithLaneWork();

    const committed = commitLaneWork(lane);

    expect([committed, subjectOf("HEAD")]).toEqual([
      { kind: "committed" },
      "chore(yaawn): implement work before merging main for #164",
    ]);
  });

  it("makes no commit when there is nothing to commit", () => {
    issueWorktree();
    const before = head(worktree);

    expect([commitLaneWork(lane), head(worktree)]).toEqual([
      { kind: "nothing" },
      before,
    ]);
  });

  it("refuses a secret file in the lane's work and commits nothing", () => {
    issueWorktree();
    const before = head(worktree);
    writeFileSync(path.join(worktree, ".env"), "TOKEN=secret\n");

    const committed = commitLaneWork(lane);

    expect([
      committed.kind,
      committed.kind === "failed" && committed.reason.includes(".env"),
      head(worktree),
    ]).toEqual(["failed", true, before]);
  });

  it("refuses the main copy", () => {
    issueWorktree();

    expect(commitLaneWork({ ...lane, worktree: mainCopy })).toEqual({
      kind: "failed",
      reason: "refusing the main copy",
    });
  });
});

describe("mergeMain", () => {
  it("merges main with a merge commit on top of the lane's work", () => {
    const { laneCommit } = mergedBehindLane();

    expect([parents().length, parents()[0], subjectOf("HEAD^1")]).toEqual([
      2,
      laneCommit,
      "chore(yaawn): implement work before merging main for #164",
    ]);
  });

  it("keeps the branch's own commits unchanged", () => {
    const { own, laneCommit } = mergedBehindLane();
    const firstParents = gitIn(worktree, ["rev-list", "--first-parent", "HEAD"])
      .trim()
      .split("\n");

    expect(firstParents.slice(1, 3)).toEqual([laneCommit, own]);
  });

  it("brings main's fix into the worktree", () => {
    mergedBehindLane();

    expect(existsSync(path.join(worktree, "fix.md"))).toBe(true);
  });

  it("names the merge as made by the run", () => {
    mergedBehindLane();

    expect(subjectOf("HEAD")).toBe("chore(yaawn): merge origin/main for #164");
  });

  it("reports up to date when the branch is not behind", () => {
    issueWorktree();
    const before = head(worktree);

    expect([mergeMain(lane, fetchedRef()), head(worktree)]).toEqual([
      { kind: "up-to-date" },
      before,
    ]);
  });

  it("lists the conflicted files", () => {
    expect(conflictWithMain().files).toEqual(["shared.md"]);
  });

  it("names the ref it merged", () => {
    expect(conflictWithMain().ref).toBe(mainRef);
  });
});

describe("resolving a conflict with main", () => {
  it("fails the check while conflict markers remain", () => {
    const conflict = conflictWithMain();
    writeFileSync(path.join(worktree, "shared.md"), conflicted);

    expect(checkResolution(lane, conflict)).toEqual({
      kind: "markers-remain",
      files: ["shared.md"],
    });
  });

  it("fails the check while a diff3 base marker remains", () => {
    const conflict = conflictWithMain();
    writeFileSync(path.join(worktree, "shared.md"), "ours\n||||||| base\nbase\n");

    expect(checkResolution(lane, conflict).kind).toBe("markers-remain");
  });

  it("fails the check while a longer marker of a nested conflict remains", () => {
    const conflict = conflictWithMain();
    writeFileSync(path.join(worktree, "shared.md"), "<<<<<<<<< Temporary merge branch 1\nours\n");

    expect(checkResolution(lane, conflict).kind).toBe("markers-remain");
  });

  it("fails the check while a marker of the file's configured smaller size remains", () => {
    const conflict = conflictWithMain();
    withAttributes("shared.md conflict-marker-size=5\n");
    writeFileSync(path.join(worktree, "shared.md"), "<<<<< HEAD\nours\n");

    expect(checkResolution(lane, conflict).kind).toBe("markers-remain");
  });

  it("accepts a line shorter than the file's configured marker size", () => {
    const conflict = conflictWithMain();
    withAttributes("shared.md conflict-marker-size=9\n");
    writeFileSync(path.join(worktree, "shared.md"), "Title\n=======\n");

    expect(checkResolution(lane, conflict)).toEqual({ kind: "resolved" });
  });

  it("fails the check when the session changed another file", () => {
    const conflict = conflictWithMain();
    resolve();
    writeFileSync(path.join(worktree, "other.md"), "touched\n");

    expect(checkResolution(lane, conflict)).toEqual({
      kind: "other-files-changed",
      files: ["other.md"],
    });
  });

  it("fails the check when the session created a new file", () => {
    const conflict = conflictWithMain();
    resolve();
    writeFileSync(path.join(worktree, "new.md"), "new\n");

    expect(checkResolution(lane, conflict)).toEqual({
      kind: "other-files-changed",
      files: ["new.md"],
    });
  });

  it("never follows or accepts a conflicted file replaced by a symlink", () => {
    const conflict = conflictWithMain();
    const outside = path.join(dir, "outside.md");
    writeFileSync(outside, conflicted);
    rmSync(path.join(worktree, "shared.md"));
    symlinkSync(outside, path.join(worktree, "shared.md"));

    expect(checkResolution(lane, conflict)).toEqual({ kind: "unreadable", files: ["shared.md"] });
  });

  it("commits a resolved merge with a merge commit", () => {
    const conflict = conflictWithMain();
    resolve();

    const committed = commitResolvedMerge(lane, conflict);

    expect([committed, parents().length, mergeInProgress()]).toEqual([
      { kind: "committed" },
      2,
      false,
    ]);
  });

  it("commits nothing while markers remain", () => {
    const conflict = conflictWithMain();
    const before = head(worktree);

    expect([commitResolvedMerge(lane, conflict), head(worktree)]).toEqual([
      { kind: "markers-remain", files: ["shared.md"] },
      before,
    ]);
  });

  it("aborts the merge back to the pre-merge HEAD", () => {
    issueWorktree();
    const own = commitIn(worktree, "shared.md", "ours\n", "own change");
    mainMovesAhead("shared.md", "theirs\n");
    mergeMain(lane, fetchedRef());

    expect([abortMerge(lane), head(worktree), mergeInProgress()]).toEqual([
      { kind: "aborted" },
      own,
      false,
    ]);
  });
});

describe("abortLeftoverMerge", () => {
  it("aborts a merge a stopped lane left in progress", () => {
    conflictWithMain();

    expect([abortLeftoverMerge(lane), mergeInProgress()]).toEqual([
      { kind: "aborted" },
      false,
    ]);
  });

  it("does nothing without a merge in progress", () => {
    issueWorktree();

    expect(abortLeftoverMerge(lane)).toEqual({ kind: "none" });
  });
});
