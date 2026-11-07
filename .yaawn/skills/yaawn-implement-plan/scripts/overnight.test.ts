import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import type { Issue } from "./targets.js";
import type { LaneSession } from "./metrics.js";
import { type TokenCount } from "./usage.js";
import {
  type DiffFile,
  type ImplementChunk,
  type ReviewChunk,
  type RunOutcome,
  alreadyDone,
  checkedStepCount,
  emptyReviewReport,
  fillPlaceholders,
  findingsCount,
  fixTranscriptPath,
  implementTranscriptPath,
  madeProgress,
  mergeReviewReports,
  nextChunk,
  numberedAcceptanceCriteria,
  packDiffChunks,
  parseUncheckedSteps,
  readChunkReport,
  readSessionFile,
  reviewChunkReportPath,
  reviewCounts,
  reviewPlaceholders,
  reviewTranscriptPath,
  runLines,
  sanitizeStepText,
  startStopwatch,
  targetResult,
  usageReportPath,
  writeReportFile,
} from "./overnight.js";

const report = (verdict: string): string =>
  `# Review: #90\n\n## Verdict\n\n${verdict}\n\nAll good.\n\n## Findings\n\nfindings: 99\n`;

describe("findingsCount", () => {
  it("reads the total findings count from the verdict", () => {
    expect(findingsCount(report("blocking: 2\nfindings: 5"))).toBe(5);
  });

  it("accepts zero findings", () => {
    expect(findingsCount(report("blocking: 0\nfindings: 0"))).toBe(0);
  });

  it("ignores a findings line outside the verdict section", () => {
    expect(findingsCount(report("findings: 3"))).toBe(3);
  });

  it("throws when the verdict has no findings line", () => {
    expect(() => findingsCount(report("blocking: 0"))).toThrow(
      'exactly one "findings: N" line, found 0',
    );
  });

  it("throws when the findings count is not an integer", () => {
    expect(() => findingsCount(report("findings: 2.5"))).toThrow(
      'exactly one "findings: N" line, found 0',
    );
  });

  it("throws when the findings count is too large to be a safe integer", () => {
    expect(() => findingsCount(report("findings: 99999999999999999"))).toThrow(
      "review findings count is not an integer",
    );
  });

  it("throws when the verdict has more than one findings line", () => {
    expect(() => findingsCount(report("findings: 1\nfindings: 2"))).toThrow(
      'exactly one "findings: N" line, found 2',
    );
  });

  it("throws when the report has no verdict section", () => {
    expect(() => findingsCount("# Review: #90\n\nfindings: 1\n")).toThrow(
      "no ## Verdict section",
    );
  });
});

describe("reviewCounts", () => {
  it("returns the blocking and total findings counts", () => {
    expect(reviewCounts(report("blocking: 1\nfindings: 4"))).toEqual({
      blocking: 1,
      findings: 4,
    });
  });

  it("throws when the total is lower than the blocking count", () => {
    expect(() => reviewCounts(report("blocking: 3\nfindings: 1"))).toThrow(
      "counts 1 finding(s) but 3 blocking",
    );
  });
});

const progressLog = [
  "# Progress: #96",
  "",
  "- [x] Step 1 — parse the log",
  "  - note: kept the regex simple",
  "- [ ] Step 2 — pack the diff",
  "  - [ ] Step 2a — nested sub-step",
  "- [ ]   ",
  "- [ ] Step 3 — merge the reports",
  "",
].join("\n");

describe("parseUncheckedSteps", () => {
  it("lists the unchecked steps in log order, nested ones included", () => {
    expect(parseUncheckedSteps(progressLog)).toEqual([
      "Step 2 — pack the diff",
      "Step 2a — nested sub-step",
      "Step 3 — merge the reports",
    ]);
  });

  it("reads a log with Windows line endings", () => {
    expect(parseUncheckedSteps("- [ ] Step 1\r\n- [ ] Step 2\r\n")).toEqual([
      "Step 1",
      "Step 2",
    ]);
  });

  it("returns nothing when every step is checked", () => {
    expect(parseUncheckedSteps("- [x] Step 1\n- [x] Step 2\n")).toEqual([]);
  });

  it("returns nothing for an empty log", () => {
    expect(parseUncheckedSteps("")).toEqual([]);
  });
});

