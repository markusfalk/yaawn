import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  addReviewTurn,
  checkedReviewCounts,
  chunkReportProblem,
  emptyReviewReport,
  findingsCount,
  hasNothingToJudge,
  partDigest,
  readChunkReport,
  reviewCounts,
  type ReviewTurnReports,
  reviewFindingNumbers,
  shortReview,
  startReviewReport,
  turnFindingMarks,
  turnFixCounts,
  unresolvedFindings,
  wholeReportProblem,
} from './review-report.js';

const report = (verdict: string): string =>
  `# Review: #90\n\n## Verdict\n\n${verdict}\n\nAll good.\n\n## Findings\n\nfindings: 99\n`;

describe('findingsCount', () => {
  it('reads the total findings count from the verdict', () => {
    expect(findingsCount(report('blocking: 2\nfindings: 5'))).toBe(5);
  });

  it('accepts zero findings', () => {
    expect(findingsCount(report('blocking: 0\nfindings: 0'))).toBe(0);
  });

  it('ignores a findings line outside the verdict section', () => {
    expect(findingsCount(report('findings: 3'))).toBe(3);
  });

  it('throws when the verdict has no findings line', () => {
    expect(() => findingsCount(report('blocking: 0'))).toThrow(
      'exactly one "findings: N" line, found 0',
    );
  });

  it('throws when the findings count is not an integer', () => {
    expect(() => findingsCount(report('findings: 2.5'))).toThrow(
      'exactly one "findings: N" line, found 0',
    );
  });

  it('throws when the findings count is too large to be a safe integer', () => {
    expect(() => findingsCount(report('findings: 99999999999999999'))).toThrow(
      'review findings count is not an integer',
    );
  });

  it('throws when the verdict has more than one findings line', () => {
    expect(() => findingsCount(report('findings: 1\nfindings: 2'))).toThrow(
      'exactly one "findings: N" line, found 2',
    );
  });

  it('throws when the report has no verdict section', () => {
    expect(() => findingsCount('# Review: #90\n\nfindings: 1\n')).toThrow(
      'no ## Verdict section',
    );
  });
});

describe('reviewCounts', () => {
  it('returns the blocking and total findings counts', () => {
    expect(reviewCounts(report('blocking: 1\nfindings: 4'))).toEqual({
      blocking: 1,
      findings: 4,
    });
  });

  it('throws when the total is lower than the blocking count', () => {
    expect(() => reviewCounts(report('blocking: 3\nfindings: 1'))).toThrow(
      'counts 1 finding(s) but 3 blocking',
    );
  });
});

interface TestFinding {
  title: string;
  severity: 'blocking' | 'non-blocking';
  detail?: string;
  extra?: string[];
}

function chunkReport(
  assessment: string,
  findings: TestFinding[],
  judged = 'yes',
): string {
  const blocking = findings.filter(
    (finding) => finding.severity === 'blocking',
  ).length;
  const findingLines =
    findings.length === 0
      ? ['No findings.']
      : findings.flatMap((finding, index) => [
          `### ${index + 1}. ${finding.title}`,
          '',
          ...(finding.extra ?? []),
          `- **Severity:** ${finding.severity}`,
          `- **Detail:** ${finding.detail ?? 'see the diff'}`,
          '',
        ]);
  return [
    '# Review: #96',
    '',
    '## Verdict',
    '',
    `blocking: ${blocking}`,
    `findings: ${findings.length}`,
    `judged: ${judged}`,
    'reviewed: all',
    '',
    assessment,
    '',
    '## Findings',
    '',
    ...findingLines,
  ].join('\n');
}

// A part report of a review in parts: the digest section after its findings.
const withDigest = (part: string, lines: string[]): string =>
  `${part}\n## Digest\n\n${lines.join('\n')}\n`;

const digestLines = (count: number): string[] =>
  Array.from({ length: count }, (_, index) => `Digest line ${index + 1}.`);

const correctness = (reports: string[], cycle = 1): ReviewTurnReports => ({
  perspective: 'Correctness & robustness',
  onDemand: false,
  cycle,
  reports,
});

const security = (reports: string[], cycle = 1): ReviewTurnReports => ({
  perspective: 'Security & privacy',
  onDemand: false,
  cycle,
  reports,
});

const headings = (report: string): string[] =>
  report.split('\n').filter((line) => line.startsWith('### '));

// The report after the correctness turn raised "Missing guard" as #1 and the
// fix marked it fixed.
const fixedGuard = (): string =>
  addReviewTurn(
    startReviewReport(96),
    correctness([
      chunkReport('One.', [{ title: 'Missing guard', severity: 'non-blocking' }]),
    ]),
  ).report.replace(
    '- **Detail:** see the diff',
    '- **Detail:** see the diff\n- **Action:** fixed — added the guard',
  );

const sameAsGuard = (cycle = 1): ReviewTurnReports =>
  security(
    [
      chunkReport('Two.', [
        {
          title: 'Unchecked input',
          severity: 'blocking',
          extra: ['- **Same as:** #1'],
        },
      ]),
    ],
    cycle,
  );

