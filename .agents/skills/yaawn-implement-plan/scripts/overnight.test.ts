import { describe, it, expect } from "vitest";
import { findingsCount, reviewCounts } from "./overnight.js";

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