describe("checkedStepCount", () => {
  it("counts the checked steps only", () => {
    expect(checkedStepCount(progressLog)).toBe(1);
  });

  it("counts nested checked steps", () => {
    expect(checkedStepCount("- [x] Step 1\n  - [x] Step 1a\n- [ ] Step 2")).toBe(
      2,
    );
  });

  it("is zero for an empty log", () => {
    expect(checkedStepCount("")).toBe(0);
  });
});

describe("sanitizeStepText", () => {
  it("keeps plain step text unchanged", () => {
    expect(sanitizeStepText("Step 2 — pack the diff")).toBe(
      "Step 2 — pack the diff",
    );
  });

  it("replaces control characters with single spaces", () => {
    expect(sanitizeStepText("Step\t2\u0000done\u009bnow")).toBe(
      "Step 2 done now",
    );
  });

  it("removes zero-width and bidi characters", () => {
    expect(sanitizeStepText("St\u200bep\u202e 2\u2066\ufeff")).toBe("Step 2");
  });

  it("replaces backticks so the step cannot close the prompt's fence", () => {
    expect(sanitizeStepText("run ```rm -rf``` now")).toBe(
      "run '''rm -rf''' now",
    );
  });

  it("collapses whitespace and trims", () => {
    expect(sanitizeStepText("  Step   2  ")).toBe("Step 2");
  });

  it("caps the step at 500 characters", () => {
    expect(sanitizeStepText("a".repeat(600))).toBe(`${"a".repeat(500)}…`);
  });

  it("keeps a step of exactly 500 characters whole", () => {
    expect(sanitizeStepText("a".repeat(500))).toBe("a".repeat(500));
  });
});

describe("nextChunk", () => {
  it("starts with chunk 1 when no progress log exists yet", () => {
    const chunk = nextChunk(null);

    expect(chunk?.index).toBe(1);
    expect(chunk?.step).toContain("No progress log exists yet");
  });

  it("works only the first unchecked step (K=1)", () => {
    expect(nextChunk(progressLog)).toEqual({
      index: 2,
      step: "Step 2 — pack the diff",
    });
  });

  it("numbers the chunk by the steps already checked, so a resumed run never reuses a number", () => {
    const resumed = "- [x] Step 1\n- [x] Step 2\n- [x] Step 3\n- [ ] Step 4\n";

    expect(nextChunk(resumed)?.index).toBe(4);
  });

  it("sanitizes the step before it reaches the prompt", () => {
    expect(nextChunk("- [ ] Step 1 `whoami`\u202e")?.step).toBe(
      "Step 1 'whoami'",
    );
  });

  it("is null when no unchecked step is left", () => {
    expect(nextChunk("- [x] Step 1\n- [x] Step 2\n")).toBeNull();
  });
});

describe("madeProgress", () => {
  const oneChecked = "- [x] Step 1\n- [ ] Step 2\n";
  const twoChecked = "- [x] Step 1\n- [x] Step 2\n";

  it("is true when the chunk created the log with a checked step", () => {
    expect(madeProgress(null, oneChecked)).toBe(true);
  });

  it("is true when the chunk checked a new step", () => {
    expect(madeProgress(oneChecked, twoChecked)).toBe(true);
  });

  it("is false when the chunk checked no new step", () => {
    expect(madeProgress(oneChecked, oneChecked)).toBe(false);
  });

  it("is false when the chunk only created an unchecked log", () => {
    expect(madeProgress(null, "- [ ] Step 1\n")).toBe(false);
  });

  it("is false when the progress log is missing after the chunk", () => {
    expect(madeProgress(oneChecked, null)).toBe(false);
    expect(madeProgress(null, null)).toBe(false);
  });

  it("is false when the chunk unchecked steps", () => {
    expect(madeProgress(twoChecked, oneChecked)).toBe(false);
  });
});

