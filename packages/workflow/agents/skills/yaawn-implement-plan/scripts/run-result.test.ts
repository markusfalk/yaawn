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
import type { RunOutcome } from "./target-run.js";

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
    expect(targetResult(96, "done", [], sessions, false)).toBe("#96 done");
    expect(runLines(outcome(), false)).toBe("run result: all 1 targets done");
  });

  it("reports the per-target tokens list and the run tokens total with --debug", () => {
    expect(targetResult(96, "done", [], sessions, true)).toBe(
      [
        "#96 done",
        [
          "tokens:",
          "- overnight-session-1:",
          "  - main agent: 1K input (500 cached), 100 output",
          "  - subagents: 58K input (0 cached), 60 output",
          "- total:",
          "  - main agent: 1K input (500 cached), 100 output",
          "  - subagents: 58K input (0 cached), 60 output",
        ].join("\n") + "\n",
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

describe("verification in the result", () => {
  let dir: string;
  let previousCwd: string;
  const commands = ["npm test", "npm run lint", "npm run build"];
  const log = (step: number): string =>
    `.yaawn/plans/yaawn-96-verify-step-${step}.log`;

  const writeRun = (
    steps: string[],
    failure?: VerifyOvernightRecord["failure"],
  ): void => {
    const record: VerifyOvernightRecord = {
      outcome: failure ? "failed" : "passed",
      fingerprint: "abc123",
      commands,
      finishedAt: "2026-01-01T00:00:00.000Z",
      ...(failure && { failure }),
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

  it("collapses a passed run to one line, without any log path", () => {
    writeRun(["step-1 passed", "step-2 passed", "step-3 passed"]);
    expect(targetResult(96, "done")).toBe("#96 done\nverification: 3/3 passed");
  });

  it("names the failed command and its state on failure, still without any log path", () => {
    writeRun(["step-1 passed", "step-2 failed"], {
      step: 2,
      command: "npm run lint",
      log: log(2),
      cause: "own",
    });
    expect(targetResult(96, "failed")).toBe(
      [
        "#96 failed",
        "verification: 1/3 passed — step-2 failed — npm run lint",
        "no output captured",
      ].join("\n"),
    );
  });

  it("says the cause lies outside the issue for a foreign failure", () => {
    writeRun(["step-1 failed"], {
      step: 1,
      command: "npm test",
      log: log(1),
      cause: "foreign",
    });
    expect(targetResult(96, "done")).toBe(
      "#96 done\nverification: 0/3 passed — step-1 failed — npm test — cause outside the issue",
    );
  });

  it("adds no verification line without an overnight record", () => {
    writeFileSync(stepStatesPath(96), "step-1 passed\n");
    expect(targetResult(96, "done")).toBe("#96 done");
  });
});

describe("summary and review in the result", () => {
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

  it("prints the summary file verbatim after the state line", () => {
    const summary = [
      "# Summary: #96 — t",
      "",
      "One gist line.",
      "",
      "## Failures",
      "",
      "no failures",
      "",
      "## Manual checks",
      "",
      "no manual checks",
    ].join("\n");
    writeFileSync(".yaawn/plans/yaawn-96-summary.md", `${summary}\n`);

    expect(targetResult(96, "done")).toBe(`#96 done\n${summary}`);
  });

  it("shows the review verdict plus the unresolved findings only", () => {
    writeFileSync(".yaawn/plans/yaawn-96-review.md", reviewReport);

    expect(targetResult(96, "done")).toBe(
      [
        "#96 done",
        "review: 1 blocking, 3 finding(s) — 2 unresolved",
        "- Missing guard — not applied — out of scope",
        "- Comment — not fixed",
      ].join("\n"),
    );
  });

  it("shows only the verdict line when every finding was fixed", () => {
    writeFileSync(
      ".yaawn/plans/yaawn-96-review.md",
      reviewReport
        .replace(
          "- **Action:** unresolved — not applied — out of scope",
          "- **Action:** fixed — added the guard",
        )
        .replace(
          "### 3. Comment\n\n- **Severity:** non-blocking",
          "### 3. Comment\n\n- **Severity:** non-blocking\n- **Action:** fixed — reworded",
        ),
    );

    expect(targetResult(96, "done")).toBe(
      "#96 done\nreview: 1 blocking, 3 finding(s)",
    );
  });

  it("adds no review line without a review report", () => {
    expect(targetResult(96, "done")).toBe("#96 done");
  });
});
