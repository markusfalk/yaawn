import { readdirSync, rmSync } from "node:fs";
import { plansDir } from "../../../lib/yaawn-paths.js";
import { errorMessage } from "../../../lib/yaawn-errors.js";
import type { Issue } from "../../../lib/yaawn-issues.js";
import { sectionWithHeading, toLines } from "../../../lib/yaawn-markdown.js";
import { runReadOnlySession } from "./read-only-session.js";
import {
  type GiveUpReason,
  type RepairBudget,
  type RepairOutcome,
  type RepairStage,
  type StageAttempt,
  repairsGivenUpAfter,
  runRepairLoop,
} from "./repair-loop.js";
import {
  type RepairReviewScope,
  type RepairReviewStage,
  fixRepairReviewReportName,
  isControlCharacter,
  keepEarlierRepairDiffs,
  maxSessionFileBytes,
  readSessionFile,
  removeSavedRepairDiffs,
  repairReviewReportPath,
  repairReviewStage,
  savedRepairDiffs,
} from "./session-files.js";
import {
  type SessionHandle,
  type SessionSpec,
  repairReviewRetrySession,
  repairReviewSession,
} from "./session-specs.js";
import { recordBlocker } from "./unblock.js";

// The repair review: after a fix turn or a verify stage that ran repair or
// conflict sessions, one read-only session checks only their saved diffs
// for weakened tests. A perspective's review runs before its fix, and the
// verify stage after every fix, so these repairs are otherwise never
// reviewed by the run.

// The test files the review says a repair weakened, or why its report
// cannot be read.
export type RepairReviewReport = { weakened: string[] } | { reason: string };

