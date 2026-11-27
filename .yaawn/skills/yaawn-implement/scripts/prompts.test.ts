import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  buildPrompt,
  fillPlaceholders,
  numberedAcceptanceCriteria,
} from "./prompts.js";
import type { DiffFile, ReviewChunk } from "./review-diff.js";
import { readRepairVerdict } from "./session-files.js";
import {
  type SessionSpec,
  repairBlockPath,
  repairContext,
  jsonStringLine,
  repairReviewPlaceholders,
  reviewPlaceholders,
} from "./session-specs.js";
import { blockerCause, verdictBlocker } from "./unblock.js";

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

    const filled = fillPlaceholders(prompt, 96, reviewPlaceholders(96, chunk, "HEAD"));

    expect(filled).toBe(
      [
        "Review the changes for #96 — chunk 2 of 3.",
        "- `a.ts`\n- `b.ts`",
        "Write the report to .yaawn/plans/yaawn-96-review-2.md.",
      ].join("\n"),
    );
  });

  it("substitutes <review-base> with the base the review diffs against", () => {
    const base = "0123456789abcdef0123456789abcdef01234567";
    const chunk: ReviewChunk = { index: 1, count: 1, files: [file("a.ts", 10)] };

    const filled = fillPlaceholders(
      "git diff <review-base> -- a.ts",
      96,
      reviewPlaceholders(96, chunk, base),
    );

    expect(filled).toBe(`git diff ${base} -- a.ts`);
  });

  it("keeps placeholder text inside a substituted value literal", () => {
    const filled = fillPlaceholders("#<target> | <chunk-step>", 96, {
      "<chunk-step>": "work the <target> step",
    });

    expect(filled).toBe("#96 | work the <target> step");
  });
});

describe("repair review placeholders", () => {
  it("fills the stage, its saved repair diffs one per line, and the report path", () => {
    const prompt = [
      "Review the <repair-stage> repairs of #<target>:",
      "<repair-diffs>",
      "Report: <repair-review-report>",
    ].join("\n");

    const filled = fillPlaceholders(
      prompt,
      96,
      repairReviewPlaceholders(96, "fix", [
        ".yaawn/plans/yaawn-96-fix-repair-1.diff",
        ".yaawn/plans/yaawn-96-fix-repair-3.diff",
      ]),
    );

    expect(filled).toBe(
      [
        "Review the fix repairs of #96:",
        "- `.yaawn/plans/yaawn-96-fix-repair-1.diff`",
        "- `.yaawn/plans/yaawn-96-fix-repair-3.diff`",
        "Report: .yaawn/plans/yaawn-96-fix-repair-review.md",
      ].join("\n"),
    );
  });
});

describe("conflict file lines", () => {
  const awkwardName = "dir/a  `b`\n\"c\"\\d\u2028e\u202ef\u{e0001}.ts";

  it("gives the exact file name back when parsed as JSON", () => {
    expect(JSON.parse(jsonStringLine(awkwardName))).toBe(awkwardName);
  });

  it("keeps a file name with line breaks and separators on one line", () => {
    expect(jsonStringLine(awkwardName)).not.toMatch(/[\n\r\u2028\u2029]/);
  });

  it("escapes bidi and invisible format characters", () => {
    expect(jsonStringLine("a\u202eb\u200bc")).toBe('"a\\u202eb\\u200bc"');
  });

  it("keeps a long file name whole", () => {
    const longName = `${"nested/".repeat(60)}file.ts`;

    expect(jsonStringLine(longName)).toBe(`"${longName}"`);
  });
});

