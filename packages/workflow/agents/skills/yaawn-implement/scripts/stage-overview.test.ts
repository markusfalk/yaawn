import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { tableCells } from '../../../lib/yaawn-markdown.js';
import { reviewPerspectives } from '../../../lib/yaawn-review-perspectives.js';
import {
  stepStatesPath,
  type VerifyOvernightRecord,
  verifyOvernightPath,
} from '../../../lib/yaawn-verification.js';
import { type ReviewState, type StoredTurn, writeReviewState } from './review-state.js';
import {
  conflictSessionLabel,
  fixSessionLabel,
  implementSessionLabel,
  repairReviewSessionLabel,
  reviewSessionLabel,
  reviewStatePath,
  summaryPath,
  verifyFixSessionLabel,
} from './session-files.js';
import {
  reviewPerspectivesOverview,
  type StageSession,
  stageOverview,
  stageRows,
  stageTable,
  tableCell,
} from './stage-overview.js';
import { notRunReasons, type StageProgress, type StageStatus } from './stage-progress.js';
import type { Stage } from './stages.js';

const passed: StageStatus = { ran: true, outcome: 'passed' };
const correctnessReview = (part: number): string =>
  reviewSessionLabel({ perspective: reviewPerspectives()[0], cycle: 1 }, part);
const failed: StageStatus = { ran: true, outcome: 'failed' };

const progressOf = (
  overrides: Partial<Record<Stage, StageStatus>> = {},
): StageProgress =>
  new Map<Stage, StageStatus>(
    Object.entries({
      implement: passed,
      summarize: passed,
      review: passed,
      fix: passed,
      verify: passed,
      ...overrides,
    }) as [Stage, StageStatus][],
  );

const finding = (
  title: string,
  severity: string,
  action?: string,
): string[] => [
  `### ${title}`,
  '',
  '- **Perspective:** Correctness & robustness',
  '- **Cycle:** 1',
  `- **Severity:** ${severity}`,
  ...(action ? [`- **Action:** ${action}`] : []),
  '',
];

const isBlockingFinding = (finding: string[]): boolean =>
  finding.includes('- **Severity:** blocking');

const findingsSection = (heading: string, findings: string[][]): string[] => [
  heading,
  '',
  ...(findings.length > 0 ? findings.flat() : ['No findings.', '']),
];

const reviewReport = (blocking: number, findings: string[][]): string =>
  [
    '# Review: #96',
    '',
    '## Verdict',
    '',
    `blocking: ${blocking}`,
    `findings: ${findings.length}`,
    '',
    ...findingsSection('## Blocking findings', findings.filter(isBlockingFinding)),
    ...findingsSection(
      '## Non-blocking findings',
      findings.filter((finding) => !isBlockingFinding(finding)),
    ),
  ].join('\n');

const writeReview = (report: string): void =>
  writeFileSync('.yaawn/plans/yaawn-96-review.md', report);

const writeVerify = (
  steps: string[],
  failure?: VerifyOvernightRecord['failure'],
): void => {
  const record: VerifyOvernightRecord = {
    outcome: failure ? 'failed' : 'passed',
    fingerprint: 'abc123',
    commands: ['npm test', 'npm run lint', 'npm run build'],
    finishedAt: '2026-01-01T00:00:00.000Z',
    ...(failure && { failure }),
  };
  writeFileSync(verifyOvernightPath(96), JSON.stringify(record));
  writeFileSync(stepStatesPath(96), steps.map((step) => `${step}\n`).join(''));
};

const rowOf = (progress: StageProgress, stage: Stage): string =>
  stageRows(96, 'done', progress).find((row) => row.stage === stage)?.state ??
  '';

const tokens = (input: number, cached: number, output: number) => ({
  inputTokens: input,
  cachedTokens: cached,
  outputTokens: output,
});

// A local wall-clock time as an ISO timestamp, so the expected cells hold in
// every time zone.
const at = (hours: number, minutes: number, seconds: number): string =>
  new Date(2026, 0, 1, hours, minutes, seconds).toISOString();

// The lane's per-session usage records: sessions of several stages and
// agents, older records without start and end or without any timing, some
// without usage, and one unknown label that counts only in the lane total.
const runSessions = (): StageSession[] => [
  {
    session: implementSessionLabel(1),
    agent: 'claude',
    usage: { mainAgent: tokens(1000, 500, 10), subagents: tokens(200, 0, 5) },
    peakContext: null,
    durationMs: 60_000,
    startedAt: at(2, 14, 5),
    endedAt: at(2, 15, 5),
  },
  {
    session: implementSessionLabel(2),
    agent: 'codex',
    usage: { allAgents: tokens(2000, 1000, 20) },
    peakContext: null,
    durationMs: 65_000,
    startedAt: at(2, 15, 10),
    endedAt: at(2, 16, 15),
  },
  {
    session: correctnessReview(1),
    agent: 'claude',
    usage: null,
    peakContext: null,
    durationMs: 5_000,
    startedAt: at(2, 20, 0),
    endedAt: at(2, 20, 5),
  },
  {
    session: fixSessionLabel({ perspective: reviewPerspectives()[0], cycle: 1 }, 'blocking'),
    agent: 'claude',
    usage: { allAgents: tokens(100, 0, 1) },
    peakContext: null,
  },
  {
    session: verifyFixSessionLabel(1),
    agent: 'vibe',
    usage: { allAgents: tokens(100, 0, 1) },
    peakContext: null,
    durationMs: 3_600_000,
  },
  {
    session: verifyFixSessionLabel(2),
    agent: 'vibe',
    usage: null,
    peakContext: null,
    durationMs: 120_000,
    startedAt: at(3, 30, 0),
    endedAt: at(3, 32, 0),
  },
  {
    session: 'unknown-session',
    agent: 'codex',
    usage: { allAgents: tokens(9000, 0, 9) },
    peakContext: null,
    durationMs: 1_000,
    startedAt: at(1, 0, 0),
    endedAt: at(1, 0, 1),
  },
];

const runProgress = (): StageProgress =>
  progressOf({
    summarize: { ran: false, reason: 'stage agent not ready' },
    review: failed,
    fix: failed,
    verify: failed,
  });

