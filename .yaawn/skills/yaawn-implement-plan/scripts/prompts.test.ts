import { describe, expect, it } from "vitest";
import { fillPlaceholders, numberedAcceptanceCriteria } from "./prompts.js";
import type { DiffFile, ReviewChunk } from "./review-diff.js";
import { reviewPlaceholders } from "./session-specs.js";

const file = (filePath: string, size: number): DiffFile => ({
  path: filePath,
  size,
});

describe("fillPlaceholders", () => {
  it("substitutes <target> and every review chunk placeholder with real values", () => {
    const prompt = [
      "Review the changes for #<target> — chunk <chunk-index> of <chunk-count>.",
      "<chunk-files>",
      "Write the report to <chunk-report>.",
    ].join("\n");
    const chunk: ReviewChunk = {
      index: 2,
      count: 3,
      files: [file("a.ts", 10), file("b.ts", 20)],
    };

    const filled = fillPlaceholders(prompt, 96, reviewPlaceholders(96, chunk));

    expect(filled).toBe(
      [
        "Review the changes for #96 — chunk 2 of 3.",
        "- `a.ts`\n- `b.ts`",
        "Write the report to .yaawn/plans/yaawn-96-review-2.md.",
      ].join("\n"),
    );
  });

  it("keeps placeholder text inside a substituted value literal", () => {
    const filled = fillPlaceholders("#<target> | <chunk-step>", 96, {
      "<chunk-step>": "work the <target> step",
    });

    expect(filled).toBe("#96 | work the <target> step");
  });
});

describe("numberedAcceptanceCriteria", () => {
  const body = (criteria: string[]): string =>
    [
      "## Story",
      "",
      "- [ ] **then** a story line outside the criteria",
      "",
      "## Acceptance Criteria",
      "",
      ...criteria,
      "",
      "## Implementation Plan",
      "",
      "- [ ] **then** a plan line",
    ].join("\n");

  it("numbers every then line in issue order and keeps its given and when", () => {
    const section = numberedAcceptanceCriteria(
      body([
        "- [ ] **Given** a log",
        "  - [ ] **When** the report prints",
        "    - [ ] **then** it fits the width",
        "    - [ ] **Then** it has no colors",
        "  - [ ] **When** the help prints",
        "    - [ ] **then** it lists metrics",
      ]),
    );

    expect(section.split("\n").slice(4)).toEqual([
      "- [ ] **Given** a log",
      "  - [ ] **When** the report prints",
      "    - [ ] **AC-1** **then** it fits the width",
      "    - [ ] **AC-2** **Then** it has no colors",
      "  - [ ] **When** the help prints",
      "    - [ ] **AC-3** **then** it lists metrics",
    ]);
    expect(section).toContain("AC-1 to AC-3");
  });

  it("numbers every list item when the section has no then line", () => {
    const section = numberedAcceptanceCriteria(
      body(["- exports a CSV", "* [x] keeps the header", "Some prose."]),
    );

    expect(section).toContain("- **AC-1** exports a CSV");
    expect(section).toContain("* [x] **AC-2** keeps the header");
    expect(section).toContain("Some prose.");
  });

  it("skips list items inside a fenced block", () => {
    const section = numberedAcceptanceCriteria(
      body(["```", "- [ ] **then** example", "```", "- [ ] **then** real"]),
    );

    expect(section).toContain("- [ ] **AC-1** **then** real");
    expect(section).not.toContain("AC-2");
  });

  it.each([
    ["no criteria section", "## Story\n\n- [ ] **then** a story line"],
    ["an empty criteria section", body([])],
  ])("returns nothing for %s", (_, issueBody) => {
    expect(numberedAcceptanceCriteria(issueBody)).toBe("");
  });
});
