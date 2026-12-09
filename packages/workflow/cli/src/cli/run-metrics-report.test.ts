import fs from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EXIT_OK } from './index.js';
import {
  limitCheckLines,
  lineWith,
  localMinute,
  METRICS_LOG,
  quittingPicker,
  reportSection,
  runLine,
  usageRunLine,
  usageSession,
} from './run-metrics.test-harness.js';
import { Harness, newHarness, tempDirs } from './run.test-harness.js';

let harness: Harness;

beforeEach(async () => {
  harness = await newHarness();
});

afterEach(async () => {
  await Promise.all(
    tempDirs
      .splice(0)
      .map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

describe('run: metrics statistics and trend', () => {
  it('summarizes the runs by state, token data, peaks and unreadable lines', async () => {
    const lines = [
      'garbage',
      runLine({
        issue: 301,
        sessions: [{ ...usageSession('overnight-session-1', 2000, 500, 100), peakContext: null }],
      }),
      runLine({ issue: 302, state: 'failed', sessions: [{ session: 'overnight-session-1' }] }),
      runLine({
        issue: 303,
        state: 'stopped',
        sessions: [usageSession('overnight-session-1', 1000)],
      }),
      runLine({ issue: 304, sessions: [{ session: 'overnight-session-1' }] }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join('\n')}\n`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stderr).toBe('');
    expect(outcome.stdout).toContain('Runs: 4 (2 done, 1 failed, 1 stopped)');
    expect(outcome.stdout).toContain('Runs with token data: 2');
    expect(outcome.stdout).toContain('Runs with peaks: 1');
    expect(outcome.stdout).toContain('Unreadable lines: 1 (line numbers: yaawn-1.jsonl:1)');
    expect(outcome.stdout).toContain('#301');
    for (const issue of [302, 303, 304]) {
      // The run list names every run once; the trend and the limit check leave these out.
      expect(outcome.stdout.split(`#${issue}`)).toHaveLength(2);
    }
  });

  it('lists at most 10 unreadable line numbers', async () => {
    const lines = [...Array.from({ length: 12 }, () => 'garbage'), usageRunLine(106)];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join('\n')}\n`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    expect(outcome.stdout).toContain(
      `Unreadable lines: 12 (line numbers: ${Array.from({ length: 10 }, (_line, index) => `yaawn-1.jsonl:${String(index + 1)}`).join(', ')} and 2 more)`,
    );
  });

  it('orders the done runs by time and keeps the file order on ties', async () => {
    const lines = [
      usageRunLine(402, { timestamp: '2026-11-03T08:00:00.000Z' }),
      usageRunLine(401, { timestamp: '2026-11-01T08:00:00.000Z' }),
      usageRunLine(403, { timestamp: '2026-11-03T08:00:00.000Z' }),
      usageRunLine(404, {
        timestamp: '2026-11-02T08:00:00.000Z',
        state: 'failed',
        sessions: [{ ...usageSession('overnight-session-1', 2000), peakContext: { tokens: 130000, kind: 'peak' } }],
      }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join('\n')}\n`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    for (const title of ['Total per run:', 'Total per plan step:']) {
      const rows = reportSection(outcome.stdout, title).slice(1);
      expect(rows.map((row) => row.slice(0, '2026-11-01 #401'.length))).toEqual([
        '2026-11-01 #401',
        '2026-11-03 #402',
        '2026-11-03 #403',
      ]);
    }
    // A failed run stays out of the trend but is still checked against the limit: its only rows are
    // the run list row and the limit check row.
    expect(outcome.stdout.split('#404')).toHaveLength(3);
    expect(lineWith(limitCheckLines(outcome.stdout).join('\n'), '#404')).toContain('over limit');
  });

  it.each([
    [1500, '▲ up +50% vs. the average of earlier runs'],
    [500, '▼ down -50% vs. the average of earlier runs'],
    [1050, '→ flat +5% vs. the average of earlier runs'],
    [1100, '→ flat +10% vs. the average of earlier runs'],
  ])('compares a latest run of %i tokens with the earlier average on both lines', async (latest, verdict) => {
    const lines = [1000, 1000, latest].map((tokens, index) =>
      runLine({
        issue: 500 + index,
        timestamp: `2026-11-0${index + 1}T08:00:00.000Z`,
        sessions: [usageSession('overnight-session-1', tokens)],
      }),
    );
    await harness.writeProjectFile(METRICS_LOG, `${lines.join('\n')}\n`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    expect(outcome.stdout).toContain(`Total per run: ${verdict}`);
    expect(outcome.stdout).toContain(`Total per plan step: ${verdict}`);
  });

  it('divides the run total by its plan steps and leaves runs without steps out of that line', async () => {
    const lines = [
      runLine({
        issue: 501,
        timestamp: '2026-11-01T08:00:00.000Z',
        sessions: [
          usageSession('overnight-session-1', 1000),
          usageSession('overnight-session-2', 1000),
          usageSession('overnight-review', 1000),
        ],
      }),
      runLine({
        issue: 502,
        timestamp: '2026-11-02T08:00:00.000Z',
        sessions: [usageSession('run', 4000)],
      }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join('\n')}\n`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    const perRun = reportSection(outcome.stdout, 'Total per run:');
    expect(perRun[0]).toBe('Total per run: ▲ up +33% vs. the average of earlier runs');
    expect(perRun[1]).toMatch(/#501 .* 3k\s+-$/);
    expect(perRun[2]).toMatch(/#502 .* 4k\s+-$/);
    const perStep = reportSection(outcome.stdout, 'Total per plan step:');
    expect(perStep).toHaveLength(2);
    expect(perStep[0]).toBe('Total per plan step: nothing to compare yet');
    expect(perStep[1]).toMatch(/#501 .* 1\.5k\s+-$/);
  });

  it('marks a run with sessions without usage as partial and keeps rows within 80 columns', async () => {
    await harness.writeProjectFile(
      METRICS_LOG,
      `${runLine({
        issue: 601,
        sessions: [
          usageSession('overnight-session-1', 2000, 1000, 1000),
          { session: 'overnight-session-2' },
          { session: 'overnight-review' },
        ],
      })}\n`,
    );

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    const row = reportSection(outcome.stdout, 'Total per run:')[1] ?? '';
    expect(row).toContain('#601');
    expect(row).toMatch(/\s█+░+\s/);
    expect(row).toContain('3k');
    expect(row).toContain('partial, 2 of 3 sessions without usage');
    expect(row.length).toBeLessThanOrEqual(80);
    const stepRow = reportSection(outcome.stdout, 'Total per plan step:')[1] ?? '';
    expect(stepRow).toContain('1.5k');
    expect(stepRow).toContain('partial, 2 of 3 sessions without usage');
  });

  it('draws each trend bar in two parts, input with its cached tokens then output, under the legend █ input  ░ output', async () => {
    await harness.writeProjectFile(
      METRICS_LOG,
      `${runLine({ issue: 602, sessions: [usageSession('overnight-session-1', 2000, 1500, 1000)] })}\n`,
    );

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    const row = reportSection(outcome.stdout, 'Total per run:')[1] ?? '';
    const input = row.match(/█+/)?.[0].length ?? 0;
    const output = row.match(/░+/)?.[0].length ?? 0;
    expect(outcome.stdout.split('\n')).toContain('█ input  ░ output');
    expect(outcome.stdout).not.toContain('▓');
    expect(row).toMatch(/\s█+░+\s/);
    expect(Math.abs(input - 2 * output)).toBeLessThanOrEqual(1);
  });

  it('merges a resumed run into one row of its issue dated by the latest run', async () => {
    const lines = [
      runLine({
        issue: 107,
        branch: 'yaawn/107-slug',
        timestamp: '2026-11-01T08:00:00.000Z',
        sessions: [usageSession('overnight-session-1', 1000)],
      }),
      runLine({
        issue: 108,
        branch: 'yaawn/108-slug',
        timestamp: '2026-11-02T08:00:00.000Z',
        sessions: [usageSession('overnight-session-1', 1000), usageSession('overnight-session-2', 1000)],
      }),
      runLine({
        issue: 108,
        branch: 'yaawn/108-slug',
        timestamp: '2026-11-03T08:00:00.000Z',
        sessions: [usageSession('overnight-session-3', 1000)],
      }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join('\n')}\n`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    const perRun = reportSection(outcome.stdout, 'Total per run:');
    expect(perRun).toHaveLength(3);
    expect(perRun[0]).toBe('Total per run: ▲ up +200% vs. the average of earlier runs');
    expect(perRun[1]).toMatch(/^2026-11-01 #107 .* 1k\s+-$/);
    expect(perRun[2]).toMatch(/^2026-11-03 #108 .* 3k\s+-$/);
    const perStep = reportSection(outcome.stdout, 'Total per plan step:');
    expect(perStep[0]).toBe('Total per plan step: → flat 0% vs. the average of earlier runs');
    expect(perStep[2]).toMatch(/^2026-11-03 #108 .* 1k\s+-$/);
    expect(outcome.stdout).toContain('Runs: 3 (3 done, 0 failed, 0 stopped)');
  });

  it('counts a plan step retried in a resumed run once', async () => {
    const lines = [
      runLine({
        issue: 108,
        branch: 'yaawn/108-slug',
        timestamp: '2026-11-02T08:00:00.000Z',
        sessions: [usageSession('overnight-session-1', 1500), usageSession('overnight-session-2', 1500)],
      }),
      runLine({
        issue: 108,
        branch: 'yaawn/108-slug',
        timestamp: '2026-11-03T08:00:00.000Z',
        sessions: [usageSession('overnight-session-2', 1500), usageSession('overnight-session-3', 1500)],
      }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join('\n')}\n`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    const perRun = reportSection(outcome.stdout, 'Total per run:');
    expect(perRun).toHaveLength(2);
    expect(perRun[1]).toMatch(/#108 .* 6k\s+-$/);
    const perStep = reportSection(outcome.stdout, 'Total per plan step:');
    expect(perStep).toHaveLength(2);
    expect(perStep[1]).toMatch(/#108 .* 2k\s+-$/);
  });

  it("adds the failed and stopped runs before a done run to its issue's row", async () => {
    const lines = [
      runLine({
        issue: 108,
        branch: 'yaawn/108-slug',
        state: 'failed',
        timestamp: '2026-11-01T08:00:00.000Z',
        sessions: [usageSession('overnight-session-1', 2000), { session: 'overnight-session-2' }],
      }),
      runLine({
        issue: 108,
        branch: 'yaawn/108-slug',
        state: 'stopped',
        timestamp: '2026-11-02T08:00:00.000Z',
        sessions: [usageSession('overnight-session-2', 500)],
      }),
      runLine({
        issue: 108,
        branch: 'yaawn/108-slug',
        timestamp: '2026-11-03T08:00:00.000Z',
        sessions: [usageSession('overnight-session-2', 1000)],
      }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join('\n')}\n`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    const perRun = reportSection(outcome.stdout, 'Total per run:');
    expect(perRun).toHaveLength(2);
    expect(perRun[1]).toMatch(/^2026-11-03 #108 .* 3\.5k/);
    expect(perRun[1]).toContain('partial, 1 of 4 sessions without usage');
    expect(reportSection(outcome.stdout, 'Total per plan step:')[1]).toMatch(/#108 .* 1\.8k/);
    expect(outcome.stdout).toContain('Runs: 3 (1 done, 1 failed, 1 stopped)');
  });

  it("shows a failed lane's cause in the run statistics", async () => {
    await harness.writeProjectFile(METRICS_LOG, `${runLine({ state: 'failed', cause: 'agent-outage' })}\n`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    expect(lineWith(outcome.stdout, 'agent service outage')).toMatch(
      /^\s*agent service outage\s+1\s+\d{4}-\d\d-\d\d\s+outside$/,
    );
  });
});

/** Two done runs with token usage and peaks, so every section of the report has rows. */
async function writeTwoPeakRuns(label = 'overnight-session-1'): Promise<void> {
  const lines = [
    runLine({
      issue: 801,
      timestamp: '2026-11-01T08:00:00.000Z',
      sessions: [{ ...usageSession(label, 2000, 1000, 500), peakContext: { tokens: 110000, kind: 'peak' } }],
    }),
    runLine({
      issue: 802,
      timestamp: '2026-11-02T08:00:00.000Z',
      sessions: [
        { ...usageSession('overnight-session-1', 4000, 1000, 500), peakContext: { tokens: 130000, kind: 'peak' } },
      ],
    }),
  ];
  await harness.writeProjectFile(METRICS_LOG, `${lines.join('\n')}\n`);
}

describe('run: metrics output', () => {
  it.each([
    ['an unknown width', undefined, 80],
    ['a wide terminal', 120, 120],
    ['a narrow terminal', 20, 40],
    ['a zero width', 0, 80],
  ])('fits the bars into %s', async (_name, columns, expected) => {
    await writeTwoPeakRuns();

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker, ...(columns === undefined ? {} : { columns }) });

    expect(outcome.code).toBe(EXIT_OK);
    const trendRows = reportSection(outcome.stdout, 'Total per run:').slice(1);
    expect(Math.max(...trendRows.map((row) => row.length))).toBe(expected);
    const sessionRows = limitCheckLines(outcome.stdout);
    expect(sessionRows).toHaveLength(2);
    for (const row of sessionRows) {
      expect(row).toMatch(/^#80\d \d{4}-\d\d-\d\d \d\d:\d\d \S/);
    }
    for (const row of [...trendRows, ...sessionRows]) {
      expect(row.length).toBeLessThanOrEqual(expected);
    }
  });

  it.each([
    ['a colour terminal', { colors: true }, true],
    ['NO_COLOR', { colors: true, env: { NO_COLOR: '1' } }, false],
    ['a terminal without colours', { colors: false }, false],
    ['a stdout of unknown colour support', {}, false],
  ])('colours the report only for %s and keeps the text markers', async (_name, script, colored) => {
    await writeTwoPeakRuns();

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker, ...script });

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stdout.includes('\u001b')).toBe(colored);
    expect(outcome.stdout).toContain('over limit');
    expect(outcome.stdout).toContain('Peak context vs. limit of 120k tokens');
  });

  it('names a retried perspective session in the limit check as the session it ran again', async () => {
    await writeTwoPeakRuns('review-security-c1-2 retry 1');

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker, columns: 120 });

    const row = lineWith(limitCheckLines(outcome.stdout).join('\n'), '#801');
    expect(row).toContain('Security & privacy review, cycle 1, part 2');
    expect(row).not.toContain('retry');
  });

  it('prints a session label with escape sequences sanitized and shortened to fit the width', async () => {
    await writeTwoPeakRuns(`evil\u001b]0;pwned\u0007\u001b[31m${'x'.repeat(200)}\nnext`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_OK);
    // eslint-disable-next-line no-control-regex -- the report must contain no control characters
    expect(outcome.stdout).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/);
    const row = lineWith(outcome.stdout, 'evilxxx');
    expect(row).toContain('110k');
    expect(row.length).toBeLessThanOrEqual(80);
  });
});

/** A failed implement run logged at the given time with the given fields. */
function failedLane(timestamp: string, fields: Readonly<Record<string, unknown>> = {}): string {
  return runLine({ timestamp, state: 'failed', ...fields });
}

/** The local date of an ISO timestamp as YYYY-MM-DD. */
function localDateOf(timestamp: string): string {
  return localMinute(timestamp).slice(0, 'YYYY-MM-DD'.length);
}

/** The lines of the failure causes block after its "Failed lanes:" line, up to the run list. */
function causeLines(stdout: string): readonly string[] {
  const lines = stdout.split('\n');
  const start = lines.findIndex((line) => line.startsWith('Failed lanes:'));
  expect(start).toBeGreaterThanOrEqual(0);
  const end = lines.findIndex((line, index) => index > start && !line.startsWith(' '));
  return lines.slice(start + 1, end === -1 ? undefined : end);
}

/** The cause rows of the failure causes block, each split into its name, count, latest date and mark. */
function causeRows(stdout: string): readonly (readonly string[])[] {
  return causeLines(stdout)
    .filter((line) => /^ {2}\S/.test(line))
    .map((line) => line.trim().split(/\s{2,}/));
}

describe('run: metrics failure causes', () => {
  it('lists each cause with its failed lanes, latest failure and mark, most frequent first', async () => {
    const lines = [
      failedLane('2026-11-01T12:00:00.000Z', { cause: 'gh-login' }),
      failedLane('2026-11-04T12:00:00.000Z', { cause: 'gh-login' }),
      failedLane('2026-11-02T12:00:00.000Z', { cause: 'gave-up' }),
      failedLane('2026-11-03T12:00:00.000Z', { cause: 'disk-full' }),
      failedLane('2026-11-03T12:00:00.000Z', { cause: 'blocked-step' }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join('\n')}\n`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stdout).toContain('Failed lanes: 5');
    expect(causeRows(outcome.stdout)).toEqual([
      ['expired gh login', '2', localDateOf('2026-11-04T12:00:00.000Z'), 'outside'],
      ['blocked step', '1', localDateOf('2026-11-03T12:00:00.000Z'), 'inside'],
      ['full disk', '1', localDateOf('2026-11-03T12:00:00.000Z'), 'outside'],
      ['gave up', '1', localDateOf('2026-11-02T12:00:00.000Z'), 'inside'],
    ]);
  });

  it('counts a lane without a cause as not recorded and a bad or unlisted cause as unknown, never printing the id', async () => {
    const lines = [
      failedLane('2026-11-01T12:00:00.000Z'),
      failedLane('2026-11-02T12:00:00.000Z', { cause: 'unknown' }),
      failedLane('2026-11-02T12:00:00.000Z', { cause: 'no-such-cause' }),
      failedLane('2026-11-02T12:00:00.000Z', { cause: 42 }),
      failedLane('2026-11-03T12:00:00.000Z', { cause: '' }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join('\n')}\n`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stdout).toContain('Runs: 5 (0 done, 5 failed, 0 stopped)');
    expect(causeRows(outcome.stdout)).toEqual([
      ['cause unknown', '4', localDateOf('2026-11-03T12:00:00.000Z'), '-'],
      ['cause not recorded', '1', localDateOf('2026-11-01T12:00:00.000Z'), '-'],
    ]);
    expect(outcome.stdout).not.toContain('no-such-cause');
  });

  it('counts only failed implement lines, so the cause counts add up to the failed lanes', async () => {
    const lines = [
      failedLane('2026-11-01T12:00:00.000Z', { cause: 'main-conflict' }),
      failedLane('2026-11-01T12:00:00.000Z', { cause: 'gave-up' }),
      failedLane('2026-11-01T12:00:00.000Z', { step: 'design', cause: 'gave-up' }),
      failedLane('2026-11-01T12:00:00.000Z', { step: 'verify', cause: 'gave-up' }),
      runLine({ state: 'done', cause: 'gave-up' }),
      runLine({ state: 'stopped', stage: 'review', cause: 'gave-up' }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join('\n')}\n`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stdout).toContain('Failed lanes: 2');
    const rows = causeRows(outcome.stdout);
    expect(rows.map(([name, count]) => [name, count])).toEqual([
      ['gave up', '1'],
      ['unresolvable conflict with main', '1'],
    ]);
    expect(rows.reduce((sum, [, count]) => sum + Number(count), 0)).toBe(2);
  });

  it("prints each cause's failed lanes per stage agent under its row, none when no line names one", async () => {
    const day = '2026-11-01T12:00:00.000Z';
    const lines = [
      failedLane(day, { cause: 'agent-outage', stage: 'implement', stageAgent: 'claude' }),
      failedLane(day, { cause: 'agent-outage', stage: 'review', stageAgent: 'codex' }),
      failedLane(day, { cause: 'agent-outage', stage: 'fix', stageAgent: 'claude' }),
      failedLane(day, { cause: 'agent-outage' }),
      failedLane(day, { cause: 'gave-up', stage: 'bogus', stageAgent: '' }),
      failedLane(day, { cause: 'disk-full', stage: 42, stageAgent: 'co\u001b[31mdex\u0007' }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join('\n')}\n`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stdout).toContain('Runs: 6 (0 done, 6 failed, 0 stopped)');
    const causeNamesAndAgents = causeLines(outcome.stdout).map((line) =>
      /^ {2}\S/.test(line) ? `  ${line.trim().split(/\s{2,}/)[0] ?? ''}` : line.trimEnd(),
    );
    expect(causeNamesAndAgents).toEqual([
      '  agent service outage',
      '    claude 2 · codex 1',
      '  full disk',
      '    codex 1',
      '  gave up',
    ]);
    // eslint-disable-next-line no-control-regex -- the report must contain no control characters
    expect(outcome.stdout).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/);
  });

  it('fits every row into 40 columns, shortening the cause name before the count, date or mark', async () => {
    const lines = [
      ...Array.from({ length: 10 }, () =>
        failedLane('2026-11-02T12:00:00.000Z', { cause: 'main-conflict', stageAgent: 'claude' }),
      ),
      failedLane('2026-11-01T12:00:00.000Z', { cause: 'agent-outage', stageAgent: 'x'.repeat(100) }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join('\n')}\n`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker, columns: 40 });

    expect(outcome.code).toBe(EXIT_OK);
    for (const line of causeLines(outcome.stdout)) {
      expect(Array.from(line).length).toBeLessThanOrEqual(40);
    }
    const [conflict, outage] = causeRows(outcome.stdout);
    expect(conflict?.[0]).toMatch(/^unresolvable.*…$/);
    expect(conflict?.slice(1)).toEqual(['10', localDateOf('2026-11-02T12:00:00.000Z'), 'inside']);
    expect(outage?.slice(1)).toEqual(['1', localDateOf('2026-11-01T12:00:00.000Z'), 'outside']);
  });

  it('wraps the per-agent counts onto indented lines within 40 columns, shortening only a too-long agent name', async () => {
    const day = '2026-11-01T12:00:00.000Z';
    const stageAgents = ['claude', 'claude', 'claude', 'codex', 'codex', 'gemini', 'opencode', 'y'.repeat(60)];
    const lines = stageAgents.map((stageAgent) => failedLane(day, { cause: 'agent-outage', stageAgent }));
    await harness.writeProjectFile(METRICS_LOG, `${lines.join('\n')}\n`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker, columns: 40 });

    expect(causeLines(outcome.stdout).filter((line) => line.startsWith('    '))).toEqual([
      '    claude 3 · codex 2 · gemini 1',
      '    opencode 1',
      `    ${'y'.repeat(33)}… 1`,
    ]);
  });

  it('orders causes tied on failed lanes and latest failure by their displayed name', async () => {
    const day = '2026-11-01T12:00:00.000Z';
    const lines = [
      failedLane(day, { cause: 'disk-full' }),
      failedLane(day, { cause: 'gh-login' }),
      failedLane(day),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join('\n')}\n`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    expect(causeRows(outcome.stdout).map(([name]) => name)).toEqual([
      'cause not recorded',
      'expired gh login',
      'full disk',
    ]);
  });
});

/** One session of a run, named by its label and run by the given agent. */
function agentSession(label: string, agent: string): Readonly<Record<string, unknown>> {
  return { session: label, agent };
}

/** The lines of the agent comparison after its sub-header, up to the run list. */
function agentLines(stdout: string): readonly string[] {
  const lines = stdout.split('\n');
  const start = lines.findIndex((line) => line.startsWith('Agent comparison'));
  expect(start).toBeGreaterThanOrEqual(0);
  const end = lines.findIndex((line, index) => index > start && !line.startsWith(' '));
  return lines.slice(start + 1, end === -1 ? undefined : end);
}

/** The rows of the agent comparison, each split into its agent, failed/ran stages and failure share. */
function agentRows(stdout: string): readonly (readonly string[])[] {
  return agentLines(stdout).map((line) => line.trim().split(/\s{2,}/));
}

describe('run: metrics agent comparison', () => {
  it('blames an agent only for causes inside the project and its own login or outage, highest share first', async () => {
    const day = '2026-11-01T12:00:00.000Z';
    const lines = [
      failedLane(day, {
        cause: 'gh-login',
        stage: 'implement',
        stageAgent: 'claude',
        sessions: [agentSession('overnight-session-1', 'claude')],
      }),
      failedLane(day, {
        cause: 'disk-full',
        stage: 'review',
        stageAgent: 'claude',
        sessions: [agentSession('review-1', 'claude')],
      }),
      failedLane(day, {
        cause: 'github-outage',
        stage: 'fix',
        stageAgent: 'codex',
        sessions: [agentSession('fix-session-blocking', 'codex')],
      }),
      failedLane(day, {
        cause: 'unknown',
        stage: 'implement',
        stageAgent: 'codex',
        sessions: [agentSession('overnight-session-1', 'codex')],
      }),
      failedLane(day, {
        cause: 'agent-login',
        stage: 'review',
        stageAgent: 'codex',
        sessions: [agentSession('overnight-session-1', 'claude'), agentSession('review-1', 'codex')],
      }),
      failedLane(day, {
        cause: 'agent-outage',
        stage: 'implement',
        stageAgent: 'claude',
        sessions: [agentSession('overnight-session-1', 'claude')],
      }),
      failedLane(day, {
        cause: 'gave-up',
        stage: 'verify',
        stageAgent: 'claude',
        sessions: [agentSession('verify-fix-1', 'claude')],
      }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join('\n')}\n`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    expect(agentRows(outcome.stdout)).toEqual([
      ['claude', '2/5', '40%'],
      ['codex', '1/3', '33%'],
    ]);
  });

  it('counts a stage once per run for each agent its sessions name, retries included, over done and stopped runs', async () => {
    const lines = [
      runLine({
        sessions: [
          agentSession('overnight-session-1', 'claude'),
          agentSession('overnight-session-2', 'claude'),
          agentSession('overnight-session-2 retry 1', 'claude'),
          agentSession('summarize', 'claude'),
          agentSession('review-1', 'codex'),
          agentSession('review-2', 'codex'),
        ],
      }),
      runLine({
        state: 'stopped',
        stage: 'fix',
        sessions: [
          agentSession('fix-session-blocking', 'codex'),
          agentSession('fix-session-non-blocking', 'codex'),
          agentSession('custom-label', 'claude'),
        ],
      }),
      runLine({ step: 'design', sessions: [agentSession('design', 'codex')] }),
      failedLane('2026-11-01T12:00:00.000Z', {
        cause: 'gave-up',
        stage: 'summarize',
        stageAgent: 'claude',
        sessions: [agentSession('summarize', 'claude')],
      }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join('\n')}\n`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    expect(agentRows(outcome.stdout)).toEqual([
      ['claude', '1/3', '33%'],
      ['codex', '0/2', '0%'],
    ]);
  });

  it('counts a failed stage that ran no session for its stage agent', async () => {
    const lines = [
      failedLane('2026-11-01T12:00:00.000Z', {
        cause: 'main-conflict',
        stage: 'verify',
        stageAgent: 'codex',
        sessions: [agentSession('overnight-session-1', 'claude')],
      }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join('\n')}\n`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    expect(agentRows(outcome.stdout)).toEqual([
      ['codex', '1/1', '100%'],
      ['claude', '0/1', '0%'],
    ]);
  });

  it('counts conflict and repair-review sessions, retries included, for the stage their label names', async () => {
    const lines = [
      runLine({
        sessions: [
          agentSession('overnight-session-1', 'claude'),
          agentSession('implement-conflict-1', 'codex'),
          agentSession('fix-repair-review', 'codex'),
          agentSession('verify-conflict-1 retry 1', 'gemini'),
          agentSession('review-conflict-1', 'opencode'),
        ],
      }),
      failedLane('2026-11-01T12:00:00.000Z', {
        cause: 'gave-up',
        stage: 'verify',
        stageAgent: 'gemini',
        sessions: [agentSession('verify-repair-review', 'gemini')],
      }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join('\n')}\n`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    expect(agentRows(outcome.stdout)).toEqual([
      ['gemini', '1/2', '50%'],
      ['claude', '0/1', '0%'],
      ['codex', '0/2', '0%'],
    ]);
  });

  it('credits a failed stage to the agent its sessions name, never to a stage agent that ran no session in it', async () => {
    const lines = [
      failedLane('2026-11-01T12:00:00.000Z', {
        cause: 'gave-up',
        stage: 'review',
        stageAgent: 'codex',
        sessions: [agentSession('overnight-session-1', 'claude'), agentSession('review-1', 'claude')],
      }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join('\n')}\n`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    expect(agentRows(outcome.stdout)).toEqual([['claude', '0/2', '0%']]);
  });

  it('counts a failed lane whose stage is not known as no stage ran and no failure for its stage agent', async () => {
    const lines = [
      failedLane('2026-11-01T12:00:00.000Z', {
        cause: 'gave-up',
        stage: 'bogus',
        stageAgent: 'codex',
        sessions: [agentSession('overnight-session-1', 'claude')],
      }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join('\n')}\n`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    expect(agentRows(outcome.stdout)).toEqual([['claude', '0/1', '0%']]);
  });

  it('counts the sessions of an older run that names no agent for no agent', async () => {
    const lines = [
      runLine({ sessions: [usageSession('overnight-session-1', 1000)] }),
      failedLane('2026-11-01T12:00:00.000Z', {
        cause: 'gave-up',
        stage: 'implement',
        stageAgent: 'claude',
        sessions: [agentSession('overnight-session-1', 'claude')],
      }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join('\n')}\n`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    expect(agentRows(outcome.stdout)).toEqual([['claude', '1/1', '100%']]);
  });

  it('says in one line that no lane has failed instead of the cause table and the agent comparison', async () => {
    const lines = [
      // A done lane with token data, so the report shows its statistics; a failed design step is no lane.
      runLine({ sessions: [{ ...usageSession('overnight-session-1', 1000), agent: 'claude' }] }),
      failedLane('2026-11-01T12:00:00.000Z', { step: 'design', cause: 'gave-up' }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join('\n')}\n`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    const statistics = outcome.stdout.split('\n').filter((line) => /lane|Failure causes|Agent comparison/.test(line));
    expect(statistics).toEqual(['No lane has failed.']);
  });

  it('fits every agent row into 40 columns, shortening the agent name before the counts or the share', async () => {
    const lines = [
      failedLane('2026-11-01T12:00:00.000Z', {
        cause: 'agent-login',
        stage: 'implement',
        stageAgent: 'x'.repeat(100),
        sessions: [agentSession('overnight-session-1', 'x'.repeat(100))],
      }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join('\n')}\n`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker, columns: 40 });

    expect(agentLines(outcome.stdout).map((line) => [Array.from(line).length, ...line.trim().split(/\s{2,}/).slice(1)])).toEqual([
      [40, '1/1', '100%'],
    ]);
  });
});

describe('run: metrics review perspectives', () => {
  const turn = (perspective: string, cycle: number, state: string, counts: readonly number[]): Readonly<Record<string, unknown>> => {
    const [blocking, nonBlocking, applied, rejected] = counts;
    return { cycle, perspective, state, blocking, nonBlocking, applied, rejected };
  };
  const review = (turns: readonly unknown[]): Readonly<Record<string, unknown>> => ({
    cycles: 2,
    cyclesRun: 2,
    ending: 'clean',
    parts: 1,
    switchedOff: [],
    turns,
  });
  const timedSession = (label: string, inputTokens: number, durationMs: number): Readonly<Record<string, unknown>> => ({
    ...usageSession(label, inputTokens),
    durationMs,
  });

  it("prints each perspective's sessions and findings and the findings per cycle right after the run statistics", async () => {
    const lines = [
      runLine({
        issue: 610,
        timestamp: '2026-11-01T08:00:00.000Z',
        review: review([
          turn('correctness', 1, 'reviewed', [2, 3, 4, 1]),
          turn('api', 1, 'nothing to judge', [0, 0, 0, 0]),
          turn('correctness', 2, 'reviewed', [0, 1, 1, 0]),
          // A sat-out turn never ran the perspective, so it is not one of its turns.
          turn('api', 2, 'sat out', [0, 0, 0, 0]),
        ]),
        sessions: [
          timedSession('overnight-session-1', 9000, 600_000),
          timedSession('review-correctness-c1-1', 1500, 60_000),
          timedSession('fix-correctness-c1-blocking', 800, 30_000),
          { session: 'fix-correctness-c1-blocking retry 1', usage: null, durationMs: 10_000 },
          { session: 'review-security-c1-1', usage: null, durationMs: 120_000 },
          timedSession('review-api-c1-whole', 200, 5_000),
        ],
      }),
      runLine({
        issue: 611,
        timestamp: '2026-11-02T08:00:00.000Z',
        review: review([turn('api', 1, 'reviewed', [0, 2, 1, 1])]),
        sessions: [timedSession('review-correctness-c1-1', 300, 15_000), timedSession('review-api-c1-1', 100, 1_000)],
      }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join('\n')}\n`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker, columns: 120 });

    const section = reportSection(outcome.stdout, 'Review perspectives');
    const order = ['Run statistics', 'Review perspectives', 'Tokens processed per finished run'].map((title) =>
      outcome.stdout.indexOf(title),
    );
    expect({ section, order: order.every((at, index) => at >= 0 && at > (order[index - 1] ?? -1)) }).toEqual({
      section: [
        'Review perspectives (runs with review numbers: 2)',
        '  Correctness & robustness',
        '    review 1.8k tokens processed, 1m · fix 800 (partial) tokens processed, 40s',
        '    raised 2 blocking, 4 non-blocking · applied 5 · rejected 1',
        '  Security & privacy',
        '    review - tokens processed, 2m · fix - tokens processed, -',
        '    raised 0 blocking, 0 non-blocking · applied 0 · rejected 0',
        '  API & contract design',
        '    review 300 tokens processed, 6s · fix - tokens processed, -',
        '    raised 0 blocking, 2 non-blocking · applied 1 · rejected 1 · nothing to judge in 1 of 2 turns',
        '  Performance & scalability',
        '    review - tokens processed, - · fix - tokens processed, -',
        '    raised 0 blocking, 0 non-blocking · applied 0 · rejected 0 · nothing to judge in 0 of 0 turns',
        '  Accessibility',
        '    review - tokens processed, - · fix - tokens processed, -',
        '    raised 0 blocking, 0 non-blocking · applied 0 · rejected 0 · nothing to judge in 0 of 0 turns',
        '  Maintainability & clean code',
        '    review - tokens processed, - · fix - tokens processed, -',
        '    raised 0 blocking, 0 non-blocking · applied 0 · rejected 0',
        '  Findings raised per cycle',
        '    cycle 1: 2 blocking, 5 non-blocking',
        '    cycle 2: 0 blocking, 1 non-blocking',
      ],
      order: true,
    });
  });

  it("shows the tokens of a perspective's sessions on a line that carries no review object", async () => {
    await harness.writeProjectFile(
      METRICS_LOG,
      `${runLine({ issue: 613, sessions: [timedSession('review-security-c1-1 retry 1', 1200, 90_000)] })}\n`,
    );

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker, columns: 120 });

    expect(reportSection(outcome.stdout, 'Review perspectives').slice(0, 5)).toEqual([
      'Review perspectives (runs with review numbers: 0)',
      '  Correctness & robustness',
      '    review - tokens processed, - · fix - tokens processed, -',
      '    raised 0 blocking, 0 non-blocking · applied 0 · rejected 0',
      '  Security & privacy',
    ]);
    expect(lineWith(outcome.stdout, 'review 1.2k tokens processed')).toBe('    review 1.2k tokens processed, 1m · fix - tokens processed, -');
  });

  it("says in one line that no run has perspective numbers when no line carries a review object or a perspective's session", async () => {
    await harness.writeProjectFile(
      METRICS_LOG,
      `${runLine({ issue: 612, sessions: [usageSession('review-1', 1000), usageSession('fix-session-blocking', 500)] })}\n`,
    );

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    expect({
      none: outcome.stdout.split('No run has review perspective numbers yet.').length - 1,
      title: outcome.stdout.includes('Review perspectives ('),
    }).toEqual({ none: 1, title: false });
  });
});
