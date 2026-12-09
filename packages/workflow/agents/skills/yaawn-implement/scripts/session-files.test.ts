import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { reviewPerspectives } from '../../../lib/yaawn-review-perspectives.js';
import {
  earlierRepairDiffPath,
  fixRepairReviewReportName,
  fixRetryTranscriptPath,
  fixSessionLabel,
  fixTranscriptPath,
  implementTranscriptPath,
  keepEarlierRepairDiffs,
  perspectiveOfSession,
  readRepairVerdict,
  readSessionFile,
  removeRepairDiff,
  removeSavedRepairDiffs,
  repairReviewReportPath,
  repairReviewRetryTranscriptPath,
  repairReviewSessionLabel,
  repairReviewTranscriptPath,
  repairVerdictPath,
  reviewPartReportPath,
  reviewReportName,
  reviewSessionLabel,
  reviewTranscriptPath,
  saveRepairDiff,
  savedRepairDiffs,
  stageOfSession,
  usageReportPath,
  verifyFixSessionLabel,
  verifyFixTranscriptPath,
  writeReportFile,
} from './session-files.js';
import { blockerCause, verdictBlocker } from './unblock.js';

describe('per-session naming', () => {
  const securityTurn = () => ({
    perspective: reviewPerspectives()[1],
    cycle: 1,
  });

  it("labels a perspective's review of a part review-<id>-c<cycle>-<part>", () => {
    expect(reviewSessionLabel(securityTurn(), 2)).toBe('review-security-c1-2');
  });

  it("names a part's review report yaawn-<n>-review-<id>-c<cycle>-<part>.md", () => {
    expect(reviewPartReportPath(96, securityTurn(), 2)).toBe(
      '.yaawn/plans/yaawn-96-review-security-c1-2.md',
    );
  });

  it("labels a perspective's whole-change pass review-<id>-c<cycle>-whole", () => {
    expect(reviewSessionLabel(securityTurn(), 'whole')).toBe('review-security-c1-whole');
  });

  it('names the whole-change report yaawn-<n>-review-<id>-c<cycle>-whole.md', () => {
    expect(reviewPartReportPath(96, securityTurn(), 'whole')).toBe(
      '.yaawn/plans/yaawn-96-review-security-c1-whole.md',
    );
  });

  it("names the whole-change pass's transcript yaawn-<n>-review-session-<id>-c<cycle>-whole", () => {
    expect(reviewTranscriptPath(96, securityTurn(), 'whole', 'vibe')).toBe(
      '.yaawn/plans/yaawn-96-review-session-security-c1-whole.jsonl',
    );
  });

  it.each([
    'yaawn-96-review.md',
    'yaawn-96-review-2.md',
    'yaawn-96-review-security-c1-2.md',
    'yaawn-96-review-security-c1-whole.md',
  ])('removes %s with the stale review reports', (name) => {
    expect(reviewReportName(96).test(name)).toBe(true);
  });

  it('keeps the stored review position out of the stale review reports', () => {
    expect(reviewReportName(96).test('yaawn-96-review-state.json')).toBe(false);
  });

  it("names an implement chunk's transcript yaawn-<n>-overnight-session-<i>", () => {
    expect(implementTranscriptPath(96, 3, 'codex')).toBe(
      '.yaawn/plans/yaawn-96-overnight-session-3.md',
    );
    expect(implementTranscriptPath(96, 3, 'claude')).toBe(
      '.yaawn/plans/yaawn-96-overnight-session-3.jsonl',
    );
  });

  it("names a review part's transcript yaawn-<n>-review-session-<id>-c<cycle>-<part>", () => {
    expect(reviewTranscriptPath(96, securityTurn(), 1, 'vibe')).toBe(
      '.yaawn/plans/yaawn-96-review-session-security-c1-1.jsonl',
    );
  });

  it("labels a perspective's fix pass fix-<id>-c<cycle>-<pass>", () => {
    expect([
      fixSessionLabel(securityTurn(), 'blocking'),
      fixSessionLabel(securityTurn(), 'non-blocking'),
    ]).toEqual(['fix-security-c1-blocking', 'fix-security-c1-non-blocking']);
  });

  it("names a fix pass's transcript after its label", () => {
    expect(fixTranscriptPath(96, securityTurn(), 'non-blocking', 'codex')).toBe(
      '.yaawn/plans/yaawn-96-fix-security-c1-non-blocking.md',
    );
  });

  it("names a fix pass rerun's transcript with the dash retry form", () => {
    expect(
      fixRetryTranscriptPath(96, securityTurn(), 'blocking', { retry: 2, agent: 'claude' }),
    ).toBe('.yaawn/plans/yaawn-96-fix-security-c1-blocking-retry-2.jsonl');
  });

  it('names a verification fix session verify-fix-<i> with its transcript', () => {
    expect(verifyFixSessionLabel(2)).toBe('verify-fix-2');
    expect(verifyFixTranscriptPath(96, 2, 'claude')).toBe(
      '.yaawn/plans/yaawn-96-verify-fix-2.jsonl',
    );
  });

  it('names a repair verdict yaawn-<n>-<stage>-repair-<i>-verdict.md', () => {
    expect(repairVerdictPath(96, 'verify', 2)).toBe(
      '.yaawn/plans/yaawn-96-verify-repair-2-verdict.md',
    );
  });

  it("names a session's usage report after the session", () => {
    expect(usageReportPath(96, 'overnight-session-2')).toBe(
      '.yaawn/plans/yaawn-96-overnight-session-2-usage',
    );
    expect(usageReportPath(96, 'fix-security-c1-blocking')).toBe(
      '.yaawn/plans/yaawn-96-fix-security-c1-blocking-usage',
    );
  });
});

