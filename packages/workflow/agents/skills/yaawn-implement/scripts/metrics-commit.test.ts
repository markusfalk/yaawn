import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrOutcomeMetric } from "./metrics.js";
import {
  commitFailedStepMetrics,
  commitMetricsChanges,
  recordIssueOutcome,
  recoverPendingMetrics,
} from "./metrics-commit.js";
import {
  allowPushes,
  committedFiles,
  gitIn,
  head,
  initGitRepo,
  initRemote,
  lastMessage,
  pushedHead,
  rejectPushes,
  warnings,
} from "./temp-git.fixture.js";

let dir: string;
let mainCopy: string;
let worktree: string;

const initRepo = (repo: string): void =>
  initGitRepo(repo, {
    "notes.md": "notes\n",
    ".yaawn/.gitignore": "metrics/step-markers/\n",
  });

const writeRunLine = (repo: string, issue = 115): void => {
  const runs = path.join(repo, ".yaawn", "metrics", "runs");
  mkdirSync(runs, { recursive: true });
  writeFileSync(path.join(runs, `yaawn-${issue}.jsonl`), `{"step":"design"}\n`);
};

const commitInWorktree = (step: string, issue?: number): void => {
  commitMetricsChanges(worktree, step, issue, () => mainCopy);
};

// The remote echoes a credential-bearing URL, as a hosting server's policy
// message may: the warning must never repeat it.
const rejectPushesWithCredentials = (repo: string): void =>
  rejectPushes(repo, "push rejected by https://ci:s3cret@example.invalid/policy");

