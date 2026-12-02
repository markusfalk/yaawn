import { readdirSync, rmSync } from 'node:fs';
import { errorMessage } from '../../../lib/yaawn-errors.js';
import { headingsOf } from '../../../lib/yaawn-markdown.js';
import { plansDir } from '../../../lib/yaawn-paths.js';
import {
  maxSessionFileBytes,
  readSessionFile,
  reviewReportName,
  reviewReportPath,
  writeReportFile,
} from './session-files.js';
import { type FindingMark, capCodePoints } from './stages.js';

// Review reports: the part reports review sessions write, and the one
// report the run grows turn by turn from them. The run writes the numbers
// and the Perspective and Cycle lines; fix sessions add the Action lines.

const findingHeadingPattern = /^### (\d+)\.[ \t]+(.*)$/;
const severityPattern = /^- \*\*Severity:\*\*[ \t]*(blocking|non-blocking)[ \t]*$/m;
const sameAsPattern = /^- \*\*Same as:\*\*[ \t]*#(\d+)[ \t]*$/gm;
const perspectiveLinePattern = /^- \*\*Perspective:\*\*[ \t]*(.*?)[ \t]*$/gm;
const cycleLinePattern = /^- \*\*Cycle:\*\*[ \t]*(.*?)[ \t]*$/gm;
// The action a fix session added: "fixed" or "unresolved".
const actionPattern =
  /^- \*\*Action:\*\*[ \t]*(fixed|unresolved)[ \t]*(?:—[ \t]*(.*))?$/m;
// Lines only the run or a fix session may write; a review session's copy is
// dropped, so a part report can never relabel a finding or mark it fixed.
const runWrittenLines =
  /^[ \t]*- \*\*(?:Perspective|Cycle|Same as|Action|Raised again):\*\*.*$\n?/gm;
const actionLines = /^[ \t]*- \*\*Action:\*\*.*$\n?/gm;
const reportLabelLines = /^- \*\*(?:Perspective|Cycle):\*\*.*$\n?/gm;
const verdictHeading = '## Verdict';
const findingsHeading = '## Findings';
const blockingHeading = '## Blocking findings';
const digestHeading = '## Digest';
// Design Decision 13: a part's digest stays short, so the whole-change pass
// reads every part's digest in one session.
export const maxDigestLines = 20;
const nonBlockingHeading = '## Non-blocking findings';
// The one report's sections: a part finding's line that reads as one of
// them, even indented or inside a code block, is refused, so no reader of
// the report can take a quoted heading for a section.
const reportSectionHeadings = [verdictHeading, blockingHeading, nonBlockingHeading];
// The one report must stay under the 256 KB cap however many turns add to
// it, so a part's findings and assessment are bounded: at the bound a
// finding or a Raised again entry takes about 2.3 KB of the report and an
// assessment line about 0.5 KB, so some 100 of them fit — six perspectives
// raising five findings each over three cycles — and typical findings are
// a fraction of the bound.
export const maxFindingTitleBytes = 200;
export const maxFindingBytes = 2048;
export const maxAssessmentBytes = 400;
const nameSeparator = ', ';

// The merged report and every part report of an earlier run go first, so a
// stale report can never stand in for one this run failed to write.
export function removeStaleReviewReports(issue: number): void {
  const name = reviewReportName(issue);
  readdirSync(plansDir)
    .filter((file) => name.test(file))
    .forEach((file) => rmSync(`${plansDir}/${file}`, { force: true }));
}

export function readReviewReport(issue: number): string {
  return readSessionFile(reviewReportPath(issue), maxSessionFileBytes);
}

const reportLines = (report: string): string[] => report.replace(/\r\n/g, '\n').split('\n');

// The lines of <lines> that are headings named <heading>. A heading counts
// only at column 0 and outside a code fence (headingsOf), so a heading
// quoted in a finding — indented, or in a code block — never reads as one.
const headingLines = (lines: string[], heading: string): number[] =>
  headingsOf(lines)
    .map(({ line }) => line)
    .filter((line) => lines[line].trimEnd() === heading);

