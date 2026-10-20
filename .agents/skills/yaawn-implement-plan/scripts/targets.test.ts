import { describe, it, expect } from "vitest";
import { unansweredQuestionTexts, unansweredQuestions } from "./targets.js";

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
    "### Open Questions",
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

  it("ignores an Open Questions heading inside a fenced code block", () => {
    const body = [
      "### Notes",
      "",
      "```markdown",
      "### Open Questions",
      "",
      openQuestionsTable(["| 9 | Fenced? | Dev |  |"]),
      "```",
      "",
      "### Open Questions",
      "",
      openQuestionsTable(["| 1 | Real? | Dev |  |"]),
    ].join("\n");

    expect(unansweredQuestions(body)).toEqual(["1"]);
  });

  it("returns nothing when the only Open Questions heading is fenced", () => {
    const body = [
      "~~~",
      "### Open Questions",
      "",
      openQuestionsTable(["| 9 | Fenced? | Dev |  |"]),
      "~~~",
    ].join("\n");

    expect(unansweredQuestions(body)).toEqual([]);
  });

  it("returns nothing when the body has no Open Questions section", () => {
    const body = "### Summary\n\nNothing to ask.\n";

    expect(unansweredQuestions(body)).toEqual([]);
  });

  it("stops the section at the next heading", () => {
    const body = [
      "### Open Questions",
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
      "### Open Questions",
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