describe('addReviewTurn', () => {
  it("writes the turn's findings with the run-written Perspective and Cycle lines", () => {
    const { report } = addReviewTurn(
      startReviewReport(96),
      correctness([
        chunkReport('Looks fine.', [
          { title: 'Missing guard', severity: 'blocking', detail: 'a.ts' },
        ]),
        chunkReport('Clean.', []),
      ]),
    );

    expect(report).toBe(
      [
        '# Review: #96',
        '',
        '## Verdict',
        '',
        'blocking: 1',
        'findings: 1',
        '',
        '- Correctness & robustness, cycle 1, part 1 of 2: Looks fine.',
        '- Correctness & robustness, cycle 1, part 2 of 2: Clean.',
        '',
        '## Blocking findings',
        '',
        '### 1. Missing guard',
        '',
        '- **Perspective:** Correctness & robustness',
        '- **Cycle:** 1',
        '- **Severity:** blocking',
        '- **Detail:** a.ts',
        '',
        '## Non-blocking findings',
        '',
        'No findings.',
        '',
      ].join('\n'),
    );
  });

  it('keeps the numbers of earlier findings when a later turn adds findings', () => {
    const first = addReviewTurn(
      startReviewReport(96),
      correctness([
        chunkReport('One.', [
          { title: 'A', severity: 'blocking' },
          { title: 'B', severity: 'non-blocking' },
        ]),
      ]),
    ).report;

    const { report } = addReviewTurn(
      first,
      security([
        chunkReport('Two.', [
          { title: 'C', severity: 'non-blocking' },
          { title: 'D', severity: 'blocking' },
        ]),
      ]),
    );

    expect(headings(report)).toEqual(['### 1. A', '### 4. D', '### 2. B', '### 3. C']);
  });

  it('lists the blocking findings before the non-blocking ones', () => {
    const { report } = addReviewTurn(
      startReviewReport(96),
      correctness([
        chunkReport('One.', [{ title: 'Naming', severity: 'non-blocking' }]),
        chunkReport('Two.', [{ title: 'Injection', severity: 'blocking' }]),
      ]),
    );

    expect(headings(report)).toEqual(['### 2. Injection', '### 1. Naming']);
  });

  it('sums the verdict counts over every turn', () => {
    const first = addReviewTurn(
      startReviewReport(96),
      correctness([chunkReport('One.', [{ title: 'A', severity: 'blocking' }])]),
    ).report;

    const { report } = addReviewTurn(
      first,
      security([
        chunkReport('Two.', [
          { title: 'B', severity: 'blocking' },
          { title: 'C', severity: 'non-blocking' },
        ]),
      ]),
    );

    expect(reviewCounts(report)).toEqual({ blocking: 2, findings: 3 });
  });

  it('returns the numbers and the raised counts of the turn only', () => {
    const first = addReviewTurn(
      startReviewReport(96),
      correctness([chunkReport('One.', [{ title: 'A', severity: 'blocking' }])]),
    ).report;

    const { numbers, raised } = addReviewTurn(
      first,
      security([
        chunkReport('Two.', [
          { title: 'B', severity: 'blocking' },
          { title: 'C', severity: 'non-blocking' },
        ]),
      ]),
    );

    expect({ numbers, raised }).toEqual({
      numbers: [2, 3],
      raised: { blocking: 1, nonBlocking: 1 },
    });
  });

  it("lists the turn's numbers the report holds as blocking", () => {
    const first = addReviewTurn(
      startReviewReport(96),
      correctness([chunkReport('One.', [{ title: 'A', severity: 'blocking' }])]),
    ).report;

    const { blockingNumbers } = addReviewTurn(
      first,
      security([
        chunkReport('Two.', [
          { title: 'B', severity: 'non-blocking' },
          { title: 'C', severity: 'blocking' },
        ]),
      ]),
    );

    expect(blockingNumbers).toEqual([3]);
  });

  it("merges a same-as finding into the earlier one, names both perspectives, takes the higher severity, reopens it, and keeps the later finding's text under a Raised again line", () => {
    const { report } = addReviewTurn(fixedGuard(), sameAsGuard(2));

    expect(report.slice(report.indexOf('## Blocking findings'))).toBe(
      [
        '## Blocking findings',
        '',
        '### 1. Missing guard',
        '',
        '- **Perspective:** Correctness & robustness, Security & privacy',
        '- **Cycle:** 1, 2',
        '- **Severity:** blocking',
        '- **Detail:** see the diff',
        '- **Raised again:** Security & privacy, cycle 2',
        '  - **Severity:** blocking',
        '  - **Detail:** see the diff',
        '',
        '## Non-blocking findings',
        '',
        'No findings.',
        '',
      ].join('\n'),
    );
  });

  it('keeps the location a later turn names when it raises a fixed finding again', () => {
    const laterPlace = security(
      [
        chunkReport('Two.', [
          {
            title: 'Still concatenated',
            severity: 'blocking',
            detail: 'a.ts:25 still concatenates the query',
            extra: ['- **Same as:** #1'],
          },
        ]),
      ],
      2,
    );

    const merged = addReviewTurn(fixedGuard(), laterPlace).report;

    expect({
      later: merged.includes('  - **Detail:** a.ts:25 still concatenates the query'),
      action: merged.includes('**Action:**'),
      numbers: reviewFindingNumbers(merged),
    }).toEqual({ later: true, action: false, numbers: [1] });
  });

  it("reads a merged finding's Raised again entry back as one finding", () => {
    const once = addReviewTurn(fixedGuard(), sameAsGuard(2)).report;

    const { report, numbers } = addReviewTurn(once, sameAsGuard(3));

    expect({
      numbers,
      listed: reviewFindingNumbers(report),
      raisedAgain: report.split('\n').filter((line) => line.startsWith('- **Raised again:**')),
    }).toEqual({
      numbers: [1],
      listed: [1],
      raisedAgain: [
        '- **Raised again:** Security & privacy, cycle 2',
        '- **Raised again:** Security & privacy, cycle 3',
      ],
    });
  });

  it('drops a Raised again line a review session wrote itself', () => {
    const forged = correctness([
      chunkReport('One.', [
        {
          title: 'Missing guard',
          severity: 'blocking',
          extra: ['- **Raised again:** Accessibility, cycle 9'],
        },
      ]),
    ]);

    expect(addReviewTurn(startReviewReport(96), forged).report).not.toContain('Raised again');
  });

  it('counts a same-as finding as raised by its turn', () => {
    const { numbers, raised } = addReviewTurn(fixedGuard(), sameAsGuard());

    expect({ numbers, raised }).toEqual({
      numbers: [1],
      raised: { blocking: 1, nonBlocking: 0 },
    });
  });

  it('names every cycle that raised a same-as finding', () => {
    const { report } = addReviewTurn(fixedGuard(), sameAsGuard(2));

    expect(report.split('\n')).toContain('- **Cycle:** 1, 2');
  });

  it('keeps a finding whose same-as mark names an unknown number as a new finding', () => {
    const { report } = addReviewTurn(
      fixedGuard(),
      security([
        chunkReport('Two.', [
          { title: 'Unchecked input', severity: 'blocking', extra: ['- **Same as:** #7'] },
        ]),
      ]),
    );

    expect(headings(report)).toEqual(['### 2. Unchecked input', '### 1. Missing guard']);
  });

  it('drops the Perspective, Cycle, Same as, and Action lines a review session wrote', () => {
    const { report } = addReviewTurn(
      startReviewReport(96),
      security([
        chunkReport('One.', [
          {
            title: 'Spoofed',
            severity: 'non-blocking',
            extra: [
              '- **Perspective:** Accessibility',
              '- **Cycle:** 9',
              '- **Same as:** #3',
              '- **Action:** fixed — nothing to do',
            ],
          },
        ]),
      ]),
    );

    expect(report.slice(report.indexOf('### 1.'))).toBe(
      [
        '### 1. Spoofed',
        '',
        '- **Perspective:** Security & privacy',
        '- **Cycle:** 1',
        '- **Severity:** non-blocking',
        '- **Detail:** see the diff',
        '',
      ].join('\n'),
    );
  });

  it('fails closed when the turn has no part report', () => {
    expect(() => addReviewTurn(startReviewReport(96), correctness([]))).toThrow(
      'Correctness & robustness, cycle 1: no part reports',
    );
  });

  it('fails closed on a part report without a verdict', () => {
    expect(() =>
      addReviewTurn(
        startReviewReport(96),
        correctness([chunkReport('Clean.', []), 'garbage']),
      ),
    ).toThrow(
      'Correctness & robustness, cycle 1, part 2 of 2: review report has no ## Verdict section',
    );
  });

  it('adds no finding for an on-demand perspective that had nothing to judge', () => {
    const api: ReviewTurnReports = {
      perspective: 'API & contract design',
      onDemand: true,
      cycle: 1,
      reports: [chunkReport('No public interface changed.', [], 'nothing')],
    };

    const { report, numbers } = addReviewTurn(startReviewReport(96), api);

    expect(numbers).toEqual([]);
    expect(checkedReviewCounts(report)).toEqual({ blocking: 0, findings: 0 });
  });

  it('fails closed on a part report without a findings section', () => {
    const part = '# Review: #96\n\n## Verdict\n\nblocking: 0\nfindings: 0\n';

    expect(() => addReviewTurn(startReviewReport(96), correctness([part]))).toThrow(
      'part 1 of 1: review report has no ## Findings section',
    );
  });

  it('fails closed when the verdict counts do not match the findings listed', () => {
    const part = chunkReport('One.', [
      { title: 'A', severity: 'blocking' },
    ]).replace('findings: 1', 'findings: 2');

    expect(() => addReviewTurn(startReviewReport(96), correctness([part]))).toThrow(
      'part 1 of 1: verdict counts 1 blocking of 2, but the report lists 1 blocking of 1',
    );
  });

  it('fails closed on a finding without a severity', () => {
    const part = chunkReport('One.', [
      { title: 'A', severity: 'blocking' },
    ]).replace('- **Severity:** blocking', '- **Severity:** urgent');

    expect(() => addReviewTurn(startReviewReport(96), correctness([part]))).toThrow(
      'part 1 of 1: finding 1 has no Severity line',
    );
  });

  it('fails closed when the report so far lists a finding in the wrong section', () => {
    const report = fixedGuard().replace(
      '- **Severity:** non-blocking',
      '- **Severity:** blocking',
    );

    expect(() => addReviewTurn(report, sameAsGuard())).toThrow(
      'finding 1 is blocking but listed under ## Non-blocking findings',
    );
  });

  it('keeps 100 findings at the size bound within the 256 KB limit', () => {
    expect(() =>
      addReviewTurn(startReviewReport(96), correctness([findingsAtBound(100)])),
    ).not.toThrow();
  });

  it('fails closed when the report would exceed 256 KB', () => {
    expect(() =>
      addReviewTurn(startReviewReport(96), correctness([findingsAtBound(130)])),
    ).toThrow('limit 262144');
  });

  it('refuses to write a report it cannot read back', () => {
    // A fix session left a code fence open in the last finding of the report.
    const openFence = fixedGuard().replace(
      '- **Action:** fixed — added the guard',
      '- **Action:** fixed — added the guard\n```sh',
    );

    expect(() =>
      addReviewTurn(
        openFence,
        security([chunkReport('Two.', [{ title: 'Later', severity: 'non-blocking' }])]),
      ),
    ).toThrow('the review report would not read back');
  });
});

