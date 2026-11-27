import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  gitIn,
  head,
  initGitRepo,
  initRemote,
  rejectPushes,
} from "../skills/yaawn-implement/scripts/temp-git.fixture.js";
import { commitAndPushStep, isSecretPath } from "./yaawn-step-push.js";

const branch = "yaawn/115-auto-push";
const remoteBranch = `refs/heads/${branch}`;

let dir: string;
let mainCopy: string;
let worktree: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "yaawn-step-push-"));
  mainCopy = path.join(dir, "main");
  worktree = path.join(dir, "yaawn-115-worktree");
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

const remote = (): string => `${mainCopy}.git`;

const remoteHead = (): string => gitIn(remote(), ["rev-parse", remoteBranch]).trim();

// An issue worktree whose branch is already on the remote with an upstream.
const issueWorktreeWithUpstream = (): void => {
  initGitRepo(mainCopy);
  initRemote(mainCopy);
  gitIn(mainCopy, ["worktree", "add", "-q", "-b", branch, worktree]);
  gitIn(worktree, ["push", "-q", "-u", "origin", branch]);
};

// Someone else pushes a commit to the issue branch, so the remote moves ahead.
const remoteMovesAhead = (file: string): string => {
  const other = path.join(dir, "other");
  execFileSync("git", ["clone", "-q", "-b", branch, remote(), other], { stdio: "ignore" });
  gitIn(other, ["config", "user.name", "someone else"]);
  gitIn(other, ["config", "user.email", "else@example.invalid"]);
  gitIn(other, ["config", "commit.gpgsign", "false"]);
  gitIn(other, ["config", "core.hooksPath", path.join(other, ".git", "hooks")]);
  writeFileSync(path.join(other, file), "someone else's work\n");
  gitIn(other, ["add", "-A"]);
  gitIn(other, ["commit", "-q", "-m", "someone else's commit"]);
  gitIn(other, ["push", "-q", "origin", branch]);
  return head(other);
};

// An issue worktree whose branch has never been pushed, so it has no upstream.
const issueWorktreeWithoutUpstream = (): void => {
  initGitRepo(mainCopy);
  initRemote(mainCopy);
  gitIn(mainCopy, ["worktree", "add", "-q", "-b", branch, worktree]);
};

// A local hook of the worktree (core.hooksPath points into the main copy) that
// prints the message and fails.
const failingHook = (name: string, message: string): void => {
  const hook = path.join(mainCopy, ".git", "hooks", name);
  writeFileSync(hook, `#!/bin/sh\necho '${message}' >&2\nexit 1\n`);
  chmodSync(hook, 0o755);
};

const shortHead = (): string => gitIn(worktree, ["rev-parse", "--short", "HEAD"]).trim();

const lastSubject = (): string => gitIn(worktree, ["log", "-1", "--format=%s"]).trim();

const rebaseInProgress = (): boolean =>
  ["rebase-merge", "rebase-apply"].some((name) =>
    existsSync(path.resolve(worktree, gitIn(worktree, ["rev-parse", "--git-path", name]).trim())),
  );

const pushStep = () =>
  commitAndPushStep({ worktree, step: "design", issue: 115, mainCopyOf: () => mainCopy });

