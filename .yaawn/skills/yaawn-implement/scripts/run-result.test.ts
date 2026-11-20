import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { TokenCount } from "../../../lib/yaawn-tokens.js";
import {
  type VerifyOvernightRecord,
  stepStatesPath,
  verifyOvernightPath,
} from "../../../lib/yaawn-verification.js";
import type { LaneSession } from "./metrics.js";
import { runLines, targetResult } from "./run-result.js";
import type { StageProgress, StageStatus } from "./stage-progress.js";
import type { Stage } from "./stages.js";
import type { RunOutcome } from "./target-run.js";

const passed: StageStatus = { ran: true, outcome: "passed" };

const progressOf = (
  overrides: Partial<Record<Stage, StageStatus>> = {},
): StageProgress =>
  new Map<Stage, StageStatus>(
    Object.entries({
      implement: passed,
      summarize: passed,
      review: passed,
      fix: passed,
      verify: passed,
      ...overrides,
    }) as [Stage, StageStatus][],
  );

// The run pads every cell to its column's width, so the table source itself
// is aligned; the padding rules are locked literally in yaawn-markdown.test.ts
// and stage-overview.test.ts.
const allPassedTable = [
  "## Stages",
  "",
  "| Stage     | State  |",
  "| --------- | ------ |",
  "| implement | passed |",
  "| summarize | passed |",
  "| review    | passed |",
  "| fix       | passed |",
  "| verify    | passed |",
];

describe("stage overview in the result", () => {
  let dir: string;
  let previousCwd: string;

  const reviewReport = [
    "# Review: #96",
    "",
    "## Verdict",
    "",
    "blocking: 1",
    "findings: 3",
    "",
    "Assessed.",
    "",
    "## Findings",
    "",
    "### 1. Missing guard",
    "",
    "- **Severity:** blocking",
    "- **Action:** unresolved — not applied — out of scope",
    "",
    "### 2. Naming",
    "",
    "- **Severity:** non-blocking",
    "- **Action:** fixed — renamed the variable",
    "",
    "### 3. Comment",
    "",
    "- **Severity:** non-blocking",
    "",
  ].join("\n");

  const writeVerify = (steps: string[]): void => {
    const record: VerifyOvernightRecord = {
      outcome: "passed",
      fingerprint: "abc123",
      commands: ["npm test", "npm run lint", "npm run build"],
      finishedAt: "2026-01-01T00:00:00.000Z",
    };
    writeFileSync(verifyOvernightPath(96), JSON.stringify(record));
    writeFileSync(stepStatesPath(96), steps.map((step) => `${step}\n`).join(""));
  };

  beforeEach(() => {
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), "yaawn-result-"));
    process.chdir(dir);
    mkdirSync(".yaawn/plans", { recursive: true });
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  it("shows the header, the summary verbatim, and one row per stage for a done target", () => {
    const summary = "# Summary: #96 — t\n\nOne gist line.";
    writeFileSync(".yaawn/plans/yaawn-96-summary.md", `${summary}\n`);

    expect(targetResult(96, "done")).toBe(
      ["#96 done", summary, "", ...allPassedTable].join("\n"),
    );
  });

  it("folds the review and verification results into the table instead of one-liners", () => {
    const summary = "# Summary: #96 — t\n\nOne gist line.";
    writeFileSync(".yaawn/plans/yaawn-96-summary.md", `${summary}\n`);
    writeFileSync(".yaawn/plans/yaawn-96-review.md", reviewReport);
    writeVerify(["step-1 passed", "step-2 passed", "step-3 passed"]);

    const result = targetResult(96, "done", { progress: progressOf() });

    expect(result).not.toMatch(/^(review|verification):/m);
    expect(result).toBe(
      [
        "#96 done",
        summary,
        "",
        "## Stages",
        "",
        "| Stage     | State                                                                                                          |",
        "| --------- | -------------------------------------------------------------------------------------------------------------- |",
        "| implement | passed                                                                                                         |",
        "| summarize | passed                                                                                                         |",
        "| review    | failed — 3 finding(s), 1 blocking; unresolved: Missing guard (not applied — out of scope); Comment (not fixed) |",
        "| fix       | failed — 2 unresolved                                                                                          |",
        "| verify    | passed — 3/3 commands passed                                                                                   |",
      ].join("\n"),
    );
  });

  it("still renders every stage row without a summary file", () => {
    const prototype: StageStatus = {
      ran: false,
      reason: "prototypes skip review, fix, and verify",
    };
    const progress = progressOf({
      review: prototype,
      fix: prototype,
      verify: prototype,
    });

    expect(targetResult(96, "done", { progress })).toBe(
      [
        "#96 done",
        "",
        "## Stages",
        "",
        "| Stage     | State                                             |",
        "| --------- | ------------------------------------------------- |",
        "| implement | passed                                            |",
        "| summarize | unreadable — summary file missing or malformed    |",
        "| review    | not run — prototypes skip review, fix, and verify |",
        "| fix       | not run — prototypes skip review, fix, and verify |",
        "| verify    | not run — prototypes skip review, fix, and verify |",
      ].join("\n"),
    );
  });

  it("keeps a failed target's failure tail after the table", () => {
    const laneFailed: StageStatus = {
      ran: false,
      reason: "lane failed in implement",
    };
    const progress = progressOf({
      implement: { ran: true, outcome: "failed" },
      summarize: laneFailed,
      review: laneFailed,
      fix: laneFailed,
      verify: laneFailed,
    });

    expect(
      targetResult(96, "failed", { tail: ["Error: boom"], progress }),
    ).toBe(
      [
        "#96 failed",
        "",
        "## Stages",
        "",
        "| Stage     | State                              |",
        "| --------- | ---------------------------------- |",
        "| implement | failed                             |",
        "| summarize | not run — lane failed in implement |",
        "| review    | not run — lane failed in implement |",
        "| fix       | not run — lane failed in implement |",
        "| verify    | not run — lane failed in implement |",
        "",
        "last 1 output lines:",
        "```",
        "Error: boom",
        "```",
      ].join("\n"),
    );
  });
});

