import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TokenCount } from '../../../lib/yaawn-tokens.js';
import {
  type VerifyOvernightRecord,
  stepStatesPath,
  verifyOvernightPath,
} from '../../../lib/yaawn-verification.js';
import { type LaneSession, laneMetricsPath } from './metrics.js';
import {
  laneFailure,
  outOfIssueLines,
  reportFinalResult,
  runLines,
  targetCause,
  targetResult,
} from './run-result.js';
import { writeReviewState } from './review-state.js';
import type { StageProgress, StageStatus } from './stage-progress.js';
import type { Stage } from './stages.js';
import type { RunOutcome } from './target-run.js';
import { laneResultPath } from './targets.js';
import { settingsPath } from '../../../lib/yaawn-paths.js';
import type { Blocker } from './unblock.js';
import { everyStage, stageAgentsProject } from './stage-agents.fixture.js';

const passed: StageStatus = { ran: true, outcome: 'passed' };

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

// The run pads every cell to its column's width, so the table source itself
// is aligned; the padding rules are locked literally in yaawn-markdown.test.ts
// and stage-overview.test.ts.
const allPassedTable = [
  '## Stages',
  '',
  '| Stage      | State  | Agent | Time | Tokens processed | Peak context (limit 120K) |',
  '| ---------- | ------ | ----- | ---- | ---------------- | ------------------------- |',
  '| implement  | passed | —     | —    | —                | —                         |',
  '| summarize  | passed | —     | —    | —                | —                         |',
  '| review     | passed | —     | —    | —                | —                         |',
  '| fix        | passed | —     | —    | —                | —                         |',
  '| verify     | passed | —     | —    | —                | —                         |',
  '| lane total | —      | —     | —    | —                | —                         |',
];

describe('stage overview in the result', () => {
  let dir: string;
  let previousCwd: string;

  const reviewReport = [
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

  const writeVerify = (steps: string[]): void => {
    const record: VerifyOvernightRecord = {
      outcome: 'passed',
      fingerprint: 'abc123',
      commands: ['npm test', 'npm run lint', 'npm run build'],
      finishedAt: '2026-01-01T00:00:00.000Z',
    };
    writeFileSync(verifyOvernightPath(96), JSON.stringify(record));
    writeFileSync(stepStatesPath(96), steps.map((step) => `${step}\n`).join(''));
  };

  beforeEach(() => {
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), 'yaawn-result-'));
    process.chdir(dir);
    mkdirSync('.yaawn/plans', { recursive: true });
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  it('shows the header, the summary verbatim, and one row per stage for a done target', () => {
    const summary = '# Summary: #96 — t\n\nOne gist line.';
    writeFileSync('.yaawn/plans/yaawn-96-summary.md', `${summary}\n`);

    expect(targetResult(96, 'done')).toBe(
      ['#96 done', summary, '', ...allPassedTable].join('\n'),
    );
  });

  it('folds the review and verification results into the table instead of one-liners', () => {
    const summary = '# Summary: #96 — t\n\nOne gist line.';
    writeFileSync('.yaawn/plans/yaawn-96-summary.md', `${summary}\n`);
    writeFileSync('.yaawn/plans/yaawn-96-review.md', reviewReport);
    writeVerify(['step-1 passed', 'step-2 passed', 'step-3 passed']);

    const result = targetResult(96, 'done', { progress: progressOf() });

    expect(result).not.toMatch(/^(review|verification):/m);
    expect(result).toBe(
      [
        '#96 done',
        summary,
        '',
        '## Stages',
        '',
        '| Stage      | State                                                                                                          | Agent | Time | Tokens processed | Peak context (limit 120K) |',
        '| ---------- | -------------------------------------------------------------------------------------------------------------- | ----- | ---- | ---------------- | ------------------------- |',
        '| implement  | passed                                                                                                         | —     | —    | —                | —                         |',
        '| summarize  | passed                                                                                                         | —     | —    | —                | —                         |',
        '| review     | failed — 3 finding(s), 1 blocking; unresolved: Missing guard (not applied — out of scope); Comment (not fixed) | —     | —    | —                | —                         |',
        '| fix        | failed — 2 unresolved                                                                                          | —     | —    | —                | —                         |',
        '| verify     | passed — 3/3 commands passed                                                                                   | —     | —    | —                | —                         |',
        '| lane total | —                                                                                                              | —     | —    | —                | —                         |',
      ].join('\n'),
    );
  });

  it('appends the review perspectives section after the stage overview', () => {
    // Only correctness is switched on, so the others took no turn. The
    // settings are read from the main copy on main.
    execFileSync('git', ['init', '-q', '-b', 'main'], { stdio: 'ignore' });
    writeFileSync(
      '.yaawn/yaawn-settings.json',
      JSON.stringify({
        reviewPerspectives: {
          security: false,
          api: false,
          performance: false,
          accessibility: false,
          maintainability: false,
        },
      }),
    );
    writeReviewState(96, {
      version: 1,
      cycles: 1,
      cycle: 1,
      turns: [
        {
          perspective: 'correctness',
          cycle: 1,
          state: 'reviewed',
          parts: 1,
          blocking: 0,
          nonBlocking: 0,
          applied: 0,
          rejected: 0,
          numbers: [],
          blockingNumbers: [],
          fixLinesBefore: [],
          snapshot: 'a'.repeat(64),
          finished: true,
        },
      ],
      end: { ending: { kind: 'clean' }, cyclesRun: 1, findingsRaised: false },
    });

    expect(targetResult(96, 'done').split('\n').slice(1)).toEqual([
      '',
      ...allPassedTable,
      '',
      '## Review perspectives',
      '',
      '| Perspective                  | Cycle 1      | Agent | Time | Tokens processed | Peak context (limit 120K) |',
      '| ---------------------------- | ------------ | ----- | ---- | ---------------- | ------------------------- |',
      '| Correctness & robustness     | no findings  | —     | —    | —                | —                         |',
      '| Security & privacy           | switched off | —     | —    | —                | —                         |',
      '| API & contract design        | switched off | —     | —    | —                | —                         |',
      '| Performance & scalability    | switched off | —     | —    | —                | —                         |',
      '| Accessibility                | switched off | —     | —    | —                | —                         |',
      '| Maintainability & clean code | switched off | —     | —    | —                | —                         |',
      '',
      'Review ended: clean (1 of 1 cycle(s) run)',
    ]);
  });

  it('still renders every stage row without a summary file', () => {
    const prototype: StageStatus = {
      ran: false,
      reason: 'prototypes skip review, fix, and verify',
    };
    const progress = progressOf({
      review: prototype,
      fix: prototype,
      verify: prototype,
    });

    expect(targetResult(96, 'done', { progress })).toBe(
      [
        '#96 done',
        '',
        '## Stages',
        '',
        '| Stage      | State                                             | Agent | Time | Tokens processed | Peak context (limit 120K) |',
        '| ---------- | ------------------------------------------------- | ----- | ---- | ---------------- | ------------------------- |',
        '| implement  | passed                                            | —     | —    | —                | —                         |',
        '| summarize  | unreadable — summary file missing or malformed    | —     | —    | —                | —                         |',
        '| review     | not run — prototypes skip review, fix, and verify | —     | —    | —                | —                         |',
        '| fix        | not run — prototypes skip review, fix, and verify | —     | —    | —                | —                         |',
        '| verify     | not run — prototypes skip review, fix, and verify | —     | —    | —                | —                         |',
        '| lane total | —                                                 | —     | —    | —                | —                         |',
      ].join('\n'),
    );
  });
});