describe("commitAndPushStep to an existing upstream", () => {
  it("rebases onto the remote branch that moved ahead and pushes again", () => {
    issueWorktreeWithUpstream();
    const theirs = remoteMovesAhead("theirs.md");
    writeFileSync(path.join(worktree, "notes.md"), "the step's work\n");

    const outcome = pushStep();

    expect(outcome.result).toBe("pushed");
    expect(remoteHead()).toBe(head(worktree));
    expect(gitIn(worktree, ["rev-parse", "HEAD^"]).trim()).toBe(theirs);
    expect(gitIn(worktree, ["log", "-1", "--format=%s"]).trim()).toBe("chore(yaawn): design step for #115");
    expect(gitIn(worktree, ["status", "--porcelain"])).toBe("");
    const shortSha = gitIn(worktree, ["rev-parse", "--short", "HEAD"]).trim();
    expect(outcome.line).toBe(`step-push: pushed design for #115 to ${branch} (${shortSha})`);
  });

  it("gives up with one failure line when the push after the rebase is rejected too", () => {
    issueWorktreeWithUpstream();
    const theirs = remoteMovesAhead("theirs.md");
    rejectPushes(mainCopy, "remote says no");
    writeFileSync(path.join(worktree, "notes.md"), "the step's work\n");

    const outcome = pushStep();

    expect(outcome.result).toBe("failed");
    expect(outcome.line).toMatch(/^step-push: not pushed — .*remote says no.*; changes kept in /);
    expect(outcome.line.endsWith(`; changes kept in ${worktree}`)).toBe(true);
    expect(vi.mocked(console.error)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(console.error)).toHaveBeenCalledWith(outcome.line);
    expect(remoteHead()).toBe(theirs);
    expect(gitIn(worktree, ["rev-parse", "HEAD^"]).trim()).toBe(theirs);
    expect(gitIn(worktree, ["status", "--porcelain"])).toBe("");
  });

  it("names the rebased commit kept locally when the push after the rebase is rejected too", () => {
    issueWorktreeWithUpstream();
    remoteMovesAhead("theirs.md");
    rejectPushes(mainCopy, "remote says no");
    writeFileSync(path.join(worktree, "notes.md"), "the step's work\n");

    const outcome = pushStep();

    expect(outcome.line).toContain(`(commit ${shortHead()} kept locally); changes kept in ${worktree}`);
  });
});

const mainMergeSubject = "chore(yaawn): merge origin/main for #115";

// Main moves ahead and the issue branch takes it in with a merge commit, as
// the update before a step does; returns the id of main's new commit.
const issueBranchMergesMovedMain = (): string => {
  writeFileSync(path.join(mainCopy, "main-work.md"), "main's work\n");
  gitIn(mainCopy, ["add", "-A"]);
  gitIn(mainCopy, ["commit", "-q", "-m", "main's commit"]);
  gitIn(mainCopy, ["push", "-q", "origin", "HEAD"]);
  gitIn(worktree, ["merge", "-q", "--no-ff", "--no-edit", "-m", mainMergeSubject, head(mainCopy)]);
  return head(mainCopy);
};

const remoteCommitsWithSubject = (subject: string, options: string[] = []): string[] =>
  gitIn(remote(), ["log", ...options, "--format=%H", "--fixed-strings", `--grep=${subject}`, remoteBranch])
    .split("\n")
    .filter(Boolean);

describe("commitAndPushStep with a main merge on the issue branch", () => {
  it("keeps the main merge commit when it rebases onto the remote branch that moved ahead", () => {
    issueWorktreeWithUpstream();
    issueBranchMergesMovedMain();
    remoteMovesAhead("theirs.md");
    writeFileSync(path.join(worktree, "notes.md"), "the step's work\n");

    pushStep();

    expect(remoteCommitsWithSubject(mainMergeSubject, ["--merges"])).toHaveLength(1);
  });

  it("keeps the ids of main's commits when it rebases onto the remote branch that moved ahead", () => {
    issueWorktreeWithUpstream();
    const mainCommit = issueBranchMergesMovedMain();
    remoteMovesAhead("theirs.md");
    writeFileSync(path.join(worktree, "notes.md"), "the step's work\n");

    pushStep();

    expect(remoteCommitsWithSubject("main's commit")).toEqual([mainCommit]);
  });
});

