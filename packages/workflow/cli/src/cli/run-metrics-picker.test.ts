import fs from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fill } from '../config/index.js';
import type { Prompts } from '../wizard/index.js';
import { EXIT_ERROR, EXIT_OK } from './index.js';
import {
  LIMIT_MARK_WIDTH,
  localMinute,
  METRICS_LOG,
  PickerCall,
  runLine,
  scriptedPicker,
  usageRunLine,
  usageSession,
} from './run-metrics.test-harness.js';
import {
  acceptingPrompts,
  cancellingPrompts,
  Harness,
  newHarness,
  tempDirs,
} from './run.test-harness.js';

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

describe('run: metrics issue picker', () => {
  it("prints the report, then the picked issue's details and the picker again until Quit", async () => {
    await harness.writeProjectFile(METRICS_LOG, `${usageRunLine(106)}\n`);
    const messages = harness.messages();
    const calls: PickerCall[] = [];

    const outcome = await harness.run(['metrics'], {
      prompts: scriptedPicker(['#106', messages.metricsQuit], calls),
    });

    expect(outcome.stderr).toBe('');
    expect(outcome.code).toBe(EXIT_OK);
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.message).toBe(messages.metricsPickIssue);
      expect(call.names[0]).toContain('#106');
      expect(call.names.at(-1)).toBe(messages.metricsQuit);
    }
    const reportEnd = outcome.stdout.indexOf(messages.metricsLimitTitle.split(' {')[0] ?? '');
    const details = outcome.stdout.indexOf(fill(messages.metricsIssueDetailsTitle, { issue: '#106' }));
    expect(reportEnd).toBeGreaterThanOrEqual(0);
    expect(details).toBeGreaterThan(reportEnd);
  });

  it('lists every issue once, newest latest run first, with its runs by state and total, and scrolls after 10', async () => {
    await harness.writeProjectFile(
      METRICS_LOG,
      [
        usageRunLine(106, { timestamp: '2026-11-01T08:00:00.000Z' }),
        usageRunLine(107, { timestamp: '2026-11-03T08:00:00.000Z', state: 'failed' }),
        usageRunLine(106, { timestamp: '2026-11-04T09:30:00.000Z', state: 'failed' }),
        usageRunLine(106, { timestamp: '2026-11-02T08:00:00.000Z', state: 'stopped' }),
        usageRunLine(106, { timestamp: '2026-11-02T10:00:00.000Z' }),
        runLine({ issue: undefined, timestamp: '2026-11-02T12:00:00.000Z', state: 'stopped', sessions: [usageSession('summarize', 1000)] }),
        runLine({ issue: 108, timestamp: '2026-11-02T12:00:00.000Z', state: 'stopped', sessions: [{ session: 'overnight-session-1' }] }),
      ].join('\n') + '\n',
    );
    const messages = harness.messages();
    const calls: PickerCall[] = [];

    const outcome = await harness.run(['metrics'], {
      prompts: scriptedPicker(['#107', messages.metricsNoIssue, messages.metricsQuit], calls),
    });

    expect(outcome.stderr).toBe('');
    expect(outcome.code).toBe(EXIT_OK);
    expect(calls).toHaveLength(3);
    expect(calls[0]?.names).toEqual([
      `  #106  ${localMinute('2026-11-04T09:30:00.000Z')}  2 done, 1 failed, 1 stopped  8.4k tokens processed  -`,
      `  #107  ${localMinute('2026-11-03T08:00:00.000Z')}  1 failed  2.1k tokens processed  -`,
      `  #108  ${localMinute('2026-11-02T12:00:00.000Z')}  1 stopped  no data  -`,
      `  ${messages.metricsNoIssue}  ${localMinute('2026-11-02T12:00:00.000Z')}  1 stopped  1k tokens processed  -`,
      messages.metricsQuit,
    ]);
    for (const call of calls) {
      expect(call.names).toEqual(calls[0]?.names);
      expect(call.maxItems).toBe(10);
    }
    const names = calls[0]?.names ?? [];
    expect(calls.map((call) => call.cursor)).toEqual([names[0], names[1], names[3]]);
  });

  it('totals all five steps of an issue on its picker row and lists step lines without an issue under no issue', async () => {
    const stepLine = (step: string, issue: number | undefined, timestamp: string, inputTokens: number): string =>
      runLine({ issue, step, timestamp, worktree: undefined, branch: undefined, sessions: [usageSession(step, inputTokens)] });
    await harness.writeProjectFile(
      METRICS_LOG,
      [
        stepLine('refine', 190, '2026-11-01T08:00:00.000Z', 1000),
        stepLine('refine', undefined, '2026-11-02T08:00:00.000Z', 300),
        runLine({ issue: 190, timestamp: '2026-11-04T08:00:00.000Z', sessions: [usageSession('overnight-session-1', 2000)] }),
        stepLine('verify', 190, '2026-11-05T08:00:00.000Z', 500),
      ].join('\n') + '\n',
    );
    const messages = harness.messages();
    const calls: PickerCall[] = [];

    const outcome = await harness.run(['metrics'], { prompts: scriptedPicker([messages.metricsQuit], calls) });

    expect(outcome.stderr).toBe('');
    expect(outcome.code).toBe(EXIT_OK);
    expect(calls[0]?.names).toEqual([
      `  #190  ${localMinute('2026-11-05T08:00:00.000Z')}  3 done  3.5k tokens processed  -`,
      `  ${messages.metricsNoIssue}  ${localMinute('2026-11-02T08:00:00.000Z')}  1 done  300 tokens processed  -`,
      messages.metricsQuit,
    ]);
  });

  it.each([
    ['a red or orange dot on a colour terminal', { colors: true }, '●', '●', '\u001b[31m●\u001b[39m', '\u001b[38;2;255;135;0m●\u001b[39m'],
    ['a plain ! or ~ without colours', { colors: true, env: { NO_COLOR: '1' } }, '!', '~', '!', '~'],
  ])('marks an issue with a recorded peak over or near the limit with %s, the worse winning', async (_name, script, over, near, styledOver, styledNear) => {
    const peaked = (tokens: number | null): Readonly<Record<string, unknown>> => ({
      ...usageSession('overnight-session-1', 1000),
      peakContext: tokens === null ? null : { tokens, kind: 'peak' },
    });
    await harness.writeProjectFile(
      METRICS_LOG,
      [
        runLine({ issue: 761, timestamp: '2026-11-04T08:00:00.000Z', sessions: [peaked(110000)] }),
        runLine({ issue: 761, timestamp: '2026-11-03T08:00:00.000Z', state: 'failed', sessions: [peaked(130000)] }),
        runLine({ issue: 762, timestamp: '2026-11-02T08:00:00.000Z', sessions: [peaked(108000), peaked(1000)] }),
        runLine({ issue: 763, timestamp: '2026-11-01T08:00:00.000Z', sessions: [peaked(107999), peaked(null)] }),
      ].join('\n') + '\n',
    );
    const messages = harness.messages();
    const calls: PickerCall[] = [];

    const outcome = await harness.run(['metrics'], { prompts: scriptedPicker([messages.metricsQuit], calls), ...script });

    expect(outcome.code).toBe(EXIT_OK);
    const [names = [], styled = []] = [calls[0]?.names, calls[0]?.styled];
    expect(names.map((name) => name.slice(0, LIMIT_MARK_WIDTH + 4))).toEqual([`${over} #761`, `${near} #762`, '  #763', messages.metricsQuit]);
    expect(styled.slice(0, 3).map((name) => name.split(' #')[0])).toEqual([styledOver, styledNear, ' ']);
    for (const [index, name] of names.slice(0, 3).entries()) {
      expect(styled[index]?.endsWith(name.slice(LIMIT_MARK_WIDTH))).toBe(true);
    }
  });

  it('ends with exit 0 and no error line when the picker is cancelled with Escape or Ctrl+C', async () => {
    await harness.writeProjectFile(METRICS_LOG, `${usageRunLine(106)}\n`);
    const messages = harness.messages();

    const outcome = await harness.run(['metrics'], { prompts: cancellingPrompts });

    expect(outcome.stderr).toBe('');
    expect(outcome.code).toBe(EXIT_OK);
    expect(outcome.stdout).toContain(messages.metricsLimitTitle.split(' {')[0] ?? '');
  });

  it('ends with one sanitized error line and exit 1 when the picker fails otherwise', async () => {
    await harness.writeProjectFile(METRICS_LOG, `${usageRunLine(106)}\n`);
    const messages = harness.messages();
    const failingPicker: Prompts = {
      ...acceptingPrompts,
      select: () => Promise.reject(new Error('tty lost\u001b[31m\nreally')),
    };

    const outcome = await harness.run(['metrics'], { prompts: failingPicker });

    expect(outcome.code).toBe(EXIT_ERROR);
    expect(outcome.stderr).toBe(`${fill(messages.metricsPickerFailed, { error: 'tty lost really' })}\n`);
  });
});