describe('result layout', () => {
  let dir: string;
  let previousCwd: string;

  const summary = '# Summary: #96 — t\n\nOne gist line.';
  const giveUp = '**To unblock:** plan step 3 is still unchecked — finish it by hand, then relaunch the lane';
  const expiredLogin = '**To unblock:** claude login expired — re-authentication needed: run `claude auth login` on this machine, then relaunch the run';
  const prototypeNote =
    'prototype: the branch is never merged and no pull request is opened — run /yaawn-extract-learnings 96';
  const repairLine = 'Also repaired outside this issue: fixed a flaky clock test';

  const laneFailed: StageStatus = {
    ran: false,
    reason: 'lane failed in implement',
  };
  const failedInImplement = progressOf({
    implement: { ran: true, outcome: 'failed' },
    summarize: laneFailed,
    review: laneFailed,
    fix: laneFailed,
    verify: laneFailed,
  });
  const failedInImplementTable = [
    '## Stages',
    '',
    '| Stage      | State                              | Agent | Time | Tokens processed | Peak context (limit 120K) |',
    '| ---------- | ---------------------------------- | ----- | ---- | ---------------- | ------------------------- |',
    '| implement  | failed                             | —     | —    | —                | —                         |',
    '| summarize  | not run — lane failed in implement | —     | —    | —                | —                         |',
    '| review     | not run — lane failed in implement | —     | —    | —                | —                         |',
    '| fix        | not run — lane failed in implement | —     | —    | —                | —                         |',
    '| verify     | not run — lane failed in implement | —     | —    | —                | —                         |',
    '| lane total | —                                  | —     | —    | —                | —                         |',
  ];

  const skippedProgress = (reason: string): StageProgress =>
    progressOf({
      implement: { ran: false, reason },
      summarize: { ran: false, reason },
      review: { ran: false, reason },
      fix: { ran: false, reason },
      verify: { ran: false, reason },
    });

  beforeEach(() => {
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), 'yaawn-result-'));
    process.chdir(dir);
    mkdirSync('.yaawn/plans', { recursive: true });
    writeFileSync('.yaawn/plans/yaawn-96-summary.md', `${summary}\n`);
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  it("shows a done target's outcome, summary, table, and out-of-issue lines, with no To-unblock line or repair details", () => {
    const result = targetResult(96, 'done', {
      outOfIssue: [repairLine],
      blocker: { kind: 'gave-up', at: { kind: 'plan-step', step: 3 } },
    });

    expect(result).toBe(
      ['#96 done', summary, '', ...allPassedTable, '', `- ${repairLine}`].join(
        '\n',
      ),
    );
  });

  it('ends a failed target with its To-unblock line and shows no output tail', () => {
    const result = targetResult(96, 'failed', {
      progress: failedInImplement,
      outOfIssue: [repairLine],
      blocker: { kind: 'gave-up', at: { kind: 'plan-step', step: 3 } },
    });

    expect(result).toBe(
      [
        '#96 failed',
        summary,
        '',
        ...failedInImplementTable,
        '',
        `- ${repairLine}`,
        '',
        giveUp,
      ].join('\n'),
    );
  });

  it('ends a failed target without a recorded cause with the stage-failed To-unblock line', () => {
    const result = targetResult(96, 'failed', {
      progress: failedInImplement,
      blocker: { kind: 'stage-failed', stage: 'implement' },
    });

    expect(result.split('\n').at(-1)).toBe(
      '**To unblock:** the implement stage failed — fix the cause, then relaunch the lane',
    );
  });

  it("puts a failed prototype's note directly before its To-unblock line", () => {
    const result = targetResult(96, 'failed', {
      progress: failedInImplement,
      prototype: true,
      blocker: { kind: 'gave-up', at: { kind: 'plan-step', step: 3 } },
    });

    expect(result).toBe(
      [
        '#96 failed',
        summary,
        '',
        ...failedInImplementTable,
        '',
        prototypeNote,
        '',
        giveUp,
      ].join('\n'),
    );
  });

  it('ends a done prototype with its note', () => {
    const prototypeSkip: StageStatus = {
      ran: false,
      reason: 'prototypes skip review, fix, and verify',
    };
    const result = targetResult(96, 'done', {
      progress: progressOf({
        review: prototypeSkip,
        fix: prototypeSkip,
        verify: prototypeSkip,
      }),
      prototype: true,
    });

    expect(result.split('\n').slice(-2)).toEqual(['', prototypeNote]);
  });

  it('ends a target skipped after an outside cause with the same To-unblock line', () => {
    const result = targetResult(96, 'skipped', {
      progress: skippedProgress('target skipped: run stopped'),
      blocker: {
        kind: 'outside',
        cause: { kind: 'expired-login', tool: 'claude' },
      },
    });

    expect(result.split('\n').slice(-2)).toEqual(['', expiredLogin]);
  });

  it.each<[string, Blocker, string, string]>([
    ['a stage that gave up', { kind: 'gave-up', at: { kind: 'plan-step', step: 3 } }, 'gave-up', giveUp],
    [
      'an expired agent login',
      { kind: 'outside', cause: { kind: 'expired-login', tool: 'claude' } },
      'agent-login',
      expiredLogin,
    ],
    [
      'a stage failure without a named cause',
      { kind: 'stage-failed', stage: 'implement' },
      'unknown',
      '**To unblock:** the implement stage failed — fix the cause, then relaunch the lane',
    ],
  ])("hands on the cause id of %s that the failed target's To-unblock line names", (_name, blocker, id, line) => {
    const result = targetResult(96, 'failed', { progress: failedInImplement, blocker });

    expect({ id: targetCause('failed', blocker), line: result.split('\n').at(-1) }).toEqual({ id, line });
  });

  it("hands on the outside cause id a skipped target's To-unblock line names", () => {
    const blocker: Blocker = { kind: 'outside', cause: { kind: 'expired-login', tool: 'claude' } };

    expect(targetCause('skipped', blocker)).toBe('agent-login');
  });

  it('hands on no cause id for a done target', () => {
    expect(targetCause('done', { kind: 'gave-up', at: { kind: 'plan-step', step: 3 } })).toBeNull();
  });

  it('hands on no cause id for a target skipped because a target it waits for failed', () => {
    expect(targetCause('skipped', undefined)).toBeNull();
  });

  it('adds no To-unblock line to a target skipped because a target it waits for failed', () => {
    const result = targetResult(96, 'skipped', {
      progress: skippedProgress('target skipped: blocked by #95'),
    });

    expect(result).not.toContain('To unblock:');
  });
});