describe("commitAndPushStep failure paths", () => {
  it("aborts a conflicting rebase and keeps the local commit", () => {
    issueWorktreeWithUpstream();
    const theirs = remoteMovesAhead("notes.md");
    writeFileSync(path.join(worktree, "notes.md"), "the step's work\n");

    const outcome = pushStep();

    expect(outcome.result).toBe("failed");
    expect(outcome.line).toBe(
      `step-push: not pushed — rebase onto the remote branch failed, rebase aborted (commit ${shortHead()} kept locally); changes kept in ${worktree}`,
    );
    expect(vi.mocked(console.error)).toHaveBeenCalledTimes(1);
    expect(rebaseInProgress()).toBe(false);
    expect(lastSubject()).toBe("chore(yaawn): design step for #115");
    expect(gitIn(worktree, ["status", "--porcelain"])).toBe("");
    expect(remoteHead()).toBe(theirs);
  });

  it("names the branch gone when its upstream no longer exists on the remote", () => {
    issueWorktreeWithUpstream();
    gitIn(remote(), ["update-ref", "-d", remoteBranch]);
    writeFileSync(path.join(worktree, "notes.md"), "the step's work\n");

    const outcome = pushStep();

    expect(outcome.result).toBe("failed");
    expect(outcome.line).toBe(
      `step-push: not pushed — branch no longer exists on the remote (commit ${shortHead()} kept locally); changes kept in ${worktree}`,
    );
    expect(gitIn(remote(), ["for-each-ref", remoteBranch])).toBe("");
    expect(lastSubject()).toBe("chore(yaawn): design step for #115");
  });

  it("reports an unreachable remote without the credentials of its URL", () => {
    issueWorktreeWithoutUpstream();
    gitIn(mainCopy, ["remote", "set-url", "origin", "https://user:s3cret@127.0.0.1:1/unreachable.git"]);
    writeFileSync(path.join(worktree, "notes.md"), "the step's work\n");

    const outcome = pushStep();

    expect(outcome.result).toBe("failed");
    expect(outcome.line).toMatch(/^step-push: not pushed — push failed: .+ \(commit [0-9a-f]+ kept locally\); changes kept in /);
    expect(outcome.line).toContain(`(commit ${shortHead()} kept locally); changes kept in ${worktree}`);
    expect(outcome.line).not.toContain("s3cret");
    expect(vi.mocked(console.error)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(console.error)).toHaveBeenCalledWith(outcome.line);
    expect(lastSubject()).toBe("chore(yaawn): design step for #115");
  });

  it("reports a missing remote and commits nothing", () => {
    initGitRepo(mainCopy);
    gitIn(mainCopy, ["worktree", "add", "-q", "-b", branch, worktree]);
    const before = head(worktree);
    writeFileSync(path.join(worktree, "notes.md"), "the step's work\n");

    const outcome = pushStep();

    expect(outcome.result).toBe("failed");
    expect(outcome.line).toBe(`step-push: not pushed — no remote to push to; changes kept in ${worktree}`);
    expect(head(worktree)).toBe(before);
    expect(gitIn(worktree, ["status", "--porcelain"])).toContain("notes.md");
  });

  it.each(["pre-commit", "commit-msg"])("keeps the changes uncommitted when the %s hook fails", (hook) => {
    issueWorktreeWithUpstream();
    const before = head(worktree);
    failingHook(hook, `${hook} says no`);
    writeFileSync(path.join(worktree, "notes.md"), "the step's work\n");

    const outcome = pushStep();

    expect(outcome.result).toBe("failed");
    expect(outcome.line).toBe(
      `step-push: not pushed — commit failed: ${hook} says no; changes kept in ${worktree}`,
    );
    expect(head(worktree)).toBe(before);
    expect(remoteHead()).toBe(before);
    expect(gitIn(worktree, ["status", "--porcelain"])).toContain("notes.md");
  });

  it("keeps the local commit when the pre-push hook rejects the push", () => {
    issueWorktreeWithUpstream();
    const before = head(worktree);
    failingHook("pre-push", "pre-push says no");
    writeFileSync(path.join(worktree, "notes.md"), "the step's work\n");

    const outcome = pushStep();

    expect(outcome.result).toBe("failed");
    expect(outcome.line).toBe(
      `step-push: not pushed — push failed: pre-push says no (commit ${shortHead()} kept locally); changes kept in ${worktree}`,
    );
    expect(remoteHead()).toBe(before);
    expect(lastSubject()).toBe("chore(yaawn): design step for #115");
  });
});

