import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, it, expect, vi } from "vitest";
import {
  type PushedState,
  createPullRequest,
  defaultBranchFailure,
  parseVerifyResult,
  pullRequestTitle,
  pushedStateFailures,
  recordPullRequestOutcome,
} from "./pull-request.js";

const { ghMock } = vi.hoisted(() => ({
  ghMock: vi.fn(),
}));

vi.mock("../../../lib/yaawn-gh.js", () => ({ gh: ghMock }));

const pushed = (overrides: Partial<PushedState>): PushedState => ({
  uncommittedChanges: "",
  hasUpstream: true,
  aheadCount: 0,
  ...overrides,
});

afterEach(() => {
  ghMock.mockReset();
});

describe("pushedStateFailures", () => {
  it("accepts a clean branch that is pushed to its upstream", () => {
    expect(pushedStateFailures(pushed({}))).toEqual([]);
  });

  it("refuses uncommitted changes", () => {
    expect(pushedStateFailures(pushed({ uncommittedChanges: " M src/app.ts\n" }))).toHaveLength(1);
  });

  it("refuses a branch without an upstream", () => {
    expect(pushedStateFailures(pushed({ hasUpstream: false }))).toEqual([
      "the branch has no upstream — push it (git push -u), then run again",
    ]);
  });

  it("refuses commits that are not pushed", () => {
    expect(pushedStateFailures(pushed({ aheadCount: 2 }))).toEqual([
      "2 commit(s) not pushed — push them, then run again",
    ]);
  });
});

describe("defaultBranchFailure", () => {
  it("refuses the default branch", () => {
    expect(defaultBranchFailure("main", "main")).toContain("create a branch");
  });

  it("accepts a feature branch", () => {
    expect(defaultBranchFailure("yaawn/25", "main")).toBeNull();
  });

  it("refuses a detached HEAD", () => {
    expect(defaultBranchFailure("", "main")).toContain("detached");
  });
});

describe("parseVerifyResult", () => {
  it("reads a passed result", () => {
    expect(parseVerifyResult("# Verification: #25\n\nResult: passed\n")).toBe("passed");
  });

  it("reads a failed result", () => {
    expect(parseVerifyResult("# Verification: #25\n\nResult: failed\n")).toBe("failed");
  });

  it("treats a summary without a Result line as missing", () => {
    expect(parseVerifyResult("# Verification: #25\n")).toBe("missing");
  });

  it("treats an absent summary file as missing", () => {
    expect(parseVerifyResult(null)).toBe("missing");
  });
});

describe("pullRequestTitle", () => {
  it("names the pull request yaawn/<issue>-<slug>", () => {
    expect(pullRequestTitle(25, "Verify: executed plan works!")).toBe(
      "yaawn/25-verify-executed-plan-works",
    );
  });

  it("falls back to yaawn/<issue> when the title has no slug", () => {
    expect(pullRequestTitle(25, "✨")).toBe("yaawn/25");
  });
});

describe("createPullRequest", () => {
  it("assigns the pull request to the current GitHub user", async () => {
    ghMock.mockImplementation(async (args: readonly string[]) =>
      args[0] === "issue"
        ? "Verify executed plan works\n"
        : "https://github.com/markusfalk/yaawn/pull/25\n",
    );

    const url = await createPullRequest(25, "yaawn/25", "main");

    expect(url).toBe("https://github.com/markusfalk/yaawn/pull/25");
    expect(ghMock).toHaveBeenCalledWith(
      [
        "pr",
        "create",
        "--title",
        "yaawn/25-verify-executed-plan-works",
        "--body",
        "Closes #25",
        "--assignee",
        "@me",
        "--base",
        "main",
        "--head",
        "yaawn/25",
      ],
    );
  });
});