// One part with <count> findings whose text is exactly at the 2048-byte
// bound: "- **Severity:** non-blocking\n- **Detail:** " is 43 bytes.
const findingsAtBound = (count: number): string =>
  chunkReport(
    'Big.',
    Array.from({ length: count }, (_, index) => ({
      title: `Finding ${index + 1}`,
      severity: 'non-blocking' as const,
      detail: 'x'.repeat(2005),
    })),
  );

// A part report with one finding whose text holds <lines> after its detail.
const findingHolding = (lines: string[]): string =>
  chunkReport('One.', [
    { title: 'Quoted', severity: 'non-blocking', detail: ['see below', ...lines].join('\n') },
  ]);

describe('addReviewTurn with headings and fences in a finding', () => {
  it('keeps a finding whole whose code block holds a # line, and the finding after it', () => {
    const part = chunkReport('One.', [
      {
        title: 'Unquoted variable',
        severity: 'blocking',
        detail: ['a.sh:3', '```sh', '# quote the variable', 'echo "$x"', '```'].join('\n'),
      },
      { title: 'Typo', severity: 'non-blocking' },
    ]);

    const { report } = addReviewTurn(startReviewReport(96), correctness([part]));

    expect({
      numbers: reviewFindingNumbers(report),
      kept: report.includes('# quote the variable\necho "$x"\n```'),
    }).toEqual({ numbers: [1, 2], kept: true });
  });

  it('keeps a finding heading inside a code block as part of its finding', () => {
    const part = findingHolding(['```markdown', '### 2. Not a finding', '```']);

    const { numbers } = addReviewTurn(startReviewReport(96), correctness([part]));

    expect(numbers).toEqual([1]);
  });

  it("keeps a merged finding's code block a code block under its Raised again line", () => {
    const fenced = security(
      [
        chunkReport('Two.', [
          {
            title: 'Still unquoted',
            severity: 'blocking',
            detail: ['a.sh:3', '```sh', '# quote the variable', '```'].join('\n'),
            extra: ['- **Same as:** #1'],
          },
        ]),
      ],
      2,
    );

    const once = addReviewTurn(fixedGuard(), fenced).report;

    expect(reviewFindingNumbers(addReviewTurn(once, sameAsGuard(3)).report)).toEqual([1]);
  });

  it.each([
    ['indented', ['  ## Non-blocking findings']],
    ['in a code block', ['```text', '## Blocking findings', '```']],
    ['indented with trailing blanks', ['   ## Verdict  ']],
  ])('refuses a finding holding a section heading of the report %s', (_, lines) => {
    expect(() =>
      addReviewTurn(startReviewReport(96), correctness([findingHolding(lines)])),
    ).toThrow(/finding 1 holds the line "## (Non-blocking findings|Blocking findings|Verdict)", a section heading of the review report/);
  });

  it.each([
    ['left open', ['```sh', 'rm -rf /tmp/x']],
    ['closed only as written, not indented under a Raised again line', ['```sh', 'echo', '  ```']],
  ])('refuses a finding whose code fence is %s', (_, lines) => {
    expect(() =>
      addReviewTurn(startReviewReport(96), correctness([findingHolding(lines)])),
    ).toThrow('finding 1 leaves a code fence open — close every fence it opens');
  });
});

