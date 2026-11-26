import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  bareLayoutProject,
  commitFile,
  gitIn,
  head,
  plainClone,
  publishCommit,
  status,
} from "./yaawn-bare-layout.fixture.js";
import {
  blockedUpdateReason,
  classifyMainCopyState,
  describeMainCopyState,
  missingMainCopyReason,
  parseAheadBehind,
  syncMainCopy,
} from "./yaawn-main-copy-sync.js";
import { bareLayoutRequired } from "./yaawn-worktrees.js";

describe("parseAheadBehind", () => {
  it("reads git's tab-separated ahead and behind counts", () => {
    expect(parseAheadBehind("2\t3")).toEqual({ ahead: 2, behind: 3 });
  });

  it("ignores the trailing newline git prints", () => {
    expect(parseAheadBehind("0\t5\n")).toEqual({ ahead: 0, behind: 5 });
  });

  it("reads zero counts", () => {
    expect(parseAheadBehind("0\t0\n")).toEqual({ ahead: 0, behind: 0 });
  });

  it.each(["", "\n", "3", "a\tb", "1\t2\t3", "-1\t2", "1.5\t2"])(
    "rejects malformed output %j",
    (output) => {
      expect(parseAheadBehind(output)).toBeNull();
    },
  );
});

describe("classifyMainCopyState", () => {
  it("is up to date with no commits on either side", () => {
    expect(classifyMainCopyState({ ahead: 0, behind: 0 })).toEqual({
      kind: "up-to-date",
    });
  });

  it("is behind when only the upstream has new commits", () => {
    expect(classifyMainCopyState({ ahead: 0, behind: 3 })).toEqual({
      kind: "behind",
      behind: 3,
    });
  });

  it("is ahead when only the main copy has new commits", () => {
    expect(classifyMainCopyState({ ahead: 2, behind: 0 })).toEqual({
      kind: "ahead",
      ahead: 2,
    });
  });

  it("has diverged when both sides have new commits", () => {
    expect(classifyMainCopyState({ ahead: 2, behind: 3 })).toEqual({
      kind: "diverged",
      ahead: 2,
      behind: 3,
    });
  });
});

describe("describeMainCopyState", () => {
  it("reports an up-to-date main copy", () => {
    expect(describeMainCopyState({ kind: "up-to-date" })).toBe(
      "main copy is up to date",
    );
  });

  it("says the launch brings a behind main copy up to date", () => {
    expect(describeMainCopyState({ kind: "behind", behind: 3 })).toBe(
      "main copy is 3 commits behind — the launch will bring it up to date",
    );
  });

  it("says lanes start from a main copy that is ahead", () => {
    expect(describeMainCopyState({ kind: "ahead", ahead: 2 })).toBe(
      "main copy is 2 commits ahead — lanes start from it",
    );
  });

  it("uses the singular for one commit", () => {
    expect(describeMainCopyState({ kind: "behind", behind: 1 })).toBe(
      "main copy is 1 commit behind — the launch will bring it up to date",
    );
  });

  it("asks to reconcile a diverged main copy by hand", () => {
    expect(
      describeMainCopyState({ kind: "diverged", ahead: 2, behind: 3 }),
    ).toBe(
      "main copy has diverged (2 ahead, 3 behind) — reconcile it by hand first",
    );
  });
});

describe("blockedUpdateReason", () => {
  it("names uncommitted changes as what blocks the update", () => {
    expect(blockedUpdateReason(3)).toBe(
      "main copy is 3 commits behind and uncommitted changes block the update — commit or stash them first",
    );
  });
});