describe('token reporting in the result', () => {
  let dir: string;
  let previousCwd: string;

  const tokens = (
    inputTokens: number,
    cachedTokens: number,
    outputTokens: number,
  ): TokenCount => ({ inputTokens, cachedTokens, outputTokens });

  const sessions: LaneSession[] = [
    {
      session: 'overnight-session-1',
      usage: {
        mainAgent: tokens(1_000, 500, 100),
        subagents: tokens(58_000, 0, 60),
      },
      peakContext: null,
      agent: 'claude',
      // Local wall-clock times, so the expected cells hold in any time zone.
      startedAt: new Date(2026, 0, 1, 2, 14, 5).toISOString(),
      endedAt: new Date(2026, 0, 1, 3, 1, 47).toISOString(),
      durationMs: 2_862_000,
    },
  ];

  const outcome = (): RunOutcome => ({
    states: new Map([[96, 'done']]),
    usage: new Map([[96, sessions]]),
    progress: new Map(),
    outOfIssue: new Map(),
    yaawnDefects: new Map(),
    installedChanges: new Map(),
    blockers: new Map(),
    prototypes: new Set(),
    lastStages: new Map(),
  });

  beforeEach(() => {
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), 'yaawn-result-'));
    process.chdir(dir);
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  it('always reports the agent, time, and tokens of every stage that ran, with only the session peaks after the table, no per-session token list', () => {
    const result = targetResult(96, 'done', { sessions });

    expect(result).toBe(
      [
        '#96 done',
        '',
        '## Stages',
        '',
        '| Stage      | State  | Agent  | Time                                 | Tokens processed      | Peak context (limit 120K) |',
        '| ---------- | ------ | ------ | ------------------------------------ | --------------------- | ------------------------- |',
        '| implement  | passed | claude | 02:14:05 → 03:01:47 (47m 42s summed) | 59K input, 160 output | not recorded              |',
        '| summarize  | passed | —      | —                                    | —                     | —                         |',
        '| review     | passed | —      | —                                    | —                     | —                         |',
        '| fix        | passed | —      | —                                    | —                     | —                         |',
        '| verify     | passed | —      | —                                    | —                     | —                         |',
        '| lane total | —      | claude | 02:14:05 → 03:01:47 (47m 42s summed) | 59K input, 160 output | not recorded              |',
        '',
        'Peak context per session:',
        '- implement: overnight-session-1 not recorded',
      ].join('\n'),
    );
    expect(result).not.toContain('tokens:');
  });

  const peakedLines = (): string[] =>
    targetResult(96, 'done', {
      sessions: [{ ...sessions[0], peakContext: { tokens: 98_000, kind: 'peak' } }],
    }).split('\n');

  it('names the context limit in the Peak context header of the Stages table', () => {
    const header = peakedLines().find((line) => line.startsWith('| Stage '));

    expect(header).toMatch(/\| Peak context \(limit 120K\) +\|$/);
  });

  it("shows the implement stage's highest peak context and its share of the limit in the Stages row", () => {
    const implement = peakedLines().find((line) => line.startsWith('| implement '));

    expect(implement).toMatch(/\| highest: overnight-session-1 98K \(82% of limit\) +\|$/);
  });

  it("lists an implement session's peak context and its share of the limit on its own line under the Stages table", () => {
    expect(peakedLines()).toContain('- implement: overnight-session-1 98K (82% of limit)');
  });

  it('puts the summary right under the state line and the out-of-issue lines after the tables, with no token list', () => {
    mkdirSync('.yaawn/plans', { recursive: true });
    writeFileSync('.yaawn/plans/yaawn-96-summary.md', '# Summary: #96 — t\n\nOne gist line.\n');
    const result = targetResult(96, 'done', {
      sessions,
      outOfIssue: ['Also repaired outside this issue: lib/a.ts'],
    });
    const lines = result.split('\n');

    expect(lines.slice(0, 2)).toEqual(['#96 done', '# Summary: #96 — t']);
    expect(lines.at(-1)).toBe('- Also repaired outside this issue: lib/a.ts');
    expect(result).not.toContain('tokens:');
  });

  it('returns only the run result line, with no run tokens list', () => {
    expect(runLines(outcome())).toBe('run result: all 1 targets done');
  });

  describe('in a lane that ran two targets', () => {
    const secondTargetSessions: LaneSession[] = [
      {
        session: 'overnight-session-1',
        usage: {
          mainAgent: tokens(1_000, 500, 40),
          subagents: tokens(0, 0, 0),
        },
        peakContext: null,
        agent: 'codex',
        startedAt: new Date(2026, 0, 1, 3, 5, 0).toISOString(),
        endedAt: new Date(2026, 0, 1, 3, 20, 18).toISOString(),
        durationMs: 918_000,
      },
    ];

    const twoTargetOutcome = (): RunOutcome => ({
      ...outcome(),
      states: new Map([
        [96, 'done'],
        [97, 'done'],
      ]),
      usage: new Map([
        [96, sessions],
        [97, secondTargetSessions],
      ]),
      progress: new Map([
        [96, progressOf()],
        [97, progressOf()],
      ]),
    });

    // The cells of every table row whose first cell is the stage, padding
    // trimmed, in the order the result shows them.
    const rowCells = (stage: string): string[][] => {
      reportFinalResult(96, twoTargetOutcome(), 'claude');
      return readFileSync(laneResultPath(96), 'utf-8')
        .split('\n')
        .map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()))
        .filter(([first]) => first === stage);
    };

    beforeEach(() => {
      mkdirSync('.yaawn/plans', { recursive: true });
      vi.spyOn(console, 'log').mockImplementation(() => {});
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    // 60K input, 200 output is the lane's summed usage: main
    // agent 2K input, 140 output plus subagents 58K input, 60 output.
    it("fills each target's lane-total row with every session of the lane", () => {
      const laneTotal = [
        'lane total',
        '—',
        'claude, codex',
        '02:14:05 → 03:20:18 (1h 3m summed)',
        '60K input, 200 output',
        'not recorded',
      ];

      expect(rowCells('lane total')).toEqual([laneTotal, laneTotal]);
    });

    it("keeps each target's stage rows to the target's own sessions", () => {
      expect(rowCells('implement')).toEqual([
        [
          'implement',
          'passed',
          'claude',
          '02:14:05 → 03:01:47 (47m 42s summed)',
          '59K input, 160 output',
          'not recorded',
        ],
        [
          'implement',
          'passed',
          'codex',
          '03:05:00 → 03:20:18 (15m 18s summed)',
          '1K input, 40 output',
          'not recorded',
        ],
      ]);
    });
  });
});