// The section runs to the next # or ## heading, by the same rule.
function sectionLines(report: string, heading: string): string[] {
  const lines = reportLines(report);
  const [start] = headingLines(lines, heading);
  if (start === undefined) throw new Error(`review report has no ${heading} section`);
  const end = headingsOf(lines).find(({ line, level }) => line > start && level <= 2);
  return lines.slice(start + 1, end?.line ?? lines.length);
}

function verdictSection(report: string): string {
  return sectionLines(report, verdictHeading).join('\n');
}

function verdictCount(report: string, name: string): number {
  const pattern = new RegExp(`^${name}:[ \\t]*(\\d+)[ \\t]*$`, 'gm');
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
  return verdictCount(report, 'blocking');
}

export function findingsCount(report: string): number {
  return verdictCount(report, 'findings');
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

const stripLeadingBlankLines = (text: string): string =>
  text.replace(/^(\s*\n)+/, '');

// --- Part reports: what one review session wrote -------------------------

interface PartFinding {
  title: string;
  body: string;
  blocking: boolean;
  sameAs: number | null;
}

// Design Decision 51: "nothing" says the part held nothing within the
// perspective's subject — only an on-demand perspective may say it.
type Judged = 'yes' | 'nothing';

// Design Decision 51: a part in a review in parts adds a digest for the
// whole-change pass; a single part and the whole-change report add none.
export type DigestRule = 'digest' | 'no digest';

interface PartReport {
  counts: ReviewCounts;
  judged: Judged;
  assessment: string;
  findings: PartFinding[];
  // The digest's lines when the rule asks for one, else null.
  digest: string[] | null;
}

interface RawFinding {
  number: string;
  title: string;
  lines: string[];
}

// Text before the first finding heading (e.g. "No findings.") is dropped.
// A finding heading counts only where any heading does, so a "### 2." line
// inside a code block stays part of its finding.
function rawFindings(lines: string[]): RawFinding[] {
  const starts = headingsOf(lines).flatMap(({ line }) => {
    const heading = findingHeadingPattern.exec(lines[line]);
    return heading === null ? [] : [{ line, number: heading[1], title: heading[2].trim() }];
  });
  return starts.map(({ line, number, title }, index) => ({
    number,
    title,
    lines: lines.slice(line + 1, starts[index + 1]?.line ?? lines.length),
  }));
}

function findingBody(lines: string[]): string {
  return stripLeadingBlankLines(lines.join('\n')).trimEnd();
}

function checkSize(name: string, text: string, limit: number): void {
  const size = Buffer.byteLength(text);
  if (size > limit)
    throw new Error(`${name} is ${size} bytes (limit ${limit}) — shorten it`);
}

// The finding's lines as a later turn's Raised again entry holds them:
// indented, so its Severity line never counts as the finding's and its
// text never reads as a heading of the report.
const indentedLines = (text: string): string[] =>
  text.split('\n').map((line) => (line.trim() === '' ? '' : `  ${line}`));

// A code fence left open hides every heading after it: a probe heading
// after the lines still reads as one only when they close every fence.
const closesItsFences = (lines: string[]): boolean =>
  headingsOf([...lines, '# probe']).some(({ line }) => line === lines.length);

// A part finding's text joins the one report as written, or indented under
// a Raised again line: a line that reads as a section heading of the
// report, or a code fence left open in either form, would split the report
// or hide the findings after it, so the part is unreadable and runs again.
function checkFindingText(body: string, label: string): void {
  const lines = body.split('\n');
  const heading = lines.find((line) => reportSectionHeadings.includes(line.trim()));
  if (heading !== undefined)
    throw new Error(
      `${label} holds the line "${heading.trim()}", a section heading of the review report — quote it differently`,
    );
  if (!closesItsFences(lines) || !closesItsFences(indentedLines(body)))
    throw new Error(`${label} leaves a code fence open — close every fence it opens`);
}

function isBlocking(body: string, label: string): boolean {
  const severity = severityPattern.exec(body);
  if (!severity) throw new Error(`${label} has no Severity line`);
  return severity[1] === 'blocking';
}

// A mark that is not a safe whole number counts as no mark: the finding
// then stays a finding of its own.
function sameAsMark(body: string, label: string): number | null {
  const marks = [...body.matchAll(sameAsPattern)];
  if (marks.length > 1) throw new Error(`${label} has more than one Same as line`);
  const mark = marks.length === 1 ? Number(marks[0][1]) : NaN;
  return Number.isSafeInteger(mark) ? mark : null;
}

function parsePartFinding({ title, lines }: RawFinding, index: number): PartFinding {
  const label = `finding ${index + 1}`;
  const written = findingBody(lines);
  const body = stripLeadingBlankLines(written.replace(runWrittenLines, '')).trimEnd();
  checkSize(`${label}'s title`, title, maxFindingTitleBytes);
  checkSize(`${label}'s text`, body, maxFindingBytes);
  checkFindingText(body, label);
  return {
    title,
    body,
    blocking: isBlocking(written, label),
    sameAs: sameAsMark(written, label),
  };
}

function assessmentOf(report: string): string {
  const assessment = verdictSection(report)
    .split('\n')
    .filter((line) => !/^(blocking|findings|judged|reviewed):/.test(line))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  checkSize('the assessment', assessment, maxAssessmentBytes);
  return assessment;
}

function judgedVerdict(report: string): Judged {
  const matches = [...verdictSection(report).matchAll(/^judged:[ \t]*(yes|nothing)[ \t]*$/gm)];
  if (matches.length !== 1) {
    throw new Error(
      `review verdict needs exactly one "judged: yes" or "judged: nothing" line, found ${matches.length}`,
    );
  }
  return matches[0][1] as Judged;
}

// "nothing" from an always-on perspective, from a whole-change pass, or
// next to findings, would let a session skip its review, so the part is
// unreadable and runs again.
function checkJudged(judged: Judged, counts: ReviewCounts, onDemand: boolean): void {
  if (judged === 'yes') return;
  if (!onDemand)
    throw new Error(
      'judged: nothing is not allowed here — only a part of an on-demand perspective may find nothing to judge; write judged: yes',
    );
  if (counts.findings !== 0)
    throw new Error('judged: nothing must come with findings: 0');
}

// A report counts only for a session that covered every file it was given.
// "partial" or "none" — a session that could not read a diff, or could not
// tell what to judge — is unreadable, so the part runs again and the turn
// gives up rather than pass unreviewed code as a clean review.
function checkReviewedAll(report: string): void {
  const matches = [
    ...verdictSection(report).matchAll(/^reviewed:[ \t]*(all|partial|none)[ \t]*$/gm),
  ];
  if (matches.length !== 1) {
    throw new Error(
      `review verdict needs exactly one "reviewed: all", "reviewed: partial", or "reviewed: none" line, found ${matches.length}`,
    );
  }
  if (matches[0][1] !== 'all')
    throw new Error(
      `the session reviewed ${matches[0][1] === 'none' ? 'none' : 'only part'} of its files — only a report with "reviewed: all" counts`,
    );
}

// The non-blank lines of a part's one ## Digest section. Its text is data
// for the whole-change pass, never a finding, and no error repeats it.
export function partDigest(report: string): string[] {
  const headings = headingLines(reportLines(report), digestHeading).length;
  if (headings !== 1)
    throw new Error(
      `a part of a review in parts needs exactly one ${digestHeading} section, found ${headings}`,
    );
  const lines = sectionLines(report, digestHeading).filter((line) => line.trim() !== '');
  if (lines.length === 0) throw new Error(`the ${digestHeading} section is empty`);
  if (lines.length > maxDigestLines)
    throw new Error(
      `the ${digestHeading} section has ${lines.length} lines (limit ${maxDigestLines})`,
    );
  return lines;
}

// The verdict counts must match the findings listed, so the run never
// numbers findings a part did not count, or drops ones it did.
function parsePartReport(
  report: string,
  onDemand: boolean,
  digestRule: DigestRule = 'no digest',
): PartReport {
  const counts = reviewCounts(report);
  const findings = rawFindings(sectionLines(report, findingsHeading)).map(
    (finding, index) => parsePartFinding(finding, index),
  );
  const blocking = findings.filter((finding) => finding.blocking).length;
  if (findings.length !== counts.findings || blocking !== counts.blocking) {
    throw new Error(
      `verdict counts ${counts.blocking} blocking of ${counts.findings}, but the report lists ${blocking} blocking of ${findings.length}`,
    );
  }
  const judged = judgedVerdict(report);
  checkJudged(judged, counts, onDemand);
  checkReviewedAll(report);
  const digest = digestRule === 'digest' ? partDigest(report) : null;
  return { counts, judged, assessment: assessmentOf(report), findings, digest };
}

// A part session runs --yolo: a symlink or an oversized file at the report
// path is refused instead of followed or read.
export function readChunkReport(path: string): string {
  try {
    return readSessionFile(path, maxSessionFileBytes);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Error(`chunk report ${path} is missing`);
    }
    throw error;
  }
}

