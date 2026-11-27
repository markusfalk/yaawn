import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { countLogProblems, countProblems } from "./problem-count.js";

describe("countProblems from known summaries", () => {
  it.each([
    ["vitest", " Test Files  1 failed | 2 passed (3)\n      Tests  4 failed | 10 passed (14)\n", 4],
    ["jest", "Test Suites: 1 failed, 1 total\nTests:       2 failed, 5 passed, 7 total\n", 2],
    ["mocha", "  12 passing (20ms)\n  3 failing\n", 3],
    ["playwright", "  2 failed\n    [chromium] › a.spec.ts:3:1 › opens\n  8 passed (4.1s)\n", 2],
    ["node:test TAP", "# tests 9\n# pass 4\n# fail 5\n", 5],
    ["node:test spec", "ℹ tests 9\nℹ pass 3\nℹ fail 6\n", 6],
    ["pytest", "===== FAILURES =====\n=========== 2 failed, 3 passed, 1 error in 0.50s ===========\n", 3],
    ["eslint", "/src/a.ts\n  1:1  error  x  no-undef\n\n✖ 7 problems (5 errors, 2 warnings)\n", 7],
    ["tsc", "src/a.ts(1,1): error TS2304: Cannot find name 'x'.\nFound 8 errors in 3 files.\n", 8],
    ["tsc, one error", "Found 1 error in src/a.ts:3\n", 1],
    ["cargo", "test result: FAILED. 7 passed; 2 failed; 0 ignored\n", 2],
    ["prettier", "[warn] a.ts\n[warn] Code style issues found in 4 files. Run Prettier with --write to fix.\n", 4],
  ])("reads the %s summary", (_tool, log, expected) => {
    expect(countProblems(log)).toBe(expected);
  });

  it("adds up the summaries of several tools in one log", () => {
    expect(countProblems("Found 2 errors.\n  Tests  3 failed | 1 passed (4)\n")).toBe(5);
  });

  it("prefers a summary over the lines with error markers", () => {
    const log = "error: a\nerror: b\nerror: c\nFound 1 error.\n";
    expect(countProblems(log)).toBe(1);
  });

  it("reads a summary wrapped in terminal colour codes", () => {
    expect(countProblems("\u001b[31m✖ 3 problems (3 errors, 0 warnings)\u001b[39m\n")).toBe(3);
  });

  it("counts a summary-like line longer than any real summary as one error line", () => {
    const long = `Found 9 errors ${"x".repeat(2000)}\n`;
    expect(countProblems(long)).toBe(1);
  });
});

describe("countProblems without a known summary", () => {
  it("counts the lines with an error or fail marker", () => {
    const log = [
      "building",
      "Error: cannot open a.txt",
      "step b FAILED",
      "two failures here: error and fail",
      "npm ERR! code 1",
      "all good",
      "errorless is no marker",
    ].join("\n");
    expect(countProblems(log)).toBe(4);
  });

  it("counts lines split by carriage returns alone", () => {
    expect(countProblems("error one\rerror two\r\nok\n")).toBe(2);
  });

  it("counts 0 for a log without markers", () => {
    expect(countProblems("exit 1\n")).toBe(0);
  });
});

describe("countLogProblems", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "yaawn-problem-count-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("counts the problems in a command's log file", () => {
    const log = path.join(dir, "step-1.log");
    writeFileSync(log, "# 2026-01-01 npx tsc\n\nFound 4 errors.\n");
    expect(countLogProblems(log)).toBe(4);
  });

  it("counts nothing for a missing log", () => {
    expect(countLogProblems(path.join(dir, "missing.log"))).toBeNull();
  });

  it("never follows a symlink at the log path", () => {
    const real = path.join(dir, "real.log");
    const log = path.join(dir, "step-1.log");
    writeFileSync(real, "Found 4 errors.\n");
    symlinkSync(real, log);
    expect(countLogProblems(log)).toBeNull();
  });
});
