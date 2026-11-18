import { describe, expect, it } from "vitest";
import {
  findSection,
  headingsOf,
  openQuestions,
  sectionWithHeading,
  toLines,
} from "../../../lib/yaawn-markdown.js";
import {
  answerOpenQuestions,
  buildBody,
  demoteHeadings,
  implementationPlanTitle,
  issueSubsections,
  valueTypeOf,
} from "./plan-body.js";

// The "Implementation Plan" section of .github/ISSUE_TEMPLATE/yaawn-story.md.
const templateBody = [
  "## Acceptance Criteria",
  "",
  "- [ ] **Given** x",
  "",
  "## Screenshots, Mockups",
  "",
  "## Implementation Plan",
  "",
  "<!-- How? Talk about this during planning part 3 or during work. -->",
  "",
  "### Human Readable",
  "",
  "### Questions",
  "",
  "| #   | Questions | Owner | Answer |",
  "| --- | --------- | ----- | ------ |",
  "|     |           |       |        |",
  "",
  "### Design Decisions",
  "",
  "| #   | Decision | Choice | Rationale |",
  "| --- | -------- | ------ | --------- |",
  "|     |          |        |           |",
  "",
  "### Files to Change",
  "",
  "### LLM Plan",
  "",
].join("\n");

// The shape that broke issue #54: the Human Readable summary carries ##
// headings, which must never reach the issue body at that level.
const humanReadable = [
  "Think of the main copy as the master recipe book.",
  "",
  "## What changes",
  "",
  "`worktrees.ts` gets new helpers.",
  "",
  "## How it fits together",
  "",
  "```mermaid",
  "flowchart TD",
  "    A[Overnight run launched] --> B[Sync main copy]",
  "```",
  "",
  "The key idea: the main copy is updated once, up front.",
].join("\n");

const content = new Map<string, string>([
  ["Human Readable", humanReadable],
  [
    "Questions",
    [
      "| #   | Questions | Owner | Answer |",
      "| --- | --------- | ----- | ------ |",
      "| 1   | Which cache? | Dev | Redis |",
    ].join("\n"),
  ],
  [
    "Design Decisions",
    [
      "| #   | Decision | Choice | Rationale |",
      "| --- | -------- | ------ | --------- |",
      "| 1   | Rollout strategy | Ship directly | CLI orchestrator |",
    ].join("\n"),
  ],
  [
    "Files to Change",
    "- `.yaawn/skills/yaawn-implement-plan/scripts/worktrees.ts`",
  ],
  ["LLM Plan", "1. **[worktrees.ts]** Add the main-copy sync helpers"],
]);

// What /yaawn-implement-plan's overnight run extracts for the implementer
// session — the consumer of the contract.
const implementationPlanSection = (body: string): string =>
  sectionWithHeading(body, 2, implementationPlanTitle);

const levelTwoHeadingsAfterPlan = (body: string) => {
  const lines = toLines(body);
  const planHeading = lines.findIndex(
    (line) => line.trim() === `## ${implementationPlanTitle}`,
  );
  return headingsOf(lines).filter(
    (heading) => heading.level === 2 && heading.line > planHeading,
  );
};

describe("demoteHeadings", () => {
  it("leaves content without headings unchanged", () => {
    const markdown = "Just prose.\n\n- a list item\n";
    expect(demoteHeadings(markdown, 4)).toBe(markdown);
  });

  it("leaves headings at minLevel or deeper unchanged", () => {
    const markdown = "#### Deep\n\n##### Deeper\n";
    expect(demoteHeadings(markdown, 4)).toBe(markdown);
  });

  it("demotes shallower headings so the shallowest lands at minLevel", () => {
    expect(demoteHeadings("## What changes\n", 4)).toBe("#### What changes\n");
    expect(demoteHeadings("### Notes\n", 4)).toBe("#### Notes\n");
    expect(demoteHeadings("# Title\n", 4)).toBe("#### Title\n");
  });

  it("keeps the content's own heading hierarchy", () => {
    const markdown = "## What changes\n\n### Details\n";
    expect(demoteHeadings(markdown, 4)).toBe(
      "#### What changes\n\n##### Details\n",
    );
  });

  it("ignores headings inside fenced code blocks", () => {
    const markdown = [
      "## Real",
      "",
      "```sh",
      "# a comment, not a heading",
      "echo hi",
      "```",
      "",
    ].join("\n");
    expect(demoteHeadings(markdown, 4)).toBe(
      [
        "#### Real",
        "",
        "```sh",
        "# a comment, not a heading",
        "echo hi",
        "```",
        "",
      ].join("\n"),
    );
  });

  it("does not let a fenced heading force a demotion", () => {
    const markdown = ["#### Deep", "", "```", "# fenced", "```", ""].join("\n");
    expect(demoteHeadings(markdown, 4)).toBe(markdown);
  });
});