// Why the part report at <path> cannot be added, or null when it can: it
// must be readable and parse with verdict counts matching its findings,
// findings and an assessment within their bounds, a judged verdict the
// perspective may give, "reviewed: all", and the digest <digestRule> asks
// for.
export function chunkReportProblem(
  path: string,
  onDemand: boolean,
  digestRule: DigestRule = 'no digest',
): string | null {
  try {
    parsePartReport(readChunkReport(path), onDemand, digestRule);
    return null;
  } catch (error) {
    return errorMessage(error);
  }
}

// Why the whole-change report at <path> cannot be added, or null when it
// can. Design Decision 51: the pass runs only when a part judged, so it
// always judges — also for an on-demand perspective — and adds no digest.
export const wholeReportProblem = (path: string): string | null =>
  chunkReportProblem(path, false);

// An on-demand perspective whose every part said "judged: nothing" has
// nothing to judge, so it runs no whole-change pass.
export const hasNothingToJudge = (reports: string[], onDemand: boolean): boolean =>
  onDemand &&
  reports.every((report) => parsePartReport(report, onDemand).judged === 'nothing');

// --- The one report: every finding of the review -------------------------

interface ReportFinding {
  number: number;
  title: string;
  perspectives: string[];
  cycles: number[];
  blocking: boolean;
  // Severity, Location, What is wrong, Suggested change, and Action lines.
  details: string;
}