describe('stage rows from the stage artifacts', () => {
  let dir: string;
  let previousCwd: string;

  beforeEach(() => {
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), 'yaawn-stage-overview-'));
    process.chdir(dir);
    mkdirSync('.yaawn/plans', { recursive: true });
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  it('marks summarize unreadable when it left no summary file', () => {
    expect(rowOf(progressOf(), 'summarize')).toBe(
      'unreadable — summary file missing or malformed',
    );
  });

  it('shows summarize passed when it left a summary file', () => {
    writeFileSync(summaryPath(96), '# Summary: #96 — t\n');
    expect(rowOf(progressOf(), 'summarize')).toBe('passed');
  });

  it('lists only the unresolved findings with their final note in the review row', () => {
    writeReview(
      reviewReport(1, [
        finding(
          '1. Missing guard',
          'blocking',
          'unresolved — not applied — out of scope',
        ),
        finding('2. Naming', 'non-blocking', 'fixed — renamed the variable'),
        finding('3. Comment', 'non-blocking'),
      ]),
    );
    expect(rowOf(progressOf(), 'review')).toBe(
      'failed — 3 finding(s), 1 blocking; unresolved: Missing guard (not applied — out of scope); Comment (not fixed)',
    );
  });

  it('shows a review whose findings were all fixed as passed', () => {
    writeReview(
      reviewReport(0, [
        finding('1. Naming', 'non-blocking', 'fixed — renamed'),
      ]),
    );
    expect(rowOf(progressOf(), 'review')).toBe(
      'passed — 1 finding(s), 0 blocking; all fixed',
    );
  });

  it('shows a clean review as passed with no findings', () => {
    writeReview(reviewReport(0, []));
    expect(rowOf(progressOf(), 'review')).toBe('passed — no findings');
  });

  it('shows the fix row as all fixed when every finding was fixed', () => {
    writeReview(
      reviewReport(1, [
        finding('1. Missing guard', 'blocking', 'fixed — guarded'),
      ]),
    );
    expect(rowOf(progressOf(), 'fix')).toBe('passed — all fixed');
  });

  it('shows the fix row as failed with the count still unresolved', () => {
    writeReview(
      reviewReport(1, [
        finding('1. Missing guard', 'blocking', 'unresolved — out of scope'),
        finding('2. Comment', 'non-blocking'),
      ]),
    );
    expect(rowOf(progressOf(), 'fix')).toBe('failed — 2 unresolved');
  });

  it('marks only the review rows unreadable for a malformed report', () => {
    writeFileSync(summaryPath(96), '# Summary: #96 — t\n');
    writeReview('# Review: #96\n\nno verdict here\n');
    writeVerify(['step-1 passed', 'step-2 passed', 'step-3 passed']);
    expect(stageRows(96, 'done', progressOf())).toEqual([
      { stage: 'implement', state: 'passed' },
      { stage: 'summarize', state: 'passed' },
      {
        stage: 'review',
        state: 'unreadable — review report missing or malformed',
      },
      {
        stage: 'fix',
        state: 'unreadable — review report missing or malformed',
      },
      { stage: 'verify', state: 'passed — 3/3 commands passed' },
    ]);
  });

  it.each<[string, string]>([
    [
      'a findings count that disagrees with the listed findings',
      reviewReport(1, []).replace('findings: 0', 'findings: 1'),
    ],
    [
      'a blocking count that disagrees with the listed findings',
      reviewReport(0, [finding('1. Guard', 'blocking', 'fixed — guarded')]),
    ],
    [
      'no findings section',
      reviewReport(0, []).replace(/## Blocking findings[\s\S]*/, ''),
    ],
  ])('marks the review rows unreadable for %s', (_case, report) => {
    const unreadable = 'unreadable — review report missing or malformed';
    writeReview(report);
    expect(rowOf(progressOf(), 'review')).toBe(unreadable);
    expect(rowOf(progressOf(), 'fix')).toBe(unreadable);
  });

  it.each<[string, string[] | null]>([
    ['no step states', null],
    ['a failed step', ['step-1 passed', 'step-2 failed', 'step-3 passed']],
    ['an unrecorded step', ['step-1 passed', 'step-2 passed']],
    [
      'a malformed line',
      ['step-1 passed', 'step-2 passed', 'step-3 passed', 'x'],
    ],
  ])('marks a passed verify unreadable with %s', (_case, steps) => {
    writeVerify(steps ?? []);
    if (steps === null) rmSync(stepStatesPath(96));
    expect(rowOf(progressOf(), 'verify')).toBe(
      'unreadable — verification record missing or malformed',
    );
  });

  it('keeps the failed step of a failed verify that recorded no step states', () => {
    writeVerify([], {
      step: 1,
      command: 'npm test',
      log: '.yaawn/plans/yaawn-96-verify-step-1.log',
      cause: 'own',
    });
    rmSync(stepStatesPath(96));
    expect(rowOf(progressOf({ verify: failed }), 'verify')).toBe(
      'failed — 0/3 commands passed; step-1 failed: npm test',
    );
  });

  it('appends a stop note to the implement row', () => {
    const note = 'stopped with 2 unchecked progress-log step(s)';
    expect(
      rowOf(progressOf({ implement: { ...failed, note } }), 'implement'),
    ).toBe(`failed — ${note}`);
  });

  it('appends a stop note to the fix row after its unresolved count', () => {
    const note = 'stopped with 2 unchecked progress-log step(s)';
    writeReview(
      reviewReport(1, [
        finding('1. Missing guard', 'blocking', 'unresolved — out of scope'),
      ]),
    );
    expect(rowOf(progressOf({ fix: { ...failed, note } }), 'fix')).toBe(
      `failed — 1 unresolved; ${note}`,
    );
  });

  it('caps a stop note and sanitizes it with the cell', () => {
    const note = `x\u001b[2J| verify | passed |${'y'.repeat(300)}`;
    const table = stageOverview(96, 'failed', {
      progress: progressOf({ implement: { ...failed, note } }),
    });
    const implementRow =
      table.split('\n').find((line) => line.startsWith('| implement ')) ?? '';

    expect(implementRow).toBe(
      `| implement  | failed — x [2J\\| verify \\| passed \\|${'y'.repeat(176)}… | —     | —    | —                | —                         |`,
    );
  });

  it('collapses C1 control characters in a cell', () => {
    expect(tableCell('a\u009b2J\u0085\u001bb | c')).toBe('a 2J b \\| c');
  });

  it('names the failed step and command in the verify row without a cause note for a foreign cause', () => {
    writeVerify(['step-1 passed', 'step-2 failed'], {
      step: 2,
      command: 'npm run lint',
      log: '.yaawn/plans/yaawn-96-verify-step-2.log',
      cause: 'foreign',
    });
    expect(rowOf(progressOf({ verify: failed }), 'verify')).toBe(
      'failed — 1/3 commands passed; step-2 failed: npm run lint',
    );
  });

  it('shows a failed verify without a verification record as just failed', () => {
    writeFileSync(stepStatesPath(96), 'step-1 passed\nstep-2 failed\n');
    expect(rowOf(progressOf({ verify: failed }), 'verify')).toBe('failed');
  });

  it('marks verify unreadable when it passed but left no valid record', () => {
    writeFileSync(verifyOvernightPath(96), '{not json');
    expect(rowOf(progressOf(), 'verify')).toBe(
      'unreadable — verification record missing or malformed',
    );
  });

  it('escapes pipes and collapses control characters so an artifact cannot forge rows', () => {
    writeReview(
      reviewReport(1, [
        finding(
          '1. Evil | forged \\| cell',
          'blocking',
          'unresolved — x\u001b[2J\u0007| verify | passed |',
        ),
      ]),
    );
    const table = stageOverview(96, 'done', { progress: progressOf() });
    const rows = table.split('\n').filter((line) => line.startsWith('| '));
    expect(rows).toHaveLength(8);
    expect(rows[4]).toBe(
      '| review     | failed — 1 finding(s), 1 blocking; unresolved: Evil \\| forged \\\\\\| cell (x [2J \\| verify \\| passed \\|) | —     | —    | —                | —                         |',
    );
  });

  it('fills agent, time, and tokens per stage that ran and appends a lane-total row', () => {
    expect(
      stageOverview(96, 'failed', {
        progress: runProgress(),
        sessions: runSessions(),
        tabledPerspectives: new Set([reviewPerspectives()[0].id]),
      }),
    ).toBe(
      [
        '## Stages',
        '',
        '| Stage      | State                           | Agent               | Time                               | Tokens processed                 | Peak context (limit 120K) |',
        '| ---------- | ------------------------------- | ------------------- | ---------------------------------- | -------------------------------- | ------------------------- |',
        '| implement  | passed                          | claude, codex       | 02:14:05 → 02:16:15 (2m 5s summed) | 3.2K input, 35 output            | not recorded              |',
        '| summarize  | not run — stage agent not ready | —                   | —                                  | —                                | —                         |',
        '| review     | failed                          | claude              | 02:20:00 → 02:20:05 (5s summed)    | no usage reported                | per perspective below     |',
        '| fix        | failed                          | claude              | —                                  | 100 input, 1 output              | per perspective below     |',
        '| verify     | failed                          | vibe                | 03:30:00 → 03:32:00 (1h 2m summed) | 100 input, 1 output (partial)    | not recorded              |',
        '| lane total | —                               | claude, codex, vibe | 01:00:00 → 03:32:00 (1h 4m summed) | 12.4K input, 46 output (partial) | not recorded              |',
        '',
        'Partial token counts leave out the sessions that reported no usage: verify (1 of 2 sessions), lane total (2 of 7 sessions)',
        '',
        'Peak context per session:',
        '- implement: overnight-session-1 not recorded',
        '- implement: overnight-session-2 not recorded',
        '- verify: verify-fix-1 not recorded',
        '- verify: verify-fix-2 not recorded',
      ].join('\n'),
    );
  });

  it('dashes a not-run row even when a session names its stage', () => {
    const sessions = runSessions().map((record) =>
      record.session === implementSessionLabel(1)
        ? { ...record, session: 'summarize' }
        : record,
    );
    const lines = stageOverview(96, 'failed', {
      progress: runProgress(),
      sessions,
    })
      .split('\n')
      .filter((line) => line.startsWith('| summarize '));
    expect(tableCells(lines[0] ?? '').slice(2)).toEqual(['—', '—', '—', '—']);
  });

  it("shows a stage's summed time alone when its sessions record no start and end", () => {
    const sessions = runSessions().map((record) => ({
      ...record,
      startedAt: undefined,
      endedAt: undefined,
    }));
    const lines = stageOverview(96, 'failed', {
      progress: runProgress(),
      sessions,
    })
      .split('\n')
      .filter((line) => line.startsWith('| '));
    expect(lines.slice(2).map((line) => tableCells(line)[3])).toEqual([
      '2m 5s summed',
      '—',
      '5s summed',
      '—',
      '1h 2m summed',
      '1h 4m summed',
    ]);
  });

  it('fails closed to a dash on malformed timing', () => {
    const sessions: StageSession[] = [
      {
        session: implementSessionLabel(1),
        agent: 'claude',
        usage: null,
        peakContext: null,
        durationMs: -5,
        startedAt: 'not a date',
        endedAt: at(2, 0, 0),
      },
      {
        session: implementSessionLabel(2),
        agent: 'claude',
        usage: null,
        peakContext: null,
        durationMs: Number.NaN,
        startedAt: at(3, 0, 0),
        endedAt: at(2, 0, 0),
      },
    ];
    const implementRow =
      stageOverview(96, 'failed', { progress: runProgress(), sessions })
        .split('\n')
        .find((line) => line.startsWith('| implement ')) ?? '';
    expect(tableCells(implementRow)[3]).toBe('—');
  });

  it('sanitizes the agent cell so a session record cannot forge cells', () => {
    const sessions: StageSession[] = [
      { session: implementSessionLabel(1), agent: 'x\u001b[2J| y', usage: null, peakContext: null },
    ];
    const implementRow =
      stageOverview(96, 'failed', { progress: runProgress(), sessions })
        .split('\n')
        .find((line) => line.startsWith('| implement ')) ?? '';
    expect(implementRow).toContain('| x [2J\\| y ');
  });

  it("sums a session's retries into its stage", () => {
    const review = correctnessReview(1);
    const malformed = (session: string): StageSession => ({
      session,
      usage: { allAgents: tokens(9000, 0, 9) },
      peakContext: null,
      durationMs: 1,
    });
    const sessions: StageSession[] = [
      {
        session: review,
        usage: { allAgents: tokens(1000, 0, 10) },
        peakContext: null,
        durationMs: 30_000,
      },
      {
        session: `${review} retry 1`,
        usage: { allAgents: tokens(500, 0, 5) },
        peakContext: null,
        durationMs: 15_000,
      },
      malformed(`${review} retry 0`),
      malformed(`${review} retry x`),
      malformed(`${review} retry 1 retry 1`),
    ];
    const lines = stageOverview(96, 'failed', {
      progress: runProgress(),
      sessions,
    })
      .split('\n')
      .filter((line) => line.startsWith('| '));
    expect(lines.slice(2, 7).map((line) => tableCells(line).slice(3))).toEqual([
      ['—', '—', '—'],
      ['—', '—', '—'],
      ['45s summed', '1.5K input, 15 output', 'not recorded'],
      ['—', '—', '—'],
      ['—', '—', '—'],
    ]);
  });

  it('dashes every agent, time, and tokens cell without session records', () => {
    expect(stageOverview(96, 'failed', { progress: runProgress() })).toBe(
      [
        '## Stages',
        '',
        '| Stage      | State                           | Agent | Time | Tokens processed | Peak context (limit 120K) |',
        '| ---------- | ------------------------------- | ----- | ---- | ---------------- | ------------------------- |',
        '| implement  | passed                          | —     | —    | —                | —                         |',
        '| summarize  | not run — stage agent not ready | —     | —    | —                | —                         |',
        '| review     | failed                          | —     | —    | —                | —                         |',
        '| fix        | failed                          | —     | —    | —                | —                         |',
        '| verify     | failed                          | —     | —    | —                | —                         |',
        '| lane total | —                               | —     | —    | —                | —                         |',
      ].join('\n'),
    );
  });

  it('pads every table line to the same width so the source stays aligned', () => {
    const table = stageOverview(96, 'failed', {
      progress: runProgress(),
      sessions: runSessions(),
    });
    const lines = table.split('\n').filter((line) => line.startsWith('| '));
    expect(new Set(lines.map((line) => line.length)).size).toBe(1);
  });

  describe('peak context per session', () => {
    const implementSession = (
      run: number,
      peakContext: StageSession['peakContext'],
      usage: StageSession['usage'] = { allAgents: tokens(1000, 0, 10) },
    ): StageSession => ({
      session: implementSessionLabel(run),
      agent: 'claude',
      usage,
      peakContext,
    });

    const implementOverview = (sessions: StageSession[]): string[] =>
      stageOverview(96, 'done', { progress: progressOf(), sessions }).split('\n');

    const implementPeakCell = (sessions: StageSession[]): string => {
      const row = implementOverview(sessions).find((line) => line.startsWith('| implement '));
      return tableCells(row ?? '').at(-1) ?? '';
    };

    // Every line after the lane-total row, the table's last.
    const linesUnderTable = (sessions: StageSession[]): string[] => {
      const lines = implementOverview(sessions);
      return lines.slice(lines.findIndex((line) => line.startsWith('| lane total ')) + 1);
    };

    const implementPeakLines = (sessions: StageSession[]): string[] =>
      implementOverview(sessions).filter((line) => line.startsWith('- implement: '));

    const fiveSessions = (): StageSession[] => [
      implementSession(1, { tokens: 50_000, kind: 'peak' }),
      implementSession(2, null, null),
      implementSession(3, { tokens: 110_000, kind: 'lastTurn' }),
      implementSession(4, null),
      implementSession(5, { tokens: 130_000, kind: 'peak' }),
    ];

    it('keeps the cell of a Stages row with several sessions to its one highest peak', () => {
      expect(implementPeakCell(fiveSessions())).toBe(
        'highest: overnight-session-5 130K (108% of limit) · over limit',
      );
    });

    it('lists every session on its own line labelled with its stage under the table and its note, highest first, with the sessions without a peak last', () => {
      expect(linesUnderTable(fiveSessions())).toEqual([
        '',
        'Partial token counts leave out the sessions that reported no usage: implement (1 of 5 sessions), lane total (1 of 5 sessions)',
        '',
        'Peak context per session:',
        '- implement: overnight-session-5 130K (108% of limit) · over limit',
        '- implement: overnight-session-3 110K (92% of limit) · near limit · last turn',
        '- implement: overnight-session-1 50K (42% of limit)',
        '- implement: overnight-session-2 not recorded',
        '- implement: overnight-session-4 not recorded',
      ]);
    });

    it('marks a last-turn peak below the near threshold with last turn only', () => {
      expect(
        implementPeakLines([
          implementSession(1, { tokens: 60_000, kind: 'lastTurn' }),
        ]),
      ).toEqual(['- implement: overnight-session-1 60K (50% of limit) · last turn']);
    });

    it('marks a peak at exactly 90 % of the limit as near', () => {
      expect(
        implementPeakLines([
          implementSession(1, { tokens: 108_000, kind: 'peak' }),
        ]),
      ).toEqual(['- implement: overnight-session-1 108K (90% of limit) · near limit']);
    });

    it('rounds 89.6 % up to 90% of limit without a near mark', () => {
      expect(
        implementPeakLines([
          implementSession(1, { tokens: 107_520, kind: 'peak' }),
        ]),
      ).toEqual(['- implement: overnight-session-1 107.5K (90% of limit)']);
    });

    it('reads a session without a peak as not recorded, whether it reported usage or not', () => {
      expect(
        implementPeakLines([
          implementSession(1, null),
          implementSession(2, null, null),
        ]),
      ).toEqual([
        '- implement: overnight-session-1 not recorded',
        '- implement: overnight-session-2 not recorded',
      ]);
    });

    it('reads the cell of a row whose sessions all lack a peak as not recorded', () => {
      expect(
        implementPeakCell([
          implementSession(1, null),
          implementSession(2, null, null),
        ]),
      ).toBe('not recorded');
    });

    it('adds no session lines when no row has a session', () => {
      expect(linesUnderTable([])).toEqual([]);
    });

    it('collapses control characters and escapes pipes in a session line so a label cannot forge lines or rows', () => {
      const table = stageTable(
        [
          {
            stage: 'implement',
            state: 'passed',
            peak: 'not recorded',
            sessionPeaks: ['x\u001b[2J| forged\n| verify | passed | not recorded'],
          },
        ],
        120_000,
      );
      expect(table.split('\n').at(-1)).toBe(
        '- implement: x [2J\\| forged \\| verify \\| passed \\| not recorded',
      );
    });
  });

  describe('lane total peak context', () => {
    const session = (
      label: string,
      peakContext: StageSession['peakContext'],
    ): StageSession => ({
      session: label,
      agent: 'claude',
      usage: { allAgents: tokens(1000, 0, 10) },
      peakContext,
    });

    const laneTotalPeakCell = (
      sessions: StageSession[],
      laneSessions?: StageSession[],
    ): string => {
      const row = stageOverview(96, 'done', {
        progress: progressOf(),
        sessions,
        laneSessions,
      })
        .split('\n')
        .find((line) => line.startsWith('| lane total '));
      return tableCells(row ?? '').at(-1) ?? '';
    };

    it("names the single-target lane's highest peak over every session, perspective turns included, with its marks", () => {
      expect(
        laneTotalPeakCell([
          session(implementSessionLabel(1), { tokens: 50_000, kind: 'peak' }),
          session(
            fixSessionLabel({ perspective: reviewPerspectives()[0], cycle: 1 }, 'blocking'),
            { tokens: 115_000, kind: 'lastTurn' },
          ),
          session(verifyFixSessionLabel(1), null),
        ]),
      ).toBe('highest: fix-correctness-c1-blocking 115K (96% of limit) · near limit · last turn');
    });

    it('names the highest peak of the whole lane when it ran several targets', () => {
      const target = [session(implementSessionLabel(1), { tokens: 40_000, kind: 'peak' })];
      expect(
        laneTotalPeakCell(target, [
          session(implementSessionLabel(1), { tokens: 130_000, kind: 'peak' }),
          ...target,
        ]),
      ).toBe('highest: overnight-session-1 130K (108% of limit) · over limit');
    });

    it('reads not recorded when no session of the lane has a peak', () => {
      expect(
        laneTotalPeakCell([
          session(implementSessionLabel(1), null),
          session(verifyFixSessionLabel(1), null),
        ]),
      ).toBe('not recorded');
    });
  });
});

