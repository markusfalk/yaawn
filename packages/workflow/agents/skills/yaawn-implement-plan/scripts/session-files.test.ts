import {
  lstatSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  fixTranscriptPath,
  implementTranscriptPath,
  readSessionFile,
  reviewChunkReportPath,
  reviewTranscriptPath,
  usageReportPath,
  verifyFixSessionLabel,
  verifyFixTranscriptPath,
  verifyFixVerdictPath,
  writeReportFile,
} from "./session-files.js";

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

  it("names a verification fix session verify-fix-<i> with its transcript and verdict", () => {
    expect(verifyFixSessionLabel(2)).toBe("verify-fix-2");
    expect(verifyFixTranscriptPath(96, 2, "claude")).toBe(
      ".yaawn/plans/yaawn-96-verify-fix-2.jsonl",
    );
    expect(verifyFixVerdictPath(96, 2)).toBe(
      ".yaawn/plans/yaawn-96-verify-fix-2-verdict.md",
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
