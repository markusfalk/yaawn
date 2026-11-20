import { describe, it, expect } from "vitest";
import {
  alignTable,
  openQuestions,
  unansweredQuestionTexts,
  unansweredQuestions,
} from "./yaawn-markdown.js";

const placeholderRow = "|     |           |       |        |";

function openQuestionsTable(rows: string[]): string {
  return [
    "| # | Questions | Owner | Answer |",
    "| --- | --------- | ----- | ------ |",
    ...rows,
  ].join("\n");
}

function planBody(rows: string[]): string {
  return [
    "## LLM Plan",
    "",
    "### Summary",
    "",
    "Show the first question faster.",
    "",
    "### Questions",
    "",
    openQuestionsTable(rows),
    "",
    "### Files to Change",
    "",
    "- `src/a.ts`",
    "",
  ].join("\n");
}

describe("unansweredQuestions", () => {
  it("returns the IDs of rows whose Answer cell is empty", () => {
    const body = planBody([
      "| 1 | Which cache? | Dev | Redis |",
      "| 2 | Which TTL? | PO |  |",
    ]);

    expect(unansweredQuestions(body)).toEqual(["2"]);
  });

  it("returns nothing when every question is answered", () => {
    const body = planBody(["| 1 | Which cache? | Dev | Redis |"]);

    expect(unansweredQuestions(body)).toEqual([]);
  });

  it("ignores the empty placeholder row", () => {
    const body = planBody([placeholderRow]);

    expect(unansweredQuestions(body)).toEqual([]);
  });

  it("falls back to the question text when the ID cell is empty", () => {
    const body = planBody(["|  | Which TTL? | PO |  |"]);

    expect(unansweredQuestions(body)).toEqual(["Which TTL?"]);
  });

  it("keeps an escaped pipe inside the question cell", () => {
    const body = planBody(["| 1 | Use a \\| b? | Dev |  |"]);

    expect(unansweredQuestionTexts(body)).toEqual(["1 Use a \\| b?"]);
  });

  it("treats an Answer cell with an escaped pipe as answered", () => {
    const body = planBody(["| 1 | Which mode? | Dev | fast \\| safe |"]);

    expect(unansweredQuestions(body)).toEqual([]);
  });

  it("ignores a Questions heading inside a fenced code block", () => {
    const body = [
      "### Notes",
      "",
      "```markdown",
      "### Questions",
      "",
      openQuestionsTable(["| 9 | Fenced? | Dev |  |"]),
      "```",
      "",
      "### Questions",
      "",
      openQuestionsTable(["| 1 | Real? | Dev |  |"]),
    ].join("\n");

    expect(unansweredQuestions(body)).toEqual(["1"]);
  });

  it("returns nothing when the only Questions heading is fenced", () => {
    const body = [
      "~~~",
      "### Questions",
      "",
      openQuestionsTable(["| 9 | Fenced? | Dev |  |"]),
      "~~~",
    ].join("\n");

    expect(unansweredQuestions(body)).toEqual([]);
  });

  it("returns nothing when the body has no Questions section", () => {
    const body = "### Summary\n\nNothing to ask.\n";

    expect(unansweredQuestions(body)).toEqual([]);
  });

  it("stops the section at the next heading", () => {
    const body = [
      "### Questions",
      "",
      openQuestionsTable(["| 1 | Which cache? | Dev | Redis |"]),
      "",
      "### Risks",
      "",
      openQuestionsTable(["| 2 | Not a question | Dev |  |"]),
    ].join("\n");

    expect(unansweredQuestions(body)).toEqual([]);
  });

  it("ignores an HTML comment between the heading and the table", () => {
    const body = [
      "### Questions",
      "",
      "<!-- List every question the plan cannot answer yet. -->",
      "",
      openQuestionsTable(["| 1 | Which TTL? | PO |  |"]),
    ].join("\n");

    expect(unansweredQuestions(body)).toEqual(["1"]);
  });

  it("treats an Answer cell holding only an HTML comment as unanswered", () => {
    const body = planBody(["| 1 | Which TTL? | PO | <!-- answer here --> |"]);

    expect(unansweredQuestions(body)).toEqual(["1"]);
  });

  it("ignores a commented-out question row", () => {
    const body = planBody([
      "| 1 | Which cache? | Dev | Redis |",
      "<!--",
      "| 2 | Dropped? | Dev |  |",
      "-->",
    ]);

    expect(unansweredQuestions(body)).toEqual([]);
  });
});