// Mirrors the orchestrator's chunk loop: logsAfterChunk[i] is the progress
// log a chunk session leaves behind, starting from no log at all.
function runChunkLoop(logsAfterChunk: (string | null)[]): {
  launched: ImplementChunk[];
  outcome: "finished" | "stuck";
} {
  const launched: ImplementChunk[] = [];
  let before: string | null = null;
  for (;;) {
    const chunk = nextChunk(before);
    if (chunk === null) return { launched, outcome: "finished" };
    const after = logsAfterChunk[launched.length] ?? null;
    launched.push(chunk);
    if (!madeProgress(before, after)) return { launched, outcome: "stuck" };
    before = after;
  }
}

describe("implement chunk loop", () => {
  it("launches one session per step until no unchecked step is left", () => {
    const { launched, outcome } = runChunkLoop([
      "- [x] Step 1\n- [ ] Step 2\n- [ ] Step 3\n",
      "- [x] Step 1\n- [x] Step 2\n- [ ] Step 3\n",
      "- [x] Step 1\n- [x] Step 2\n- [x] Step 3\n",
    ]);

    expect(outcome).toBe("finished");
    expect(launched.map((chunk) => chunk.index)).toEqual([1, 2, 3]);
    expect(launched.slice(1).map((chunk) => chunk.step)).toEqual([
      "Step 2",
      "Step 3",
    ]);
  });

  it("fails closed when a chunk checks no new step", () => {
    const stuckLog = "- [x] Step 1\n- [ ] Step 2\n";
    const { launched, outcome } = runChunkLoop([stuckLog, stuckLog]);

    expect(outcome).toBe("stuck");
    expect(launched.map((chunk) => chunk.index)).toEqual([1, 2]);
  });

  it("fails closed when the first chunk writes no progress log", () => {
    const { launched, outcome } = runChunkLoop([null]);

    expect(outcome).toBe("stuck");
    expect(launched).toHaveLength(1);
  });

  it("moves on when a chunk checks more than its own step", () => {
    const { launched, outcome } = runChunkLoop([
      "- [x] Step 1\n- [x] Step 2\n- [ ] Step 3\n",
      "- [x] Step 1\n- [x] Step 2\n- [x] Step 3\n",
    ]);

    expect(outcome).toBe("finished");
    expect(launched.map((chunk) => chunk.index)).toEqual([1, 3]);
  });
});

const file = (filePath: string, size: number): DiffFile => ({
  path: filePath,
  size,
});

describe("packDiffChunks", () => {
  it("returns no chunks for an empty diff", () => {
    expect(packDiffChunks([])).toEqual([]);
  });

  it("packs files greedily in path order up to the limit", () => {
    expect(
      packDiffChunks([file("c.ts", 30), file("a.ts", 40), file("b.ts", 50)], 100),
    ).toEqual([[file("a.ts", 40), file("b.ts", 50)], [file("c.ts", 30)]]);
  });

  it("fills a chunk up to exactly the limit", () => {
    expect(packDiffChunks([file("a.ts", 50), file("b.ts", 50)], 100)).toEqual([
      [file("a.ts", 50), file("b.ts", 50)],
    ]);
  });

  it("gives a file larger than the limit a chunk of its own", () => {
    expect(
      packDiffChunks(
        [file("a.ts", 30), file("b.ts", 250), file("c.ts", 20)],
        100,
      ),
    ).toEqual([[file("a.ts", 30)], [file("b.ts", 250)], [file("c.ts", 20)]]);
  });

  it("keeps a single oversized file as one chunk", () => {
    expect(packDiffChunks([file("big.ts", 500_000)])).toEqual([
      [file("big.ts", 500_000)],
    ]);
  });

  it("uses a limit of about 100 KB by default", () => {
    expect(
      packDiffChunks([file("a.ts", 60 * 1024), file("b.ts", 60 * 1024)]),
    ).toHaveLength(2);
    expect(
      packDiffChunks([file("a.ts", 50 * 1024), file("b.ts", 50 * 1024)]),
    ).toHaveLength(1);
  });

  it("packs the same files the same way regardless of input order", () => {
    const files = [
      file("src/b.ts", 70),
      file("docs/a.md", 20),
      file("src/a.ts", 40),
      file("README.md", 10),
    ];

    expect(packDiffChunks([...files].reverse(), 100)).toEqual(
      packDiffChunks(files, 100),
    );
  });

  it("leaves the input untouched", () => {
    const files = [file("b.ts", 10), file("a.ts", 10)];

    packDiffChunks(files, 100);

    expect(files).toEqual([file("b.ts", 10), file("a.ts", 10)]);
  });
});