const weakenedLinePattern = /^weakened:[ \t]*(\d{1,9})$/;
const findingHeadingPattern = /^### \d+\./;
const noFindingsLinePattern = /^No findings\.?$/;
const testFileLinePattern = /^\s*- \*\*Test file:\*\*(.*)$/;
const invisibleCharacterPattern = /[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
const maxTestFileNameLength = 120;
const maxNamedTestFiles = 10;

// A test file name comes from a report a --yolo session wrote: it is
// embedded as data only — one line, no control, bidi, or zero-width
// characters, no backticks, and capped in length.
function testFileName(text: string): string {
  const cleaned = [...text]
    .filter((character) => !isControlCharacter(character))
    .join("")
    .replace(invisibleCharacterPattern, "")
    .replaceAll("`", "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > maxTestFileNameLength
    ? `${cleaned.slice(0, maxTestFileNameLength - 1)}…`
    : cleaned;
}

const namedTestFiles = (files: string[]): string[] =>
  files.length > maxNamedTestFiles
    ? [
        ...files.slice(0, maxNamedTestFiles),
        `and ${files.length - maxNamedTestFiles} more`,
      ]
    : files;

// Null when the report has no "## <title>" heading.
function sectionLines(report: string, title: string): string[] | null {
  const section = sectionWithHeading(report, 2, title);
  return section === "" ? null : toLines(section).slice(1);
}

function weakenedCounts(report: string): number[] {
  return (sectionLines(report, "Verdict") ?? [])
    .map((line) => weakenedLinePattern.exec(line.trim())?.[1])
    .filter((count): count is string => count !== undefined)
    .map(Number);
}

function findingBodies(findingsLines: string[]): string[][] {
  return findingsLines.reduce<string[][]>(
    (findings, line) => {
      if (findingHeadingPattern.test(line)) return [...findings, []];
      findings.at(-1)?.push(line);
      return findings;
    },
    [],
  );
}

// Empty when the finding has no Test file line, or one that is empty once
// sanitized.
function findingTestFile(lines: string[]): string {
  const value = lines
    .map((line) => testFileLinePattern.exec(line)?.[1])
    .find((match) => match !== undefined);
  return value === undefined ? "" : testFileName(value);
}

const statesNoFindings = (findingsLines: string[]): boolean =>
  findingsLines.some((line) => noFindingsLinePattern.test(line.trim()));

// Readable only with exactly one "weakened: N" line under ## Verdict, a
// ## Findings section — with N findings and a Test file line in each, or
// "No findings." when N is 0 — so a truncated report never passes. Never
// throws on bad content.
export function parseRepairReviewReport(report: string): RepairReviewReport {
  const counts = weakenedCounts(report);
  if (counts.length === 0)
    return { reason: "no weakened: N line under ## Verdict" };
  if (counts.length > 1)
    return { reason: "more than one weakened: N line under ## Verdict" };
  const [weakened] = counts;
  const findingsLines = sectionLines(report, "Findings");
  if (findingsLines === null) return { reason: "no ## Findings section" };
  if (weakened === 0 && !statesNoFindings(findingsLines))
    return { reason: "weakened: 0 but no No findings. line under ## Findings" };
  const testFiles = findingBodies(findingsLines).map(findingTestFile);
  if (testFiles.length !== weakened)
    return {
      reason: `weakened: ${weakened} but ${testFiles.length} finding(s) listed`,
    };
  const missing = testFiles.findIndex((file) => file === "");
  return missing === -1
    ? { weakened: namedTestFiles(testFiles) }
    : { reason: `finding ${missing + 1} has no Test file line` };
}

// The report is read like every file a --yolo session may have touched:
// never through a symlink, and only up to the size cap.
export function readRepairReviewReport(path: string): RepairReviewReport {
  try {
    return parseRepairReviewReport(readSessionFile(path, maxSessionFileBytes));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      return { reason: "the session wrote no report" };
    return { reason: `the report could not be read: ${errorMessage(error)}` };
  }
}

interface UnreadableReport {
  reason: string;
}

// A cause outside the project no session can remove, or a session that
// changed HEAD (or a tree the run could not restore).
type RepairReviewStop = "outside cause" | "tree changed";

const stageNames: Record<RepairReviewStage, string> = {
  fix: "fix",
  verify: "verification",
};

// One session over the stage's saved repair diffs, under the read-only
// contract; an unreadable report reruns it, told why. A rerun makes
// progress only when its report is readable, so the loop gives up after
// its streak of reruns without one.
class RepairReviewRun
  implements RepairStage<UnreadableReport, RepairReviewStop>
{
  // The test files the review named, once its report is readable.
  weakened: string[] | null = null;
  private ran = false;
  // Numbers this review's own reruns: the stage's shared repair budget
  // also counts the stage's earlier repair sessions.
  private reruns = 0;
  // Why the last session cannot be trusted, though its report may parse.
  private sessionProblem: string | null = null;
  private readonly target: Issue;
  private readonly scope: RepairReviewScope;
  private readonly stage: RepairReviewStage;
  private readonly diffs: string[];
  private readonly tail: string[];
  private readonly handle: SessionHandle;

  constructor(
    target: Issue,
    scope: RepairReviewScope,
    diffs: string[],
    tail: string[],
    handle: SessionHandle,
  ) {
    this.target = target;
    this.scope = scope;
    this.stage = repairReviewStage(scope);
    this.diffs = diffs;
    this.tail = tail;
    this.handle = handle;
  }

  async attempt(): Promise<StageAttempt<UnreadableReport>> {
    if (!this.ran) {
      this.ran = true;
      const spec = repairReviewSession(this.target, this.scope, this.diffs);
      if (!(await this.runSession(spec)))
        return { passed: false, failure: null };
    }
    const report = this.readReport();
    if ("weakened" in report) {
      this.weakened = report.weakened;
      return { passed: true, failure: null };
    }
    this.tail.push(
      `${stageNames[this.stage]}: the repair review has no readable report: ${report.reason}`,
    );
    return { passed: false, failure: report };
  }

  stopBeforeRepair(): RepairReviewStop | null {
    return this.handle.outsideCause ? "outside cause" : null;
  }

  async repair({
    reason,
  }: UnreadableReport): Promise<RepairOutcome<RepairReviewStop>> {
    this.reruns += 1;
    const spec = repairReviewRetrySession(
      this.target,
      this.scope,
      this.diffs,
      { retry: this.reruns, reason },
    );
    return (await this.runSession(spec))
      ? { end: "repaired" }
      : { end: "stopped", reason: "tree changed" };
  }

  // Called only when the rerun's report is still unreadable.
  progressed(): boolean {
    return false;
  }

  // False when the session left a change the run cannot undo.
  private async runSession(spec: SessionSpec): Promise<boolean> {
    const session = await runReadOnlySession(
      spec,
      {
        reportPath: repairReviewReportPath(this.target.number, this.scope),
        stageName: stageNames[this.stage],
      },
      this.tail,
      this.handle,
    );
    this.sessionProblem = session.end === "untrusted" ? session.reason : null;
    return session.end !== "unrecoverable";
  }

  private readReport(): RepairReviewReport {
    return this.sessionProblem === null
      ? readRepairReviewReport(
          repairReviewReportPath(this.target.number, this.scope),
        )
      : { reason: this.sessionProblem };
  }
}

// At the start of the verify stage or of a fix turn: an earlier run's
// repair review report of the same scope goes, so it is never read as this
// run's, but the stage's repair diffs left unreviewed stay for this
// review (see keepEarlierRepairDiffs). Every earlier fix turn's diffs were
// reviewed and removed before the next turn starts, or the lane stopped.
export function prepareRepairReview(
  issue: number,
  scope: RepairReviewScope,
): void {
  rmSync(repairReviewReportPath(issue, scope), { force: true });
  keepEarlierRepairDiffs(issue, repairReviewStage(scope));
}

// At the review start: every fix turn's repair review report an earlier
// run left goes, also those of turns this run may not reach.
export function removeStaleFixRepairReviewReports(issue: number): void {
  const name = fixRepairReviewReportName(issue);
  readdirSync(plansDir)
    .filter((file) => name.test(file))
    .forEach((file) => rmSync(`${plansDir}/${file}`, { force: true }));
}

function unreadableLine(
  stage: RepairReviewStage,
  failure: UnreadableReport,
  givenUp: GiveUpReason | null,
): string {
  const after = givenUp === null ? "" : ` after ${repairsGivenUpAfter(givenUp)}`;
  return `${stageNames[stage]} failed: the repair review has no readable report${after}: ${failure.reason}`;
}

const weakenedLine = (stage: RepairReviewStage, files: string[]): string =>
  `${stageNames[stage]} failed: a repair weakened a test in ${files.join(", ")} — restore its checks by hand, delete the ${stage} stage's saved repair diffs in .yaawn/plans/, then relaunch the lane`;

async function reviewDiffs(
  target: Issue,
  scope: RepairReviewScope,
  diffs: string[],
  tail: string[],
  handle: SessionHandle,
  budget: RepairBudget,
): Promise<boolean> {
  const stage = repairReviewStage(scope);
  const review = new RepairReviewRun(target, scope, diffs, tail, handle);
  const result = await runRepairLoop(review, budget);
  if (result.end === "gave-up")
    tail.push(unreadableLine(stage, result.failure, result.reason));
  if (result.end === "stopped")
    tail.push(unreadableLine(stage, result.failure, null));
  if (review.weakened === null) {
    recordBlocker(handle, target.number, {
      kind: "gave-up",
      at: { kind: "repair-review", stage },
    });
    return false;
  }
  if (review.weakened.length > 0) {
    tail.push(weakenedLine(stage, review.weakened));
    recordBlocker(handle, target.number, {
      kind: "weakened-test",
      stage,
      files: review.weakened,
    });
    return false;
  }
  tail.push(
    `${stageNames[stage]}: the repair review found no weakened test in ${diffs.length} repair diff(s)`,
  );
  return true;
}

// True when the stage has no repair diff to review, or the review of
// <scope> — the verify stage, or one fix turn — found no weakened test;
// only then are the diffs removed, so a relaunch reviews every repair whose
// review did not pass. A diff missing or changed before or during the
// review, and every error, fails the stage (fail closed). Reruns of an
// unreadable report spend <budget>, the stage's or the fix turn's own
// repair budget.
export async function reviewStageRepairs(
  target: Issue,
  scope: RepairReviewScope,
  tail: string[],
  handle: SessionHandle,
  budget: RepairBudget,
): Promise<boolean> {
  const stage = repairReviewStage(scope);
  try {
    const diffs = savedRepairDiffs(target.number, stage);
    if (diffs.length === 0) return true;
    if (!(await reviewDiffs(target, scope, diffs, tail, handle, budget)))
      return false;
    // Throws when a review session changed a diff it passed.
    savedRepairDiffs(target.number, stage);
    removeSavedRepairDiffs(target.number, stage);
    return true;
  } catch (error) {
    tail.push(
      `${stageNames[stage]} failed: the repair review failed: ${errorMessage(error)}`,
    );
    return false;
  }
}
