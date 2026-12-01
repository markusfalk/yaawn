import fs from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EXIT_ERROR, EXIT_OK } from './index.js';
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

const PROJECT_SETTINGS = '.yaawn/yaawn-settings.json';

/** A logged session with the given label and peak context, without token usage. */
function peakSession(label: string, peakContext: unknown): Readonly<Record<string, unknown>> {
  return { session: label, peakContext };
}

describe('run: metrics limit check', () => {
  it('lists only the sessions near or over the default limit of 120k tokens, each with its issue, run time and name', async () => {
    const lines = [
      runLine({
        issue: 701,
        timestamp: '2026-11-01T08:00:00.000Z',
        sessions: [
          peakSession('overnight-session-1', { tokens: 130000, kind: 'peak' }),
          peakSession('review-1', { tokens: 110000, kind: 'peak' }),
          peakSession('overnight-session-2', { tokens: 30000, kind: 'lastTurn' }),
          peakSession('fix-session-blocking', { tokens: 125000, kind: 'lastTurn' }),
          { ...usageSession('summarize', 500000), peakContext: null },
          peakSession('session-malformed', { tokens: 'a lot', kind: 'peak' }),
          peakSession('session-kind', { tokens: 500000, kind: 'guess' }),
          usageSession('session-missing', 400000),
        ],
      }),
      runLine({
        issue: 702,
        state: 'stopped',
        timestamp: '2026-11-02T08:00:00.000Z',
        sessions: [peakSession('overnight-session-3', { tokens: 107999, kind: 'peak' })],
      }),
      runLine({
        issue: 703,
        state: 'failed',
        timestamp: '2026-11-03T08:00:00.000Z',
        sessions: [usageSession('session-pre-peak', 900000)],
      }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join('\n')}\n`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker, columns: 120 });

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stderr).toBe('');
    expect(outcome.stdout).toContain('Peak context vs. limit of 120k tokens');
    expect(outcome.stdout).toContain('Runs without recorded peaks left out: 1');
    const rows = limitCheckLines(outcome.stdout);
    const run = `#701 ${localMinute('2026-11-01T08:00:00.000Z')}`;
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatch(new RegExp(`^${run} plan step 1 +█+│█+ +130k over limit$`));
    expect(rows[1]).toMatch(new RegExp(`^${run} review 1 +█+ *│ +110k ≥ 90 %$`));
    expect(rows[2]).toMatch(new RegExp(`^${run} fix blocking findings █+│█+ +125k last turn, not peak, over limit$`));
    for (const left of ['plan step 2', 'plan step 3', 'summary', 'session-']) {
      expect(outcome.stdout).not.toContain(left);
    }
    // The only "not recorded" is the cause row of the failed lane #703, which logged no cause; no session says so.
    expect(outcome.stdout.split('\n').filter((line) => line.includes('not recorded'))).toEqual([
      expect.stringMatching(/^ {2}cause not recorded {2}/),
    ]);
    // Runs without recorded peaks are named only in the run list of the statistics, never below it.
    for (const issue of ['#702', '#703']) {
      expect(outcome.stdout.split(issue)).toHaveLength(2);
    }
    for (const row of outcome.stdout.split('\n')) {
      expect(row.length).toBeLessThanOrEqual(120);
    }
  });

  it("lists the newest run first and each run's sessions in their order, a run without issue named so", async () => {
    const over = (label: string): Readonly<Record<string, unknown>> => ({
      ...usageSession(label, 1000),
      peakContext: { tokens: 130000, kind: 'peak' },
    });
    const lines = [
      runLine({ issue: 711, timestamp: '2026-11-01T08:00:00.000Z', sessions: [over('overnight-session-2'), over('overnight-session-1')] }),
      runLine({ issue: 712, timestamp: '2026-11-03T08:00:00.000Z', sessions: [over('review-1')] }),
      runLine({ issue: undefined, timestamp: '2026-11-02T08:00:00.000Z', state: 'failed', sessions: [over('summarize')] }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join('\n')}\n`);
    const messages = harness.messages();

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_OK);
    expect(limitCheckLines(outcome.stdout).map((row) => row.replace(/ +█.*$/, ''))).toEqual([
      `#712     ${localMinute('2026-11-03T08:00:00.000Z')} review 1`,
      `${messages.metricsNoIssue} ${localMinute('2026-11-02T08:00:00.000Z')} summary`,
      `#711     ${localMinute('2026-11-01T08:00:00.000Z')} plan step 2`,
      `#711     ${localMinute('2026-11-01T08:00:00.000Z')} plan step 1`,
    ]);
  });

  it.each([
    ['every session stayed below 90 % of the limit', { tokens: 107999, kind: 'peak' }, 'metricsLimitAllBelow'],
    ['no run has recorded peaks', undefined, 'metricsLimitNone'],
  ] as const)('says so in one line when %s', async (_name, peakContext, key) => {
    await harness.writeProjectFile(
      METRICS_LOG,
      `${runLine({ issue: 751, sessions: [{ ...usageSession('overnight-session-1', 1000), peakContext }] })}\n`,
    );
    const messages = harness.messages();

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_OK);
    const lines = outcome.stdout.split('\n');
    const title = lines.findIndex((line) => line.startsWith('Peak context vs. limit'));
    expect(lines.slice(title + 3, title + 5)).toEqual([messages[key], '']);
    expect(outcome.stdout).not.toContain('plan step 1');
  });

  it('scales the bars to the largest peak and ticks the limit at the same column', async () => {
    await harness.writeProjectFile(
      METRICS_LOG,
      `${runLine({
        issue: 711,
        sessions: [
          { ...usageSession('session-double', 1000), peakContext: { tokens: 240000, kind: 'peak' } },
          peakSession('session-at-limit', { tokens: 120000, kind: 'peak' }),
        ],
      })}\n`,
    );

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_OK);
    const double = lineWith(outcome.stdout, 'session-double');
    const atLimit = lineWith(outcome.stdout, 'session-at-limit');
    const tick = atLimit.indexOf('│');
    expect(tick).toBeGreaterThan(0);
    expect(double.indexOf('│')).toBe(tick);
    expect(atLimit).toMatch(/█│/);
    const filled = (row: string): number => [...row].filter((char) => char === '█').length;
    expect(Math.abs(filled(double) - 2 * filled(atLimit))).toBeLessThanOrEqual(1);
  });

  it.each([
    ['red over the limit', 130000, '\u001b[31m'],
    ['orange at the limit', 120000, '\u001b[38;2;255;135;0m'],
    ['orange at 90 % of the limit', 108000, '\u001b[38;2;255;135;0m'],
  ])('colours the peak bar %s', async (_name, tokens, colour) => {
    await harness.writeProjectFile(
      METRICS_LOG,
      `${runLine({ issue: 741, sessions: [{ ...usageSession('session-peak', 1000), peakContext: { tokens, kind: 'peak' } }] })}\n`,
    );

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker, colors: true });

    expect(outcome.code).toBe(EXIT_OK);
    const row = lineWith(outcome.stdout, 'session-peak');
    expect(row).toContain(`${colour}█`);
    // eslint-disable-next-line no-control-regex -- counts the colour codes in front of bar cells
    expect(row.match(/\u001b\[(?:31|38;2;[\d;]+)m█/g)).toHaveLength(1);
  });

  it('keeps every trend bar in the brand colour, totals over or near the limit included', async () => {
    const lines = [
      runLine({ issue: 901, timestamp: '2026-11-01T08:00:00.000Z', sessions: [usageSession('summarize', 130000)] }),
      runLine({ issue: 902, timestamp: '2026-11-02T08:00:00.000Z', sessions: [usageSession('summarize', 110000)] }),
      runLine({ issue: 903, timestamp: '2026-11-03T08:00:00.000Z', sessions: [usageSession('summarize', 30000)] }),
    ];
    await harness.writeProjectFile(METRICS_LOG, `${lines.join('\n')}\n`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker, colors: true });

    expect(outcome.code).toBe(EXIT_OK);
    const rows = reportSection(outcome.stdout, 'Total per run:');
    const rowOf = (issue: string): string => rows.find((row) => row.includes(issue)) ?? '';
    for (const issue of ['#901', '#902', '#903']) {
      expect(rowOf(issue)).toContain('\u001b[38;2;0;150;255m█');
      expect(rowOf(issue)).not.toContain('\u001b[31m');
      expect(rowOf(issue)).not.toContain('\u001b[38;2;255;135;0m');
    }
  });

  it('colours no peak bar without a colour palette, the markers still telling over and near', async () => {
    await harness.writeProjectFile(
      METRICS_LOG,
      `${runLine({
        issue: 742,
        sessions: [
          { ...usageSession('session-over', 1000), peakContext: { tokens: 130000, kind: 'peak' } },
          peakSession('session-near', { tokens: 110000, kind: 'peak' }),
        ],
      })}\n`,
    );

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker, colors: true, env: { NO_COLOR: '1' } });

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stdout).not.toContain('\u001b');
    expect(lineWith(outcome.stdout, 'session-over')).toContain('over limit');
    expect(lineWith(outcome.stdout, 'session-near')).toContain('≥ 90 %');
  });

  it('checks the peaks against the contextLimitTokens of the project settings', async () => {
    await harness.writeProjectFile(PROJECT_SETTINGS, JSON.stringify({ contextLimitTokens: 50000 }));
    await harness.writeProjectFile(
      METRICS_LOG,
      `${runLine({
        issue: 721,
        sessions: [
          { ...usageSession('session-near', 1000), peakContext: { tokens: 48000, kind: 'peak' } },
          peakSession('session-over', { tokens: 60000, kind: 'peak' }),
        ],
      })}\n`,
    );

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stdout).toContain('Peak context vs. limit of 50k tokens');
    expect(lineWith(outcome.stdout, 'session-near')).toContain('≥ 90 %');
    expect(lineWith(outcome.stdout, 'session-over')).toContain('over limit');
  });

  it.each([
    ['a string limit', JSON.stringify({ contextLimitTokens: '120000' }), 'contextLimitTokens'],
    ['a zero limit', JSON.stringify({ contextLimitTokens: 0 }), 'contextLimitTokens'],
    ['a decimal limit', JSON.stringify({ contextLimitTokens: 1.5 }), 'contextLimitTokens'],
    ['invalid JSON', '{ contextLimitTokens: ', 'yaawn-settings.json'],
  ])('stops with an error naming the bad setting for %s', async (_name, settings, named) => {
    await harness.writeProjectFile(PROJECT_SETTINGS, settings);
    await harness.writeProjectFile(METRICS_LOG, `${usageRunLine(731)}\n`);

    const outcome = await harness.run(['metrics'], { prompts: quittingPicker });

    expect(outcome.code).toBe(EXIT_ERROR);
    expect(outcome.stdout).toBe('');
    expect(outcome.stderr).toContain(named);
    expect(outcome.stderr.trimEnd().split('\n')).toHaveLength(1);
  });
});