interface TestFinding {
  title: string;
  severity: "blocking" | "non-blocking";
  detail?: string;
}

function chunkReport(assessment: string, findings: TestFinding[]): string {
  const blocking = findings.filter(
    (finding) => finding.severity === "blocking",
  ).length;
  const findingLines =
    findings.length === 0
      ? ["No findings."]
      : findings.flatMap((finding, index) => [
          `### ${index + 1}. ${finding.title}`,
          "",
          `- **Severity:** ${finding.severity}`,
          `- **Detail:** ${finding.detail ?? "see the diff"}`,
          "",
        ]);
  return [
    "# Review: #96",
    "",
    "## Verdict",
    "",
    `blocking: ${blocking}`,
    `findings: ${findings.length}`,
    "",
    assessment,
    "",
    "## Findings",
    "",
    ...findingLines,
  ].join("\n");
}

describe("mergeReviewReports", () => {
  it("merges the chunk reports into one review report", () => {
    const merged = mergeReviewReports(96, [
      chunkReport("Looks fine.", [
        { title: "Missing guard", severity: "blocking", detail: "a.ts" },
      ]),
      chunkReport("Clean.", []),
    ]);

    expect(merged).toBe(
      [
        "# Review: #96",
        "",
        "## Verdict",
        "",
        "blocking: 1",
        "findings: 1",
        "",
        "Reviewed in 2 chunk(s), split by diff size.",
        "",
        "- Chunk 1 of 2: Looks fine.",
        "- Chunk 2 of 2: Clean.",
        "",
        "## Findings",
        "",
        "### 1. Missing guard",
        "",
        "- **Severity:** blocking",
        "- **Detail:** a.ts",
        "",
      ].join("\n"),
    );
  });

  it("sums the blocking and findings counts over all chunks", () => {
    const merged = mergeReviewReports(96, [
      chunkReport("One.", [
        { title: "A", severity: "blocking" },
        { title: "B", severity: "non-blocking" },
      ]),
      chunkReport("Two.", [
        { title: "C", severity: "blocking" },
        { title: "D", severity: "non-blocking" },
        { title: "E", severity: "non-blocking" },
      ]),
    ]);

    expect(reviewCounts(merged)).toEqual({ blocking: 2, findings: 5 });
  });

  it("re-numbers findings across chunks, blocking ones first", () => {
    const merged = mergeReviewReports(96, [
      chunkReport("One.", [{ title: "Naming", severity: "non-blocking" }]),
      chunkReport("Two.", [
        { title: "Injection", severity: "blocking" },
        { title: "Comment", severity: "non-blocking" },
      ]),
    ]);

    expect(merged.split("\n").filter((line) => line.startsWith("### "))).toEqual(
      ["### 1. Injection", "### 2. Naming", "### 3. Comment"],
    );
  });

  it("says no findings when no chunk found any", () => {
    const merged = mergeReviewReports(96, [
      chunkReport("Clean.", []),
      chunkReport("Clean too.", []),
    ]);

    expect(reviewCounts(merged)).toEqual({ blocking: 0, findings: 0 });
    expect(merged).toContain("## Findings\n\nNo findings.\n");
  });

  it("fails closed when there is no chunk report", () => {
    expect(() => mergeReviewReports(96, [])).toThrow(
      "no chunk reports to merge",
    );
  });

  it("fails closed on a chunk report without a verdict", () => {
    expect(() =>
      mergeReviewReports(96, [chunkReport("Clean.", []), "garbage"]),
    ).toThrow("chunk 2 of 2: review report has no ## Verdict section");
  });

  it("fails closed on a chunk report without a findings section", () => {
    const report = "# Review: #96\n\n## Verdict\n\nblocking: 0\nfindings: 0\n";

    expect(() => mergeReviewReports(96, [report])).toThrow(
      "chunk 1 of 1: review report has no ## Findings section",
    );
  });

  it("fails closed when the verdict counts do not match the findings listed", () => {
    const report = chunkReport("One.", [
      { title: "A", severity: "blocking" },
    ]).replace("findings: 1", "findings: 2");

    expect(() => mergeReviewReports(96, [report])).toThrow(
      "chunk 1 of 1: verdict counts 1 blocking of 2, but the report lists 1 blocking of 1",
    );
  });

  it("fails closed when the blocking count does not match the findings listed", () => {
    const report = chunkReport("One.", [
      { title: "A", severity: "non-blocking" },
    ]).replace("blocking: 0", "blocking: 1");

    expect(() => mergeReviewReports(96, [report])).toThrow(
      "verdict counts 1 blocking of 1, but the report lists 0 blocking of 1",
    );
  });

  it("fails closed on a finding without a severity", () => {
    const report = chunkReport("One.", [
      { title: "A", severity: "blocking" },
    ]).replace("- **Severity:** blocking", "- **Severity:** urgent");

    expect(() => mergeReviewReports(96, [report])).toThrow(
      "chunk 1 of 1: finding 1 has no Severity line",
    );
  });

  it("keeps a merged report within the 256 KB limit", () => {
    const large = (title: string): string =>
      chunkReport("Big.", [
        { title, severity: "non-blocking", detail: "x".repeat(100 * 1024) },
      ]);

    expect(() => mergeReviewReports(96, [large("A"), large("B")])).not.toThrow();
  });

  it("fails closed when the merged report exceeds 256 KB", () => {
    const large = (title: string): string =>
      chunkReport("Big.", [
        { title, severity: "non-blocking", detail: "x".repeat(100 * 1024) },
      ]);

    expect(() =>
      mergeReviewReports(96, [large("A"), large("B"), large("C")]),
    ).toThrow("limit 262144");
  });
});