describe("syncMainCopy", () => {
  let scratch: string;

  beforeEach(() => {
    scratch = mkdtempSync(path.join(tmpdir(), "yaawn-main-copy-sync-lib-"));
  });

  afterEach(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  // HEAD and the working tree, which a stop must leave as they were.
  const snapshot = (repo: string): { head: string; status: string } => ({
    head: head(repo),
    status: status(repo),
  });

  describe("when nothing is to pull", () => {
    it("leaves an up-to-date main copy unchanged", async () => {
      const { mainCopy } = bareLayoutProject(scratch);

      const result = await syncMainCopy(mainCopy);

      expect(result).toEqual({ ok: true, state: { kind: "up-to-date" }, updated: false });
    });

    it("leaves a main copy with only local commits unchanged", async () => {
      const { mainCopy } = bareLayoutProject(scratch);
      commitFile(mainCopy, "local.md", "local\n");

      const result = await syncMainCopy(mainCopy);

      expect(result).toEqual({ ok: true, state: { kind: "ahead", ahead: 1 }, updated: false });
    });
  });

  describe("when two steps start together", () => {
    it("lets the second sync wait and then find the main copy up to date", async () => {
      const { mainCopy, publisher } = bareLayoutProject(scratch);
      publishCommit(publisher, "news.md");

      const results = await Promise.all([syncMainCopy(mainCopy), syncMainCopy(mainCopy)]);

      expect(results).toEqual(
        expect.arrayContaining([
          { ok: true, state: { kind: "behind", behind: 1 }, updated: true },
          { ok: true, state: { kind: "up-to-date" }, updated: false },
        ]),
      );
    });
  });

  describe("when the update is not safe", () => {
    it("stops a behind main copy with uncommitted changes", async () => {
      const { mainCopy, publisher } = bareLayoutProject(scratch);
      publishCommit(publisher, "news.md");
      writeFileSync(path.join(mainCopy, "README.md"), "edited\n");
      const before = snapshot(mainCopy);

      const result = await syncMainCopy(mainCopy);

      expect({ result, after: snapshot(mainCopy) }).toEqual({
        result: {
          ok: false,
          reason:
            "main copy is 1 commit behind and uncommitted changes block the update — commit or stash them first",
        },
        after: before,
      });
    });

    it("stops a behind main copy with untracked files", async () => {
      const { mainCopy, publisher } = bareLayoutProject(scratch);
      publishCommit(publisher, "news.md");
      writeFileSync(path.join(mainCopy, "draft.md"), "draft\n");
      const before = snapshot(mainCopy);

      const result = await syncMainCopy(mainCopy);

      expect({ result, after: snapshot(mainCopy) }).toEqual({
        result: {
          ok: false,
          reason:
            "main copy is 1 commit behind and uncommitted changes block the update — commit or stash them first",
        },
        after: before,
      });
    });

    // The main copy's plan files are the human's own work, unlike the run
    // files in an issue worktree, so they block the update too.
    const syncOutcome = async (mainCopy: string) => {
      const before = snapshot(mainCopy);
      const result = await syncMainCopy(mainCopy);
      return { result, after: snapshot(mainCopy), before };
    };

    const blocked = (before: { head: string; status: string }) => ({
      result: { ok: false, reason: blockedUpdateReason(1) },
      after: before,
      before,
    });

    it("stops a behind main copy with an untracked plan file", async () => {
      const { mainCopy, publisher } = bareLayoutProject(scratch);
      publishCommit(publisher, "news.md");
      mkdirSync(path.join(mainCopy, ".yaawn", "plans"), { recursive: true });
      writeFileSync(path.join(mainCopy, ".yaawn", "plans", "draft.md"), "draft\n");

      const outcome = await syncOutcome(mainCopy);

      expect(outcome).toEqual(blocked(outcome.before));
    });

    it("stops a behind main copy with a changed tracked plan file", async () => {
      const { mainCopy, publisher } = bareLayoutProject(scratch);
      mkdirSync(path.join(publisher, ".yaawn", "plans"), { recursive: true });
      publishCommit(publisher, ".yaawn/plans/notes.md");
      gitIn(mainCopy, ["pull", "-q", "--ff-only"]);
      publishCommit(publisher, "news.md");
      writeFileSync(path.join(mainCopy, ".yaawn", "plans", "notes.md"), "edited\n");

      const outcome = await syncOutcome(mainCopy);

      expect(outcome).toEqual(blocked(outcome.before));
    });

    it("stops a behind main copy with untracked files even when git hides them", async () => {
      const { mainCopy, publisher } = bareLayoutProject(scratch);
      publishCommit(publisher, "news.md");
      gitIn(mainCopy, ["config", "status.showUntrackedFiles", "no"]);
      writeFileSync(path.join(mainCopy, "draft.md"), "draft\n");

      const outcome = await syncOutcome(mainCopy);

      expect(outcome).toEqual(blocked(outcome.before));
    });

    it("stops a diverged main copy", async () => {
      const { mainCopy, publisher } = bareLayoutProject(scratch);
      publishCommit(publisher, "news.md");
      commitFile(mainCopy, "local.md", "local\n");
      const before = snapshot(mainCopy);

      const result = await syncMainCopy(mainCopy);

      expect({ result, after: snapshot(mainCopy) }).toEqual({
        result: {
          ok: false,
          reason: "main copy has diverged (1 ahead, 1 behind) — reconcile it by hand first",
        },
        after: before,
      });
    });

    it("stops a main copy on another branch", async () => {
      const { mainCopy, publisher } = bareLayoutProject(scratch);
      publishCommit(publisher, "news.md");
      gitIn(mainCopy, ["switch", "-q", "-c", "feature", "--track", "origin/main"]);
      const before = snapshot(mainCopy);

      const result = await syncMainCopy(mainCopy);

      expect({ result, after: snapshot(mainCopy) }).toEqual({
        result: {
          ok: false,
          reason: "main copy is on feature, not main — switch back to main first",
        },
        after: before,
      });
    });

    it("stops a main copy on a detached HEAD", async () => {
      const { mainCopy, publisher } = bareLayoutProject(scratch);
      publishCommit(publisher, "news.md");
      gitIn(mainCopy, ["switch", "-q", "--detach"]);
      const before = snapshot(mainCopy);

      const result = await syncMainCopy(mainCopy);

      expect({ result, after: snapshot(mainCopy) }).toEqual({
        result: {
          ok: false,
          reason: "main copy is on a detached HEAD, not main — switch back to main first",
        },
        after: before,
      });
    });

    it("stops a main copy whose branch has no upstream", async () => {
      const { mainCopy, publisher } = bareLayoutProject(scratch);
      publishCommit(publisher, "news.md");
      gitIn(mainCopy, ["branch", "--unset-upstream"]);
      const before = snapshot(mainCopy);

      const result = await syncMainCopy(mainCopy);

      expect({ result, after: snapshot(mainCopy) }).toEqual({
        result: {
          ok: false,
          reason:
            "main copy's branch has no upstream — set one with `git branch --set-upstream-to`",
        },
        after: before,
      });
    });

    it("stops when the remote cannot be reached", async () => {
      const { mainCopy } = bareLayoutProject(scratch);
      gitIn(mainCopy, ["remote", "set-url", "origin", path.join(scratch, "gone.git")]);
      const before = snapshot(mainCopy);

      const result = await syncMainCopy(mainCopy);

      expect({
        reason: result.ok ? null : result.reason.split(":")[0],
        after: snapshot(mainCopy),
      }).toEqual({
        reason: "could not fetch the main copy's upstream — remote unreachable",
        after: before,
      });
    });

    it("stops a project without the bare-repo layout", async () => {
      const { publisher } = bareLayoutProject(scratch);
      const clone = plainClone(scratch);
      publishCommit(publisher, "news.md");
      const before = snapshot(clone);

      const result = await syncMainCopy(clone);

      expect({ result, after: snapshot(clone) }).toEqual({
        result: { ok: false, reason: bareLayoutRequired },
        after: before,
      });
    });
  });

  describe("when it finds the main copy from the current folder", () => {
    let previousCwd: string;

    beforeEach(() => {
      previousCwd = process.cwd();
    });

    afterEach(() => {
      process.chdir(previousCwd);
    });

    it("stops an off-branch main copy even when an issue worktree holds the default branch", async () => {
      const { project, mainCopy, publisher } = bareLayoutProject(scratch);
      publishCommit(publisher, "news.md");
      gitIn(mainCopy, ["switch", "-q", "-c", "feature", "--track", "origin/main"]);
      const issueWorktree = path.join(project, "yaawn-1-issue");
      gitIn(path.join(project, ".git"), ["worktree", "add", "-q", issueWorktree, "main"]);
      const before = { mainCopy: snapshot(mainCopy), issue: snapshot(issueWorktree) };
      process.chdir(issueWorktree);

      const result = await syncMainCopy();

      expect({
        result,
        after: { mainCopy: snapshot(mainCopy), issue: snapshot(issueWorktree) },
      }).toEqual({
        result: {
          ok: false,
          reason: "main copy is on feature, not main — switch back to main first",
        },
        after: before,
      });
    });

    it("stops a project without the bare-repo layout on a feature branch", async () => {
      const { publisher } = bareLayoutProject(scratch);
      const clone = plainClone(scratch);
      publishCommit(publisher, "news.md");
      gitIn(clone, ["switch", "-q", "-c", "feature", "--track", "origin/main"]);
      process.chdir(clone);

      const result = await syncMainCopy();

      expect(result).toEqual({ ok: false, reason: bareLayoutRequired });
    });

    it("stops when no checkout sits at the main copy's place", async () => {
      const { project, mainCopy, publisher } = bareLayoutProject(scratch);
      publishCommit(publisher, "news.md");
      const moved = path.join(project, "elsewhere");
      gitIn(path.join(project, ".git"), ["worktree", "move", mainCopy, moved]);
      const before = snapshot(moved);
      process.chdir(moved);

      const result = await syncMainCopy();

      expect({ result, after: snapshot(moved) }).toEqual({
        result: { ok: false, reason: missingMainCopyReason },
        after: before,
      });
    });
  });
});