describe('context limit from the settings', () => {
  let previousCwd: string;
  let scratch: string;
  let mainCopy: string;

  const implementSession: LaneSession = {
    session: 'overnight-session-1',
    usage: {
      mainAgent: { inputTokens: 1_000, cachedTokens: 0, outputTokens: 100 },
      subagents: { inputTokens: 0, cachedTokens: 0, outputTokens: 0 },
    },
    peakContext: { tokens: 190_000, kind: 'peak' },
    agent: 'codex',
    startedAt: new Date(2026, 0, 1, 2, 0, 0).toISOString(),
    endedAt: new Date(2026, 0, 1, 2, 10, 0).toISOString(),
    durationMs: 600_000,
  };

  const outcome: RunOutcome = {
    states: new Map([[96, 'done']]),
    usage: new Map([[96, [implementSession]]]),
    progress: new Map([[96, progressOf()]]),
    outOfIssue: new Map(),
    yaawnDefects: new Map(),
    installedChanges: new Map(),
    blockers: new Map(),
    prototypes: new Set(),
    lastStages: new Map(),
  };

  const writeSettings = (settings: Record<string, unknown>): void => {
    writeFileSync(
      path.join(mainCopy, settingsPath),
      JSON.stringify({ agents: everyStage('codex'), ...settings }),
    );
  };

  // The lane result's lines, as the lane writes them.
  const resultLines = (): string[] => {
    reportFinalResult(96, outcome, 'codex');
    return readFileSync(laneResultPath(96), 'utf-8').split('\n');
  };

  const cellsOf = (line: string | undefined): string[] =>
    (line ?? '').split('|').slice(1, -1).map((cell) => cell.trim());

  const lastCell = (lines: string[], first: string): string | undefined =>
    cellsOf(lines.find((line) => line.startsWith(`| ${first} `))).at(-1);

  const implementSessionLine = (lines: string[]): string | undefined =>
    lines.find((line) => line.startsWith('- implement: '));

  beforeEach(() => {
    previousCwd = process.cwd();
    scratch = mkdtempSync(path.join(tmpdir(), 'yaawn-context-limit-'));
    const project = stageAgentsProject(scratch, 'codex');
    mainCopy = project.mainCopy;
    process.chdir(project.laneWorktree);
    mkdirSync('.yaawn/plans', { recursive: true });
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.chdir(previousCwd);
    rmSync(scratch, { recursive: true, force: true });
  });

  it("names the settings' context limit in the Peak context header", () => {
    writeSettings({ contextLimitTokens: 200_000 });

    expect(lastCell(resultLines(), 'Stage')).toBe('Peak context (limit 200K)');
  });

  it("measures each session's share and marks against the settings' context limit", () => {
    writeSettings({ contextLimitTokens: 200_000 });

    expect(implementSessionLine(resultLines())).toBe(
      '- implement: overnight-session-1 190K (95% of limit) · near limit',
    );
  });

  it('measures against 120K when the context limit setting is invalid', () => {
    writeSettings({ contextLimitTokens: 'abc' });

    expect(implementSessionLine(resultLines())).toBe(
      '- implement: overnight-session-1 190K (158% of limit) · over limit',
    );
  });

  it('puts one note line naming the invalid setting right under the last table and its session lines', () => {
    writeSettings({ contextLimitTokens: 'abc' });
    const lines = resultLines();
    const lastSessionLine = lines.findIndex((line) => line.startsWith('- implement: '));

    expect(lines.slice(lastSessionLine + 1, lastSessionLine + 3)).toEqual([
      '',
      'contextLimitTokens in .yaawn/yaawn-settings.json is not a whole number of tokens from 1 (got "abc") — using the default of 120000',
    ]);
  });

  it('adds no note when the settings set no context limit', () => {
    writeSettings({});

    expect(resultLines().join('\n')).not.toContain('contextLimitTokens');
  });
});