describe('reading the report with a quoted heading', () => {
  it('reads a finding whose text quotes a section heading indented as one finding', () => {
    const quoted = reportWithActions.replace(
      '- **Action:** unresolved — not applied — out of scope',
      '- **Action:** unresolved — not applied — out of scope\n  ## Non-blocking findings',
    );

    expect(checkedReviewCounts(quoted)).toEqual({ blocking: 1, findings: 3 });
  });

  it('reads a section heading in a code block of a finding as text', () => {
    const fenced = reportWithActions.replace(
      '- **Action:** unresolved — not applied — out of scope',
      '- **Action:** unresolved — not applied — out of scope\n```text\n## Non-blocking findings\n```',
    );

    expect(reviewFindingNumbers(fenced)).toEqual([1, 2, 3]);
  });
});

describe('addReviewTurn with Same as', () => {
  it('keeps a finding whose Same as names a number this turn gave another finding as a new finding', () => {
    const turn = correctness([
      chunkReport('One.', [{ title: 'Missing guard', severity: 'blocking' }]),
      chunkReport('Two.', [
        { title: 'Unchecked input', severity: 'blocking', extra: ['- **Same as:** #1'] },
      ]),
    ]);

    const { report } = addReviewTurn(startReviewReport(96), turn);

    expect(headings(report)).toEqual(['### 1. Missing guard', '### 2. Unchecked input']);
  });

  it('merges two findings of a turn that name the same earlier finding into it', () => {
    const { report, numbers } = addReviewTurn(
      fixedGuard(),
      security([
        chunkReport('Two.', [
          { title: 'A', severity: 'non-blocking', extra: ['- **Same as:** #1'] },
        ]),
        chunkReport('Three.', [
          { title: 'B', severity: 'non-blocking', extra: ['- **Same as:** #1'] },
        ]),
      ]),
    );

    expect({
      numbers,
      raisedAgain: report.split('\n').filter((line) => line.startsWith('- **Raised again:**')).length,
    }).toEqual({ numbers: [1], raisedAgain: 2 });
  });
});

