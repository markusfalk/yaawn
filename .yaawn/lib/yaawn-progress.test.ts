import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isDone } from "./yaawn-issues.js";
import { progressPath } from "./yaawn-paths.js";
import { allStepsChecked } from "./yaawn-progress.js";

describe("allStepsChecked", () => {
  it("is done when every step is checked", () => {
    expect(allStepsChecked("- [x] Step 1\n- [x] Step 2\n")).toBe(true);
  });

  it("is not done while a step is open", () => {
    expect(allStepsChecked("- [x] Step 1\n- [ ] Step 2\n")).toBe(false);
  });

  it("is not done while an indented sub-step is open", () => {
    expect(allStepsChecked("- [x] Step 1\n  - [ ] Step 1a\n")).toBe(false);
  });

  it("is not done without any checked step", () => {
    expect(allStepsChecked("# Progress\n\nNothing worked yet.\n")).toBe(false);
  });

  it("is done although a note mentions an open checkbox inside its line", () => {
    expect(
      allStepsChecked("- [x] Step 1\n  Note: added `- [ ] manual ui test` to the checklist.\n"),
    ).toBe(true);
  });

  it("is not done when a checked box is only mentioned inside a note", () => {
    expect(allStepsChecked("Note: the template shows `- [x]` for a finished item.\n")).toBe(false);
  });

  it("reads an open step in a log with Windows line endings", () => {
    expect(allStepsChecked("- [x] Step 1\r\n- [ ] Step 2\r\n")).toBe(false);
  });
});

describe("isDone", () => {
  let dir: string;
  let previousCwd: string;

  beforeEach(() => {
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), "yaawn-progress-"));
    process.chdir(dir);
    mkdirSync(path.dirname(progressPath(96)), { recursive: true });
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  it("is not done without a progress log", () => {
    expect(isDone(96)).toBe(false);
  });

  it("is done when every step is checked, although a note mentions an open checkbox", () => {
    writeFileSync(
      progressPath(96),
      "- [x] Step 1\n  Note: added `- [ ] manual ui test` to the checklist.\n",
    );

    expect(isDone(96)).toBe(true);
  });

  it("is not done while a step is open", () => {
    writeFileSync(progressPath(96), "- [x] Step 1\n- [ ] Step 2\n");

    expect(isDone(96)).toBe(false);
  });
});