describe('run: metrics issue details failures', () => {
  it("shows a failed run's local date, stage and cause name under the runs line", async () => {
    await harness.writeProjectFile(
      METRICS_LOG,
      [
        usageRunLine(301, { timestamp: '2026-11-01T08:00:00.000Z' }),
        failedLane(301, '2026-11-03T12:00:00.000Z', { cause: 'disk-full', stage: 'review', stageAgent: 'claude' }),
      ].join('\n') + '\n',
    );

    const outcome = await harness.run(['metrics'], { prompts: pickingIssue(301) });

    expect(failureRows(outcome.stdout, 301)).toEqual([
      [localDateOf('2026-11-03T12:00:00.000Z'), 'review', 'full disk'],
    ]);
  });

  it('lists the failed runs oldest first, an older one without a cause or stage as cause not recorded', async () => {
    await harness.writeProjectFile(
      METRICS_LOG,
      [
        failedLane(302, '2026-11-04T12:00:00.000Z', { cause: 'gave-up', stage: 'fix' }),
        failedLane(302, '2026-11-02T12:00:00.000Z'),
      ].join('\n') + '\n',
    );

    const outcome = await harness.run(['metrics'], { prompts: pickingIssue(302) });

    expect(failureRows(outcome.stdout, 302)).toEqual([
      [localDateOf('2026-11-02T12:00:00.000Z'), '-', 'cause not recorded'],
      [localDateOf('2026-11-04T12:00:00.000Z'), 'fix', 'gave up'],
    ]);
  });

  it('shows cause unknown for an unknown or unlisted cause, never the id from the log', async () => {
    await harness.writeProjectFile(
      METRICS_LOG,
      [
        failedLane(303, '2026-11-02T12:00:00.000Z', { cause: 'unknown', stage: 'implement' }),
        failedLane(303, '2026-11-03T12:00:00.000Z', { cause: 'rm-rf-everything', stage: 'verify' }),
      ].join('\n') + '\n',
    );

    const outcome = await harness.run(['metrics'], { prompts: pickingIssue(303) });

    expect({ rows: failureRows(outcome.stdout, 303), rawId: outcome.stdout.includes('rm-rf-everything') }).toEqual({
      rows: [
        [localDateOf('2026-11-02T12:00:00.000Z'), 'implement', 'cause unknown'],
        [localDateOf('2026-11-03T12:00:00.000Z'), 'verify', 'cause unknown'],
      ],
      rawId: false,
    });
  });

  it('shows no failures block for an issue without failed implement runs', async () => {
    await harness.writeProjectFile(
      METRICS_LOG,
      [
        usageRunLine(304, { timestamp: '2026-11-01T08:00:00.000Z' }),
        runLine({ issue: 304, timestamp: '2026-11-02T08:00:00.000Z', state: 'stopped', stage: 'review' }),
        runLine({ issue: 304, step: 'verify', timestamp: '2026-11-03T08:00:00.000Z', state: 'failed', cause: 'gave-up' }),
        failedLane(305, '2026-11-04T12:00:00.000Z', { cause: 'disk-full', stage: 'review' }),
      ].join('\n') + '\n',
    );

    const outcome = await harness.run(['metrics'], { prompts: pickingIssue(304) });

    expect(failureRows(outcome.stdout, 304)).toEqual([]);
  });

  it('fits each failure row into 40 columns, shortening the cause before the date or stage', async () => {
    await harness.writeProjectFile(
      METRICS_LOG,
      `${failedLane(306, '2026-11-03T12:00:00.000Z', { cause: 'main-conflict', stage: 'summarize' })}\n`,
    );

    const outcome = await harness.run(['metrics'], { prompts: pickingIssue(306), columns: 40 });

    const lines = failureLines(outcome.stdout, 306);
    expect({
      widths: lines.map((line) => Array.from(line).length <= 40),
      cells: failureRows(outcome.stdout, 306).map(([date, stage, cause]) => [date, stage, /^unresolvable.*…$/.test(cause ?? '')]),
    }).toEqual({
      widths: [true],
      cells: [[localDateOf('2026-11-03T12:00:00.000Z'), 'summarize', true]],
    });
  });
});