describe('addReviewTurn size bounds', () => {
  it('accepts a finding whose text is exactly 2048 bytes', () => {
    expect(() =>
      addReviewTurn(startReviewReport(96), correctness([findingsAtBound(1)])),
    ).not.toThrow();
  });

  it('refuses a finding whose text is over 2048 bytes', () => {
    const part = chunkReport('One.', [
      { title: 'Long', severity: 'non-blocking', detail: 'x'.repeat(2006) },
    ]);

    expect(() => addReviewTurn(startReviewReport(96), correctness([part]))).toThrow(
      "part 1 of 1: finding 1's text is 2049 bytes (limit 2048) — shorten it",
    );
  });

  it('refuses a finding title over 200 bytes', () => {
    const part = chunkReport('One.', [{ title: 'T'.repeat(201), severity: 'non-blocking' }]);

    expect(() => addReviewTurn(startReviewReport(96), correctness([part]))).toThrow(
      "finding 1's title is 201 bytes (limit 200) — shorten it",
    );
  });

  it('refuses an assessment over 400 bytes', () => {
    const part = chunkReport('A'.repeat(401), []);

    expect(() => addReviewTurn(startReviewReport(96), correctness([part]))).toThrow(
      'part 1 of 1: the assessment is 401 bytes (limit 400) — shorten it',
    );
  });

  it("bounds the whole-change pass's findings like a part's", () => {
    const turn = {
      ...correctness([chunkReport('One.', []), chunkReport('Two.', [])]),
      whole: chunkReport('Across.', [
        { title: 'Long', severity: 'non-blocking', detail: 'x'.repeat(2006) },
      ]),
    };

    expect(() => addReviewTurn(startReviewReport(96), turn)).toThrow(
      "whole-change pass: finding 1's text is 2049 bytes (limit 2048)",
    );
  });
});

describe("addReviewTurn with an on-demand perspective's whole-change pass", () => {
  const api = (whole: string): ReviewTurnReports => ({
    perspective: 'API & contract design',
    onDemand: true,
    cycle: 1,
    reports: [chunkReport('One.', []), chunkReport('Nothing here.', [], 'nothing')],
    whole,
  });

  it('refuses judged: nothing from the whole-change pass', () => {
    expect(() =>
      addReviewTurn(startReviewReport(96), api(chunkReport('Across.', [], 'nothing'))),
    ).toThrow('API & contract design, cycle 1, whole-change pass: judged: nothing is not allowed here');
  });

  it('accepts judged: yes from the whole-change pass', () => {
    expect(() =>
      addReviewTurn(startReviewReport(96), api(chunkReport('Across.', []))),
    ).not.toThrow();
  });
});

const reportWithActions = [
  '# Review: #96',
  '',
  '## Verdict',
  '',
  'blocking: 1',
  'findings: 3',
  '',
  'Assessed.',
  '',
  '## Blocking findings',
  '',
  '### 1. Missing guard',
  '',
  '- **Perspective:** Correctness & robustness',
  '- **Cycle:** 1',
  '- **Severity:** blocking',
  '- **Action:** unresolved — not applied — out of scope',
  '',
  '## Non-blocking findings',
  '',
  '### 2. Naming',
  '',
  '- **Perspective:** Maintainability & clean code',
  '- **Cycle:** 1',
  '- **Severity:** non-blocking',
  '- **Action:** fixed — renamed the variable',
  '',
  '### 3. Comment',
  '',
  '- **Perspective:** Maintainability & clean code',
  '- **Cycle:** 1',
  '- **Severity:** non-blocking',
  '',
].join('\n');

describe('turnFixCounts', () => {
  it('counts a fixed finding as applied and an unresolved or unmarked one as rejected', () => {
    expect(turnFixCounts(reportWithActions, [1, 2, 3])).toEqual({
      applied: 1,
      rejected: 2,
    });
  });

  it("counts only the turn's findings", () => {
    expect(turnFixCounts(reportWithActions, [2])).toEqual({
      applied: 1,
      rejected: 0,
    });
  });
});