describe("buildPrompt", () => {
  const stagePromptPath =
    ".yaawn/skills/yaawn-implement/assets/stage-prompt.md";
  let dir: string;
  let previousCwd: string;

  const spec = (overrides: Partial<SessionSpec> = {}): SessionSpec => ({
    agent: "copilot",
    target: { number: 96, title: "t", body: "", labels: [], blockedBy: [] },
    promptPath: stagePromptPath,
    kind: "verify",
    nameSuffix: "-verify-fix-1",
    sessionId: "id",
    label: "verify-fix-1",
    transcriptPath: "transcript",
    usagePath: "usage",
    placeholders: { "<verify-step>": "2" },
    ...overrides,
  });

  beforeEach(() => {
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), "yaawn-prompts-"));
    process.chdir(dir);
    mkdirSync(path.dirname(stagePromptPath), { recursive: true });
    writeFileSync(stagePromptPath, "Fix command <verify-step> of #<target>.\n");
    writeFileSync(
      repairBlockPath,
      "## Repair\n\nFailure: <repair-failure>\nVerdict: <repair-verdict>\n",
    );
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  it("appends the repair block with the failure and verdict path to a repair session's prompt", () => {
    const prompt = buildPrompt(
      spec({
        repair: repairContext(96, "verify", 1, "command 2 fails: `npm test`"),
      }),
    );

    expect(prompt).toBe(
      [
        "Fix command 2 of #96.",
        "",
        "## Repair",
        "",
        "Failure: command 2 fails: 'npm test'",
        "Verdict: .yaawn/plans/yaawn-96-verify-repair-1-verdict.md",
        "",
      ].join("\n"),
    );
  });

  it("gives a session without a repair context no repair block", () => {
    expect(buildPrompt(spec())).toBe("Fix command 2 of #96.\n");
  });

  it("keeps placeholder text inside the failure literal", () => {
    const prompt = buildPrompt(
      spec({
        repair: repairContext(
          96,
          "verify",
          1,
          "echo <repair-verdict> <target> $&",
        ),
      }),
    );

    expect(prompt).toContain("Failure: echo <repair-verdict> <target> $&\n");
  });

  it("offers repair sessions only verdict wordings that hand on a known cause id", () => {
    writeFileSync(
      repairBlockPath,
      readFileSync(new URL("../assets/repair-block.md", import.meta.url), "utf-8"),
    );
    const prompt = buildPrompt(
      spec({ repair: repairContext(96, "verify", 1, "command 2 fails") }),
    );
    const offered = [...prompt.matchAll(/^- `((?:outside|blocked): [^`]+)`/gm)].map(
      ([, wording = ""]) =>
        wording
          .replace("<name>", "shellcheck")
          .replace("<one-line reason>", "the plan names a missing API"),
    );

    const causes = offered.map((wording) => {
      writeFileSync("verdict.md", `${wording}\n`);
      const blocker = verdictBlocker(readRepairVerdict("verdict.md"), {
        kind: "plan-step",
        step: 1,
      });
      return [wording, blocker === null ? null : blockerCause(blocker)];
    });

    expect(causes).toEqual([
      ["outside: expired login", "agent-login"],
      ["outside: undeclared tool shellcheck", "undeclared-tool"],
      ["outside: full disk", "disk-full"],
      ["blocked: the plan names a missing API", "blocked-step"],
    ]);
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

describe("review and summarize prompts", () => {
  const asset = (name: string): string =>
    readFileSync(new URL(`../assets/${name}`, import.meta.url), "utf-8");

  it("diffs each review chunk file against the review base", () => {
    const prompt = asset("review-prompt.md");

    expect(prompt).toContain("git diff <review-base> -- <file>");
    expect(prompt).not.toContain("git diff HEAD -- <file>");
  });

  it("summarizes the diff stat against the review base", () => {
    expect(asset("summarize-prompt.md")).toContain(
      "git diff --stat <review-base>",
    );
  });

  it("gives the repair review the saved repair diffs and the report path to write", () => {
    const prompt = asset("repair-review-prompt.md");

    expect(
      ["<repair-diffs>", "<repair-review-report>", "<repair-stage>"].filter(
        (placeholder) => !prompt.includes(placeholder),
      ),
    ).toEqual([]);
  });

  it("asks the repair review for the exact weakened verdict and test-file finding lines", () => {
    const prompt = asset("repair-review-prompt.md");

    expect(
      [
        "# Repair review: #<target> — <repair-stage>",
        "## Verdict",
        "weakened: N",
        "## Findings",
        "- **Test file:** `path/to/file.test.ts`",
        "- **Repair diff:**",
        "- **What was weakened:**",
      ].filter((line) => !prompt.includes(line)),
    ).toEqual([]);
  });

  it("keeps the repair review read-only: it never runs tests, builds, or lint", () => {
    expect(asset("repair-review-prompt.md")).toContain(
      "Never run tests, builds, or lint",
    );
  });
});