const stagedFiles = (): string => gitIn(worktree, ["diff", "--cached", "--name-only"]).trim();

const notPushedLine = (cause: string, where = worktree): string =>
  `step-push: not pushed — ${cause}; changes kept in ${where}`;

// A branch whose only commit edits notes.md, unlike the issue branch's own.
const conflictingBranch = (): string => {
  const other = "yaawn/115-other-work";
  gitIn(worktree, ["branch", other]);
  writeFileSync(path.join(worktree, "notes.md"), "the issue branch's notes\n");
  gitIn(worktree, ["add", "-A"]);
  gitIn(worktree, ["commit", "-q", "-m", "the issue branch's notes"]);
  gitIn(worktree, ["switch", "-q", other]);
  writeFileSync(path.join(worktree, "notes.md"), "the other branch's notes\n");
  gitIn(worktree, ["add", "-A"]);
  gitIn(worktree, ["commit", "-q", "-m", "the other branch's notes"]);
  gitIn(worktree, ["switch", "-q", branch]);
  return other;
};

const failingGit = (args: string[]): void => {
  expect(() => gitIn(worktree, args)).toThrow();
};

describe("commitAndPushStep guards", () => {
  it("refuses the main copy", () => {
    issueWorktreeWithoutUpstream();
    const before = head(mainCopy);
    writeFileSync(path.join(mainCopy, "notes.md"), "the step's work\n");

    const outcome = commitAndPushStep({ worktree: mainCopy, step: "design", issue: 115, mainCopyOf: () => mainCopy });

    expect(outcome).toEqual({ result: "failed", line: notPushedLine("refusing the main copy", mainCopy) });
    expect(head(mainCopy)).toBe(before);
    expect(gitIn(mainCopy, ["status", "--porcelain"])).toBe("?? notes.md\n");
  });

  it("refuses a folder that is not the root of a worktree", () => {
    issueWorktreeWithoutUpstream();
    const before = head(worktree);
    const subfolder = path.join(worktree, "docs");
    mkdirSync(subfolder);
    writeFileSync(path.join(subfolder, "notes.md"), "the step's work\n");

    const outcome = commitAndPushStep({ worktree: subfolder, step: "design", issue: 115, mainCopyOf: () => mainCopy });

    expect(outcome).toEqual({ result: "failed", line: notPushedLine("not the root of an issue worktree", subfolder) });
    expect(head(worktree)).toBe(before);
    expect(stagedFiles()).toBe("");
  });

  it("refuses the branch the main copy is on", () => {
    initGitRepo(mainCopy);
    initRemote(mainCopy);
    gitIn(mainCopy, ["branch", "-m", "trunk"]);
    gitIn(mainCopy, ["worktree", "add", "-q", "-f", worktree, "trunk"]);
    const before = head(worktree);
    writeFileSync(path.join(worktree, "notes.md"), "the step's work\n");

    const outcome = pushStep();

    expect(outcome).toEqual({ result: "failed", line: notPushedLine("refusing the default branch trunk") });
    expect(head(worktree)).toBe(before);
    expect(stagedFiles()).toBe("");
  });

  it.each(["main", "master"])("refuses the default branch %s in an issue worktree", (defaultBranch) => {
    initGitRepo(mainCopy);
    initRemote(mainCopy);
    gitIn(mainCopy, ["branch", "-m", "trunk"]);
    gitIn(mainCopy, ["worktree", "add", "-q", "-b", defaultBranch, worktree]);
    const before = head(worktree);
    writeFileSync(path.join(worktree, "notes.md"), "the step's work\n");

    const outcome = pushStep();

    expect(outcome).toEqual({ result: "failed", line: notPushedLine(`refusing the default branch ${defaultBranch}`) });
    expect(head(worktree)).toBe(before);
    expect(stagedFiles()).toBe("");
  });

  it.each(["yaawn/116-other-issue", "yaawn/1150-longer-number", "feature/115-auto-push", "prototype/yaawn-116-x"])(
    "refuses the branch %s that is not the issue's own",
    (foreign) => {
      initGitRepo(mainCopy);
      initRemote(mainCopy);
      gitIn(mainCopy, ["worktree", "add", "-q", "-b", foreign, worktree]);
      const before = head(worktree);
      writeFileSync(path.join(worktree, "notes.md"), "the step's work\n");

      const outcome = pushStep();

      expect(outcome).toEqual({ result: "failed", line: notPushedLine(`branch ${foreign} is not the branch of issue #115`) });
      expect(head(worktree)).toBe(before);
      expect(stagedFiles()).toBe("");
    },
  );

  it.each(["yaawn/115", "prototype/yaawn-115-auto-push"])("pushes the issue's own branch %s", (own) => {
    initGitRepo(mainCopy);
    initRemote(mainCopy);
    gitIn(mainCopy, ["worktree", "add", "-q", "-b", own, worktree]);
    writeFileSync(path.join(worktree, "notes.md"), "the step's work\n");

    const outcome = pushStep();

    expect(outcome.result).toBe("pushed");
    expect(gitIn(remote(), ["rev-parse", `refs/heads/${own}`]).trim()).toBe(head(worktree));
  });

  it("refuses an upstream on the remote's default branch and leaves it untouched", () => {
    issueWorktreeWithoutUpstream();
    const defaultBranch = gitIn(mainCopy, ["symbolic-ref", "--short", "HEAD"]).trim();
    gitIn(worktree, ["branch", "-q", "-u", `origin/${defaultBranch}`]);
    const before = gitIn(remote(), ["rev-parse", `refs/heads/${defaultBranch}`]).trim();
    writeFileSync(path.join(worktree, "notes.md"), "the step's work\n");

    const outcome = pushStep();

    expect(outcome).toEqual({ result: "failed", line: notPushedLine("upstream is not the issue branch's own") });
    expect(gitIn(remote(), ["rev-parse", `refs/heads/${defaultBranch}`]).trim()).toBe(before);
    expect(stagedFiles()).toBe("");
  });

  it("refuses a detached HEAD", () => {
    initGitRepo(mainCopy);
    initRemote(mainCopy);
    gitIn(mainCopy, ["worktree", "add", "-q", "--detach", worktree]);
    const before = head(worktree);
    writeFileSync(path.join(worktree, "notes.md"), "the step's work\n");

    const outcome = pushStep();

    expect(outcome).toEqual({ result: "failed", line: notPushedLine("HEAD is detached") });
    expect(head(worktree)).toBe(before);
    expect(stagedFiles()).toBe("");
  });

  it.each([
    ["rebase", ["rebase"]],
    ["merge", ["merge", "--no-edit"]],
    ["cherry-pick", ["cherry-pick"]],
  ])("refuses while a %s is in progress", (operation, command) => {
    issueWorktreeWithUpstream();
    const other = conflictingBranch();
    failingGit([...command, other]);
    const before = head(worktree);
    const pushedBefore = remoteHead();

    const outcome = pushStep();

    expect(outcome).toEqual({ result: "failed", line: notPushedLine(`a ${operation} is in progress`) });
    expect(head(worktree)).toBe(before);
    expect(remoteHead()).toBe(pushedBefore);
  });
});