describe('turnFindingMarks', () => {
  const reportWithSuggestions = reportWithActions
    .replace(
      '- **Severity:** blocking\n',
      '- **Severity:** blocking\n- **Suggested change:** in `guard.ts`, reject an empty token\n',
    )
    .replace(
      '- **Severity:** non-blocking\n- **Action:** fixed',
      '- **Severity:** non-blocking\n- **Suggested change:** rename `x` to `count`\n  and its callers\n- **Action:** fixed',
    );

  it('names each finding of the turn and what its suggested change does, in number order', () => {
    expect(turnFindingMarks(reportWithSuggestions, [2, 1])).toEqual([
      { finding: 1, text: 'Missing guard — fix: in `guard.ts`, reject an empty token' },
      { finding: 2, text: 'Naming — fix: rename `x` to `count`' },
    ]);
  });

  it('names only the title of a finding without a suggested change', () => {
    expect(turnFindingMarks(reportWithSuggestions, [3])).toEqual([
      { finding: 3, text: 'Comment' },
    ]);
  });

  it('leaves out a number the report does not list', () => {
    expect(turnFindingMarks(reportWithSuggestions, [1, 9])).toEqual([
      { finding: 1, text: 'Missing guard — fix: in `guard.ts`, reject an empty token' },
    ]);
  });

  const reportWithChange = (change: string): string =>
    reportWithActions.replace(
      '- **Severity:** blocking\n',
      `- **Severity:** blocking\n- **Suggested change:** ${change}\n`,
    );

  it('keeps only the first sentence of a longer suggested change', () => {
    const change =
      'In `guard.ts`, reject an empty token, e.g. with an early return. Then add a test; also update the docs.';

    expect(turnFindingMarks(reportWithChange(change), [1])).toEqual([
      {
        finding: 1,
        text: 'Missing guard — fix: In `guard.ts`, reject an empty token, e.g. with an early return.',
      },
    ]);
  });

  it('caps a long first sentence at 100 characters with an ellipsis', () => {
    const change = `reject ${'x'.repeat(150)}`;

    expect(turnFindingMarks(reportWithChange(change), [1])).toEqual([
      { finding: 1, text: `Missing guard — fix: reject ${'x'.repeat(92)}…` },
    ]);
  });

  it('counts the cap in code points, never splitting a surrogate pair', () => {
    const change = '🙂'.repeat(150);

    expect(turnFindingMarks(reportWithChange(change), [1])).toEqual([
      { finding: 1, text: `Missing guard — fix: ${'🙂'.repeat(99)}…` },
    ]);
  });
});

describe('checkedReviewCounts', () => {
  it('reads the counts of a report whose verdict matches its findings', () => {
    expect(checkedReviewCounts(reportWithActions)).toEqual({
      blocking: 1,
      findings: 3,
    });
  });

  it('fails closed when the report has no blocking findings section', () => {
    expect(() =>
      checkedReviewCounts(
        reportWithActions.replace('## Blocking findings', '## Findings'),
      ),
    ).toThrow('no ## Blocking findings section');
  });
});

describe('unresolvedFindings', () => {
  it('lists the findings without a fixed Action line, with their note', () => {
    expect(unresolvedFindings(reportWithActions)).toEqual([
      { title: 'Missing guard', note: 'not applied — out of scope' },
      { title: 'Comment', note: 'not fixed' },
    ]);
  });

  it('lists none when every finding was fixed', () => {
    const allFixed = reportWithActions
      .replace(
        '- **Action:** unresolved — not applied — out of scope',
        '- **Action:** fixed — added the guard',
      )
      .replace(
        '### 3. Comment\n\n- **Perspective:** Maintainability & clean code\n- **Cycle:** 1\n- **Severity:** non-blocking',
        '### 3. Comment\n\n- **Perspective:** Maintainability & clean code\n- **Cycle:** 1\n- **Severity:** non-blocking\n- **Action:** fixed — reworded',
      );

    expect(unresolvedFindings(allFixed)).toEqual([]);
  });

  it('lists none when there are no findings', () => {
    expect(unresolvedFindings(emptyReviewReport(96))).toEqual([]);
  });
});

describe('shortReview', () => {
  it('is the verdict line plus the unresolved findings only', () => {
    expect(shortReview(reportWithActions)).toBe(
      [
        'review: 1 blocking, 3 finding(s) — 2 unresolved',
        '- Missing guard — not applied — out of scope',
        '- Comment — not fixed',
      ].join('\n'),
    );
  });

  it('is only the verdict line when nothing is unresolved', () => {
    expect(shortReview(emptyReviewReport(96))).toBe(
      'review: 0 blocking, 0 finding(s)',
    );
  });

  it('fails closed on an unparseable report', () => {
    expect(() => shortReview('garbage')).toThrow('no ## Verdict section');
  });
});

describe('readChunkReport', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'yaawn-review-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('reads a chunk report', () => {
    const report = path.join(dir, 'yaawn-96-review-1.md');
    writeFileSync(report, chunkReport('Clean.', []));

    expect(readChunkReport(report)).toBe(chunkReport('Clean.', []));
  });

  it('fails closed when the chunk report is missing', () => {
    const report = path.join(dir, 'yaawn-96-review-1.md');

    expect(() => readChunkReport(report)).toThrow(
      `chunk report ${report} is missing`,
    );
  });

  it('fails closed when the chunk report is larger than 256 KB', () => {
    const report = path.join(dir, 'yaawn-96-review-1.md');
    writeFileSync(report, 'x'.repeat(256 * 1024 + 1));

    expect(() => readChunkReport(report)).toThrow(
      `${report} is 262145 bytes (limit 262144)`,
    );
  });

  it('never follows a symlink at the chunk report path', () => {
    const target = path.join(dir, 'real.md');
    const report = path.join(dir, 'yaawn-96-review-1.md');
    writeFileSync(target, chunkReport('Clean.', []));
    symlinkSync(target, report);

    expect(() => readChunkReport(report)).toThrow('is not a regular file');
  });
});

