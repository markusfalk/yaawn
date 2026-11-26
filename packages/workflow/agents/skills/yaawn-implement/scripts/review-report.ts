import { readdirSync, rmSync } from "node:fs";
import { errorMessage } from "../../../lib/yaawn-errors.js";
import { plansDir } from "../../../lib/yaawn-paths.js";
import {
  maxSessionFileBytes,
  readSessionFile,
  reviewChunkReportName,
  reviewReportPath,
  writeReportFile,
} from "./session-files.js";

// Review reports: verdict counts, chunk reports merged into one, and the
// report files themselves.

const findingHeadingPattern = /^### \d+\.[ \t]+(.*)$/;
const severityPattern = /^- \*\*Severity:\*\*[ \t]*(blocking|non-blocking)[ \t]*$/m;
const sectionEndPattern = /^#{1,2} /;

// The merged report and every chunk report of an earlier run go first, so a
// stale report can never stand in for one this run failed to write.
export function removeStaleReviewReports(issue: number): void {
  const name = reviewChunkReportName(issue);
  readdirSync(plansDir)
    .filter((file) => name.test(file))
    .forEach((file) => rmSync(`${plansDir}/${file}`, { force: true }));
}

export function readReviewReport(issue: number): string {
  return readSessionFile(reviewReportPath(issue), maxSessionFileBytes);
}

function sectionLines(report: string, heading: string): string[] {
  const lines = report.replace(/\r\n/g, "\n").split("\n");
  const start = lines.findIndex((line) => line.trim() === heading);
  if (start === -1) throw new Error(`review report has no ${heading} section`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => sectionEndPattern.test(line));
  return end === -1 ? rest : rest.slice(0, end);
}

function verdictSection(report: string): string {
  return sectionLines(report, "## Verdict").join("\n");
}

function verdictCount(report: string, name: string): number {
  const pattern = new RegExp(`^${name}:[ \\t]*(\\d+)[ \\t]*$`, "gm");
  const matches = [...verdictSection(report).matchAll(pattern)];
  if (matches.length !== 1) {
    throw new Error(
      `review verdict needs exactly one "${name}: N" line, found ${matches.length}`,
    );
  }
  const count = Number(matches[0][1]);
  if (!Number.isSafeInteger(count))
    throw new Error(`review ${name} count is not an integer`);
  return count;
}

export function blockingCount(report: string): number {
  return verdictCount(report, "blocking");
}

export function findingsCount(report: string): number {
  return verdictCount(report, "findings");
}

export interface ReviewCounts {
  blocking: number;
  findings: number;
}

// Fails closed: a total below the blocking count is a malformed verdict, and
// trusting it could skip the fix step while blocking findings remain.
export function reviewCounts(report: string): ReviewCounts {
  const blocking = blockingCount(report);
  const findings = findingsCount(report);
  if (findings < blocking) {
    throw new Error(
      `review verdict counts ${findings} finding(s) but ${blocking} blocking`,
    );
  }
  return { blocking, findings };
}

export interface UnresolvedFinding {
  title: string;
  note: string;
}

// The Action line a fix session adds to a finding: "fixed" or "unresolved".
const actionPattern =
  /^- \*\*Action:\*\*[ \t]*(fixed|unresolved)[ \t]*(?:—[ \t]*(.*))?$/m;

// Fixed findings are noise in the morning: only the findings no fix pass
// marked "fixed" are worth listing. A finding without an Action line was
// never worked, so it counts as unresolved.
export function unresolvedFindings(report: string): UnresolvedFinding[] {
  return parseFindings(sectionLines(report, "## Findings")).flatMap(
    (finding) => {
      const action = actionPattern.exec(finding.body);
      if (action?.[1] === "fixed") return [];
      const note =
        action?.[1] === "unresolved" ? (action[2] ?? "").trim() : "";
      return [{ title: finding.title, note: note === "" ? "not fixed" : note }];
    },
  );
}

// The short review block of the run result: one verdict line plus the
// unresolved findings only.
export function shortReview(report: string): string {
  const { blocking, findings } = reviewCounts(report);
  const unresolved = unresolvedFindings(report);
  const verdict =
    unresolved.length > 0
      ? `review: ${blocking} blocking, ${findings} finding(s) — ${unresolved.length} unresolved`
      : `review: ${blocking} blocking, ${findings} finding(s)`;
  const lines = unresolved.map(({ title, note }) => `- ${title} — ${note}`);
  return [verdict, ...lines].join("\n");
}

interface Finding {
  title: string;
  body: string;
  blocking: boolean;
}

interface ChunkReport {
  counts: ReviewCounts;
  assessment: string;
  findings: Finding[];
}

// A chunk session runs --yolo: a symlink or an oversized file at the report
// path is refused instead of followed or read.
export function readChunkReport(path: string): string {
  try {
    return readSessionFile(path, maxSessionFileBytes);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error(`chunk report ${path} is missing`);
    }
    throw error;
  }
}