describe("token reporting in the result", () => {
  let dir: string;
  let previousCwd: string;

  const tokens = (
    inputTokens: number,
    cachedTokens: number,
    outputTokens: number,
  ): TokenCount => ({ inputTokens, cachedTokens, outputTokens });

  const sessions: LaneSession[] = [
    {
      session: "overnight-session-1",
      usage: {
        mainAgent: tokens(1_000, 500, 100),
        subagents: tokens(58_000, 0, 60),
      },
      peakContext: null,
    },
  ];

  const outcome = (): RunOutcome => ({
    states: new Map([[96, "done"]]),
    tails: new Map(),
    usage: new Map([[96, sessions]]),
    progress: new Map(),
  });

  beforeEach(() => {
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), "yaawn-result-"));
    process.chdir(dir);
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  it("omits the tokens lists without --debug", () => {
    expect(targetResult(96, "done", { sessions, debug: false })).toBe(
      ["#96 done", "", ...allPassedTable].join("\n"),
    );
    expect(runLines(outcome(), false)).toBe("run result: all 1 targets done");
  });

  it("reports the per-target tokens list, the per-stage column, and the run tokens total with --debug", () => {
    expect(targetResult(96, "done", { sessions, debug: true })).toBe(
      [
        "#96 done",
        "tokens:",
        "- overnight-session-1:",
        "  - main agent: 1K input (500 cached), 100 output",
        "  - subagents: 58K input (0 cached), 60 output",
        "- total:",
        "  - main agent: 1K input (500 cached), 100 output",
        "  - subagents: 58K input (0 cached), 60 output",
        "",
        "",
        "## Stages",
        "",
        "| Stage     | State  | Tokens and time                    |",
        "| --------- | ------ | ---------------------------------- |",
        "| implement | passed | 59K input (500 cached), 160 output |",
        "| summarize | passed | —                                  |",
        "| review    | passed | —                                  |",
        "| fix       | passed | —                                  |",
        "| verify    | passed | —                                  |",
      ].join("\n"),
    );
    expect(runLines(outcome(), true)).toBe(
      [
        "run result: all 1 targets done",
        "run tokens:",
        "- main agent: 1K input (500 cached), 100 output",
        "- subagents: 58K input (0 cached), 60 output",
      ].join("\n"),
    );
  });
});
