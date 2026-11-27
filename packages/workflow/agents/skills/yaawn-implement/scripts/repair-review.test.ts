import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { reviewPerspectives } from "../../../lib/yaawn-review-perspectives.js";
import {
  parseRepairReviewReport,
  prepareRepairReview,
  readRepairReviewReport,
  removeStaleFixRepairReviewReports,
} from "./repair-review.js";

const finding = (index: number, testFile: string): string =>
  [
    `### ${index}. Assertion loosened`,
    "",
    `- **Test file:** \`${testFile}\``,
    "- **Repair diff:** `.yaawn/plans/yaawn-97-fix-repair-1.diff`",
    "- **What was weakened:** toBe became toBeDefined",
    "",
  ].join("\n");

const report = (verdict: string[], findings: string[]): string =>
  [
    "# Repair review: #97 — fix",
    "",
    "## Verdict",
    "",
    ...verdict,
    "",
    "The repairs were checked.",
    "",
    "## Findings",
    "",
    ...(findings.length === 0 ? ["No findings."] : findings),
    "",
  ].join("\n");

describe("parseRepairReviewReport", () => {
  it("reads a clean review as no weakened test", () => {
    expect(parseRepairReviewReport(report(["weakened: 0"], []))).toEqual({
      weakened: [],
    });
  });

  it("names the test file of every finding, in report order", () => {
    const text = report(
      ["weakened: 2"],
      [finding(1, "src/a.test.ts"), finding(2, "src/b.test.ts")],
    );

    expect(parseRepairReviewReport(text)).toEqual({
      weakened: ["src/a.test.ts", "src/b.test.ts"],
    });
  });

  it("is unreadable without a weakened line under the verdict", () => {
    const text = report([], []).replace(
      "## Findings",
      "## Findings\n\nweakened: 0",
    );

    expect(parseRepairReviewReport(text)).toEqual({
      reason: "no weakened: N line under ## Verdict",
    });
  });

  it("is unreadable when the weakened count is no whole number", () => {
    expect(parseRepairReviewReport(report(["weakened: two"], []))).toEqual({
      reason: "no weakened: N line under ## Verdict",
    });
  });

  it("is unreadable with more than one weakened line under the verdict", () => {
    const text = report(["weakened: 0", "weakened: 0"], []);

    expect(parseRepairReviewReport(text)).toEqual({
      reason: "more than one weakened: N line under ## Verdict",
    });
  });

  it("is unreadable without a findings section", () => {
    const text = report(["weakened: 0"], []).replace(
      /## Findings[\s\S]*$/,
      "",
    );

    expect(parseRepairReviewReport(text)).toEqual({
      reason: "no ## Findings section",
    });
  });

  it("is unreadable when a clean verdict's findings section does not state No findings.", () => {
    const text = report(["weakened: 0"], []).replace("No findings.", "");

    expect(parseRepairReviewReport(text)).toEqual({
      reason: "weakened: 0 but no No findings. line under ## Findings",
    });
  });

  it("is unreadable when the weakened count does not match the findings", () => {
    const text = report(["weakened: 2"], [finding(1, "src/a.test.ts")]);

    expect(parseRepairReviewReport(text)).toEqual({
      reason: "weakened: 2 but 1 finding(s) listed",
    });
  });

  it("is unreadable when a finding names no test file", () => {
    const text = report(
      ["weakened: 2"],
      [
        finding(1, "src/a.test.ts"),
        finding(2, "src/b.test.ts").replace(/- \*\*Test file:\*\*.*\n/, ""),
      ],
    );

    expect(parseRepairReviewReport(text)).toEqual({
      reason: "finding 2 has no Test file line",
    });
  });

  it("counts a test file that is empty once sanitized as no test file", () => {
    const text = report(["weakened: 1"], [finding(1, "\u0007\u200b")]);

    expect(parseRepairReviewReport(text)).toEqual({
      reason: "finding 1 has no Test file line",
    });
  });

  it("strips control and invisible characters and backticks from a test file name", () => {
    const text = report(
      ["weakened: 1"],
      [finding(1, "src/a\u0007b\u202e`.test.ts")],
    );

    expect(parseRepairReviewReport(text)).toEqual({
      weakened: ["src/ab.test.ts"],
    });
  });

  it("cuts a test file name to 120 characters", () => {
    const text = report(["weakened: 1"], [finding(1, "x".repeat(200))]);

    expect(parseRepairReviewReport(text)).toEqual({
      weakened: [`${"x".repeat(119)}…`],
    });
  });

  it("names at most 10 test files and how many more there are", () => {
    const files = Array.from({ length: 12 }, (_, index) => `t${index + 1}.test.ts`);
    const text = report(
      ["weakened: 12"],
      files.map((file, index) => finding(index + 1, file)),
    );

    expect(parseRepairReviewReport(text)).toEqual({
      weakened: [...files.slice(0, 10), "and 2 more"],
    });
  });
});

describe("readRepairReviewReport", () => {
  let dir: string;
  let reportPath: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "yaawn-repair-review-"));
    reportPath = path.join(dir, "yaawn-97-fix-repair-review.md");
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("reads the report the session wrote", () => {
    writeFileSync(reportPath, report(["weakened: 0"], []));

    expect(readRepairReviewReport(reportPath)).toEqual({ weakened: [] });
  });

  it("is unreadable when the session wrote no report", () => {
    expect(readRepairReviewReport(reportPath)).toEqual({
      reason: "the session wrote no report",
    });
  });

  it("never follows a symlink at the report path", () => {
    const planted = path.join(dir, "planted.md");
    writeFileSync(planted, report(["weakened: 0"], []));
    symlinkSync(planted, reportPath);

    expect(readRepairReviewReport(reportPath)).toEqual({
      reason: `the report could not be read: ${reportPath} is not a regular file`,
    });
  });

  it("is unreadable when the report is larger than 256 KB", () => {
    writeFileSync(reportPath, "x".repeat(256 * 1024 + 1));

    expect(readRepairReviewReport(reportPath)).toEqual({
      reason: `the report could not be read: ${reportPath} is ${256 * 1024 + 1} bytes (limit ${256 * 1024})`,
    });
  });
});

describe("repair review reports of the fix turns", () => {
  let dir: string;
  let previousCwd: string;
  const reports = [
    ".yaawn/plans/yaawn-97-fix-repair-review.md",
    ".yaawn/plans/yaawn-97-fix-correctness-c1-repair-review.md",
    ".yaawn/plans/yaawn-97-fix-security-c1-repair-review.md",
    ".yaawn/plans/yaawn-97-verify-repair-review.md",
  ];
  const leftReports = (): string[] => reports.filter((file) => existsSync(file));

  beforeEach(() => {
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), "yaawn-repair-review-"));
    process.chdir(dir);
    mkdirSync(".yaawn/plans", { recursive: true });
    reports.forEach((file) => writeFileSync(file, "stale\n"));
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  it("removes every fix turn's repair review report an earlier run left, and keeps the verify stage's", () => {
    removeStaleFixRepairReviewReports(97);

    expect(leftReports()).toEqual([".yaawn/plans/yaawn-97-verify-repair-review.md"]);
  });

  it("removes only the starting fix turn's own repair review report at the turn start", () => {
    prepareRepairReview(97, { perspective: reviewPerspectives()[1], cycle: 1 });

    expect(leftReports()).toEqual([
      ".yaawn/plans/yaawn-97-fix-repair-review.md",
      ".yaawn/plans/yaawn-97-fix-correctness-c1-repair-review.md",
      ".yaawn/plans/yaawn-97-verify-repair-review.md",
    ]);
  });
});
