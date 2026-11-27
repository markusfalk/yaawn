import { describe, expect, it } from "vitest";
import {
  FAILURE_CAUSES,
  type UnblockCall,
  isFailureCause,
  unblockText,
} from "./failure-causes.js";

// One call per id, with plain sample values for its variable parts.
const sampleCalls: readonly UnblockCall[] = [
  { cause: "agent-login", params: { agent: "claude" } },
  { cause: "gh-login", params: {} },
  { cause: "undeclared-tool", params: { tool: "shellcheck", subject: "npm run lint" } },
  { cause: "disk-full", params: {} },
  { cause: "agent-outage", params: { agent: "copilot" } },
  { cause: "github-outage", params: {} },
  {
    cause: "main-conflict",
    params: { files: "shared.txt", ref: "refs/remotes/origin/main", aborted: true },
  },
  { cause: "weakened-test", params: { files: "feature.test.ts", stage: "fix" } },
  { cause: "blocked-step", params: { point: "plan step 2" } },
  { cause: "gave-up", params: { point: "plan step 3", wording: "unchecked" } },
  { cause: "agent-not-ready", params: { stage: "review", agent: "claude" } },
  { cause: "unknown", params: { where: "stage-failed", stage: "implement" } },
];

describe("FAILURE_CAUSES", () => {
  it("lists the eleven cause ids in their fixed order", () => {
    expect(FAILURE_CAUSES).toEqual([
      "agent-login",
      "gh-login",
      "undeclared-tool",
      "disk-full",
      "agent-outage",
      "github-outage",
      "main-conflict",
      "weakened-test",
      "blocked-step",
      "gave-up",
      "agent-not-ready",
    ]);
  });
});

describe("unblockText", () => {
  it.each([
    "agent-login",
    "gh-login",
    "undeclared-tool",
    "disk-full",
    "agent-outage",
    "github-outage",
    "main-conflict",
    "weakened-test",
    "blocked-step",
    "gave-up",
    "agent-not-ready",
    "unknown",
  ])("gives %s a To-unblock text", (cause) => {
    const call = sampleCalls.find((sample) => sample.cause === cause);

    expect(call === undefined ? "" : unblockText(call)).not.toBe("");
  });
});

describe("unblockText for a review without a readable report", () => {
  it("names the perspective, the cycle, and part i of n", () => {
    expect(
      unblockText({
        cause: "gave-up",
        params: {
          point: "the Security & privacy review (cycle 1, part 2 of 3)",
          wording: "no-report",
        },
      }),
    ).toBe(
      "the Security & privacy review (cycle 1, part 2 of 3) has no readable report — check the review agent's output in the session log, then relaunch the lane",
    );
  });

  it("names the whole-change pass where the part is named", () => {
    expect(
      unblockText({
        cause: "gave-up",
        params: {
          point: "the Security & privacy review (cycle 1, whole-change pass)",
          wording: "no-report",
        },
      }),
    ).toBe(
      "the Security & privacy review (cycle 1, whole-change pass) has no readable report — check the review agent's output in the session log, then relaunch the lane",
    );
  });
});

describe("isFailureCause", () => {
  it("accepts a listed cause id", () => {
    expect(isFailureCause("main-conflict")).toBe(true);
  });

  it("rejects unknown, which no failure path names", () => {
    expect(isFailureCause("unknown")).toBe(false);
  });

  it("rejects an unlisted string", () => {
    expect(isFailureCause("claude login expired")).toBe(false);
  });

  it("rejects an inherited object property name", () => {
    expect(isFailureCause("constructor")).toBe(false);
  });

  it("rejects a value that is no string", () => {
    expect(isFailureCause({ cause: "gave-up" })).toBe(false);
  });
});
