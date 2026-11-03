import { afterEach, describe, it, expect, vi } from "vitest";
import {
  type PushedState,
  createPullRequest,
  defaultBranchFailure,
  parseVerifyResult,
  pullRequestTitle,
  pushedStateFailures,
} from "./pull-request.js";

const { execFileSyncMock } = vi.hoisted(() => ({
  execFileSyncMock: vi.fn(),
}));

vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  execFileSync: execFileSyncMock,
}));

const pushed = (overrides: Partial<PushedState>): PushedState => ({
  uncommittedChanges: "",
  hasUpstream: true,
  aheadCount: 0,
  ...overrides,
});

afterEach(() => {
  execFileSyncMock.mockReset();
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
  it("assigns the pull request to the current GitHub user", () => {
    execFileSyncMock.mockImplementation(
      (command: string, args?: readonly string[]) => {
        if (command === "gh" && args?.[0] === "issue") {
          return "Verify executed plan works\n";
        }
        return "https://github.com/markusfalk/yaawn/pull/25\n";
      },
    );

    const url = createPullRequest(25, "yaawn/25", "main");

    expect(url).toBe("https://github.com/markusfalk/yaawn/pull/25");
    expect(execFileSyncMock).toHaveBeenCalledWith(
      "gh",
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
      { encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"] },
    );
  });
});