beforeEach(() => {
  dir = realpathSync(mkdtempSync(path.join(tmpdir(), "yaawn-metrics-commit-")));
  mainCopy = path.join(dir, "main");
  worktree = path.join(dir, "yaawn-115-worktree");
  initRepo(mainCopy);
  initRepo(worktree);
  initRemote(worktree);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe("commitMetricsChanges", () => {
  it("creates no commit and prints nothing when the metrics folder has no changes", () => {
    const before = head(worktree);

    commitInWorktree("design", 115);

    expect(head(worktree)).toBe(before);
    expect(warnings()).toEqual([]);
  });

  it("never commits in the main copy and stays quiet about it", () => {
    writeRunLine(mainCopy);
    const before = head(mainCopy);

    commitMetricsChanges(mainCopy, "design", 115, () => mainCopy);

    expect(head(mainCopy)).toBe(before);
    expect(gitIn(mainCopy, ["status", "--porcelain"])).toBe("?? .yaawn/metrics/\n");
    expect(warnings()).toEqual([]);
  });

  it("warns once and never throws when a commit-msg hook rejects the commit", () => {
    const hook = path.join(worktree, ".git", "hooks", "commit-msg");
    writeFileSync(hook, "#!/bin/sh\necho 'subject rejected by commitlint' >&2\nexit 1\n");
    chmodSync(hook, 0o755);
    writeRunLine(worktree);
    const before = head(worktree);

    expect(() => commitInWorktree("design", 115)).not.toThrow();

    expect(head(worktree)).toBe(before);
    expect(warnings()).toEqual([
      "metrics-commit: auto-commit skipped (subject rejected by commitlint)",
    ]);
  });

  it("warns once and never throws when another run holds the index lock", () => {
    // git localizes its messages; the C locale keeps the "fatal:" prefix stable.
    vi.stubEnv("LC_ALL", "C");
    writeFileSync(path.join(worktree, ".git", "index.lock"), "");
    writeRunLine(worktree);
    const before = head(worktree);

    expect(() => commitInWorktree("implement", 115)).not.toThrow();

    expect(head(worktree)).toBe(before);
    expect(warnings()).toHaveLength(1);
    expect(warnings()[0]).toMatch(/^metrics-commit: auto-commit skipped \(fatal: .*index\.lock/);
  });

  it("leaves both references out of the message when the run has no issue", () => {
    writeRunLine(worktree);

    commitInWorktree("document");

    expect(lastMessage(worktree)).toBe("chore(yaawn): record document usage");
    expect(warnings()).toEqual([]);
  });

  it("never stages the git-ignored step markers", () => {
    const markers = path.join(worktree, ".yaawn", "metrics", "step-markers");
    mkdirSync(markers, { recursive: true });
    writeFileSync(path.join(markers, "copilot-design"), "{}\n");
    writeRunLine(worktree);

    commitInWorktree("design", 115);

    expect(committedFiles(worktree)).toBe(".yaawn/metrics/runs/yaawn-115.jsonl");
    expect(gitIn(worktree, ["status", "--porcelain", "--ignored"])).toBe(
      "!! .yaawn/metrics/step-markers/\n",
    );
  });

  it("keeps the human's other changes, staged or not, out of the commit", () => {
    writeFileSync(path.join(worktree, "notes.md"), "edited by the human\n");
    writeFileSync(path.join(worktree, "draft.md"), "staged by the human\n");
    gitIn(worktree, ["add", "--", "draft.md"]);
    writeFileSync(path.join(worktree, "scratch.md"), "untracked\n");
    writeRunLine(worktree);

    commitInWorktree("verify", 115);

    expect(lastMessage(worktree)).toBe("chore(yaawn): record verify usage for #115\n\nrefs #115");
    expect(committedFiles(worktree)).toBe(".yaawn/metrics/runs/yaawn-115.jsonl");
    expect(gitIn(worktree, ["status", "--porcelain"])).toBe(
      "A  draft.md\n M notes.md\n?? scratch.md\n",
    );
  });

  it("commits a new metrics log even when the repo hides untracked files", () => {
    gitIn(worktree, ["config", "status.showUntrackedFiles", "no"]);
    writeRunLine(worktree);

    commitInWorktree("design", 115);

    expect(lastMessage(worktree)).toBe("chore(yaawn): record design usage for #115\n\nrefs #115");
    expect(committedFiles(worktree)).toBe(".yaawn/metrics/runs/yaawn-115.jsonl");
    expect(warnings()).toEqual([]);
  });

  it("never commits to the enclosing repository from a folder nested in it", () => {
    const nested = path.join(worktree, "nested");
    mkdirSync(nested);
    writeRunLine(nested);
    const before = head(worktree);

    commitMetricsChanges(nested, "design", 115, () => mainCopy);

    expect(head(worktree)).toBe(before);
    expect(warnings()).toEqual(["metrics-commit: auto-commit skipped (not a worktree root)"]);
  });

  it("keeps the commit and warns once without throwing when the branch has no upstream", () => {
    gitIn(worktree, ["branch", "--unset-upstream"]);
    writeRunLine(worktree);
    const before = head(worktree);

    let pushed: boolean | undefined;
    expect(() => {
      pushed = commitMetricsChanges(worktree, "design", 115, () => mainCopy);
    }).not.toThrow();

    expect(pushed).toBe(false);
    expect(head(worktree)).not.toBe(before);
    expect(committedFiles(worktree)).toBe(".yaawn/metrics/runs/yaawn-115.jsonl");
    expect(warnings()).toEqual(["metrics-commit: auto-push skipped (no upstream branch)"]);
  });

  it("warns once with the credentials redacted and never throws when the remote rejects the push", () => {
    rejectPushesWithCredentials(worktree);
    writeRunLine(worktree);
    const before = pushedHead(worktree);

    let pushed: boolean | undefined;
    expect(() => {
      pushed = commitMetricsChanges(worktree, "design", 115, () => mainCopy);
    }).not.toThrow();

    expect(pushed).toBe(false);
    expect(pushedHead(worktree)).toBe(before);
    expect(committedFiles(worktree)).toBe(".yaawn/metrics/runs/yaawn-115.jsonl");
    expect(warnings()).toEqual([
      "metrics-commit: auto-push skipped (remote: push rejected by https://***@example.invalid/policy)",
    ]);
  });

  it("pushes over SSH in batch mode, so a passphrase or host-key prompt fails instead of waiting", () => {
    const sshArgs = path.join(dir, "ssh-args");
    const fakeSsh = path.join(dir, "bin", "ssh");
    mkdirSync(path.dirname(fakeSsh));
    writeFileSync(fakeSsh, `#!/bin/sh\nprintf '%s\\n' "$@" > '${sshArgs}'\nexit 255\n`);
    chmodSync(fakeSsh, 0o755);
    vi.stubEnv("GIT_SSH_COMMAND", `'${fakeSsh}'`);
    gitIn(worktree, ["remote", "set-url", "origin", "ssh://git@example.invalid/repo.git"]);
    writeRunLine(worktree);

    commitInWorktree("design", 115);

    expect(readFileSync(sshArgs, "utf-8").split("\n")).toContain("BatchMode=yes");
  });

  it("pushes the metrics commit a rejected push left behind on the next run", () => {
    rejectPushesWithCredentials(worktree);
    writeRunLine(worktree);
    commitInWorktree("design", 115);
    allowPushes(worktree);
    vi.mocked(console.error).mockClear();

    const pushed = commitMetricsChanges(worktree, "verify", 115, () => mainCopy);

    expect(pushed).toBe(true);
    expect(lastMessage(worktree)).toBe("chore(yaawn): record design usage for #115\n\nrefs #115");
    expect(pushedHead(worktree)).toBe(head(worktree));
    expect(warnings()).toEqual([]);
  });

  it("rejects a step name that is not a plain lowercase word before it reaches the message", () => {
    writeRunLine(worktree);
    const before = head(worktree);

    commitInWorktree("design\n\nSigned-off-by: someone", 115);

    expect(head(worktree)).toBe(before);
    expect(warnings()).toEqual(["metrics-commit: auto-commit skipped (invalid step)"]);
  });
});

describe("recordIssueOutcome", () => {
  const prOutcome: PrOutcomeMetric = {
    type: "outcome",
    timestamp: "2026-11-19T09:00:00.000Z",
    issue: 115,
    kind: "pr",
    number: 412,
    branch: "yaawn/115-worktree",
    state: "open",
    openedAt: "2026-11-19T09:00:00.000Z",
    verifyResult: "passed",
  };

  it("appends the outcome line, commits it and pushes it to the branch's upstream", () => {
    const recorded = recordIssueOutcome(worktree, 115, prOutcome, () => mainCopy);

    expect(recorded).toEqual({
      logPath: path.join(worktree, ".yaawn", "metrics", "runs", "yaawn-115.jsonl"),
      pushed: true,
      failure: null,
    });
    expect(lastMessage(worktree)).toBe(
      "chore(yaawn): record pull request outcome for #115\n\nrefs #115",
    );
    expect(committedFiles(worktree)).toBe(".yaawn/metrics/runs/yaawn-115.jsonl");
    expect(pushedHead(worktree)).toBe(head(worktree));
    expect(warnings()).toEqual([]);
  });

  it("never commits or pushes in the main copy and stays quiet about it", () => {
    initRemote(mainCopy);
    gitIn(mainCopy, ["commit", "-q", "--allow-empty", "-m", "local work of the human"]);
    const before = head(mainCopy);
    const remoteBefore = pushedHead(mainCopy);

    const recorded = recordIssueOutcome(mainCopy, 115, prOutcome, () => mainCopy);

    expect(recorded.pushed).toBe(false);
    expect(head(mainCopy)).toBe(before);
    expect(pushedHead(mainCopy)).toBe(remoteBefore);
    expect(gitIn(mainCopy, ["status", "--porcelain"])).toBe("?? .yaawn/metrics/\n");
    expect(warnings()).toEqual([]);
  });

  it("never commits or pushes the enclosing repository from a folder nested in it", () => {
    const nested = path.join(worktree, "nested");
    mkdirSync(nested);
    gitIn(worktree, ["commit", "-q", "--allow-empty", "-m", "local work of the human"]);
    const before = head(worktree);
    const remoteBefore = pushedHead(worktree);

    const recorded = recordIssueOutcome(nested, 115, prOutcome, () => mainCopy);

    expect(recorded.failure).toBe("auto-commit skipped (not a worktree root)");
    expect(head(worktree)).toBe(before);
    expect(pushedHead(worktree)).toBe(remoteBefore);
  });

  it("keeps the outcome line committed and returns the redacted push failure for the caller's one warning", () => {
    rejectPushesWithCredentials(worktree);
    const remoteBefore = pushedHead(worktree);

    const recorded = recordIssueOutcome(worktree, 115, prOutcome, () => mainCopy);

    expect(recorded.failure).toBe(
      "auto-push skipped (remote: push rejected by https://***@example.invalid/policy)",
    );
    expect(lastMessage(worktree)).toBe(
      "chore(yaawn): record pull request outcome for #115\n\nrefs #115",
    );
    expect(pushedHead(worktree)).toBe(remoteBefore);
    expect(warnings()).toEqual([]);
  });
});

describe("recoverPendingMetrics", () => {
  const recover = (): ReturnType<typeof recoverPendingMetrics> =>
    recoverPendingMetrics(worktree, 115, () => mainCopy);

  const commitNotes = (): void => {
    writeFileSync(path.join(worktree, "notes.md"), "the human's work\n");
    gitIn(worktree, ["commit", "-q", "-am", "the human's work"]);
  };

  it("commits the pending metrics and pushes the metrics commits a rejected push left behind", () => {
    rejectPushesWithCredentials(worktree);
    writeRunLine(worktree);
    commitInWorktree("design", 115);
    allowPushes(worktree);
    writeRunLine(worktree, 116);

    expect(recover()).toEqual({ pushed: true, failure: null });
    expect(lastMessage(worktree)).toBe("chore(yaawn): record pending metrics for #115\n\nrefs #115");
    expect(pushedHead(worktree)).toBe(head(worktree));
  });

  it("never pushes when an unpushed commit holds the human's work", () => {
    commitNotes();
    writeRunLine(worktree);
    const remoteBefore = pushedHead(worktree);

    expect(recover()).toEqual({ pushed: false, failure: null });
    expect(pushedHead(worktree)).toBe(remoteBefore);
  });

  it("never pushes when an unpushed commit is a merge", () => {
    writeRunLine(worktree);
    commitInWorktree("design", 115);
    const merge = gitIn(worktree, [
      "commit-tree", "HEAD^{tree}", "-p", "HEAD", "-p", "HEAD~1", "-m", "merge",
    ]).trim();
    gitIn(worktree, ["merge", "-q", "--ff-only", merge]);
    const remoteBefore = pushedHead(worktree);

    expect(recover()).toEqual({ pushed: false, failure: null });
    expect(pushedHead(worktree)).toBe(remoteBefore);
  });
});

describe("commitFailedStepMetrics", () => {
  const commitFailedStep = (): boolean =>
    commitFailedStepMetrics(worktree, "design", 115, () => mainCopy);

  it("commits and pushes the metrics when no other commit waits to be pushed", () => {
    writeRunLine(worktree);

    commitFailedStep();

    expect(pushedHead(worktree)).toBe(head(worktree));
  });

  it("never pushes a commit the failed step made outside the metrics folder", () => {
    writeFileSync(path.join(worktree, "notes.md"), "the failed step's work\n");
    gitIn(worktree, ["commit", "-q", "-am", "the failed step's work"]);
    const remoteBefore = pushedHead(worktree);
    writeRunLine(worktree);

    commitFailedStep();

    expect(pushedHead(worktree)).toBe(remoteBefore);
  });

  it("keeps the metrics commit locally when another commit waits to be pushed", () => {
    writeFileSync(path.join(worktree, "notes.md"), "the failed step's work\n");
    gitIn(worktree, ["commit", "-q", "-am", "the failed step's work"]);
    writeRunLine(worktree);

    commitFailedStep();

    expect(lastMessage(worktree)).toBe("chore(yaawn): record design usage for #115\n\nrefs #115");
  });

  it("warns once with a fixed reason when another commit waits to be pushed", () => {
    writeFileSync(path.join(worktree, "notes.md"), "the failed step's work\n");
    gitIn(worktree, ["commit", "-q", "-am", "the failed step's work"]);
    writeRunLine(worktree);

    commitFailedStep();

    expect(warnings()).toEqual([
      "metrics-commit: auto-push skipped (unpushed commits outside the metrics folder; metrics kept locally)",
    ]);
  });
});