describe('run: metrics issue details of review perspectives', () => {
  it("names each review and fix session of a perspective by the perspective's name under its stage", async () => {
    await harness.writeProjectFile(
      METRICS_LOG,
      `${runLine({
        issue: 520,
        sessions: [
          usageSession('review-security-c1-2', 1000),
          usageSession('review-security-c1-whole', 900),
          usageSession('review-security-c1-2 retry 1', 800),
          usageSession('fix-security-c1-blocking', 700),
          usageSession('fix-security-c1-non-blocking', 600),
          usageSession('fix-security-c1-repair-review', 500),
        ],
      })}\n`,
    );

    const outcome = await harness.run(['metrics'], { prompts: pickingIssue(520), columns: 160 });

    const details = outcome.stdout.slice(outcome.stdout.indexOf(fill(harness.messages().metricsIssueDetailsTitle, { issue: '#520' })));
    const rows = details.split('\n');
    const rowOf = (pattern: RegExp): number => rows.findIndex((row) => pattern.test(row));
    const sessionRow = (name: string): number => rows.findIndex((row) => row.startsWith(`    ${name} `));
    expect({
      order: [
        rowOf(/^ {2}review(\s|$)/),
        sessionRow('Security & privacy review, cycle 1, part 2'),
        sessionRow('Security & privacy review, cycle 1, whole-change pass'),
        rowOf(/^ {2}fix(\s|$)/),
        sessionRow('Security & privacy review, cycle 1, blocking fix'),
        sessionRow('Security & privacy review, cycle 1, non-blocking fix'),
        sessionRow('Security & privacy review, cycle 1, repair review'),
      ].every((at, index, all) => at >= 0 && at > (all[index - 1] ?? -1)),
      rawLabels: details.includes('review-security') || details.includes('fix-security'),
    }).toEqual({ order: true, rawLabels: false });
  });
});