describe("buildBody", () => {
  it("demotes shallow headings in inserted content so no ## heading lands inside the plan", () => {
    const newBody = buildBody(templateBody, content);
    expect(levelTwoHeadingsAfterPlan(newBody)).toEqual([]);
    expect(newBody).toContain("#### What changes");
    expect(newBody).toContain("#### How it fits together");
    expect(toLines(newBody)).not.toContain("## What changes");
  });

  it("lets the implementer's extraction see the whole plan", () => {
    const extracted = implementationPlanSection(
      buildBody(templateBody, content),
    );
    issueSubsections.forEach((title) => {
      expect(extracted).toContain(`### ${title}`);
    });
    expect(extracted).toContain("#### What changes");
    expect(extracted).toContain(
      "1. **[worktrees.ts]** Add the main-copy sync helpers",
    );
  });

  it("keeps deeper headings in inserted content untouched", () => {
    const withDoD = new Map(content);
    withDoD.set(
      "LLM Plan",
      "1. **[worktrees.ts]** Add the helpers\n\n#### Definition of Done\n\n- [ ] manual check",
    );
    const newBody = buildBody(templateBody, withDoD);
    expect(newBody).toContain("#### Definition of Done");
  });

  it("repairs an issue whose plan section was broken by ##-level content", () => {
    // The #54 shape: ## headings from an old Human Readable summary sit
    // inside the plan, between "### Human Readable" and "### Questions".
    const brokenBody = [
      "## Implementation Plan",
      "",
      "<!-- How? Talk about this during planning part 3 or during work. -->",
      "",
      "### Human Readable",
      "",
      "Intro paragraph.",
      "",
      "## What changes",
      "",
      "Stale changes text.",
      "",
      "## How it fits together",
      "",
      "Stale flow text.",
      "",
      "### Questions",
      "",
      "| #   | Questions | Owner | Answer |",
      "| --- | --------- | ----- | ------ |",
      "",
      "### Design Decisions",
      "",
      "| #   | Decision | Choice | Rationale |",
      "| --- | -------- | ------ | --------- |",
      "",
      "### Files to Change",
      "",
      "- `src/old.ts`",
      "",
      "### LLM Plan",
      "",
      "1. Old step",
    ].join("\n");

    const newBody = buildBody(brokenBody, content);
    expect(levelTwoHeadingsAfterPlan(newBody)).toEqual([]);
    expect(newBody).toContain("#### What changes");
    expect(newBody).not.toContain("Stale changes text");
    expect(newBody).not.toContain("Stale flow text");
    expect(newBody).not.toContain("Old step");
    expect(newBody).not.toContain("src/old.ts");
    expect(newBody).toContain(
      "1. **[worktrees.ts]** Add the main-copy sync helpers",
    );
    const extracted = implementationPlanSection(newBody);
    issueSubsections.forEach((title) => {
      expect(extracted).toContain(`### ${title}`);
    });
  });

  it("is idempotent", () => {
    const once = buildBody(templateBody, content);
    expect(buildBody(once, content)).toBe(once);
  });

  it("appends the plan section with demoted headings to an issue without one", () => {
    const body = "## Acceptance Criteria\n\n- [ ] **Given** x\n";
    const newBody = buildBody(body, content);
    expect(newBody).toContain(`## ${implementationPlanTitle}`);
    expect(newBody).toContain("#### What changes");
    expect(levelTwoHeadingsAfterPlan(newBody)).toEqual([]);
    const extracted = implementationPlanSection(newBody);
    issueSubsections.forEach((title) => {
      expect(extracted).toContain(`### ${title}`);
    });
  });

  it("still finds the subsections of a healthy plan", () => {
    const newBody = buildBody(templateBody, content);
    const lines = toLines(newBody);
    const plan = findSection(lines, 2, implementationPlanTitle);
    expect(plan).not.toBeNull();
    const within = plan
      ? { start: plan.contentStart, end: plan.contentEnd }
      : { start: 0, end: 0 };
    issueSubsections.forEach((title) => {
      expect(findSection(lines, 3, title, within)).not.toBeNull();
    });
  });
});