describe("commitAndPushStep secret guard", () => {
  it("unstages everything and commits nothing when a secret file is staged", () => {
    issueWorktreeWithUpstream();
    const before = head(worktree);
    writeFileSync(path.join(worktree, "notes.md"), "the step's work\n");
    writeFileSync(path.join(worktree, ".env"), "TOKEN=s3cret\n");
    mkdirSync(path.join(worktree, "certs"));
    writeFileSync(path.join(worktree, "certs", "server.pem"), "-----BEGIN PRIVATE KEY-----\n");

    const outcome = pushStep();

    expect(outcome).toEqual({
      result: "failed",
      line: notPushedLine("refusing to commit possible secrets: .env, certs/server.pem (nothing staged)"),
    });
    expect(head(worktree)).toBe(before);
    expect(remoteHead()).toBe(before);
    expect(stagedFiles()).toBe("");
    expect(gitIn(worktree, ["status", "--porcelain"])).toContain("notes.md");
  });

  it("commits and pushes an .env.example", () => {
    issueWorktreeWithUpstream();
    writeFileSync(path.join(worktree, ".env.example"), "TOKEN=\n");

    const outcome = pushStep();

    expect(outcome.result).toBe("pushed");
    expect(gitIn(remote(), ["show", "--name-only", "--format=", remoteBranch]).trim()).toBe(".env.example");
  });

  it("commits the deletion of a tracked secret file", () => {
    initGitRepo(mainCopy, { ".env": "TOKEN=s3cret\n" });
    initRemote(mainCopy);
    gitIn(mainCopy, ["worktree", "add", "-q", "-b", branch, worktree]);
    gitIn(worktree, ["push", "-q", "-u", "origin", branch]);
    rmSync(path.join(worktree, ".env"));

    const outcome = pushStep();

    expect(outcome.result).toBe("pushed");
  });

  it.each([
    ".env",
    ".env.local",
    "config/.env.production",
    "server.pem",
    "TLS.KEY",
    "certs/client.p12",
    "client.pfx",
    "id_rsa",
    ".ssh/id_rsa.pub",
    "keys/id_ed25519",
  ])("flags %s as a possible secret", (file) => {
    expect(isSecretPath(file)).toBe(true);
  });

  it.each([
    ".env.example",
    "config/.env.sample",
    ".envrc.md",
    "environment.ts",
    "keyboard.ts",
    "docs/pem-files.md",
    "my_id_rsa_notes.md",
  ])("lets %s pass", (file) => {
    expect(isSecretPath(file)).toBe(false);
  });
});