describe('out-of-issue lines', () => {
  const listed = ['src/feature.ts', 'docs'];
  const lines = (changed: string[], outOfIssue: string[] = []): string[] =>
    outOfIssueLines({ changed, outOfIssue }, listed);

  it('turns each out-of-issue line of the verdict into one result line', () => {
    expect(
      lines(
        ['src/clock.test.ts'],
        [
          'fixed a test that depended on the system language in src/clock.test.ts',
        ],
      ),
    ).toEqual([
      'Also repaired outside this issue: fixed a test that depended on the system language in src/clock.test.ts',
    ]);
  });

  it('leaves out the installed yaawn files a repair changed: the result lists them on their own', () => {
    expect(lines(['.yaawn/skills/yaawn-a/SKILL.md', 'lib/a.ts'])).toEqual([
      'Also repaired outside this issue: lib/a.ts',
    ]);
  });

  it('leaves out a verdict line about an installed yaawn file the repair changed', () => {
    expect(
      lines(
        ['.yaawn/skills/yaawn-a/SKILL.md'],
        ['fixed a typo in .yaawn/skills/yaawn-a/SKILL.md'],
      ),
    ).toEqual([]);
  });

  it('still names an out-of-scope file that only a left-out verdict line named', () => {
    expect(
      lines(
        ['.yaawn/skills/yaawn-a/SKILL.md', 'lib/a.ts'],
        ['restored .yaawn/skills/yaawn-a/SKILL.md and lib/a.ts'],
      ),
    ).toEqual(['Also repaired outside this issue: lib/a.ts']);
  });

  it('keeps a verdict line that mentions an installed yaawn file the repair did not change', () => {
    expect(
      lines(
        ['lib/a.ts'],
        ['restored lib/a.ts after .yaawn/skills/yaawn-a/SKILL.md broke it'],
      ),
    ).toEqual([
      'Also repaired outside this issue: restored lib/a.ts after .yaawn/skills/yaawn-a/SKILL.md broke it',
    ]);
  });

  it('names the files a repair changed outside Files to Change when no verdict line names them', () => {
    expect(lines(['lib/a.ts', 'lib/b.ts', 'src/feature.ts'])).toEqual([
      'Also repaired outside this issue: lib/a.ts, lib/b.ts',
    ]);
  });

  it('adds no line for files Files to Change lists, also inside a listed directory', () => {
    expect(lines(['src/feature.ts', 'docs/guide.md'])).toEqual([]);
  });

  it('names only the unlisted files no verdict line names', () => {
    expect(lines(['lib/a.ts', 'lib/b.ts'], ['restored lib/a.ts'])).toEqual([
      'Also repaired outside this issue: restored lib/a.ts',
      'Also repaired outside this issue: lib/b.ts',
    ]);
  });

  it('names every unlisted file, also six and more', () => {
    expect(lines(['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8'])).toEqual([
      'Also repaired outside this issue: a1, a2, a3, a4, a5, a6, a7, a8',
    ]);
  });

  it('spreads a long file list over lines of at most 200 characters', () => {
    const files = Array.from(
      { length: 20 },
      (_, index) => `lib/${'x'.repeat(20)}-${index}.ts`,
    );
    const result = lines(files);

    expect(result.length).toBeGreaterThan(1);
    result.forEach((line) => expect(line.length).toBeLessThanOrEqual(200));
    files.forEach((file) =>
      expect(result.some((line) => line.includes(file))).toBe(true),
    );
  });

  it('splits a file name longer than one line over lines of its own', () => {
    const file = `lib/${'y'.repeat(300)}.ts`;
    const result = lines(['lib/a.ts', file]);

    expect(result[0]).toBe('Also repaired outside this issue: lib/a.ts');
    expect(
      result
        .slice(1)
        .map((line) => line.slice('Also repaired outside this issue: '.length))
        .join(''),
    ).toBe(file);
    result.forEach((line) => expect(line.length).toBeLessThanOrEqual(200));
  });

  it('names a file the verdict line mentions only past the cut', () => {
    expect(
      lines(['lib/a.ts'], [`${'x'.repeat(170)} restored lib/a.ts`]),
    ).toEqual([
      `Also repaired outside this issue: ${'x'.repeat(166)}`,
      'Also repaired outside this issue: lib/a.ts',
    ]);
  });

  it('counts only a whole path in a verdict line as naming the file', () => {
    expect(lines(['lib/a.ts'], ['restored lib/a.ts.backup'])).toEqual([
      'Also repaired outside this issue: restored lib/a.ts.backup',
      'Also repaired outside this issue: lib/a.ts',
    ]);
    expect(lines(['lib/a.ts'], ['restored src/lib/a.ts'])).toEqual([
      'Also repaired outside this issue: restored src/lib/a.ts',
      'Also repaired outside this issue: lib/a.ts',
    ]);
  });

  it('counts a path at the end of a sentence as naming the file', () => {
    expect(lines(['lib/a.ts'], ['restored lib/a.ts.'])).toEqual([
      'Also repaired outside this issue: restored lib/a.ts.',
    ]);
  });

  it('keeps agent text one plain line without markdown structure', () => {
    expect(
      lines(
        [],
        ['see ![x](https://e.invalid/p.png) <img src=x> `code` | a | **b**'],
      ),
    ).toEqual([
      'Also repaired outside this issue: see !x(https://e.invalid/p.png) img src=x code a b',
    ]);
  });

  it('strips line breaks and invisible characters from file names', () => {
    expect(lines(['lib/evil\n## Head\u202eing.ts'])).toEqual([
      'Also repaired outside this issue: lib/evil ## Heading.ts',
    ]);
  });

  it('cuts every line to 200 characters', () => {
    expect(lines([], ['x'.repeat(400)])[0]).toHaveLength(200);
  });

  it('drops a verdict line that holds nothing but markdown', () => {
    expect(lines([], ['``**``'])).toEqual([]);
  });
});