interface ReviewReport {
  target: number;
  assessment: string[];
  findings: ReportFinding[];
}

function onlyLine(body: string, pattern: RegExp, label: string): string {
  const matches = [...body.matchAll(pattern)];
  if (matches.length !== 1) throw new Error(`${label} needs exactly one line`);
  return matches[0][1];
}

function cycleNumbers(text: string, label: string): number[] {
  return text.split(nameSeparator).map((part) => {
    const cycle = Number(part);
    if (!/^\d+$/.test(part) || !Number.isSafeInteger(cycle) || cycle < 1)
      throw new Error(`${label} names an invalid cycle`);
    return cycle;
  });
}

function parseReportFinding(
  { number, title, lines }: RawFinding,
  blockingSection: boolean,
): ReportFinding {
  const label = `finding ${number}`;
  const body = findingBody(lines);
  const blocking = isBlocking(body, label);
  if (blocking !== blockingSection) {
    const section = blockingSection ? blockingHeading : nonBlockingHeading;
    throw new Error(
      `${label} is ${blocking ? 'blocking' : 'non-blocking'} but listed under ${section}`,
    );
  }
  return {
    number: Number(number),
    title,
    perspectives: onlyLine(body, perspectiveLinePattern, `${label} Perspective`).split(
      nameSeparator,
    ),
    cycles: cycleNumbers(onlyLine(body, cycleLinePattern, `${label} Cycle`), label),
    blocking,
    details: stripLeadingBlankLines(body.replace(reportLabelLines, '')).trimEnd(),
  };
}

function reportTarget(report: string): number {
  const header = /^# Review: #(\d+)[ \t]*$/m.exec(report);
  const target = Number(header?.[1]);
  if (!Number.isSafeInteger(target))
    throw new Error('review report has no # Review: #<issue> heading');
  return target;
}

function sectionFindings(report: string, heading: string): ReportFinding[] {
  const blocking = heading === blockingHeading;
  return rawFindings(sectionLines(report, heading)).map((raw) =>
    parseReportFinding(raw, blocking),
  );
}

function checkNumbers(findings: ReportFinding[]): void {
  const numbers = findings.map((finding) => finding.number);
  if (!numbers.every(Number.isSafeInteger) || new Set(numbers).size !== numbers.length)
    throw new Error('review report numbers its findings twice or invalidly');
}