describe('repair review naming', () => {
  const securityTurn = () => ({
    perspective: reviewPerspectives()[1],
    cycle: 1,
  });

  it("labels the verify stage's repair review verify-repair-review", () => {
    expect(repairReviewSessionLabel('verify')).toBe('verify-repair-review');
  });

  it("labels a fix turn's repair review fix-<id>-c<cycle>-repair-review", () => {
    expect(repairReviewSessionLabel(securityTurn())).toBe('fix-security-c1-repair-review');
  });

  it("names a repair review's transcript yaawn-<n>-<label>-session", () => {
    expect(repairReviewTranscriptPath(96, 'verify', 'claude')).toBe(
      '.yaawn/plans/yaawn-96-verify-repair-review-session.jsonl',
    );
  });

  it.each([
    ['verify stage', 'verify' as const],
    ['fix turn', securityTurn()],
  ] as const)(
    'keeps the transcript of a codex %s repair review, which ends in .md, off its report path',
    (_scopeName, scope) => {
      expect(repairReviewTranscriptPath(96, scope, 'codex')).not.toBe(
        repairReviewReportPath(96, scope),
      );
    },
  );

  it("names a fix turn's repair review transcript of an .md agent yaawn-<n>-fix-<id>-c<cycle>-repair-review-session.md", () => {
    expect(repairReviewTranscriptPath(96, securityTurn(), 'codex')).toBe(
      '.yaawn/plans/yaawn-96-fix-security-c1-repair-review-session.md',
    );
  });

  it("names a repair review rerun's transcript with the dash retry form", () => {
    expect(repairReviewRetryTranscriptPath(96, securityTurn(), 2, 'codex')).toBe(
      '.yaawn/plans/yaawn-96-fix-security-c1-repair-review-retry-2.md',
    );
  });

  it("names a fix turn's repair review report yaawn-<n>-fix-<id>-c<cycle>-repair-review.md", () => {
    expect(repairReviewReportPath(96, securityTurn())).toBe(
      '.yaawn/plans/yaawn-96-fix-security-c1-repair-review.md',
    );
  });

  it.each([
    'yaawn-96-fix-repair-review.md',
    'yaawn-96-fix-security-c1-repair-review.md',
    'yaawn-96-fix-api-c2-repair-review.md',
  ])('removes %s with the stale fix repair review reports', (name) => {
    expect(fixRepairReviewReportName(96).test(name)).toBe(true);
  });

  it.each(['yaawn-96-verify-repair-review.md', 'yaawn-960-fix-security-c1-repair-review.md'])(
    'keeps %s, no fix repair review report of the target',
    (name) => {
      expect(fixRepairReviewReportName(96).test(name)).toBe(false);
    },
  );
});