describe("unansweredQuestionTexts", () => {
  it("prefixes each unanswered question with its ID", () => {
    const body = planBody([
      "| 1 | Which cache? | Dev | Redis |",
      "| 2 | Which TTL? | PO |  |",
    ]);

    expect(unansweredQuestionTexts(body)).toEqual(["2 Which TTL?"]);
  });

  it("returns only the question text when the ID cell is empty", () => {
    const body = planBody(["|  | Which TTL? | PO |  |"]);

    expect(unansweredQuestionTexts(body)).toEqual(["Which TTL?"]);
  });

  it("keeps the table order of unanswered questions", () => {
    const body = planBody([
      "| 1 | First? | Dev |  |",
      "| 2 | Second? | Dev | Yes |",
      "| 3 | Third? | PO |  |",
    ]);

    expect(unansweredQuestionTexts(body)).toEqual(["1 First?", "3 Third?"]);
  });

  it("ignores the empty placeholder row", () => {
    const body = planBody([placeholderRow]);

    expect(unansweredQuestionTexts(body)).toEqual([]);
  });
});

describe("openQuestions", () => {
  const section = [
    "| #   | Questions                                               | Owner   | Answer |",
    "| --- | ------------------------------------------------------- | ------- | ------ |",
    "| 1   | Has feature flag `x` been created in the flag provider? | @markus |        |",
    "| 2   | Which cache?                                            | Dev     | Redis  |",
    "|     |                                                         |         |        |",
  ].join("\n");

  it("lists the rows whose Answer cell is empty", () => {
    expect(openQuestions(section)).toEqual([
      {
        number: "1",
        question: "Has feature flag `x` been created in the flag provider?",
        owner: "@markus",
      },
    ]);
  });

  it("returns nothing when every question is answered", () => {
    const answered = [
      "| #   | Questions    | Owner | Answer |",
      "| --- | ------------ | ----- | ------ |",
      "| 1   | Which cache? | Dev   | Redis  |",
    ].join("\n");
    expect(openQuestions(answered)).toEqual([]);
  });

  it("returns nothing for a section without a table", () => {
    expect(openQuestions("No questions left.")).toEqual([]);
  });
});

describe("alignTable", () => {
  it("pads every cell to its column's width so the source is aligned", () => {
    expect(
      alignTable(
        ["Stage", "State"],
        [
          ["implement", "passed"],
          ["fix", "not run — x"],
        ],
      ),
    ).toEqual([
      "| Stage     | State       |",
      "| --------- | ----------- |",
      "| implement | passed      |",
      "| fix       | not run — x |",
    ]);
  });

  it("keeps at least three dashes in a separator cell", () => {
    expect(alignTable(["A"], [["x"]])).toEqual(["| A   |", "| --- |", "| x   |"]);
  });

  it("counts both characters of an escaped pipe in a cell's width", () => {
    expect(alignTable(["H"], [["a\\|b"]])).toEqual([
      "| H    |",
      "| ---- |",
      "| a\\|b |",
    ]);
  });

  it("pads a row that has fewer cells than the header", () => {
    expect(alignTable(["A", "B"], [["x"]])).toEqual([
      "| A   | B   |",
      "| --- | --- |",
      "| x   |     |",
    ]);
  });

  it("aligns a table with no rows", () => {
    expect(alignTable(["A", "B"], [])).toEqual(["| A   | B   |", "| --- | --- |"]);
  });
});