/** A failed implement run of the issue at the given time. */
function failedLane(issue: number, timestamp: string, fields: Readonly<Record<string, unknown>> = {}): string {
  return runLine({ issue, timestamp, state: 'failed', ...fields });
}

/** A picker that opens the issue's details once, then quits. */
function pickingIssue(issue: number): Prompts {
  return scriptedPicker([`#${String(issue)}`, harness.messages().metricsQuit], []);
}

/** The local date of an ISO timestamp as YYYY-MM-DD. */
function localDateOf(timestamp: string): string {
  return localMinute(timestamp).slice(0, 'YYYY-MM-DD'.length);
}

/** The lines of the issue's details between its runs line and its agents line. */
function failureLines(stdout: string, issue: number): readonly string[] {
  const lines = stdout.split('\n');
  const title = lines.findIndex((line) => line.includes(fill(harness.messages().metricsIssueDetailsTitle, { issue: `#${String(issue)}` })));
  expect(title).toBeGreaterThanOrEqual(0);
  const runs = title + 1;
  const agents = lines.findIndex((line, index) => index > runs && line.startsWith('Agents:'));
  return lines.slice(runs + 1, agents);
}

/** The cells of each failure row, split at the two-space column gaps. */
function failureRows(stdout: string, issue: number): readonly (readonly string[])[] {
  return failureLines(stdout, issue).map((line) => line.trim().split(/ {2,}/));
}