describe('chunkReportProblem', () => {
  let dir: string;
  let report: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'yaawn-review-'));
    report = path.join(dir, 'yaawn-96-review-1.md');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('finds no problem in a readable chunk report', () => {
    writeFileSync(
      report,
      chunkReport('Looks fine.', [{ title: 'Nit', severity: 'non-blocking' }]),
    );

    expect(chunkReportProblem(report, false)).toBeNull();
  });

  it.each([
    ['an always-on perspective', false],
    ['an on-demand perspective', true],
  ])('accepts judged: yes from %s', (_, onDemand) => {
    writeFileSync(report, chunkReport('Clean.', []));

    expect(chunkReportProblem(report, onDemand)).toBeNull();
  });

  it('accepts judged: nothing from an on-demand perspective without findings', () => {
    writeFileSync(report, chunkReport('Nothing to judge.', [], 'nothing'));

    expect(chunkReportProblem(report, true)).toBeNull();
  });

  it('refuses judged: nothing from an always-on perspective', () => {
    writeFileSync(report, chunkReport('Nothing to judge.', [], 'nothing'));

    expect(chunkReportProblem(report, false)).toBe(
      'judged: nothing is not allowed here — only a part of an on-demand perspective may find nothing to judge; write judged: yes',
    );
  });

  it('names a finding that holds a section heading of the report, so the part runs again', () => {
    writeFileSync(report, findingHolding(['  ## Non-blocking findings']));

    expect(chunkReportProblem(report, false)).toBe(
      'finding 1 holds the line "## Non-blocking findings", a section heading of the review report — quote it differently',
    );
  });

  it('names a finding over its size bound, so the part runs again', () => {
    writeFileSync(
      report,
      chunkReport('One.', [{ title: 'Long', severity: 'non-blocking', detail: 'x'.repeat(2006) }]),
    );

    expect(chunkReportProblem(report, false)).toBe(
      "finding 1's text is 2049 bytes (limit 2048) — shorten it",
    );
  });

  it('refuses judged: nothing with findings', () => {
    writeFileSync(
      report,
      chunkReport('Nothing to judge.', [{ title: 'Nit', severity: 'non-blocking' }], 'nothing'),
    );

    expect(chunkReportProblem(report, true)).toBe(
      'judged: nothing must come with findings: 0',
    );
  });

  it.each([
    ['no judged line', (part: string) => part.replace('judged: yes\n', '')],
    ['two judged lines', (part: string) => part.replace('judged: yes', 'judged: yes\njudged: yes')],
    ['an unknown verdict', (part: string) => part.replace('judged: yes', 'judged: maybe')],
  ])('refuses a part report with %s', (_, change) => {
    writeFileSync(report, change(chunkReport('Clean.', [])));

    expect(chunkReportProblem(report, true)).toMatch(
      /^review verdict needs exactly one "judged: yes" or "judged: nothing" line, found \d$/,
    );
  });

  it.each([
    ['partial', 'only part'],
    ['none', 'none'],
  ])('refuses a part report that reviewed %s of its files, also without findings', (coverage, said) => {
    writeFileSync(report, chunkReport('Clean.', []).replace('reviewed: all', `reviewed: ${coverage}`));

    expect(chunkReportProblem(report, false)).toBe(
      `the session reviewed ${said} of its files — only a report with "reviewed: all" counts`,
    );
  });

  it.each([
    ['no reviewed line', (part: string) => part.replace('reviewed: all\n', '')],
    ['two reviewed lines', (part: string) => part.replace('reviewed: all', 'reviewed: all\nreviewed: all')],
    ['an unknown coverage', (part: string) => part.replace('reviewed: all', 'reviewed: most')],
  ])('refuses a part report with %s', (_, change) => {
    writeFileSync(report, change(chunkReport('Clean.', [])));

    expect(chunkReportProblem(report, false)).toMatch(
      /^review verdict needs exactly one "reviewed: all", "reviewed: partial", or "reviewed: none" line, found \d$/,
    );
  });

  it('names a missing chunk report', () => {
    expect(chunkReportProblem(report, false)).toBe(
      `chunk report ${report} is missing`,
    );
  });

  it('names a chunk report whose verdict counts do not match its findings', () => {
    writeFileSync(
      report,
      chunkReport('Looks fine.', []).replace('findings: 0', 'findings: 2'),
    );

    expect(chunkReportProblem(report, false)).toBe(
      'verdict counts 0 blocking of 2, but the report lists 0 blocking of 0',
    );
  });
});

describe('partDigest', () => {
  it('reads the digest lines of a part report', () => {
    const part = withDigest(chunkReport('Clean.', []), [
      'Adds the parser.',
      '',
      'Offers parse(); expects the reader to pass one file.',
    ]);

    expect(partDigest(part)).toEqual([
      'Adds the parser.',
      'Offers parse(); expects the reader to pass one file.',
    ]);
  });

  it('takes no digest heading a finding quotes in a code block for a second digest', () => {
    const part = withDigest(findingHolding(['```markdown', '## Digest', '```']), ['Adds the parser.']);

    expect(partDigest(part)).toEqual(['Adds the parser.']);
  });

  it('accepts a digest of exactly 20 lines', () => {
    expect(partDigest(withDigest(chunkReport('Clean.', []), digestLines(20)))).toHaveLength(20);
  });
});

