import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  chunkReportProblem,
  emptyReviewReport,
  findingsCount,
  mergeReviewReports,
  readChunkReport,
  reviewCounts,
  shortReview,
  unresolvedFindings,
} from "./review-report.js";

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

describe("unresolvedFindings", () => {
  const reportWithActions = [
    "# Review: #96",
    "",
    "## Verdict",
    "",
    "blocking: 1",
    "findings: 3",
    "",
    "Assessed.",
    "",
    "## Findings",
    "",
    "### 1. Missing guard",
    "",
    "- **Severity:** blocking",
    "- **Action:** unresolved — not applied — out of scope",
    "",
    "### 2. Naming",
    "",
    "- **Severity:** non-blocking",
    "- **Action:** fixed — renamed the variable",
    "",
    "### 3. Comment",
    "",
    "- **Severity:** non-blocking",
    "",
  ].join("\n");

  it("lists the findings without a fixed Action line, with their note", () => {
    expect(unresolvedFindings(reportWithActions)).toEqual([
      { title: "Missing guard", note: "not applied — out of scope" },
      { title: "Comment", note: "not fixed" },
    ]);
  });

  it("lists none when every finding was fixed", () => {
    const allFixed = reportWithActions
      .replace(
        "- **Action:** unresolved — not applied — out of scope",
        "- **Action:** fixed — added the guard",
      )
      .replace(
        "### 3. Comment\n\n- **Severity:** non-blocking",
        "### 3. Comment\n\n- **Severity:** non-blocking\n- **Action:** fixed — reworded",
      );

    expect(unresolvedFindings(allFixed)).toEqual([]);
  });

  it("lists none when there are no findings", () => {
    expect(unresolvedFindings(emptyReviewReport(96))).toEqual([]);
  });
});

describe("shortReview", () => {
  it("is the verdict line plus the unresolved findings only", () => {
    const report = [
      "# Review: #96",
      "",
      "## Verdict",
      "",
      "blocking: 1",
      "findings: 2",
      "",
      "Assessed.",
      "",
      "## Findings",
      "",
      "### 1. Injection",
      "",
      "- **Severity:** blocking",
      "- **Action:** unresolved — needs a decision",
      "",
      "### 2. Naming",
      "",
      "- **Severity:** non-blocking",
      "- **Action:** fixed — renamed",
      "",
    ].join("\n");

    expect(shortReview(report)).toBe(
      [
        "review: 1 blocking, 2 finding(s) — 1 unresolved",
        "- Injection — needs a decision",
      ].join("\n"),
    );
  });

  it("is only the verdict line when nothing is unresolved", () => {
    expect(shortReview(emptyReviewReport(96))).toBe(
      "review: 0 blocking, 0 finding(s)",
    );
  });

  it("fails closed on an unparseable report", () => {
    expect(() => shortReview("garbage")).toThrow("no ## Verdict section");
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

describe("chunkReportProblem", () => {
  let dir: string;
  let report: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "yaawn-review-"));
    report = path.join(dir, "yaawn-96-review-1.md");
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("finds no problem in a readable chunk report", () => {
    writeFileSync(
      report,
      chunkReport("Looks fine.", [{ title: "Nit", severity: "non-blocking" }]),
    );

    expect(chunkReportProblem(report)).toBeNull();
  });

  it("names a missing chunk report", () => {
    expect(chunkReportProblem(report)).toBe(
      `chunk report ${report} is missing`,
    );
  });

  it("names a chunk report whose verdict counts do not match its findings", () => {
    writeFileSync(
      report,
      chunkReport("Looks fine.", []).replace("findings: 0", "findings: 2"),
    );

    expect(chunkReportProblem(report)).toBe(
      "verdict counts 0 blocking of 2, but the report lists 0 blocking of 0",
    );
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