function checkCounts(report: string, findings: ReportFinding[]): ReviewCounts {
  const counts = reviewCounts(report);
  const blocking = findings.filter((finding) => finding.blocking).length;
  if (findings.length !== counts.findings || blocking !== counts.blocking) {
    throw new Error(
      `verdict counts ${counts.blocking} blocking of ${counts.findings}, but the report lists ${blocking} blocking of ${findings.length}`,
    );
  }
  return counts;
}

// Read as data, never trusted as written: a fix session edits the report,
// so every reader checks both sections, the run-written lines, the numbers,
// and that the verdict counts match the findings listed.
function parseReviewReport(report: string): ReviewReport {
  const findings = [
    ...sectionFindings(report, blockingHeading),
    ...sectionFindings(report, nonBlockingHeading),
  ];
  checkNumbers(findings);
  checkCounts(report, findings);
  const assessment = verdictSection(report)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !/^(blocking|findings):/.test(line));
  return { target: reportTarget(report), assessment, findings };
}

// Every finding number the one report lists, read as strictly as any reader.
export function reviewFindingNumbers(report: string): number[] {
  return parseReviewReport(report).findings.map(({ number }) => number);
}

export function checkedReviewCounts(report: string): ReviewCounts {
  parseReviewReport(report);
  return reviewCounts(report);
}

function findingLines(finding: ReportFinding): string[] {
  return [
    `### ${finding.number}. ${finding.title}`,
    '',
    `- **Perspective:** ${finding.perspectives.join(nameSeparator)}`,
    `- **Cycle:** ${finding.cycles.join(nameSeparator)}`,
    finding.details,
    '',
  ];
}

function sectionText(heading: string, findings: ReportFinding[]): string[] {
  const listed = [...findings].sort((a, b) => a.number - b.number);
  return [
    heading,
    '',
    ...(listed.length === 0 ? ['No findings.', ''] : listed.flatMap(findingLines)),
  ];
}