describe('perspectiveOfSession', () => {
  it.each([
    ['review-security-c1-2', 'security'],
    ['review-api-c2-whole', 'api'],
    ['review-correctness-c1-1 retry 2', 'correctness'],
    ['fix-maintainability-c3-blocking', 'maintainability'],
    ['fix-security-c1-non-blocking retry 1', 'security'],
    ['fix-api-c2-repair-review', 'api'],
  ])('maps the perspective turn session %s to its perspective', (label, perspective) => {
    expect(perspectiveOfSession(label)).toBe(perspective);
  });

  it.each([
    'overnight-session-1',
    'summarize',
    'review-2',
    'fix-session-blocking',
    'fix-repair-review',
    'fix-conflict-2',
    'verify-fix-1',
    'review-security-c1-2 retry 0',
    'review-Security-c1-2',
  ])('maps %s to no perspective', (label) => {
    expect(perspectiveOfSession(label)).toBeUndefined();
  });
});

describe('stageOfSession', () => {
  it.each([
    ['implement-conflict-1', 'implement'],
    ['fix-conflict-2', 'fix'],
    ['verify-conflict-3', 'verify'],
    ['verify-conflict-3 retry 1', 'verify'],
  ])('maps the conflict session %s to its stage', (label, stage) => {
    expect(stageOfSession(label)).toBe(stage);
  });

  it.each([
    ['fix-repair-review', 'fix'],
    ['verify-repair-review', 'verify'],
    ['fix-repair-review retry 2', 'fix'],
    ['fix-security-c1-repair-review', 'fix'],
    ['fix-api-c2-repair-review retry 1', 'fix'],
  ])('maps the repair review %s to its stage', (label, stage) => {
    expect(stageOfSession(label)).toBe(stage);
  });

  it.each([
    ['overnight-session-3 retry 1', 'implement'],
    ['review-2 retry 2', 'review'],
    ['review-security-c1-2 retry 2', 'review'],
    ['review-security-c1-whole', 'review'],
    ['review-api-c1-whole retry 1', 'review'],
    ['fix-session-blocking retry 1', 'fix'],
    ['fix-security-c1-non-blocking retry 1', 'fix'],
    ['verify-fix-4', 'verify'],
  ])('keeps a repair session %s in its stage', (label, stage) => {
    expect(stageOfSession(label)).toBe(stage);
  });

  it.each([
    ['fix-correctness-c1-blocking', 'fix'],
    ['fix-maintainability-c3-non-blocking', 'fix'],
  ])('maps the fix pass %s to the fix stage', (label, stage) => {
    expect(stageOfSession(label)).toBe(stage);
  });

  it.each(['review-conflict-1', 'implement-repair-review', 'summarize-conflict-1'])(
    'maps no stage to %s, a label the run never writes',
    (label) => {
      expect(stageOfSession(label)).toBeUndefined();
    },
  );
});