describe("readChunkReport", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "yaawn-review-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("reads a chunk report", () => {
    const report = path.join(dir, "yaawn-96-review-1.md");
    writeFileSync(report, chunkReport("Clean.", []));

    expect(readChunkReport(report)).toBe(chunkReport("Clean.", []));
  });

  it("fails closed when the chunk report is missing", () => {
    const report = path.join(dir, "yaawn-96-review-1.md");

    expect(() => readChunkReport(report)).toThrow(
      `chunk report ${report} is missing`,
    );
  });

  it("fails closed when the chunk report is larger than 256 KB", () => {
    const report = path.join(dir, "yaawn-96-review-1.md");
    writeFileSync(report, "x".repeat(256 * 1024 + 1));

    expect(() => readChunkReport(report)).toThrow(
      `${report} is 262145 bytes (limit 262144)`,
    );
  });

  it("never follows a symlink at the chunk report path", () => {
    const target = path.join(dir, "real.md");
    const report = path.join(dir, "yaawn-96-review-1.md");
    writeFileSync(target, chunkReport("Clean.", []));
    symlinkSync(target, report);

    expect(() => readChunkReport(report)).toThrow("is not a regular file");
  });
});

describe("emptyReviewReport", () => {
  it("reports zero blocking and zero findings without a session", () => {
    expect(emptyReviewReport(96)).toBe(
      [
        "# Review: #96",
        "",
        "## Verdict",
        "",
        "blocking: 0",
        "findings: 0",
        "",
        "No changes to review.",
        "",
        "## Findings",
        "",
        "No findings.",
        "",
      ].join("\n"),
    );
  });

  it("parses as a 0/0 verdict", () => {
    expect(reviewCounts(emptyReviewReport(96))).toEqual({
      blocking: 0,
      findings: 0,
    });
  });
});