describe('out-of-issue lines in the result', () => {
  let dir: string;
  let previousCwd: string;

  beforeEach(() => {
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), 'yaawn-result-'));
    process.chdir(dir);
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  it('lists each distinct line once under the stage table', () => {
    const outOfIssue = [
      'Also repaired outside this issue: a',
      'Also repaired outside this issue: b',
      'Also repaired outside this issue: a',
    ];

    expect(targetResult(96, 'done', { outOfIssue })).toBe(
      [
        '#96 done',
        '',
        ...allPassedTable,
        '',
        '- Also repaired outside this issue: a',
        '- Also repaired outside this issue: b',
      ].join('\n'),
    );
  });

  it('names every repair, also more than ten', () => {
    const outOfIssue = Array.from(
      { length: 12 },
      (_, index) => `Also repaired outside this issue: fix ${index + 1}`,
    );

    expect(
      targetResult(96, 'done', { outOfIssue }).split('\n').slice(-12),
    ).toEqual(outOfIssue.map((line) => `- ${line}`));
  });
});

describe('yaawn defects in the result', () => {
  let dir: string;
  let previousCwd: string;

  beforeEach(() => {
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), 'yaawn-result-'));
    process.chdir(dir);
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  it('lists each distinct defect once, also on a done target', () => {
    const yaawnDefects = [
      { file: '.yaawn/lib/yaawn-a.ts', symptom: 'throws' },
      { file: '.yaawn/lib/yaawn-b.ts', symptom: 'hangs' },
      { file: '.yaawn/lib/yaawn-a.ts', symptom: 'throws' },
    ];

    expect(targetResult(96, 'done', { yaawnDefects })).toBe(
      [
        '#96 done',
        '',
        ...allPassedTable,
        '',
        '**yaawn defects:**',
        '- `.yaawn/lib/yaawn-a.ts` — throws',
        '- `.yaawn/lib/yaawn-b.ts` — hangs',
      ].join('\n'),
    );
  });

  it('escapes file and symptom: no backticks, no line breaks', () => {
    const yaawnDefects = [
      { file: '.yaawn/lib/yaawn-`a`.ts', symptom: 'breaks\n# the `layout`' },
    ];

    expect(targetResult(96, 'done', { yaawnDefects }).split('\n').at(-1)).toBe(
      '- `.yaawn/lib/yaawn-a.ts` — breaks # the layout',
    );
  });
});