// An agent's mid-step commit, or a commit an earlier failed push kept locally.
const commitWaitingLocally = (): string => {
  writeFileSync(path.join(worktree, "waiting.md"), "a commit that was never pushed\n");
  gitIn(worktree, ["add", "-A"]);
  gitIn(worktree, ["commit", "-q", "-m", "a waiting local commit"]);
  return head(worktree);
};

const remoteHasBranch = (): boolean => gitIn(remote(), ["branch", "--list", branch]).trim() !== "";

describe("commitAndPushStep on a clean tree", () => {
  it.each([
    ["with an upstream", issueWorktreeWithUpstream],
    ["without an upstream", issueWorktreeWithoutUpstream],
  ])("pushes nothing when no local commit is waiting %s", (_, issueWorktree) => {
    issueWorktree();

    const outcome = pushStep();

    expect(outcome).toEqual({ result: "nothing", line: "step-push: nothing to push" });
  });

  it("makes no commit and leaves the remote untouched when nothing is waiting", () => {
    issueWorktreeWithUpstream();
    const before = head(worktree);

    pushStep();

    expect([head(worktree), remoteHead()]).toEqual([before, before]);
  });

  it("never creates the remote branch of a branch without upstream when nothing is waiting", () => {
    issueWorktreeWithoutUpstream();

    pushStep();

    expect(remoteHasBranch()).toBe(false);
  });

  it("pushes a waiting local commit to the upstream without a new commit", () => {
    issueWorktreeWithUpstream();
    const waiting = commitWaitingLocally();

    const outcome = pushStep();

    expect(outcome).toEqual({
      result: "pushed",
      line: `step-push: pushed design for #115 to ${branch} (${shortHead()})`,
    });
    expect([head(worktree), remoteHead()]).toEqual([waiting, waiting]);
  });

  it("pushes a waiting local commit of a branch without upstream and sets its upstream", () => {
    issueWorktreeWithoutUpstream();
    const waiting = commitWaitingLocally();

    const outcome = pushStep();

    expect(outcome.result).toBe("pushed");
    expect([remoteHead(), gitIn(worktree, ["rev-parse", "--abbrev-ref", "@{upstream}"]).trim()]).toEqual([
      waiting,
      `origin/${branch}`,
    ]);
  });

  it("pushes a waiting local commit to the upstream that another remote branch already holds", () => {
    issueWorktreeWithUpstream();
    const waiting = commitWaitingLocally();
    gitIn(worktree, ["push", "-q", "origin", "HEAD:refs/heads/yaawn/115-other-work"]);

    const outcome = pushStep();

    expect([outcome.result, remoteHead()]).toEqual(["pushed", waiting]);
  });

  it("creates the remote branch of a branch without upstream that starts from another remote branch", () => {
    issueWorktreeWithoutUpstream();
    const waiting = commitWaitingLocally();
    gitIn(worktree, ["push", "-q", "origin", "HEAD:refs/heads/feature/base"]);

    const outcome = pushStep();

    expect([outcome.result, remoteHead()]).toEqual(["pushed", waiting]);
  });

  it("rebases a waiting local commit onto the remote branch that moved ahead and pushes it", () => {
    issueWorktreeWithUpstream();
    commitWaitingLocally();
    const theirs = remoteMovesAhead("theirs.md");

    const outcome = pushStep();

    expect(outcome.result).toBe("pushed");
    expect([remoteHead(), gitIn(worktree, ["rev-parse", "HEAD^"]).trim(), lastSubject()]).toEqual([
      head(worktree),
      theirs,
      "a waiting local commit",
    ]);
  });
});