describe('saved repair diffs', () => {
  let dir: string;
  let previousCwd: string;

  const plansFiles = [
    'yaawn-96-fix-repair-10.diff',
    'yaawn-96-fix-repair-2.diff',
    'yaawn-96-fix-repair-2-verdict.md',
    'yaawn-96-verify-repair-1.diff',
    'yaawn-96-implement-repair-1.diff',
    'yaawn-960-fix-repair-1.diff',
    'yaawn-96-fix-repair-x.diff',
  ];
  const fixDiff = (repair: number): string =>
    `.yaawn/plans/yaawn-96-fix-repair-${repair}.diff`;

  beforeEach(() => {
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), 'yaawn-repair-diffs-'));
    process.chdir(dir);
    mkdirSync('.yaawn/plans', { recursive: true });
  });

  afterEach(() => {
    removeSavedRepairDiffs(96, 'fix');
    removeSavedRepairDiffs(96, 'verify');
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  describe('saved this run', () => {
    beforeEach(() => {
      saveRepairDiff(fixDiff(10), 'diff 10\n');
      saveRepairDiff(fixDiff(2), 'diff 2\n');
      saveRepairDiff('.yaawn/plans/yaawn-96-verify-repair-1.diff', 'verify\n');
    });

    it("lists only the stage's saved repair diffs, by repair number", () => {
      expect(savedRepairDiffs(96, 'fix')).toEqual([fixDiff(2), fixDiff(10)]);
    });

    it('fails closed when a later session deleted a saved diff', () => {
      rmSync(fixDiff(2));

      expect(() => savedRepairDiffs(96, 'fix')).toThrow(
        `the saved repair diff ${fixDiff(2)} is gone or no regular file`,
      );
    });

    it('fails closed when a later session rewrote a saved diff', () => {
      writeFileSync(fixDiff(10), 'nothing to see\n');

      expect(() => savedRepairDiffs(96, 'fix')).toThrow(
        `the saved repair diff ${fixDiff(10)} changed after the run saved it`,
      );
    });

    it('fails closed when a later session replaced a saved diff with a symlink', () => {
      writeFileSync('elsewhere.diff', 'diff 2\n');
      rmSync(fixDiff(2));
      symlinkSync(path.resolve('elsewhere.diff'), fixDiff(2));

      expect(() => savedRepairDiffs(96, 'fix')).toThrow('is not a regular file');
    });

    it('forgets a diff the guard removed', () => {
      removeRepairDiff(fixDiff(2));

      expect(savedRepairDiffs(96, 'fix')).toEqual([fixDiff(10)]);
    });

    it("removes only the stage's diffs once reviewed", () => {
      removeSavedRepairDiffs(96, 'fix');

      expect({
        listed: savedRepairDiffs(96, 'fix'),
        onDisk: [fixDiff(2), fixDiff(10)].filter((diff) => existsSync(diff)),
        verify: existsSync('.yaawn/plans/yaawn-96-verify-repair-1.diff'),
      }).toEqual({ listed: [], onDisk: [], verify: true });
    });
  });

  describe('left by an earlier run', () => {
    beforeEach(() => {
      plansFiles.forEach((name) =>
        writeFileSync(`.yaawn/plans/${name}`, `${name}\n`),
      );
    });

    it("keeps the stage's leftover diffs as one earlier-repairs diff, by repair number", () => {
      keepEarlierRepairDiffs(96, 'fix');

      expect(readFileSync(earlierRepairDiffPath(96, 'fix'), 'utf-8')).toBe(
        'yaawn-96-fix-repair-2.diff\nyaawn-96-fix-repair-10.diff\n',
      );
    });

    it('lists the earlier-repairs diff for the repair review', () => {
      keepEarlierRepairDiffs(96, 'fix');

      expect(savedRepairDiffs(96, 'fix')).toEqual([
        '.yaawn/plans/yaawn-96-fix-earlier-repairs.diff',
      ]);
    });

    it("lists the earlier-repairs diff before this run's diffs", () => {
      keepEarlierRepairDiffs(96, 'fix');
      saveRepairDiff(fixDiff(1), 'diff 1\n');

      expect(savedRepairDiffs(96, 'fix')).toEqual([
        earlierRepairDiffPath(96, 'fix'),
        fixDiff(1),
      ]);
    });

    it('leaves every other file in the plans directory', () => {
      keepEarlierRepairDiffs(96, 'fix');

      expect(
        plansFiles.filter((name) => existsSync(`.yaawn/plans/${name}`)),
      ).toEqual([
        'yaawn-96-fix-repair-2-verdict.md',
        'yaawn-96-verify-repair-1.diff',
        'yaawn-96-implement-repair-1.diff',
        'yaawn-960-fix-repair-1.diff',
        'yaawn-96-fix-repair-x.diff',
      ]);
    });

    it("merges an earlier run's earlier-repairs diff in again on the next relaunch", () => {
      keepEarlierRepairDiffs(96, 'fix');
      writeFileSync(fixDiff(1), 'diff 1\n');

      keepEarlierRepairDiffs(96, 'fix');

      expect(readFileSync(earlierRepairDiffPath(96, 'fix'), 'utf-8')).toBe(
        'yaawn-96-fix-repair-2.diff\nyaawn-96-fix-repair-10.diff\ndiff 1\n',
      );
    });

    it('keeps no earlier-repairs diff when no repair diff was left', () => {
      keepEarlierRepairDiffs(96, 'verify');
      removeSavedRepairDiffs(96, 'verify');

      keepEarlierRepairDiffs(96, 'verify');

      expect(existsSync(earlierRepairDiffPath(96, 'verify'))).toBe(false);
    });

    describe('with a leftover diff that is a symlink', () => {
      beforeEach(() => {
        writeFileSync('elsewhere.diff', 'diff\n');
        symlinkSync(path.resolve('elsewhere.diff'), fixDiff(3));
      });

      it('fails the stage start', () => {
        expect(() => keepEarlierRepairDiffs(96, 'fix')).toThrow(
          `the saved repair diff ${fixDiff(3)} is no regular file`,
        );
      });

      it('removes no leftover diff', () => {
        try {
          keepEarlierRepairDiffs(96, 'fix');
        } catch {
          // The stage start fails; the leftover diffs must survive it.
        }

        expect(existsSync(fixDiff(2))).toBe(true);
      });
    });
  });
});