function renderReport({ target, assessment, findings }: ReviewReport): string {
  const blocking = findings.filter((finding) => finding.blocking);
  const rendered = `${[
    `# Review: #${target}`,
    '',
    '## Verdict',
    '',
    `blocking: ${blocking.length}`,
    `findings: ${findings.length}`,
    '',
    ...(assessment.length > 0 ? [...assessment, ''] : []),
    ...sectionText(blockingHeading, blocking),
    ...sectionText(
      nonBlockingHeading,
      findings.filter((finding) => !finding.blocking),
    ),
  ]
    .join('\n')
    .trimEnd()}\n`;
  const size = Buffer.byteLength(rendered);
  if (size > maxSessionFileBytes) {
    throw new Error(
      `review report is ${size} bytes (limit ${maxSessionFileBytes})`,
    );
  }
  return rendered;
}

// The report before the first turn: no assessment, no findings.
export function startReviewReport(target: number): string {
  return renderReport({ target, assessment: [], findings: [] });
}

export function emptyReviewReport(target: number): string {
  return renderReport({
    target,
    assessment: ['No changes to review.'],
    findings: [],
  });
}

// --- Turns: one perspective's review added to the one report -------------

// One perspective's part reports of one cycle, in part order, and its
// whole-change report when the change was reviewed in parts, under the
// name the run took from the perspective list.
export interface ReviewTurnReports {
  perspective: string;
  onDemand: boolean;
  cycle: number;
  reports: string[];
  whole?: string;
}

export interface RaisedCounts {
  blocking: number;
  nonBlocking: number;
}

export interface ReviewTurnResult {
  report: string;
  // The findings this turn raised, new ones and same-as ones, in order.
  numbers: number[];
  // Those of <numbers> the report lists as blocking after the turn — a
  // same-as finding can raise an earlier non-blocking one.
  blockingNumbers: number[];
  raised: RaisedCounts;
}

// A turn's report with the name its assessment line and errors give it,
// and whether it may say it had nothing to judge.
interface TurnPart {
  name: string;
  report: string;
  onDemand: boolean;
}

// The parts in part order, then the whole-change pass, whose findings join
// the turn's like one more part's. The pass runs only when a part judged,
// so it always judges (Design Decision 51).
function turnPartReports({ reports, whole, onDemand }: ReviewTurnReports): TurnPart[] {
  const parts = reports.map((report, index) => ({
    name: `part ${index + 1} of ${reports.length}`,
    report,
    onDemand,
  }));
  return whole === undefined
    ? parts
    : [...parts, { name: 'whole-change pass', report: whole, onDemand: false }];
}

interface NamedPartReport extends PartReport {
  name: string;
}

function parseTurnParts(turn: ReviewTurnReports): NamedPartReport[] {
  const { perspective, cycle, reports } = turn;
  if (reports.length === 0)
    throw new Error(`${perspective}, cycle ${cycle}: no part reports`);
  return turnPartReports(turn).map(({ name, report, onDemand }) => {
    try {
      return { ...parsePartReport(report, onDemand), name };
    } catch (error) {
      throw new Error(`${perspective}, cycle ${cycle}, ${name}: ${errorMessage(error)}`);
    }
  });
}

const addUnique = <T>(list: T[], item: T): T[] =>
  list.includes(item) ? list : [...list, item];

// The later finding's own fields under a run-written line, indented.
function raisedAgainLines(
  finding: PartFinding,
  { perspective, cycle }: ReviewTurnReports,
): string {
  return [
    `- **Raised again:** ${perspective}, cycle ${cycle}`,
    ...indentedLines(finding.body),
  ].join('\n');
}

// Design Decision 36: the same problem again names this perspective too,
// takes the higher severity, and loses its Action line so this turn's fix
// handles it again. The earlier finding's text stays, and the later one's
// location and text join it under a Raised again line: the earlier text
// may describe a place its fix already settled, while the later one names
// where the problem is still there.
function mergeSameAs(
  earlier: ReportFinding,
  finding: PartFinding,
  turn: ReviewTurnReports,
): ReportFinding {
  const blocking = earlier.blocking || finding.blocking;
  const kept = stripLeadingBlankLines(earlier.details.replace(actionLines, '')).trimEnd();
  const details = `${kept}\n${raisedAgainLines(finding, turn)}`;
  return {
    ...earlier,
    perspectives: addUnique(earlier.perspectives, turn.perspective),
    cycles: addUnique(earlier.cycles, turn.cycle),
    blocking,
    details: blocking
      ? details.replace(severityPattern, '- **Severity:** blocking')
      : details,
  };
}

function newFinding(
  number: number,
  finding: PartFinding,
  { perspective, cycle }: ReviewTurnReports,
): ReportFinding {
  return {
    number,
    title: finding.title,
    perspectives: [perspective],
    cycles: [cycle],
    blocking: finding.blocking,
    details: finding.body,
  };
}

const nextFreeNumber = (findings: ReportFinding[]): number =>
  Math.max(0, ...findings.map(({ number }) => number)) + 1;

// Adds every finding of the turn in the order raised; the severity a turn
// raised a number with is the highest any of its parts gave it. A Same as
// mark merges only into a finding the report listed before the turn — the
// one its session read: a number the run gave another finding of this turn
// is one no session saw, so the finding stays a finding of its own.
function addFindings(
  findings: ReportFinding[],
  parts: PartReport[],
  turn: ReviewTurnReports,
): { findings: ReportFinding[]; raised: Map<number, boolean> } {
  const listedBefore = new Set(findings.map(({ number }) => number));
  const raised = new Map<number, boolean>();
  let all = findings;
  for (const finding of parts.flatMap((part) => part.findings)) {
    const sameAs =
      finding.sameAs !== null && listedBefore.has(finding.sameAs) ? finding.sameAs : null;
    const number = sameAs ?? nextFreeNumber(all);
    all =
      sameAs === null
        ? [...all, newFinding(number, finding, turn)]
        : all.map((f) => (f.number === sameAs ? mergeSameAs(f, finding, turn) : f));
    raised.set(number, (raised.get(number) ?? false) || finding.blocking);
  }
  return { findings: all, raised };
}

function turnAssessment(parts: NamedPartReport[], turn: ReviewTurnReports): string[] {
  return parts.map(
    (part) =>
      `- ${turn.perspective}, cycle ${turn.cycle}, ${part.name}: ${part.assessment || 'no assessment given'}`,
  );
}

// The run never writes a report it cannot read back: every later reader
// parses it as strictly as this.
function readableReport(report: string): string {
  try {
    parseReviewReport(report);
    return report;
  } catch (error) {
    throw new Error(`the review report would not read back: ${errorMessage(error)}`);
  }
}

// Numbers are given once and never change: a new finding takes the next
// free number, a same-as finding keeps the earlier one's.
export function addReviewTurn(
  report: string,
  turn: ReviewTurnReports,
): ReviewTurnResult {
  const current = parseReviewReport(report);
  const parts = parseTurnParts(turn);
  const { findings, raised } = addFindings(current.findings, parts, turn);
  const blocking = [...raised.values()].filter(Boolean).length;
  const numbers = [...raised.keys()];
  return {
    report: readableReport(
      renderReport({
        target: current.target,
        assessment: [...current.assessment, ...turnAssessment(parts, turn)],
        findings,
      }),
    ),
    numbers,
    blockingNumbers: numbers.filter((number) =>
      findings.some((finding) => finding.number === number && finding.blocking),
    ),
    raised: { blocking, nonBlocking: raised.size - blocking },
  };
}

function currentReviewReport(issue: number): string {
  try {
    return readReviewReport(issue);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT')
      return startReviewReport(issue);
    throw error;
  }
}

// The report grows by one turn on disk; the first turn starts it.
export function recordReviewTurn(
  issue: number,
  turn: ReviewTurnReports,
): ReviewTurnResult {
  const result = addReviewTurn(currentReviewReport(issue), turn);
  writeReportFile(reviewReportPath(issue), result.report);
  return result;
}

export function writeEmptyReviewReport(issue: number): void {
  writeReportFile(reviewReportPath(issue), emptyReviewReport(issue));
}

// --- After the fix: what was applied, what is left -----------------------

export interface FixCounts {
  applied: number;
  rejected: number;
}

const isFixed = (finding: ReportFinding): boolean =>
  actionPattern.exec(finding.details)?.[1] === 'fixed';

// "fixed" counts as applied; "unresolved", no Action line, or a number the
// report no longer lists counts as rejected.
export function turnFixCounts(report: string, numbers: number[]): FixCounts {
  const findings = parseReviewReport(report).findings;
  const applied = numbers.filter((number) =>
    findings.some((finding) => finding.number === number && isFixed(finding)),
  ).length;
  return { applied, rejected: numbers.length - applied };
}

// Only the first line of the finding's own Suggested change counts; an
// indented one belongs to a Raised again entry.
const suggestedChangePattern = /^- \*\*Suggested change:\*\*[ \t]*(.*?)[ \t]*$/m;

// A bullet names the change in a few words: its first sentence, capped at
// <findingChangeMax> code points. The marker's own cap stays the safety bound.
const findingChangeMax = 100;
const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });

function shortChange(change: string): string {
  const [first] = sentences.segment(change);
  return capCodePoints(first?.segment.trim() ?? '', findingChangeMax);
}

function findingMark({ number, title, details }: ReportFinding): FindingMark {
  const change = shortChange(suggestedChangePattern.exec(details)?.[1] ?? '');
  return { finding: number, text: change === '' ? title : `${title} — fix: ${change}` };
}

// The turn's findings in number order, each named by its title and what its
// suggested change does, for the bullets under the live fix line. The text
// is agent-written: the marker it travels in bounds and sanitizes it.
export function turnFindingMarks(report: string, numbers: number[]): FindingMark[] {
  const turn = new Set(numbers);
  return parseReviewReport(report)
    .findings.filter((finding) => turn.has(finding.number))
    .sort((left, right) => left.number - right.number)
    .map(findingMark);
}

export interface UnresolvedFinding {
  title: string;
  note: string;
}

// Fixed findings are noise in the morning: only the findings no fix pass
// marked "fixed" are worth listing. A finding without an Action line was
// never worked, so it counts as unresolved.
export function unresolvedFindings(report: string): UnresolvedFinding[] {
  return parseReviewReport(report).findings.flatMap((finding) => {
    const action = actionPattern.exec(finding.details);
    if (action?.[1] === 'fixed') return [];
    const note = action?.[1] === 'unresolved' ? (action[2] ?? '').trim() : '';
    return [{ title: finding.title, note: note === '' ? 'not fixed' : note }];
  });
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
  return [verdict, ...lines].join('\n');
}