describe('installed yaawn files changed in the result', () => {
  let dir: string;
  let previousCwd: string;
  const skill = '.yaawn/skills/yaawn-a/SKILL.md';

  beforeEach(() => {
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), 'yaawn-result-'));
    process.chdir(dir);
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  it('lists each changed file once per stage, after the yaawn defects', () => {
    const result = targetResult(96, 'done', {
      yaawnDefects: [{ file: '.yaawn/lib/yaawn-a.ts', symptom: 'throws' }],
      installedChanges: [
        { kind: 'changed', file: skill, stage: 'implement' },
        { kind: 'changed', file: skill, stage: 'implement' },
        { kind: 'changed', file: skill, stage: 'fix' },
      ],
    });

    expect(result).toBe(
      [
        '#96 done',
        '',
        ...allPassedTable,
        '',
        '**yaawn defects:**',
        '- `.yaawn/lib/yaawn-a.ts` — throws',
        '',
        '**Installed yaawn files changed:**',
        `- \`${skill}\` — implement`,
        `- \`${skill}\` — fix`,
      ].join('\n'),
    );
  });

  it('notes a session whose check was skipped', () => {
    const result = targetResult(96, 'done', {
      installedChanges: [
        { kind: 'unchecked', stage: 'fix', reason: 'git failed\nbadly' },
      ],
    });

    expect(result.split('\n').slice(-2)).toEqual([
      '**Installed yaawn files changed:**',
      '- fix session not checked for installed yaawn file changes: git failed badly',
    ]);
  });

  it('escapes the file name: no backticks, no line breaks', () => {
    const result = targetResult(96, 'done', {
      installedChanges: [
        { kind: 'changed', file: '.yaawn/a`b\nc.md', stage: 'verify' },
      ],
    });

    expect(result.split('\n').at(-1)).toBe('- `.yaawn/ab c.md` — verify');
  });
});