describe("answerOpenQuestions", () => {
  const section = [
    "| #   | Questions                                               | Owner   | Answer |",
    "| --- | ------------------------------------------------------- | ------- | ------ |",
    "| 1   | Has feature flag `x` been created in the flag provider? | @markus |        |",
    "| 2   | Which cache?                                            | Dev     | Redis  |",
    "|     |                                                         |         |        |",
  ].join("\n");

  it("fills the Answer cell of the matching row and keeps the other cells", () => {
    const result = answerOpenQuestions(
      section,
      new Map([["1", "Yes — created"]]),
    );
    expect(result.answered).toEqual(["1"]);
    expect(result.unknown).toEqual([]);
    expect(result.section).toContain(
      "| 1   | Has feature flag `x` been created in the flag provider? | @markus | Yes — created |",
    );
    expect(result.section).toContain("| Dev     | Redis  |");
    expect(openQuestions(result.section)).toEqual([]);
  });

  it("escapes pipes and collapses newlines in the answer", () => {
    const result = answerOpenQuestions(section, new Map([["1", "a | b\nc"]]));
    expect(result.section).toContain("a \\| b c");
  });

  it("never overwrites an existing answer", () => {
    const result = answerOpenQuestions(section, new Map([["2", "Memcached"]]));
    expect(result.answered).toEqual([]);
    expect(result.unknown).toEqual(["2"]);
    expect(result.section).toContain("Redis");
  });

  it("reports numbers that match no open question", () => {
    const result = answerOpenQuestions(section, new Map([["9", "nope"]]));
    expect(result.answered).toEqual([]);
    expect(result.unknown).toEqual(["9"]);
  });

  it("leaves the empty placeholder row alone", () => {
    const result = answerOpenQuestions(section, new Map([["", "nope"]]));
    expect(result.answered).toEqual([]);
    expect(result.unknown).toEqual([""]);
    expect(result.section).toContain(
      "|     |                                                         |         |        |",
    );
  });

  it("leaves the section unchanged when there is nothing to answer", () => {
    const result = answerOpenQuestions(section, new Map());
    expect(result.section).toBe(section);
  });
});

describe("valueTypeOf", () => {
  const decisions = (...rows: string[]): string =>
    buildBody(
      templateBody,
      new Map([
        ...content,
        [
          "Design Decisions",
          [
            "| #   | Decision | Choice | Rationale |",
            "| --- | -------- | ------ | --------- |",
            "| 1   | Rollout strategy | Ship directly | CLI orchestrator |",
            ...rows,
          ].join("\n"),
        ],
      ]),
    );

  it("reads the value type decided in refinement from the Design Decisions table", () => {
    expect(valueTypeOf(decisions("| 2   | Value type | **customer** — onboarding | Users asked for it |"))).toBe(
      "Customer",
    );
  });

  it("finds none when no row names one of the five value types, or rows name different ones", () => {
    expect(valueTypeOf(decisions())).toBeNull();
    expect(valueTypeOf(decisions("| 2   | Value type | Fun | - |"))).toBeNull();
    expect(
      valueTypeOf(decisions("| 2   | Value type | Market | - |", "| 3   | value type | Future | - |")),
    ).toBeNull();
  });

  it("accepts one type, optionally followed by \"value\" and an explanation after a dash or colon", () => {
    expect(valueTypeOf(decisions("| 2   | Value type | Future value | - |"))).toBe("Future");
    expect(valueTypeOf(decisions("| 2   | Value type | Market - new segment | - |"))).toBe("Market");
    expect(valueTypeOf(decisions("| 2   | Value type | Efficiency: fewer manual steps | - |"))).toBe("Efficiency");
  });

  it("finds none for alternatives or a type with an unrecognized suffix", () => {
    expect(valueTypeOf(decisions("| 2   | Value type | Customer/Future | - |"))).toBeNull();
    expect(valueTypeOf(decisions("| 2   | Value type | Customer / Market | - |"))).toBeNull();
    expect(valueTypeOf(decisions("| 2   | Value type | Commercial or Future | - |"))).toBeNull();
    expect(valueTypeOf(decisions("| 2   | Value type | Future2 | - |"))).toBeNull();
  });

  it("ignores a value type row outside the Design Decisions table", () => {
    const body = decisions().replace(
      "| 1   | Which cache? | Dev | Redis |",
      "| 1   | Value type | Commercial | - |",
    );

    expect(valueTypeOf(body)).toBeNull();
  });
});
