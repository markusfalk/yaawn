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

  it("shows every command as passed with its log", () => {
    writeRun(["step-1 passed", "step-2 passed", "step-3 passed"]);
    expect(targetResult(96, "done")).toBe(
      [
        "#96 done",
        "### Verification",
        "",
        `- step-1 passed — npm test — ${log(1)}`,
        `- step-2 passed — npm run lint — ${log(2)}`,
        `- step-3 passed — npm run build — ${log(3)}`,
        "",
      ].join("\n"),
    );
  });

  it("names the failing command and its log, and shows later commands as skipped", () => {
    writeRun(["step-1 passed", "step-2 failed"], {
      step: 2,
      command: "npm run lint",
      log: log(2),
      cause: "own",
    });
    expect(targetResult(96, "failed")).toBe(
      [
        "#96 failed",
        "### Verification",
        "",
        `- step-1 passed — npm test — ${log(1)}`,
        `- step-2 failed — npm run lint — ${log(2)}`,
        `- step-3 skipped — npm run build — ${log(3)}`,
        "",
        `failed in verification: npm run lint — ${log(2)}`,
        "",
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
    expect(targetResult(96, "done")).toContain(
      `failed in verification: npm test — ${log(1)} — cause outside the issue`,
    );
  });

  it("adds no verification block without an overnight record", () => {
    writeFileSync(stepStatesPath(96), "step-1 passed\n");
    expect(targetResult(96, "done")).toBe("#96 done");
  });
});
