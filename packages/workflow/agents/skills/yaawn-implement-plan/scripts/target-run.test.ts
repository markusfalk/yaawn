import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Issue } from "../../../lib/yaawn-issues.js";
import { emptyReviewReport } from "./review-report.js";
import { alreadyDone } from "./target-run.js";

describe("alreadyDone", () => {
  let dir: string;
  let previousCwd: string;

  const issue = (labels: string[] = []): Issue => ({
    number: 96,
    title: "t",
    body: "",
    labels,
    dependsOn: [],
    externalDependsOn: [],
  });

  const writeProgress = (checked: boolean): void => {
    mkdirSync(".yaawn/plans", { recursive: true });
    writeFileSync(
      ".yaawn/plans/yaawn-96-progress.md",
      checked ? "- [x] Step 1\n" : "- [ ] Step 1\n",
    );
  };

  const writeReviewReport = (report: string): void => {
    mkdirSync(".yaawn/plans", { recursive: true });
    writeFileSync(".yaawn/plans/yaawn-96-review.md", report);
  };

  beforeEach(() => {
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), "yaawn-launch-"));
    process.chdir(dir);
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  it("is false when steps are checked but the review never completed", () => {
    writeProgress(true);

    expect(alreadyDone(issue())).toBe(false);
  });

  it("is true when steps are checked and a valid review report exists", () => {
    writeProgress(true);
    writeReviewReport(emptyReviewReport(96));

    expect(alreadyDone(issue())).toBe(true);
  });

  it("is false when the review report is unparseable", () => {
    writeProgress(true);
    writeReviewReport("no verdict section");

    expect(alreadyDone(issue())).toBe(false);
  });

  it("is true for prototypes with steps checked and no review report", () => {
    writeProgress(true);

    expect(alreadyDone(issue(["Yaawn: Prototype"]))).toBe(true);
  });

  it("is false while a step is unchecked", () => {
    writeProgress(false);

    expect(alreadyDone(issue())).toBe(false);
  });
});