describe("recordPullRequestOutcome", () => {
  const url = "https://github.com/markusfalk/yaawn/pull/42";
  const now = new Date("2026-11-17T10:00:00.000Z");
  let worktree: string | undefined;

  const recordIn = (dir: string): Promise<string | null> =>
    recordPullRequestOutcome({
      issue: 25,
      url,
      branch: "yaawn/25",
      verifyResult: "passed",
      worktree: dir,
      now,
    });

  const createWorktree = (): string => {
    worktree = mkdtempSync(path.join(tmpdir(), "yaawn-pr-outcome-"));
    return worktree;
  };

  const logPathIn = (dir: string): string =>
    path.join(dir, ".yaawn", "metrics", "runs", "yaawn-25.jsonl");

  afterEach(() => {
    if (worktree) rmSync(worktree, { recursive: true, force: true });
    worktree = undefined;
  });

  it("records the opened pull request with its number, branch, open time and verification result in the issue's log", async () => {
    const dir = createWorktree();
    ghMock.mockResolvedValue('{"number":42,"createdAt":"2026-11-10T09:00:00Z"}\n');

    const written = await recordIn(dir);

    expect(ghMock).toHaveBeenCalledWith(["pr", "view", url, "--json", "number,createdAt"]);
    expect(written).toBe(logPathIn(dir));
    const lines = readFileSync(logPathIn(dir), "utf-8").trim().split("\n");
    expect(lines.map((line) => JSON.parse(line))).toEqual([
      {
        type: "outcome",
        timestamp: now.toISOString(),
        issue: 25,
        kind: "pr",
        number: 42,
        branch: "yaawn/25",
        state: "open",
        openedAt: "2026-11-10T09:00:00Z",
        verifyResult: "passed",
      },
    ]);
  });

  const writeLog = (dir: string, content: string): void => {
    mkdirSync(path.dirname(logPathIn(dir)), { recursive: true });
    writeFileSync(logPathIn(dir), content);
  };

  it("does not record the pull request again when its log already holds it", async () => {
    const dir = createWorktree();
    const existing =
      '{"type":"run","timestamp":"2026-11-09T08:00:00.000Z","issue":25}\n' +
      '{"type":"outcome","timestamp":"2026-11-10T09:05:00.000Z","issue":25,"kind":"pr","number":42,"branch":"yaawn/25","state":"open","openedAt":"2026-11-10T09:00:00.000Z","verifyResult":"passed"}\n';
    writeLog(dir, existing);
    ghMock.mockResolvedValue('{"number":42,"createdAt":"2026-11-10T09:00:00Z"}\n');

    expect(await recordIn(dir)).toBeNull();
    expect(readFileSync(logPathIn(dir), "utf-8")).toBe(existing);
  });

  it("completes a pull request line that lacks the branch, open time and verification result", async () => {
    const dir = createWorktree();
    writeLog(
      dir,
      '{"type":"outcome","timestamp":"2026-11-10T09:05:00.000Z","issue":25,"kind":"pr","number":42,"state":"open"}\n',
    );
    ghMock.mockResolvedValue('{"number":42,"createdAt":"2026-11-10T09:00:00Z"}\n');

    expect(await recordIn(dir)).toBe(logPathIn(dir));
  });

  it("records the pull request when its only line lacks the issue and timestamp", async () => {
    const dir = createWorktree();
    writeLog(dir, '{"type":"outcome","kind":"pr","number":42,"branch":"yaawn/25","openedAt":"2026-11-10T09:00:00Z","verifyResult":"passed"}\n');
    ghMock.mockResolvedValue('{"number":42,"createdAt":"2026-11-10T09:00:00Z"}\n');

    expect(await recordIn(dir)).toBe(logPathIn(dir));
  });

  it("records the pull request when its only line names another issue", async () => {
    const dir = createWorktree();
    writeLog(
      dir,
      '{"type":"outcome","timestamp":"2026-11-10T09:05:00.000Z","issue":26,"kind":"pr","number":42,"branch":"yaawn/25","openedAt":"2026-11-10T09:00:00Z","verifyResult":"passed"}\n',
    );
    ghMock.mockResolvedValue('{"number":42,"createdAt":"2026-11-10T09:00:00Z"}\n');

    expect(await recordIn(dir)).toBe(logPathIn(dir));
  });

  it("records the pull request again when the verification result changed", async () => {
    const dir = createWorktree();
    writeLog(
      dir,
      '{"type":"outcome","timestamp":"2026-11-10T09:05:00.000Z","issue":25,"kind":"pr","number":42,"branch":"yaawn/25","openedAt":"2026-11-10T09:00:00Z","verifyResult":"failed"}\n',
    );
    ghMock.mockResolvedValue('{"number":42,"createdAt":"2026-11-10T09:00:00Z"}\n');

    expect(await recordIn(dir)).toBe(logPathIn(dir));
  });

  it.skipIf(process.platform === "win32")(
    "refuses a named pipe at the log path instead of waiting for a writer",
    async () => {
      const dir = createWorktree();
      mkdirSync(path.dirname(logPathIn(dir)), { recursive: true });
      execFileSync("mkfifo", [logPathIn(dir)]);
      ghMock.mockResolvedValue('{"number":42,"createdAt":"2026-11-10T09:00:00Z"}\n');

      await expect(
        recordIn(dir),
      ).rejects.toThrow("is not a regular file");
    },
  );

  it("refuses an invalid gh answer without touching the log", async () => {
    const dir = createWorktree();
    ghMock.mockResolvedValue('{"number":"42; rm -rf","createdAt":"x"}\n');

    await expect(
      recordIn(dir),
    ).rejects.toThrow();
    expect(existsSync(logPathIn(dir))).toBe(false);
  });
});