describe('readSessionFile', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'yaawn-session-file-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('reads a regular file', () => {
    const report = path.join(dir, 'yaawn-96-review.md');
    writeFileSync(report, 'merged report');

    expect(readSessionFile(report, 1024)).toBe('merged report');
  });

  it('keeps the ENOENT code when the file is missing', () => {
    const missing = path.join(dir, 'yaawn-96-review.md');

    expect(() => readSessionFile(missing, 1024)).toThrow(
      expect.objectContaining({ code: 'ENOENT' }),
    );
  });

  it('never follows a symlink at the path', () => {
    const target = path.join(dir, 'secret.md');
    const report = path.join(dir, 'yaawn-96-review.md');
    writeFileSync(target, 'secret');
    symlinkSync(target, report);

    expect(() => readSessionFile(report, 1024)).toThrow(
      'is not a regular file',
    );
    expect(readFileSync(target, 'utf-8')).toBe('secret');
  });

  it('refuses a file over the limit', () => {
    const report = path.join(dir, 'yaawn-96-review.md');
    writeFileSync(report, 'x'.repeat(1025));

    expect(() => readSessionFile(report, 1024)).toThrow(
      `${report} is 1025 bytes (limit 1024)`,
    );
  });
});

describe('readRepairVerdict', () => {
  let dir: string;
  let verdict: string;

  const readWith = (content: string) => {
    writeFileSync(verdict, content);
    return readRepairVerdict(verdict);
  };

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'yaawn-repair-verdict-'));
    verdict = path.join(dir, 'yaawn-96-verify-repair-1-verdict.md');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it.each([
    ['repaired', { status: 'repaired' }],
    ['\n  Repaired  \n', { status: 'repaired' }],
    ['outside: expired login', { status: 'outside', cause: 'expired login' }],
    ['OUTSIDE: Full Disk', { status: 'outside', cause: 'full disk' }],
    [
      'outside: undeclared tool shellcheck',
      { status: 'outside', cause: 'undeclared tool', tool: 'shellcheck' },
    ],
    [
      'blocked: the step asks for an API the library lacks',
      {
        status: 'blocked',
        reason: 'the step asks for an API the library lacks',
      },
    ],
  ])('reads the status line %j', (content, status) => {
    expect(readWith(content)).toEqual({ ...status, outOfIssue: [], yaawnDefects: [] });
  });

  it('reads the status line "outside: Yaawn  Defect" with an installed-file defect line', () => {
    const parsed = readWith(
      'outside: Yaawn  Defect\nyaawn-defect: .yaawn/skills/yaawn-implement/SKILL.md — step 3 names a missing script\n',
    );

    expect(parsed).toEqual({
      status: 'outside',
      cause: 'yaawn defect',
      outOfIssue: [],
      yaawnDefects: [
        {
          file: '.yaawn/skills/yaawn-implement/SKILL.md',
          symptom: 'step 3 names a missing script',
        },
      ],
    });
  });

  it.each([
    ['an unknown status', 'own\nreason: x'],
    ['an unknown outside cause', 'outside: a flaky upstream service'],
    ['an invalid tool name', 'outside: undeclared tool rm -rf /'],
    ['a blocked line without a reason', 'blocked:   '],
    ['an empty file', ''],
  ])('reads %s as no verdict', (_, content) => {
    expect(readWith(`${content}\nout-of-issue: fixed a lint rule`)).toEqual({
      status: 'none',
      outOfIssue: [],
      yaawnDefects: [],
    });
  });

  it.each([
    ['outside: expired login', 'agent-login'],
    ['outside: full disk', 'disk-full'],
    ['outside: undeclared tool shellcheck', 'undeclared-tool'],
    [
      'outside: yaawn defect\nyaawn-defect: .yaawn/skills/yaawn-implement/SKILL.md — step 3 names a missing script',
      'yaawn-defect',
    ],
  ])('hands on the cause id of the outside verdict %j', (content, id) => {
    const blocker = verdictBlocker(readWith(content), { kind: 'plan-step', step: 1 });

    expect(blocker === null ? null : blockerCause(blocker)).toBe(id);
  });

  it('reads a missing file as no verdict', () => {
    expect(readRepairVerdict(verdict)).toEqual({
      status: 'none',
      outOfIssue: [],
      yaawnDefects: [],
    });
  });

  it('never follows a symlinked verdict', () => {
    const target = path.join(dir, 'elsewhere.md');
    writeFileSync(target, 'repaired');
    symlinkSync(target, verdict);

    expect(readRepairVerdict(verdict)).toEqual({
      status: 'none',
      outOfIssue: [],
      yaawnDefects: [],
    });
  });

  it('reads an oversized verdict as no verdict', () => {
    expect(readWith(`repaired\n${'x'.repeat(16 * 1024)}`)).toEqual({
      status: 'none',
      outOfIssue: [],
      yaawnDefects: [],
    });
  });

  it('collects every out-of-issue line as one sanitized line, cut to length', () => {
    const parsed = readWith(
      [
        'repaired',
        'some note the run ignores',
        "out-of-issue: restored the lockfile's   declared packages",
        'Out-of-Issue: fixed\u0007 a\u202e lint rule',
        'out-of-issue:    ',
        `out-of-issue: ${'y'.repeat(300)}`,
      ].join('\n'),
    );

    expect(parsed).toEqual({
      status: 'repaired',
      outOfIssue: [
        "restored the lockfile's declared packages",
        'fixed a lint rule',
        'y'.repeat(200),
      ],
      yaawnDefects: [],
    });
  });

  it('keeps at most 20 out-of-issue lines', () => {
    const lines = Array.from(
      { length: 25 },
      (_, index) => `out-of-issue: fix ${index}`,
    );

    expect(
      readWith(['repaired', ...lines].join('\n')).outOfIssue,
    ).toHaveLength(20);
  });

  it('collects every yaawn-defect line as a file and a symptom, whatever the status', () => {
    const parsed = readWith(
      [
        'own status the run does not know',
        'yaawn-defect: .yaawn/skills/yaawn-implement/SKILL.md — step 3 names a missing script',
        'Yaawn-Defect:   .yaawn/lib/yaawn-paths.ts —   lists\u0007 a\u202e removed path  ',
        'yaawn-defect: .yaawn/lib/a.ts without a symptom',
        'yaawn-defect:  — a symptom without a file',
        'yaawn-defect: .yaawn/lib/b.ts — ',
        `yaawn-defect: .yaawn/lib/yaawn-c.ts — ${'s'.repeat(300)}`,
      ].join('\n'),
    );

    expect(parsed).toEqual({
      status: 'none',
      outOfIssue: [],
      yaawnDefects: [
        {
          file: '.yaawn/skills/yaawn-implement/SKILL.md',
          symptom: 'step 3 names a missing script',
        },
        { file: '.yaawn/lib/yaawn-paths.ts', symptom: 'lists a removed path' },
        {
          file: '.yaawn/lib/yaawn-c.ts',
          symptom: 's'.repeat(200 - '.yaawn/lib/yaawn-c.ts — '.length),
        },
      ],
    });
  });

  it('keeps at most 20 yaawn-defect lines', () => {
    const lines = Array.from(
      { length: 25 },
      (_, index) => `yaawn-defect: .yaawn/lib/yaawn-${index}.ts — broken`,
    );

    expect(
      readWith(['outside: yaawn defect', ...lines].join('\n')).yaawnDefects,
    ).toHaveLength(20);
  });

  it('counts a yaawn-defect line only when its file is an installed yaawn file', () => {
    const parsed = readWith(
      [
        'outside: yaawn defect',
        'yaawn-defect: src/app.ts — the project code throws',
        'yaawn-defect: AGENTS.md — names a missing step',
        'yaawn-defect: .yaawn/plans/yaawn-7-progress.md — lists a done step',
        'yaawn-defect: .yaawn/yaawn-verification-commands.md — runs a missing script',
        'yaawn-defect: .claude/skills/yaawn-implement/SKILL.md — links a removed file',
      ].join('\n'),
    );

    expect(parsed.yaawnDefects).toEqual([
      {
        file: '.claude/skills/yaawn-implement/SKILL.md',
        symptom: 'links a removed file',
      },
    ]);
  });

  it('caps the counted yaawn-defect lines, not the dropped ones', () => {
    const dropped = Array.from(
      { length: 5 },
      (_, index) => `yaawn-defect: src/${index}.ts — broken`,
    );
    const counted = Array.from(
      { length: 20 },
      (_, index) => `yaawn-defect: .yaawn/lib/yaawn-${index}.ts — broken`,
    );

    expect(
      readWith(['outside: yaawn defect', ...dropped, ...counted].join('\n'))
        .yaawnDefects,
    ).toHaveLength(20);
  });

  it('falls back to a blocked verdict when an outside yaawn defect names no installed yaawn file', () => {
    const parsed = readWith(
      'outside: yaawn defect\nyaawn-defect: src/app.ts — the project code throws\n',
    );

    expect(parsed).toEqual({
      status: 'blocked',
      reason: 'the yaawn defect it reported names no installed yaawn file',
      outOfIssue: [],
      yaawnDefects: [],
    });
  });

  it('keeps a repaired verdict with its yaawn defects', () => {
    const parsed = readWith(
      'repaired\nyaawn-defect: .yaawn/skills/yaawn-implement/SKILL.md — step 3 names a missing script\n',
    );

    expect(parsed).toEqual({
      status: 'repaired',
      outOfIssue: [],
      yaawnDefects: [
        {
          file: '.yaawn/skills/yaawn-implement/SKILL.md',
          symptom: 'step 3 names a missing script',
        },
      ],
    });
  });

  it('sanitizes a blocked reason to one line, cut to length', () => {
    expect(readWith(`blocked: ${'z'.repeat(300)}\tend`)).toEqual({
      status: 'blocked',
      reason: 'z'.repeat(200),
      outOfIssue: [],
      yaawnDefects: [],
    });
  });
});

describe('writeReportFile', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'yaawn-report-write-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('re-creates a stale report with the new content', () => {
    const report = path.join(dir, 'yaawn-96-review.md');
    writeFileSync(report, 'stale report from an earlier run');

    writeReportFile(report, 'fresh report');

    expect(readFileSync(report, 'utf-8')).toBe('fresh report');
  });

  it('replaces a symlink instead of writing through it', () => {
    const target = path.join(dir, 'secret.md');
    const report = path.join(dir, 'yaawn-96-review.md');
    writeFileSync(target, 'secret');
    symlinkSync(target, report);

    writeReportFile(report, 'fresh report');

    expect(lstatSync(report).isSymbolicLink()).toBe(false);
    expect(readFileSync(report, 'utf-8')).toBe('fresh report');
    expect(readFileSync(target, 'utf-8')).toBe('secret');
  });
});