describe('the failure the lane records in its metric', () => {
  let previousCwd: string;
  let scratch: string;

  // The lane runs in its worktree; the main copy's settings assign codex to
  // every stage.
  beforeEach(() => {
    previousCwd = process.cwd();
    scratch = mkdtempSync(path.join(tmpdir(), 'yaawn-lane-failure-'));
    process.chdir(stageAgentsProject(scratch, 'codex').laneWorktree);
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(scratch, { recursive: true, force: true });
  });

  const outcomeOf = (overrides: Partial<RunOutcome> = {}): RunOutcome => ({
    states: new Map([[96, 'failed']]),
    usage: new Map(),
    progress: new Map(),
    outOfIssue: new Map(),
    yaawnDefects: new Map(),
    installedChanges: new Map(),
    blockers: new Map(),
    prototypes: new Set(),
    lastStages: new Map(),
    ...overrides,
  });

  it("names the cause the failed target's To-unblock line names, its stage and the stage's agent", () => {
    const outcome = outcomeOf({
      blockers: new Map([[96, { kind: 'gave-up', at: { kind: 'plan-step', step: 3 } }]]),
      lastStages: new Map([[96, 'implement']]),
    });

    expect(laneFailure(96, outcome)).toEqual({
      cause: 'gave-up',
      stage: 'implement',
      stageAgent: 'codex',
    });
  });

  it('names unknown for a failed target whose result shows no To-unblock line', () => {
    const outcome = outcomeOf({ lastStages: new Map([[96, 'review']]) });

    expect(laneFailure(96, outcome)).toEqual({
      cause: 'unknown',
      stage: 'review',
      stageAgent: 'codex',
    });
  });

  it("names the stop's cause and no stage for a target skipped before any stage", () => {
    const outcome = outcomeOf({
      states: new Map([[96, 'skipped']]),
      blockers: new Map([[96, { kind: 'outside', cause: { kind: 'expired-login', tool: 'gh' } }]]),
    });

    expect(laneFailure(96, outcome)).toEqual({ cause: 'gh-login' });
  });

  it('records no failure for a done target', () => {
    const outcome = outcomeOf({
      states: new Map([[96, 'done']]),
      blockers: new Map([[96, { kind: 'gave-up', at: { kind: 'plan-step', step: 3 } }]]),
      lastStages: new Map([[96, 'verify']]),
    });

    expect(laneFailure(96, outcome)).toBeNull();
  });

  describe('reportFinalResult', () => {
    beforeEach(() => {
      mkdirSync('.yaawn/plans', { recursive: true });
      vi.spyOn(console, 'log').mockImplementation(() => {});
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    const laneFile = (): Record<string, unknown> =>
      JSON.parse(readFileSync(laneMetricsPath(96), 'utf-8')) as Record<string, unknown>;

    it("writes the cause of the lane's To-unblock line, its stage and stage agent into the lane's metrics file", () => {
      const blocker: Blocker = { kind: 'outside', cause: { kind: 'expired-login', tool: 'claude' } };
      reportFinalResult(
        96,
        outcomeOf({ blockers: new Map([[96, blocker]]), lastStages: new Map([[96, 'fix']]) }),
        'vibe',
      );

      expect(laneFile()).toEqual(
        expect.objectContaining({
          state: 'failed',
          cause: targetCause('failed', blocker),
          stage: 'fix',
          stageAgent: 'codex',
        }),
      );
      expect(laneFile().cause).toBe('agent-login');
    });

    it("writes no cause, stage or stage agent into a done lane's metrics file", () => {
      reportFinalResult(
        96,
        outcomeOf({ states: new Map([[96, 'done']]), lastStages: new Map([[96, 'verify']]) }),
        'vibe',
      );

      expect(Object.keys(laneFile()).sort()).toEqual(['agent', 'issue', 'sessions', 'state']);
    });
  });
});