describe("per-session naming", () => {
  it("names a chunk's review report yaawn-<n>-review-<i>.md", () => {
    expect(reviewChunkReportPath(96, 2)).toBe(".yaawn/plans/yaawn-96-review-2.md");
  });

  it("names an implement chunk's transcript yaawn-<n>-overnight-session-<i>", () => {
    expect(implementTranscriptPath(96, 3, "copilot")).toBe(
      ".yaawn/plans/yaawn-96-overnight-session-3.md",
    );
    expect(implementTranscriptPath(96, 3, "claude")).toBe(
      ".yaawn/plans/yaawn-96-overnight-session-3.jsonl",
    );
  });

  it("names a review chunk's transcript yaawn-<n>-review-session-<i>", () => {
    expect(reviewTranscriptPath(96, 1, "vibe")).toBe(
      ".yaawn/plans/yaawn-96-review-session-1.jsonl",
    );
  });

  it("names the fix sessions by their pass", () => {
    expect(fixTranscriptPath(96, "blocking", "copilot")).toBe(
      ".yaawn/plans/yaawn-96-fix-session-blocking.md",
    );
    expect(fixTranscriptPath(96, "non-blocking", "copilot")).toBe(
      ".yaawn/plans/yaawn-96-fix-session-non-blocking.md",
    );
  });

  it("names a session's usage report after the session", () => {
    expect(usageReportPath(96, "overnight-session-2", "copilot")).toBe(
      ".yaawn/plans/yaawn-96-overnight-session-2-usage.json",
    );
    expect(usageReportPath(96, "fix-session-blocking", "vibe")).toBe(
      ".yaawn/plans/yaawn-96-fix-session-blocking-usage",
    );
  });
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

describe("readSessionFile", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "yaawn-session-file-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("reads a regular file", () => {
    const report = path.join(dir, "yaawn-96-review.md");
    writeFileSync(report, "merged report");

    expect(readSessionFile(report, 1024)).toBe("merged report");
  });

  it("keeps the ENOENT code when the file is missing", () => {
    const missing = path.join(dir, "yaawn-96-review.md");

    expect(() => readSessionFile(missing, 1024)).toThrow(
      expect.objectContaining({ code: "ENOENT" }),
    );
  });

  it("never follows a symlink at the path", () => {
    const target = path.join(dir, "secret.md");
    const report = path.join(dir, "yaawn-96-review.md");
    writeFileSync(target, "secret");
    symlinkSync(target, report);

    expect(() => readSessionFile(report, 1024)).toThrow(
      "is not a regular file",
    );
    expect(readFileSync(target, "utf-8")).toBe("secret");
  });

  it("refuses a file over the limit", () => {
    const report = path.join(dir, "yaawn-96-review.md");
    writeFileSync(report, "x".repeat(1025));

    expect(() => readSessionFile(report, 1024)).toThrow(
      `${report} is 1025 bytes (limit 1024)`,
    );
  });
});

describe("writeReportFile", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "yaawn-report-write-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("re-creates a stale report with the new content", () => {
    const report = path.join(dir, "yaawn-96-review.md");
    writeFileSync(report, "stale report from an earlier run");

    writeReportFile(report, "fresh report");

    expect(readFileSync(report, "utf-8")).toBe("fresh report");
  });

  it("replaces a symlink instead of writing through it", () => {
    const target = path.join(dir, "secret.md");
    const report = path.join(dir, "yaawn-96-review.md");
    writeFileSync(target, "secret");
    symlinkSync(target, report);

    writeReportFile(report, "fresh report");

    expect(lstatSync(report).isSymbolicLink()).toBe(false);
    expect(readFileSync(report, "utf-8")).toBe("fresh report");
    expect(readFileSync(target, "utf-8")).toBe("secret");
  });
});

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

describe("startStopwatch", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-07T01:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("measures the session's wall-clock time in whole milliseconds", () => {
    const elapsed = startStopwatch();
    vi.advanceTimersByTime(12 * 60_000 + 345);
    expect(elapsed()).toBe(12 * 60_000 + 345);
    vi.advanceTimersByTime(1_000);
    expect(elapsed()).toBe(12 * 60_000 + 1_345);
  });

  it("reads 0 when the system clock jumps back during the session", () => {
    const elapsed = startStopwatch();
    vi.advanceTimersByTime(5_000);
    expect(elapsed()).toBe(5_000);
    vi.setSystemTime(new Date("2026-11-07T00:00:00Z"));
    expect(elapsed()).toBe(0);
  });
});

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