describe('chunkReportProblem with a digest', () => {
  let dir: string;
  let report: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'yaawn-review-'));
    report = path.join(dir, 'yaawn-96-review-security-c1-1.md');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('finds no problem in a part of a review in parts with its digest', () => {
    writeFileSync(report, withDigest(chunkReport('Clean.', []), digestLines(3)));

    expect(chunkReportProblem(report, false, 'digest')).toBeNull();
  });

  it('refuses a digest over 20 lines without repeating its text', () => {
    writeFileSync(report, withDigest(chunkReport('Clean.', []), digestLines(21)));

    expect(chunkReportProblem(report, false, 'digest')).toBe(
      'the ## Digest section has 21 lines (limit 20)',
    );
  });

  it('refuses a part of a review in parts without a digest', () => {
    writeFileSync(report, chunkReport('Clean.', []));

    expect(chunkReportProblem(report, false, 'digest')).toBe(
      'a part of a review in parts needs exactly one ## Digest section, found 0',
    );
  });

  it('refuses an empty digest', () => {
    writeFileSync(report, withDigest(chunkReport('Clean.', []), []));

    expect(chunkReportProblem(report, false, 'digest')).toBe(
      'the ## Digest section is empty',
    );
  });

  it('refuses a part report with two digest sections', () => {
    const twice = withDigest(withDigest(chunkReport('Clean.', []), ['One.']), ['Two.']);
    writeFileSync(report, twice);

    expect(chunkReportProblem(report, false, 'digest')).toBe(
      'a part of a review in parts needs exactly one ## Digest section, found 2',
    );
  });

  it.each([
    ['a single part', 'no digest' as const],
    ['the whole-change pass', 'no digest' as const],
  ])('needs no digest from %s', (_, rule) => {
    writeFileSync(report, chunkReport('Clean.', []));

    expect(chunkReportProblem(report, false, rule)).toBeNull();
  });

  it('needs no digest by default', () => {
    writeFileSync(report, chunkReport('Clean.', []));

    expect(chunkReportProblem(report, false)).toBeNull();
  });
});

describe('wholeReportProblem', () => {
  let dir: string;
  let report: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'yaawn-review-'));
    report = path.join(dir, 'yaawn-96-review-api-c1-whole.md');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('finds no problem in a whole-change report that judged', () => {
    writeFileSync(report, chunkReport('Across.', [{ title: 'Mismatch', severity: 'blocking' }]));

    expect(wholeReportProblem(report)).toBeNull();
  });

  it('refuses judged: nothing, which the pass never says, also for an on-demand perspective', () => {
    writeFileSync(report, chunkReport('Nothing across.', [], 'nothing'));

    expect(wholeReportProblem(report)).toBe(
      'judged: nothing is not allowed here — only a part of an on-demand perspective may find nothing to judge; write judged: yes',
    );
  });

  it('needs no digest', () => {
    writeFileSync(report, chunkReport('Across.', []));

    expect(wholeReportProblem(report)).toBeNull();
  });
});

describe('hasNothingToJudge', () => {
  it('is true when every part of an on-demand perspective judged nothing', () => {
    const nothing = chunkReport('Nothing to judge.', [], 'nothing');

    expect(hasNothingToJudge([nothing, nothing, nothing], true)).toBe(true);
  });

  it('is false when one part of an on-demand perspective judged', () => {
    const nothing = chunkReport('Nothing to judge.', [], 'nothing');

    expect(hasNothingToJudge([nothing, chunkReport('Clean.', []), nothing], true)).toBe(false);
  });

  it('is false for an always-on perspective', () => {
    expect(hasNothingToJudge([chunkReport('Clean.', [])], false)).toBe(false);
  });
});

describe('addReviewTurn in parts', () => {
  it("never adds a part's digest to the one report", () => {
    const part = withDigest(
      chunkReport('One.', [{ title: 'Missing guard', severity: 'blocking' }]),
      ['### 9. Offers parse() to the reader part'],
    );

    const { report } = addReviewTurn(startReviewReport(96), correctness([part, part]));

    expect(report).not.toContain('Offers parse()');
  });

  it("adds the whole-change pass's findings to the same turn after the parts'", () => {
    const { report } = addReviewTurn(startReviewReport(96), {
      ...correctness([
        withDigest(chunkReport('One.', [{ title: 'A', severity: 'non-blocking' }]), ['Part one.']),
        withDigest(chunkReport('Two.', []), ['Part two.']),
      ]),
      whole: chunkReport('Across.', [{ title: 'Contract mismatch', severity: 'blocking' }]),
    });

    expect(headings(report)).toEqual(['### 2. Contract mismatch', '### 1. A']);
  });

  it("names the whole-change pass in the turn's assessment", () => {
    const { report } = addReviewTurn(startReviewReport(96), {
      ...correctness([chunkReport('One.', []), chunkReport('Two.', [])]),
      whole: chunkReport('Across.', []),
    });

    expect(report).toContain('- Correctness & robustness, cycle 1, whole-change pass: Across.');
  });
});

describe('emptyReviewReport', () => {
  it('reports zero blocking and zero findings without a session', () => {
    expect(emptyReviewReport(96)).toBe(
      [
        '# Review: #96',
        '',
        '## Verdict',
        '',
        'blocking: 0',
        'findings: 0',
        '',
        'No changes to review.',
        '',
        '## Blocking findings',
        '',
        'No findings.',
        '',
        '## Non-blocking findings',
        '',
        'No findings.',
        '',
      ].join('\n'),
    );
  });

  it('parses as a 0/0 verdict', () => {
    expect(checkedReviewCounts(emptyReviewReport(96))).toEqual({
      blocking: 0,
      findings: 0,
    });
  });
});