function parseFinding(title: string, lines: string[], number: number): Finding {
  const body = lines
    .join("\n")
    .replace(/^(\s*\n)+/, "")
    .trimEnd();
  const severity = severityPattern.exec(body);
  if (!severity) throw new Error(`finding ${number} has no Severity line`);
  return { title, body, blocking: severity[1] === "blocking" };
}

// Text before the first finding heading (e.g. "No findings.") is dropped.
function parseFindings(lines: string[]): Finding[] {
  const raw: { title: string; lines: string[] }[] = [];
  for (const line of lines) {
    const heading = findingHeadingPattern.exec(line);
    if (heading) raw.push({ title: heading[1].trim(), lines: [] });
    else raw.at(-1)?.lines.push(line);
  }
  return raw.map((finding, index) =>
    parseFinding(finding.title, finding.lines, index + 1),
  );
}

function assessmentOf(report: string): string {
  return verdictSection(report)
    .split("\n")
    .filter((line) => !/^(blocking|findings):/.test(line))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

// The verdict counts must match the findings listed, so a merge never
// renumbers findings a chunk did not count, or drops ones it did.
function parseChunkReport(report: string): ChunkReport {
  const counts = reviewCounts(report);
  const findings = parseFindings(sectionLines(report, "## Findings"));
  const blocking = findings.filter((finding) => finding.blocking).length;
  if (findings.length !== counts.findings || blocking !== counts.blocking) {
    throw new Error(
      `verdict counts ${counts.blocking} blocking of ${counts.findings}, but the report lists ${blocking} blocking of ${findings.length}`,
    );
  }
  return { counts, assessment: assessmentOf(report), findings };
}

// A fix session may rewrite the report after the merge checked it, so a
// reader re-checks it: both sections present, verdict counts matching the
// findings listed.
export function checkedReviewCounts(report: string): ReviewCounts {
  return parseChunkReport(report).counts;
}

// Why the chunk report at <path> cannot be merged, or null when it can:
// it must be readable and parse with verdict counts matching its findings.
export function chunkReportProblem(path: string): string | null {
  try {
    parseChunkReport(readChunkReport(path));
    return null;
  } catch (error) {
    return errorMessage(error);
  }
}

function parseChunkReports(reports: string[]): ChunkReport[] {
  return reports.map((report, index) => {
    try {
      return parseChunkReport(report);
    } catch (error) {
      throw new Error(
        `chunk ${index + 1} of ${reports.length}: ${errorMessage(error)}`,
      );
    }
  });
}

function sumCounts(chunks: ChunkReport[]): ReviewCounts {
  return chunks.reduce(
    (total, chunk) => ({
      blocking: total.blocking + chunk.counts.blocking,
      findings: total.findings + chunk.counts.findings,
    }),
    { blocking: 0, findings: 0 },
  );
}

function reportText(
  target: number,
  counts: ReviewCounts,
  assessment: string[],
  findings: string[],
): string {
  return `${[
    `# Review: #${target}`,
    "",
    "## Verdict",
    "",
    `blocking: ${counts.blocking}`,
    `findings: ${counts.findings}`,
    "",
    ...assessment,
    "",
    "## Findings",
    "",
    ...findings,
  ]
    .join("\n")
    .trimEnd()}\n`;
}

// Blocking findings first, numbered consecutively across all chunks.
function mergedFindingLines(chunks: ChunkReport[]): string[] {
  const all = chunks.flatMap((chunk) => chunk.findings);
  const ordered = [
    ...all.filter((finding) => finding.blocking),
    ...all.filter((finding) => !finding.blocking),
  ];
  if (ordered.length === 0) return ["No findings."];
  return ordered.flatMap((finding, index) => [
    `### ${index + 1}. ${finding.title}`,
    "",
    finding.body,
    "",
  ]);
}

function assessmentLines(chunks: ChunkReport[]): string[] {
  return [
    `Reviewed in ${chunks.length} chunk(s), split by diff size.`,
    "",
    ...chunks.map(
      (chunk, index) =>
        `- Chunk ${index + 1} of ${chunks.length}: ${chunk.assessment || "no assessment given"}`,
    ),
  ];
}

// Merged as data, never trusted as written: every chunk report must parse,
// and the merged report stays within the same size limit as a single one.
export function mergeReviewReports(target: number, reports: string[]): string {
  if (reports.length === 0) throw new Error("no chunk reports to merge");
  const chunks = parseChunkReports(reports);
  const merged = reportText(
    target,
    sumCounts(chunks),
    assessmentLines(chunks),
    mergedFindingLines(chunks),
  );
  const size = Buffer.byteLength(merged);
  if (size > maxSessionFileBytes) {
    throw new Error(
      `merged review report is ${size} bytes (limit ${maxSessionFileBytes})`,
    );
  }
  return merged;
}

export function emptyReviewReport(target: number): string {
  return reportText(
    target,
    { blocking: 0, findings: 0 },
    ["No changes to review."],
    ["No findings."],
  );
}

export function writeReviewReport(issue: number, report: string): void {
  writeReportFile(reviewReportPath(issue), report);
}