describe('review perspectives section', () => {
  let dir: string;
  let previousCwd: string;

  beforeEach(() => {
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), 'yaawn-review-perspectives-'));
    process.chdir(dir);
    // The main copy on main: the review settings are read from it.
    execFileSync('git', ['init', '-q', '-b', 'main'], { stdio: 'ignore' });
    mkdirSync('.yaawn/plans', { recursive: true });
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  const fingerprint = 'a'.repeat(64);

  const turn = (
    perspective: string,
    cycle: number,
    overrides: Partial<StoredTurn> = {},
  ): StoredTurn => ({
    perspective,
    cycle,
    state: 'reviewed',
    parts: 1,
    blocking: 0,
    nonBlocking: 0,
    applied: 0,
    rejected: 0,
    numbers: [],
    blockingNumbers: [],
    fixLinesBefore: (overrides.numbers ?? []).map(() => 0),
    snapshot: fingerprint,
    finished: true,
    ...overrides,
  });

  const sitOut = (perspective: string, cycle: number): StoredTurn =>
    turn(perspective, cycle, { state: 'sat out', parts: 0 });

  const nothingToJudge = (perspective: string, cycle: number): StoredTurn =>
    turn(perspective, cycle, { state: 'nothing to judge' });

  // Finding 1 is blocking and was applied, finding 2 was rejected.
  const correctnessWithFindings = turn('correctness', 1, {
    blocking: 1,
    nonBlocking: 1,
    applied: 1,
    rejected: 1,
    numbers: [1, 2],
    blockingNumbers: [1],
  });

  const writeFindingsReport = (): void =>
    writeReview(
      reviewReport(1, [
        finding('1. Missing guard', 'blocking', 'fixed — guarded'),
        finding('2. Naming', 'non-blocking', 'unresolved — out of scope'),
        finding('3. Comment', 'non-blocking', 'fixed — reworded'),
      ]),
    );

  const writeState = (state: Partial<ReviewState>): void =>
    writeReviewState(96, {
      version: 1,
      cycles: 1,
      cycle: 1,
      turns: [],
      end: { ending: { kind: 'clean' }, cyclesRun: 1, findingsRaised: false },
      ...state,
    });

  const switchOff = (perspectives: Record<string, false>): void =>
    writeFileSync(
      '.yaawn/yaawn-settings.json',
      JSON.stringify({ reviewPerspectives: perspectives }),
    );

  // Accessibility is switched off, so it takes no turn in either cycle.
  const twoCycles = (): void => {
    switchOff({ accessibility: false });
    writeFindingsReport();
    writeState({
      cycles: 3,
      cycle: 2,
      end: { ending: { kind: 'clean' }, cyclesRun: 2, findingsRaised: true },
      turns: [
        correctnessWithFindings,
        turn('security', 1),
        nothingToJudge('api', 1),
        nothingToJudge('performance', 1),
        turn('maintainability', 1, {
          nonBlocking: 1,
          applied: 1,
          numbers: [3],
        }),
        turn('correctness', 2),
        sitOut('security', 2),
        nothingToJudge('api', 2),
        nothingToJudge('performance', 2),
        turn('maintainability', 2),
      ],
    });
  };

  // The cell of the perspective's row in the cycle's column.
  const cellOf = (name: string, cycle: number): string => {
    const row = (reviewPerspectivesOverview(96).section ?? '')
      .split('\n')
      .find((line) => line.startsWith(`| ${name} `));
    return row === undefined ? '' : tableCells(row)[cycle];
  };

  it("names a reviewed turn's findings with the applied and rejected ones", () => {
    twoCycles();
    expect(cellOf('Correctness & robustness', 1)).toBe(
      '2 findings (1 blocking); 1 applied, 1 rejected',
    );
  });

  it('names a reviewed turn that raised nothing as no findings', () => {
    twoCycles();
    expect(cellOf('Security & privacy', 1)).toBe('no findings');
  });

  it("names an on-demand perspective's turn with nothing to judge", () => {
    twoCycles();
    expect(cellOf('API & contract design', 1)).toBe('nothing to judge');
  });

  it('names a turn that sat out', () => {
    twoCycles();
    expect(cellOf('Security & privacy', 2)).toBe('sat out');
  });

  it('names a perspective without a turn in a cycle that ran as switched off', () => {
    twoCycles();
    expect(cellOf('Accessibility', 2)).toBe('switched off');
  });

  it('shows one row per perspective and one column per cycle run, then the ending line', () => {
    twoCycles();
    expect(reviewPerspectivesOverview(96).section).toBe(
      [
        '## Review perspectives',
        '',
        '| Perspective                  | Cycle 1                                        | Cycle 2          | Agent | Time | Tokens processed | Peak context (limit 120K) |',
        '| ---------------------------- | ---------------------------------------------- | ---------------- | ----- | ---- | ---------------- | ------------------------- |',
        '| Correctness & robustness     | 2 findings (1 blocking); 1 applied, 1 rejected | no findings      | —     | —    | —                | —                         |',
        '| Security & privacy           | no findings                                    | sat out          | —     | —    | —                | —                         |',
        '| API & contract design        | nothing to judge                               | nothing to judge | —     | —    | —                | —                         |',
        '| Performance & scalability    | nothing to judge                               | nothing to judge | —     | —    | —                | —                         |',
        '| Accessibility                | switched off                                   | switched off     | —     | —    | —                | —                         |',
        '| Maintainability & clean code | 1 finding (0 blocking); 1 applied, 0 rejected  | no findings      | —     | —    | —                | —                         |',
        '',
        'Review ended: clean (2 of 3 cycle(s) run)',
      ].join('\n'),
    );
  });

  // Correctness's review and fix turn sessions over two cycles — a retried
  // whole-change pass and a fix turn's repair review among them — plus a
  // security turn without timing and sessions of no perspective.
  const perspectiveSessions = (): StageSession[] => {
    const [correctness, security] = reviewPerspectives();
    return [
      { session: implementSessionLabel(1), agent: 'vibe', usage: null, peakContext: null, durationMs: 9_000 },
      {
        session: reviewSessionLabel({ perspective: correctness, cycle: 1 }, 1),
        agent: 'claude',
        usage: { allAgents: tokens(100, 0, 1) },
        peakContext: null,
        durationMs: 60_000,
        startedAt: at(2, 0, 0),
        endedAt: at(2, 1, 0),
      },
      {
        session: fixSessionLabel({ perspective: correctness, cycle: 1 }, 'blocking'),
        agent: 'codex',
        usage: { allAgents: tokens(200, 50, 2) },
        peakContext: null,
        durationMs: 90_000,
        startedAt: at(2, 5, 0),
        endedAt: at(2, 6, 30),
      },
      {
        session: repairReviewSessionLabel({
          perspective: correctness,
          cycle: 1,
        }),
        agent: 'claude',
        usage: null,
        peakContext: null,
        durationMs: 5_000,
        startedAt: at(2, 7, 0),
        endedAt: at(2, 7, 5),
      },
      {
        session: `${reviewSessionLabel({ perspective: correctness, cycle: 2 }, 'whole')} retry 1`,
        agent: 'claude',
        usage: { allAgents: tokens(100, 0, 1) },
        peakContext: null,
        durationMs: 5_000,
        startedAt: at(3, 0, 0),
        endedAt: at(3, 0, 5),
      },
      {
        session: reviewSessionLabel({ perspective: security, cycle: 1 }, 1),
        agent: 'claude',
        usage: null,
        peakContext: null,
      },
      { session: verifyFixSessionLabel(1), agent: 'vibe', usage: null, peakContext: null, durationMs: 9_000 },
    ];
  };

  // The agent, time, and tokens cells after the perspective's cycle cells.
  const usageCellsOf = (section: string | null, name: string, cycles: number): string[] => {
    const row = (section ?? '').split('\n').find((line) => line.startsWith(`| ${name} `));
    return row === undefined ? [] : tableCells(row).slice(1 + cycles, 4 + cycles);
  };

  it('adds Agent, Time, Tokens processed, and Peak context columns after the cycle columns', () => {
    twoCycles();
    const { section } = reviewPerspectivesOverview(96, perspectiveSessions());
    const header = section?.split('\n')[2] ?? '';
    expect(tableCells(header)).toEqual([
      'Perspective',
      'Cycle 1',
      'Cycle 2',
      'Agent',
      'Time',
      'Tokens processed',
      'Peak context (limit 120K)',
    ]);
  });

  it("fills each perspective's agent, time, and tokens from its review and fix turn sessions", () => {
    twoCycles();
    const section = reviewPerspectivesOverview(96, perspectiveSessions()).section;
    expect(usageCellsOf(section, 'Correctness & robustness', 2)).toEqual([
      'claude, codex',
      '02:00:00 → 03:00:05 (2m 40s summed)',
      '400 input, 4 output (partial)',
    ]);
  });

  it('names each perspective whose tokens cell is partial in a note right under the table', () => {
    twoCycles();
    const { section } = reviewPerspectivesOverview(96, perspectiveSessions());
    const lines = (section ?? '').split('\n');
    const lastRow = lines.map((line) => line.startsWith('| ')).lastIndexOf(true);
    expect(lines.slice(lastRow + 1, lastRow + 3)).toEqual([
      '',
      'Partial token counts leave out the sessions that reported no usage: Correctness & robustness (1 of 4 sessions)',
    ]);
  });

  it('dashes the time of a perspective whose sessions carry no timing', () => {
    twoCycles();
    const section = reviewPerspectivesOverview(96, perspectiveSessions()).section;
    expect(usageCellsOf(section, 'Security & privacy', 2)).toEqual([
      'claude',
      '—',
      'no usage reported',
    ]);
  });

  it('dashes the agent, time, and tokens of a perspective without sessions', () => {
    twoCycles();
    const section = reviewPerspectivesOverview(96, perspectiveSessions()).section;
    expect(usageCellsOf(section, 'Accessibility', 2)).toEqual(['—', '—', '—']);
  });

  it('names the turns a stopped review did not reach as not run and says where it stopped', () => {
    writeState({
      cycles: 2,
      end: null,
      turns: [
        turn('correctness', 1),
        turn('security', 1, { state: 'started', parts: 0, finished: false }),
      ],
    });
    expect(reviewPerspectivesOverview(96).section?.split('\n').slice(4)).toEqual([
      '| Correctness & robustness     | no findings         | —     | —    | —                | —                         |',
      '| Security & privacy           | review not finished | —     | —    | —                | —                         |',
      '| API & contract design        | not run             | —     | —    | —                | —                         |',
      '| Performance & scalability    | not run             | —     | —    | —                | —                         |',
      '| Accessibility                | not run             | —     | —    | —                | —                         |',
      '| Maintainability & clean code | not run             | —     | —    | —                | —                         |',
      '',
      'Review stopped in cycle 1 of 2',
    ]);
  });

  it('names a switched-on perspective the review ended before reaching as not run', () => {
    // Stopped in cycle 2, then relaunched with reviewCycles lowered to 1.
    writeState({
      cycles: 1,
      cycle: 2,
      end: { ending: { kind: 'configured' }, cyclesRun: 2, findingsRaised: false },
      turns: [
        ...['correctness', 'security', 'maintainability'].map((id) => turn(id, 1)),
        ...['api', 'performance', 'accessibility'].map((id) => nothingToJudge(id, 1)),
        turn('correctness', 2),
      ],
    });
    expect(cellOf('Security & privacy', 2)).toBe('not run');
  });

  it('names a perspective without a turn as switched off when the review ended with every perspective switched off', () => {
    writeState({
      cycle: 1,
      end: { ending: { kind: 'switched off' }, cyclesRun: 1, findingsRaised: false },
      turns: [turn('correctness', 1)],
    });
    expect(cellOf('Security & privacy', 1)).toBe('switched off');
  });

  it('names a perspective the settings switch off as switched off in a stopped review', () => {
    switchOff({ maintainability: false });
    writeState({ end: null, turns: [turn('correctness', 1)] });
    expect(cellOf('Maintainability & clean code', 1)).toBe('switched off');
  });

  it('shows only the ending line when there was nothing to review', () => {
    writeState({
      end: { ending: { kind: 'nothing to review' }, cyclesRun: 0, findingsRaised: false },
    });
    expect(reviewPerspectivesOverview(96).section).toBe(
      [
        '## Review perspectives',
        '',
        'Review ended: nothing to review (0 of 1 cycle(s) run)',
      ].join('\n'),
    );
  });

  it('reads the review and fix rows as not run when there was nothing to review', () => {
    const nothing: StageStatus = { ran: false, reason: notRunReasons.nothingToReview };
    const progress = progressOf({ review: nothing, fix: nothing });
    expect([rowOf(progress, 'review'), rowOf(progress, 'fix')]).toEqual([
      'not run — nothing to review',
      'not run — nothing to review',
    ]);
  });

  it('names a reviewed turn whose fix did not finish', () => {
    writeFindingsReport();
    writeState({
      end: null,
      turns: [{ ...correctnessWithFindings, applied: 0, rejected: 0, finished: false }],
    });
    expect(cellOf('Correctness & robustness', 1)).toBe(
      '2 findings (1 blocking); fix not finished',
    );
  });

  it('adds the parts line when a turn was reviewed in parts', () => {
    writeState({ turns: [turn('correctness', 1, { parts: 3 })] });
    expect(reviewPerspectivesOverview(96).section?.split('\n').at(-1)).toBe(
      'Reviewed in 3 parts plus a whole-change pass',
    );
  });

  it('adds no section without a stored review position', () => {
    expect(reviewPerspectivesOverview(96).section).toBeNull();
  });

  it('adds no section when every perspective is switched off and no turn ran', () => {
    writeState({
      end: { ending: { kind: 'switched off' }, cyclesRun: 0, findingsRaised: false },
    });
    expect(reviewPerspectivesOverview(96).section).toBeNull();
  });

  it("shows a fixed line without the file's text for an invalid stored review position", () => {
    writeFileSync(reviewStatePath(96), '{"version": "| forged | row |"}');
    expect(reviewPerspectivesOverview(96).section).toBe(
      ['## Review perspectives', '', 'unreadable — stored review position malformed'].join('\n'),
    );
  });

  it('reads the review row as not run when every perspective is switched off', () => {
    const off: StageStatus = { ran: false, reason: notRunReasons.switchedOff };
    expect(rowOf(progressOf({ review: off, fix: off }), 'review')).toBe(
      'not run — every perspective is switched off',
    );
  });

  describe('peak context by session placement', () => {
    // Correctness's review and fix turns, a security turn without a peak,
    // and a fix-stage conflict session of no perspective.
    const placementSessions = (): StageSession[] => {
      const [correctness, security] = reviewPerspectives();
      return [
        {
          session: reviewSessionLabel({ perspective: correctness, cycle: 1 }, 1),
          agent: 'claude',
          usage: null,
          peakContext: { tokens: 50_000, kind: 'peak' },
        },
        {
          session: reviewSessionLabel({ perspective: security, cycle: 1 }, 1),
          agent: 'claude',
          usage: null,
          peakContext: null,
        },
        {
          session: fixSessionLabel({ perspective: correctness, cycle: 1 }, 'blocking'),
          agent: 'claude',
          usage: null,
          peakContext: { tokens: 90_000, kind: 'peak' },
        },
        {
          session: conflictSessionLabel('fix', 1),
          agent: 'claude',
          usage: null,
          peakContext: { tokens: 30_000, kind: 'peak' },
        },
      ];
    };

    // The Stages table next to the Review perspectives section the stored
    // review position yields, as the run result renders them.
    const stagesOf = (sessions: StageSession[]): string[] => {
      const { tabledPerspectives } = reviewPerspectivesOverview(96, sessions);
      return stageOverview(96, 'done', { sessions, tabledPerspectives }).split('\n');
    };

    const stagePeakCell = (
      stage: Stage,
      sessions: StageSession[] = placementSessions(),
    ): string => {
      const row = stagesOf(sessions).find((line) => line.startsWith(`| ${stage} `));
      return tableCells(row ?? '').at(-1) ?? '';
    };

    // The stage's session lines under the Stages table.
    const stagePeakLines = (
      stage: Stage,
      sessions: StageSession[] = placementSessions(),
    ): string[] => stagesOf(sessions).filter((line) => line.startsWith(`- ${stage}: `));

    const perspectivesLines = (): string[] => {
      twoCycles();
      return (reviewPerspectivesOverview(96, placementSessions()).section ?? '').split('\n');
    };

    const perspectivePeakCell = (name: string): string => {
      const row = perspectivesLines().find((line) => line.startsWith(`| ${name} `));
      return tableCells(row ?? '').at(-1) ?? '';
    };

    it('reads a Stages row whose sessions all belong to a perspective as per perspective below', () => {
      twoCycles();
      expect(stagePeakCell('review')).toBe('per perspective below');
    });

    it('lists no session line under the Stages table for a row whose sessions all belong to a perspective', () => {
      twoCycles();
      expect(stagePeakLines('review')).toEqual([]);
    });

    it("names a mixed Stages row's highest own peak, then points to the perspectives for the others", () => {
      twoCycles();
      expect(stagePeakCell('fix')).toBe(
        'highest: fix-conflict-1 30K (25% of limit); others per perspective below',
      );
    });

    it("lists only a mixed Stages row's own sessions under the Stages table", () => {
      twoCycles();
      expect(stagePeakLines('fix')).toEqual(['- fix: fix-conflict-1 30K (25% of limit)']);
    });

    it('keeps the review turn sessions under the Stages table, highest first, when no review position is stored', () => {
      expect(stagePeakLines('review')).toEqual([
        '- review: review-correctness-c1-1 50K (42% of limit)',
        '- review: review-security-c1-1 not recorded',
      ]);
    });

    it('keeps the fix turn sessions under the Stages table, highest first, when no review position is stored', () => {
      expect(stagePeakLines('fix')).toEqual([
        '- fix: fix-correctness-c1-blocking 90K (75% of limit)',
        '- fix: fix-conflict-1 30K (25% of limit)',
      ]);
    });

    it('keeps the review turn sessions under the Stages table, highest first, when the stored review position is malformed', () => {
      writeFileSync(reviewStatePath(96), '{"version": "| forged | row |"}');
      expect(stagePeakLines('review')).toEqual([
        '- review: review-correctness-c1-1 50K (42% of limit)',
        '- review: review-security-c1-1 not recorded',
      ]);
    });

    it('keeps the fix turn sessions under the Stages table, highest first, when the stored review position is malformed', () => {
      writeFileSync(reviewStatePath(96), '{"version": "| forged | row |"}');
      expect(stagePeakLines('fix')).toEqual([
        '- fix: fix-correctness-c1-blocking 90K (75% of limit)',
        '- fix: fix-conflict-1 30K (25% of limit)',
      ]);
    });

    it('keeps the turn sessions under the Stages table when the stored review ran no turn', () => {
      writeState({
        end: { ending: { kind: 'nothing to review' }, cyclesRun: 0, findingsRaised: false },
      });
      expect(stagePeakLines('fix')).toEqual([
        '- fix: fix-correctness-c1-blocking 90K (75% of limit)',
        '- fix: fix-conflict-1 30K (25% of limit)',
      ]);
    });

    it('keeps a turn session of a perspective without a table row in its Stages row', () => {
      twoCycles();
      const retired: StageSession = {
        session: 'review-retired-c1-1',
        agent: 'claude',
        usage: null,
        peakContext: { tokens: 70_000, kind: 'peak' },
      };
      expect(stagePeakCell('review', [...placementSessions(), retired])).toBe(
        'highest: review-retired-c1-1 70K (58% of limit); others per perspective below',
      );
    });

    it('keeps every turn session under the Stages table when no tabled perspectives are given', () => {
      const lines = stageOverview(96, 'done', { sessions: placementSessions() })
        .split('\n')
        .filter((line) => line.startsWith('- fix: '));
      expect(lines).toEqual([
        '- fix: fix-correctness-c1-blocking 90K (75% of limit)',
        '- fix: fix-conflict-1 30K (25% of limit)',
      ]);
    });

    it("fills a perspective's peak cell with the highest of its review and fix turn sessions", () => {
      expect(perspectivePeakCell('Correctness & robustness')).toBe(
        'highest: fix-correctness-c1-blocking 90K (75% of limit)',
      );
    });

    it('lists every perspective turn session on its own labelled line between the table and the ending line, highest first per perspective', () => {
      const lines = perspectivesLines();
      const lastRow = lines.map((line) => line.startsWith('| ')).lastIndexOf(true);
      expect(lines.slice(lastRow + 1, lastRow + 8)).toEqual([
        '',
        'Peak context per session:',
        '- Correctness & robustness: fix-correctness-c1-blocking 90K (75% of limit)',
        '- Correctness & robustness: review-correctness-c1-1 50K (42% of limit)',
        '- Security & privacy: review-security-c1-1 not recorded',
        '',
        'Review ended: clean (2 of 3 cycle(s) run)',
      ]);
    });

    it('reads a perspective without a recorded peak as not recorded', () => {
      expect(perspectivePeakCell('Security & privacy')).toBe('not recorded');
    });

    it('dashes the peak cell of a perspective without sessions', () => {
      expect(perspectivePeakCell('Accessibility')).toBe('—');
    });
  });
});
