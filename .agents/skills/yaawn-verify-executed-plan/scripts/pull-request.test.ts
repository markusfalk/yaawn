import { describe, it, expect } from "vitest";
import {
  type PushedState,
  defaultBranchFailure,
  parseVerifyResult,
  pushedStateFailures,
} from "./pull-request.js";

const pushed = (overrides: Partial<PushedState>): PushedState => ({
  uncommittedChanges: "",
  hasUpstream: true,
  aheadCount: 0,
  ...overrides,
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