describe("commitAndPushStep with a beforeCommit hook", () => {
  const resultFile = (): string => path.join(worktree, "result.md");

  // Writes the line it is handed into a file of the worktree, as an overnight
  // lane writes its result.
  const writeLineToResult = vi.fn((line: string): void => writeFileSync(resultFile(), `${line}\n`));

  const pushStepRecordingTheLine = () =>
    commitAndPushStep({
      worktree,
      step: "implement",
      issue: 115,
      mainCopyOf: () => mainCopy,
      beforeCommit: writeLineToResult,
    });

  afterEach(() => {
    writeLineToResult.mockClear();
  });

  it("hands the line of a successful push, without its commit id, to the hook", () => {
    issueWorktreeWithUpstream();

    pushStepRecordingTheLine();

    expect(writeLineToResult.mock.calls).toEqual([[`step-push: pushed implement for #115 to ${branch}`]]);
  });

  it("commits and pushes what the hook wrote, leaving no change behind", () => {
    issueWorktreeWithUpstream();
    writeFileSync(path.join(worktree, "notes.md"), "the step's work\n");

    pushStepRecordingTheLine();

    expect([
      gitIn(remote(), ["show", `${remoteBranch}:result.md`]),
      gitIn(worktree, ["status", "--porcelain", "--untracked-files=all"]),
    ]).toEqual([`step-push: pushed implement for #115 to ${branch}\n`, ""]);
  });

  it("still returns the pushed line with the commit id", () => {
    issueWorktreeWithUpstream();

    const outcome = pushStepRecordingTheLine();

    expect(outcome).toEqual({
      result: "pushed",
      line: `step-push: pushed implement for #115 to ${branch} (${shortHead()})`,
    });
  });

  it("never calls the hook when a guard refuses the push", () => {
    issueWorktreeWithUpstream();
    gitIn(worktree, ["switch", "-q", "--detach"]);

    pushStepRecordingTheLine();

    expect(writeLineToResult).not.toHaveBeenCalled();
  });

  it("reports a hook that throws as not pushed and commits nothing", () => {
    issueWorktreeWithUpstream();
    const before = head(worktree);
    writeFileSync(path.join(worktree, "notes.md"), "the step's work\n");

    const outcome = commitAndPushStep({
      worktree,
      step: "implement",
      issue: 115,
      mainCopyOf: () => mainCopy,
      beforeCommit: () => {
        throw new Error("disk full");
      },
    });

    expect([outcome, head(worktree)]).toEqual([
      { result: "failed", line: `step-push: not pushed — disk full; changes kept in ${worktree}` },
      before,
    ]);
  });
});
