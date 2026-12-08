import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadConfig, type Messages } from '../config/index.js';
import type { Prompts, SelectChoice } from '../wizard/index.js';
import { CLEAR_SCREEN, runMetrics } from './index.js';
import { readMetricsLog } from './log-reader.js';
import { localMinute } from './names.js';
import type { GhRunner } from './outcomes.js';
import { bar, formatDuration } from './render.js';

const realPackageRoot = fileURLToPath(new URL('../../..', import.meta.url));
const reviewPerspectives = () => loadConfig(realPackageRoot).reviewPerspectives(realPackageRoot);
const METRICS_LOG = path.join('.yaawn', 'metrics', 'runs', 'yaawn-1.jsonl');

class TextSink extends Writable {
  text = '';

  readonly isTTY: boolean;

  constructor(
    readonly columns = 100,
    private readonly colors = false,
  ) {
    super();
    this.isTTY = colors;
  }

  hasColors(): boolean {
    return this.colors;
  }

  override _write(chunk: unknown, _encoding: BufferEncoding, done: (error?: Error | null) => void): void {
    this.text += String(chunk);
    done();
  }
}

/** The limit mark and the gap after it in front of every issue option's name. */
const LIMIT_MARK_WIDTH = 2;

/** Picks the option whose name starts with "<answer>  " after its limit mark for each answer, then Quit. */
function pickingThenQuitting(answers: readonly string[]): Prompts {
  const remaining = [...answers];
  const unused = (): never => {
    throw new Error('unexpected prompt');
  };
  return {
    select: async <Value>(config: { choices: readonly SelectChoice<Value>[] }) => {
      const answer = remaining.shift();
      const choice =
        answer === undefined
          ? config.choices.at(-1)
          : config.choices.find((option) => option.name.slice(LIMIT_MARK_WIDTH).startsWith(`${answer}  `));
      if (choice === undefined) {
        throw new Error(`no option for ${String(answer)}`);
      }
      return choice.value;
    },
    input: unused,
    checkbox: unused,
  };
}

/** One logged run of the given issue, state, time, sessions and agent. */
function runLine(
  issue: number,
  state: string,
  timestamp: string,
  sessions: readonly unknown[],
  agent: unknown = 'retired-agent',
): string {
  return JSON.stringify({
    timestamp,
    issue,
    step: 'implement',
    state,
    agent,
    worktree: `/path/yaawn-${String(issue)}-slug`,
    branch: `yaawn/${String(issue)}-slug`,
    sessions,
  });
}

/** One outcome line of the issue with the given kind and fields. */
function outcomeLine(issue: number, timestamp: string, kind: string, fields: Readonly<Record<string, unknown>>): string {
  return JSON.stringify({ type: 'outcome', timestamp, issue, kind, ...fields });
}

function session(label: unknown, inputTokens: number, cachedTokens: number, outputTokens: number): unknown {
  return { session: label, usage: { allAgents: { inputTokens, cachedTokens, outputTokens } }, peakContext: null };
}

function sessionWithoutUsage(label: unknown): unknown {
  return { session: label, peakContext: null };
}

const LOG_LINES = [
  runLine(106, 'done', '2026-11-01T12:00:00.000Z', [
    session('overnight-session-1', 1000, 400, 100),
    session('review-1', 450, 0, 50),
    sessionWithoutUsage('summarize'),
  ]),
  runLine(106, 'failed', '2026-11-03T12:00:00.000Z', [
    {
      session: 'overnight-session-1',
      usage: {
        mainAgent: { inputTokens: 2000, cachedTokens: 1000, outputTokens: 150 },
        subagents: { inputTokens: 700, cachedTokens: 200, outputTokens: 50 },
      },
      peakContext: null,
    },
    sessionWithoutUsage('overnight-session-2'),
    sessionWithoutUsage('review-1'),
  ], 'claude\u001b[31m\nred'),
  runLine(106, 'stopped', '2026-11-05T12:00:00.000Z', [session('fix-session-blocking', 450, 0, 50)], null),
  runLine(107, 'done', '2026-11-06T12:00:00.000Z', [
    session('my\u001b[31m red\nlabel', 100, 0, 0),
    session(undefined, 30, 0, 20),
    session(42, 20, 0, 30),
  ]),
  runLine(108, 'done', '2026-11-06T13:00:00.000Z', [sessionWithoutUsage('overnight-session-1')]),
  runLine(109, 'done', '2026-11-06T14:00:00.000Z', [
    session('overnight-session-1', 1_234_567, 234_567, 99_999),
    session('a-very-long-session-label-from-the-log-that-never-fits', 100, 0, 0),
  ]),
];

let projectRoot = '';
let messages: Messages;

beforeEach(async () => {
  projectRoot = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'yaawn-metrics-')));
  await fs.mkdir(path.join(projectRoot, path.dirname(METRICS_LOG)), { recursive: true });
  await fs.writeFile(path.join(projectRoot, METRICS_LOG), `${LOG_LINES.join('\n')}\n`);
  messages = loadConfig(realPackageRoot).wizard.messages;
});

afterEach(async () => {
  await fs.rm(projectRoot, { recursive: true, force: true });
});

/** Replaces the metrics log of the test project with the lines. */
async function writeLog(lines: readonly string[]): Promise<void> {
  await fs.writeFile(path.join(projectRoot, METRICS_LOG), `${lines.join('\n')}\n`);
}

/** The local date of a timestamp as YYYY-MM-DD. */
function localDate(timestamp: string): string {
  const date = new Date(timestamp);
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${String(date.getFullYear())}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/**
 * The ISO timestamp of a local date and time, so the report shows it as that local time in any timezone.
 * Fixtures use January, a month without daylight-saving switches, so local spans equal elapsed time.
 */
function localTimestamp(year: number, month: number, day: number, hour: number, minute = 0): string {
  return new Date(year, month - 1, day, hour, minute).toISOString();
}

// On a narrow terminal the input and output columns give way and the tokens processed title is cut.
const COLUMN_TITLES = /^\S.*\s+(input\s+output\s+tokens processed|toke…)\s+share\s+duration$/;
const BAR_CELLS = /[█░]/g;

/** Runs the metrics report, answering the picker with each answer, then Quit; returns everything on stdout. */
async function stdoutPicking(
  answers: readonly string[],
  columns = 100,
  colors: { readonly colors?: boolean; readonly env?: NodeJS.ProcessEnv } = {},
  gh?: GhRunner,
): Promise<string> {
  const stdout = new TextSink(columns, colors.colors);
  await runMetrics(
    messages,
    {
      stdin: Readable.from([]),
      stdout,
      stderr: new TextSink(),
      env: { INIT_CWD: projectRoot, ...colors.env },
      cwd: () => projectRoot,
      isTTY: () => true,
      prompts: pickingThenQuitting(answers),
      gh,
    },
    {
      settingsPathOf: (root) => path.join(root, '.yaawn', 'yaawn-settings.json'),
      brandColor: '#000000',
      reviewPerspectives,
    },
  );
  return stdout.text;
}

/**
 * The details of the picked issue as shown after the screen is cleared: the header lines between its title and
 * the column titles, the table rows below the column titles, the same rows with the bars blanked out, and the
 * non-empty lines of the panels below the table.
 */
async function detailsOf(
  issue: string,
  columns = 100,
): Promise<{ stdout: string; header: string[]; lines: string[]; cells: string[]; panels: string[] }> {
  const stdout = await stdoutPicking([issue], columns);
  const screen = stdout.split(CLEAR_SCREEN).at(-1)?.split('\n') ?? [];
  expect(screen[0]).toBe(`Issue details: ${issue}`);
  const below = screen.slice(1);
  const titles = below.findIndex((line) => COLUMN_TITLES.test(line));
  expect(titles).toBeGreaterThanOrEqual(0);
  const table = below.slice(titles + 1);
  const tableEnd = table.findIndex((line) => line.trim() === '');
  const lines = tableEnd === -1 ? table : table.slice(0, tableEnd);
  return {
    stdout,
    header: below.slice(0, titles),
    lines,
    cells: lines.map((line) => line.replace(BAR_CELLS, ' ')),
    panels: tableEnd === -1 ? [] : table.slice(tableEnd).filter((line) => line.trim() !== ''),
  };
}

describe('runMetrics: run statistics', () => {
  it('lists each run with its duration in the run statistics', async () => {
    await fs.writeFile(
      path.join(projectRoot, METRICS_LOG),
      `${JSON.stringify({
        ...(JSON.parse(runLine(130, 'done', '2026-11-06T12:00:00.000Z', [session('overnight-session-1', 100, 0, 0)])) as object),
        durationMs: 720_000,
      })}\n`,
    );

    const stdout = await stdoutPicking([]);

    const statistics = stdout.split('Tokens processed per finished run')[0] ?? '';
    expect(statistics).toMatch(/#130\b.*\s12m$/m);
  });

  it('lists every run newest first with its local date and time, issue, state word and duration, legacy runs as -', async () => {
    const timed = (issue: number, state: string, timestamp: string, durationMs?: number): string => {
      const line = JSON.parse(runLine(issue, state, timestamp, [session('overnight-session-1', 100, 0, 0)])) as object;
      return JSON.stringify(durationMs === undefined ? line : { ...line, durationMs });
    };
    await fs.writeFile(
      path.join(projectRoot, METRICS_LOG),
      `${[
        timed(131, 'done', '2026-11-03T12:00:00.000Z', 3_900_000),
        timed(132, 'failed', '2026-11-05T12:00:00.000Z', 42_000),
        timed(133, 'stopped', '2026-11-04T12:00:00.000Z', 93_900_000),
        timed(134, 'done', '2026-11-02T12:00:00.000Z'),
      ].join('\n')}\n`,
    );

    const stdout = await stdoutPicking([]);

    const statistics = (stdout.split('Tokens processed per finished run')[0] ?? '').split('\n');
    const rows = statistics.filter((line) => /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}\s/.test(line));
    expect(statistics[statistics.indexOf(rows[0] ?? '') - 1]).toBe('Every run, newest first');
    expect(rows.map((row) => row.split(/\s+/).slice(2))).toEqual([
      ['#132', 'failed', '42s'],
      ['#133', 'stopped', '26h', '05m'],
      ['#131', 'done', '1h', '05m'],
      ['#134', 'done', '-'],
    ]);
    expect(rows[0]?.startsWith(localMinute(Date.parse('2026-11-05T12:00:00.000Z')))).toBe(true);
    expect(new Set(rows.map((row) => row.length)).size).toBe(1);
  });
});

describe('runMetrics: token trend', () => {
  it("shows the summed duration of an issue's runs on both trend lines, per plan step divided by the steps, - without any", async () => {
    const timed = (issue: number, state: string, timestamp: string, durationMs?: number): string => {
      const line = JSON.parse(
        runLine(issue, state, timestamp, [
          session('overnight-session-1', 100, 0, 0),
          session('overnight-session-2', 100, 0, 0),
        ]),
      ) as object;
      return JSON.stringify(durationMs === undefined ? line : { ...line, durationMs });
    };
    await fs.writeFile(
      path.join(projectRoot, METRICS_LOG),
      `${[
        timed(140, 'failed', '2026-11-03T12:00:00.000Z', 1_200_000),
        timed(140, 'stopped', '2026-11-04T12:00:00.000Z'),
        timed(140, 'done', '2026-11-05T12:00:00.000Z', 2_400_000),
        timed(141, 'done', '2026-11-06T12:00:00.000Z'),
      ].join('\n')}\n`,
    );

    const stdout = await stdoutPicking([]);

    const trend = stdout.split('Peak context vs. limit')[0]?.split('Total per run:')[1] ?? '';
    const [perRun = '', perPlanStep = ''] = trend.split('Total per plan step:');
    expect(perRun).toMatch(/#140\b.*\s1h 00m$/m);
    expect(perRun).toMatch(/#141\b.*\s-$/m);
    expect(perPlanStep).toMatch(/#140\b.*\s30m$/m);
    expect(perPlanStep).toMatch(/#141\b.*\s-$/m);
  });

  it('totals all five steps of an issue with a done implement run, per plan step implement only, step-only issues left out', async () => {
    const stepLine = (step: string, issue: number | undefined, timestamp: string, durationMs: number): string =>
      JSON.stringify({
        timestamp,
        ...(issue === undefined ? {} : { issue }),
        step,
        state: 'done',
        agent: 'claude',
        durationMs,
        sessions: [{ ...(session(step, 100, 0, 10) as object), durationMs }],
      });
    const implement = JSON.stringify({
      ...(JSON.parse(
        runLine(160, 'done', '2026-11-04T12:00:00.000Z', [
          session('overnight-session-1', 100, 0, 0),
          session('overnight-session-2', 100, 0, 0),
        ]),
      ) as object),
      durationMs: 2_400_000,
    });
    await fs.writeFile(
      path.join(projectRoot, METRICS_LOG),
      `${[
        stepLine('refine', 160, '2026-11-01T12:00:00.000Z', 600_000),
        stepLine('design', 160, '2026-11-02T12:00:00.000Z', 300_000),
        stepLine('document', 160, '2026-11-03T12:00:00.000Z', 60_000),
        implement,
        stepLine('verify', 160, '2026-11-05T12:00:00.000Z', 1_200_000),
        stepLine('refine', 161, '2026-11-05T13:00:00.000Z', 600_000),
        stepLine('verify', 161, '2026-11-05T14:00:00.000Z', 600_000),
        stepLine('refine', undefined, '2026-11-05T15:00:00.000Z', 600_000),
      ].join('\n')}\n`,
    );

    const stdout = await stdoutPicking([]);

    const trend = stdout.split('Peak context vs. limit')[0]?.split('Total per run:')[1] ?? '';
    const [perRun = '', perPlanStep = ''] = trend.split('Total per plan step:');
    const rowsOf = (line: string): string[] => line.split('\n').filter((row) => /^\d{4}-\d{2}-\d{2} #/.test(row));
    expect(rowsOf(perRun)).toHaveLength(1);
    expect(rowsOf(perRun)[0]).toMatch(/^2026-11-05 #160\b.*\s1h 16m$/);
    expect(rowsOf(perPlanStep)).toHaveLength(1);
    expect(rowsOf(perPlanStep)[0]).toMatch(/#160\b.*\s20m$/);
  });

  it('keeps an implement run whose branch is followed by a step line and another branch of the same issue', async () => {
    const implementOn = (branch: string, timestamp: string, durationMs: number): string =>
      JSON.stringify({
        ...(JSON.parse(runLine(170, 'done', timestamp, [session('overnight-session-1', 100, 0, 0)])) as object),
        branch,
        durationMs,
      });
    const verify = JSON.stringify({
      timestamp: '2026-11-02T12:00:00.000Z',
      issue: 170,
      step: 'verify',
      state: 'done',
      agent: 'claude',
      durationMs: 60_000,
      sessions: [session('verify', 100, 0, 10)],
    });
    await fs.writeFile(
      path.join(projectRoot, METRICS_LOG),
      `${[
        implementOn('yaawn/170-a', '2026-11-01T12:00:00.000Z', 600_000),
        verify,
        implementOn('yaawn/170-b', '2026-11-03T12:00:00.000Z', 1_200_000),
      ].join('\n')}\n`,
    );

    const stdout = await stdoutPicking([]);

    const perRun = stdout.split('Total per run:')[1]?.split('Total per plan step:')[0] ?? '';
    expect(perRun).toMatch(/#170\b.*\s11m$/m);
  });
});

describe('formatDuration', () => {
  it.each([
    [undefined, '-'],
    [0, '0s'],
    [999, '0s'],
    [42_000, '42s'],
    [59_999, '59s'],
    [60_000, '1m'],
    [779_999, '12m'],
    [3_600_000, '1h 00m'],
    [3_900_000, '1h 05m'],
    [93_900_000, '26h 05m'],
  ])('formats %s ms as %s', (durationMs, expected) => {
    expect(formatDuration(durationMs)).toBe(expected);
  });

  it('caps a bogus huge duration and shows - for a negative or non-finite one', () => {
    expect(formatDuration(Number.MAX_SAFE_INTEGER)).toBe('9999h 59m');
    expect(formatDuration(-1)).toBe('-');
    expect(formatDuration(Number.NaN)).toBe('-');
    expect(formatDuration(Number.POSITIVE_INFINITY)).toBe('-');
  });
});

describe('bar', () => {
  it('draws input then output in two parts, the cached tokens counted as input', () => {
    expect(bar({ fresh: 2, cached: 3, output: 5 }, 10, 10)).toBe('█████░░░░░');
  });

  it('scales the two parts to the largest tokens and draws no cached part', () => {
    expect(bar({ fresh: 100, cached: 200, output: 100 }, 800, 8)).toBe('███░');
    expect(bar({ fresh: 0, cached: 600, output: 0 }, 600, 6)).toBe('██████');
  });
});

describe('readMetricsLog: durationMs', () => {
  /** One logged run of issue 140 whose run and only session carry the given durationMs values. */
  function timedLine(runDurationMs: unknown, sessionDurationMs: unknown): string {
    const line = JSON.parse(runLine(140, 'done', '2026-11-06T12:00:00.000Z', [])) as object;
    return JSON.stringify({
      ...line,
      durationMs: runDurationMs,
      sessions: [{ ...(session('overnight-session-1', 100, 0, 0) as object), durationMs: sessionDurationMs }],
    });
  }

  async function runsOf(lines: readonly string[]): Promise<Awaited<ReturnType<typeof readMetricsLog>>> {
    const logPath = path.join(projectRoot, METRICS_LOG);
    await fs.writeFile(logPath, `${lines.join('\n')}\n`);
    return readMetricsLog(logPath);
  }

  it('reads durationMs on the run line and on each session entry', async () => {
    const log = await runsOf([timedLine(720_000, 300_000), timedLine(0, 0)]);

    expect(log.unreadableLines).toEqual([]);
    expect(log.runs).toMatchObject([
      { durationMs: 720_000, sessions: [{ durationMs: 300_000 }] },
      { durationMs: 0, sessions: [{ durationMs: 0 }] },
    ]);
  });

  it('reads lines without durationMs as runs and sessions with no duration', async () => {
    const log = await runsOf([runLine(141, 'failed', '2026-11-06T12:00:00.000Z', [session('review-1', 100, 0, 0)])]);

    expect(log.unreadableLines).toEqual([]);
    expect(log.runs).toHaveLength(1);
    expect(log.runs[0]?.durationMs).toBeUndefined();
    expect(log.runs[0]?.sessions).toMatchObject([{ label: 'review-1', durationMs: undefined }]);
  });

  it('keeps lines with a negative, fractional, oversized or non-number durationMs readable and treats it as absent', async () => {
    const malformed: readonly unknown[] = [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, 1e300, '720000', null, true, {}, []];

    const log = await runsOf(malformed.map((value) => timedLine(value, value)));

    expect(log.unreadableLines).toEqual([]);
    expect(log.runs).toHaveLength(malformed.length);
    for (const run of log.runs) {
      expect(run.durationMs).toBeUndefined();
      expect(run.sessions).toMatchObject([{ label: 'overnight-session-1', durationMs: undefined }]);
      expect(run.sessions[0]?.usage).toBeDefined();
    }
  });
});

describe('readMetricsLog: step', () => {
  /** One logged step line of issue 150 without worktree and branch, or of no issue when withIssue is false. */
  function stepLine(step: unknown, withIssue = true): string {
    return JSON.stringify({
      timestamp: '2026-11-06T12:00:00.000Z',
      ...(withIssue ? { issue: 150 } : {}),
      step,
      state: 'done',
      agent: 'claude',
      durationMs: 60_000,
      sessions: [{ ...(session(step, 100, 0, 10) as object), durationMs: 60_000 }],
    });
  }

  async function runsOf(lines: readonly string[]): Promise<Awaited<ReturnType<typeof readMetricsLog>>> {
    const logPath = path.join(projectRoot, METRICS_LOG);
    await fs.writeFile(logPath, `${lines.join('\n')}\n`);
    return readMetricsLog(logPath);
  }

  it('reads the step of each of the five steps and a step line without an issue', async () => {
    const steps = ['refine', 'design', 'document', 'implement', 'verify'] as const;

    const log = await runsOf([...steps.map((step) => stepLine(step)), stepLine('refine', false)]);

    expect(log.unreadableLines).toEqual([]);
    expect(log.runs.map((run) => run.step)).toEqual([...steps, 'refine']);
    expect(log.runs[5]).toMatchObject({ issue: undefined, branch: undefined, agent: 'claude', durationMs: 60_000 });
  });

  it('marks a line with a missing, unknown or non-text step unreadable, never counting it as another step', async () => {
    const malformed: readonly unknown[] = [undefined, 'prepare', 'create', 'save', 'Refine', 'deploy', '', null, 1, true, {}, []];

    const log = await runsOf([...malformed.map((step) => stepLine(step)), stepLine('document')]);

    expect(log.unreadableLines).toEqual(malformed.map((_step, index) => index + 1));
    expect(log.runs).toMatchObject([{ step: 'document' }]);
  });
});

describe('readMetricsLog: session agent', () => {
  it('reads the agent of each session, a session without one, or with no bounded text, as unknown', async () => {
    const logPath = path.join(projectRoot, METRICS_LOG);
    const withAgent = (label: string, agent: unknown): unknown => ({ ...(session(label, 100, 0, 0) as object), agent });
    await fs.writeFile(
      logPath,
      `${runLine(140, 'done', '2026-11-07T12:00:00.000Z', [
        withAgent('overnight-session-1', 'retired-agent'),
        withAgent('review-1', 'claude'),
        session('summarize', 100, 0, 0),
        withAgent('review-2', 42),
        withAgent('fix-session-blocking', ''),
        withAgent('verify-fix-1', 'x'.repeat(101)),
      ])}\n`,
    );

    const log = await readMetricsLog(logPath);

    expect(log.runs[0]?.sessions.map((loggedSession) => loggedSession.agent)).toEqual([
      'retired-agent',
      'claude',
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe('readMetricsLog: review', () => {
  const validTurn = {
    cycle: 1,
    perspective: 'security',
    state: 'reviewed',
    blocking: 2,
    nonBlocking: 1,
    applied: 3,
    rejected: 0,
  };

  /** One done run of issue 160 whose line carries the given review value, or none when it is undefined. */
  function reviewLine(review: unknown): string {
    const line = JSON.parse(runLine(160, 'done', '2026-11-06T12:00:00.000Z', [session('review-security-c1-1', 100, 0, 0)])) as object;
    return JSON.stringify(review === undefined ? line : { ...line, review });
  }

  function reviewOf(turns: unknown): unknown {
    return { cycles: 2, cyclesRun: 1, ending: 'clean', parts: 1, switchedOff: [], turns };
  }

  it('reads a line whose review object is missing or malformed as a run without perspective numbers', async () => {
    const logPath = path.join(projectRoot, METRICS_LOG);
    const malformed: readonly unknown[] = [undefined, 'review', 7, null, [], {}, reviewOf('turns'), reviewOf(Array(601).fill(validTurn))];
    await fs.writeFile(logPath, `${malformed.map(reviewLine).join('\n')}\n`);

    const log = await readMetricsLog(logPath);

    expect({ unreadable: log.unreadableLines, reviews: log.runs.map((run) => run.review) }).toEqual({
      unreadable: [],
      reviews: malformed.map(() => undefined),
    });
  });

  it('keeps the valid turns of a review and drops each turn that does not validate on its own', async () => {
    const logPath = path.join(projectRoot, METRICS_LOG);
    const invalidTurns = [
      'turn',
      { ...validTurn, cycle: 0 },
      { ...validTurn, perspective: 'Security' },
      { ...validTurn, perspective: 'x'.repeat(33) },
      { ...validTurn, state: 'skipped' },
      { ...validTurn, blocking: -1 },
      { ...validTurn, applied: 1.5 },
      { ...validTurn, rejected: '0' },
    ];
    await fs.writeFile(logPath, `${reviewLine(reviewOf([...invalidTurns, validTurn]))}\n`);

    const log = await readMetricsLog(logPath);

    expect(log.runs[0]?.review).toEqual({ turns: [validTurn] });
  });
});

describe('runMetrics: issue picker', () => {
  it('clears the screen before each picked issue, so only its details show after the report', async () => {
    const stdout = await stdoutPicking(['#106', '#107']);

    const screens = stdout.split(CLEAR_SCREEN);
    expect(screens).toHaveLength(3);
    expect(screens[0]).toContain('Peak context vs. limit');
    expect(screens[0]).not.toContain('Issue details:');
    expect(screens[1]).toMatch(/^Issue details: #106\n/);
    expect(screens[2]).toMatch(/^Issue details: #107\n/);
    expect(screens[2]).not.toContain('#106');
    expect(screens[2]).not.toContain('Peak context vs. limit');
  });

  it("shows the issue's total duration next to its token total on its picker row, - when no run has one", async () => {
    const timed = (issue: number, state: string, timestamp: string, durationMs?: number): string => {
      const line = JSON.parse(runLine(issue, state, timestamp, [session('overnight-session-1', 1000, 0, 0)])) as object;
      return JSON.stringify(durationMs === undefined ? line : { ...line, durationMs });
    };
    await fs.writeFile(
      path.join(projectRoot, METRICS_LOG),
      `${[
        timed(150, 'failed', '2026-11-03T12:00:00.000Z', 1_200_000),
        timed(150, 'stopped', '2026-11-04T12:00:00.000Z'),
        timed(150, 'done', '2026-11-05T12:00:00.000Z', 2_700_000),
        timed(151, 'done', '2026-11-06T12:00:00.000Z'),
      ].join('\n')}\n`,
    );
    const names: string[] = [];
    const prompts = pickingThenQuitting([]);
    const capturing: Prompts = {
      ...prompts,
      select: async (config) => {
        names.push(...config.choices.map((choice) => choice.name));
        return prompts.select(config);
      },
    };
    const stdout = new TextSink();

    await runMetrics(
      messages,
      {
        stdin: Readable.from([]),
        stdout,
        stderr: new TextSink(),
        env: { INIT_CWD: projectRoot },
        cwd: () => projectRoot,
        isTTY: () => true,
        prompts: capturing,
      },
      { settingsPathOf: (root) => path.join(root, '.yaawn', 'yaawn-settings.json'), brandColor: '#000000', reviewPerspectives },
    );

    expect(names.find((name) => name.includes('#150'))).toMatch(/\s3k tokens processed\s+1h 05m$/);
    expect(names.find((name) => name.includes('#151'))).toMatch(/\s1k tokens processed\s+-$/);
  });

  it('prints no clear before the first pick', async () => {
    const stdout = await stdoutPicking([]);

    expect(stdout).toContain('Peak context vs. limit');
    expect(stdout).not.toContain(CLEAR_SCREEN);
  });
});

describe('runMetrics: issue details', () => {
  it('merges a session label across done, failed and stopped runs, main agent and subagents added', async () => {
    const { cells: lines } = await detailsOf('#106');

    expect(lines).toContainEqual(expect.stringMatching(/^\s+plan step 1\s+3\.7k\s+300\s+4k\s+80%\s+-$/));
  });

  it('lists the non-empty stages in order with their subtotals and shares', async () => {
    const { cells: lines } = await detailsOf('#106');

    expect(lines.filter((line) => /^ {2}\S/.test(line))).toEqual([
      expect.stringMatching(/^ {2}implement\s+3\.7k\s+300\s+4k\s+80%\s+-$/),
      expect.stringMatching(/^ {2}summarize\s+no data\s+-$/),
      expect.stringMatching(/^ {2}review\s+450\s+50\s+500\s+10%\s+-$/),
      expect.stringMatching(/^ {2}fix\s+450\s+50\s+500\s+10%\s+-$/),
    ]);
    expect(lines.at(-1)).toMatch(/^total\s+4\.6k\s+400\s+5k\b/);
  });

  it('marks a label partial when only some runs holding it have usage', async () => {
    const { cells: lines } = await detailsOf('#106');

    expect(lines).toContainEqual(expect.stringMatching(/^\s+review 1\s+partial\s+450\s+50\s+500\s+10%\s+-$/));
  });

  it('shows no data for labels without usage in any run and keeps them as rows', async () => {
    const { cells: lines } = await detailsOf('#106');

    expect(lines.filter((line) => /^ {4}\S.*no data\s+-$/.test(line))).toEqual([
      expect.stringMatching(/^ {4}plan step 2\s+no data\s+-$/),
      expect.stringMatching(/^ {4}summary\s+no data\s+-$/),
    ]);
  });

  it('names the fix session in plain words', async () => {
    const { cells: lines } = await detailsOf('#106');

    expect(lines).toContainEqual(expect.stringMatching(/^\s+fix blocking findings\s+450\s+50\s+500\s+10%\s+-$/));
  });

  it("shows a codex run's usage, its retried sessions added to the session they retried", async () => {
    await fs.writeFile(
      path.join(projectRoot, METRICS_LOG),
      `${runLine(
        130,
        'done',
        '2026-11-07T12:00:00.000Z',
        [
          session('overnight-session-1', 1000, 400, 100),
          session('overnight-session-1 retry 1', 2000, 1000, 200),
          session('review-1', 450, 0, 50),
        ],
        'codex',
      )}\n`,
    );

    const { header, cells: lines } = await detailsOf('#130');

    expect(header).toContain('Agents: codex');
    expect(lines.filter((line) => /^ {2}\S/.test(line))).toEqual([
      expect.stringMatching(/^ {2}implement\s+3k\s+300\s+3\.3k\s+87%\s+-$/),
      expect.stringMatching(/^ {2}review\s+450\s+50\s+500\s+13%\s+-$/),
    ]);
    expect(lines).toContainEqual(expect.stringMatching(/^ {4}plan step 1\s+3k\s+300\s+3\.3k\s+87%\s+-$/));
    expect(lines.join('\n')).not.toContain('retry');
  });

  it('names the agent that ran each stage beside it, a stage whose sessions recorded none without one', async () => {
    const withAgent = (label: string, agent: string): unknown => ({ ...(session(label, 100, 0, 0) as object), agent });
    await writeLog([
      runLine(140, 'done', '2026-11-07T12:00:00.000Z', [
        withAgent('overnight-session-1', 'retired-agent'),
        session('summarize', 100, 0, 0),
        withAgent('review-1', 'claude'),
        session('review-2', 100, 0, 0),
        withAgent('fix-session-blocking', 'codex'),
      ]),
    ]);

    const { header, cells: lines } = await detailsOf('#140');

    expect(header).toContain('Agents: retired-agent, claude, codex');
    expect(lines.filter((line) => /^ {2}\S/.test(line))).toEqual([
      expect.stringMatching(/^ {2}implement \(retired-agent\)\s+100\s/),
      expect.stringMatching(/^ {2}summarize\s+100\s/),
      expect.stringMatching(/^ {2}review \(claude, unknown\)\s+200\s/),
      expect.stringMatching(/^ {2}fix \(codex\)\s+100\s/),
    ]);
  });

  it('lists other labels sanitized on one line and labels that are missing or not text as one unnamed row', async () => {
    const { stdout, cells: lines } = await detailsOf('#107');

    expect(stdout.replaceAll(CLEAR_SCREEN, '')).not.toContain('\u001b');
    expect(lines).toEqual([
      expect.stringMatching(/^refine\s+no data\s+-$/),
      expect.stringMatching(/^design\s+no data\s+-$/),
      expect.stringMatching(/^document\s+no data\s+-$/),
      expect.stringMatching(/^implement\s+150\s+50\s+200\s+100%\s+-$/),
      expect.stringMatching(/^ {2}other\s+150\s+50\s+200\s+100%\s+-$/),
      expect.stringMatching(/^ {4}my red label\s+100\s+0\s+100\s+50%\s+-$/),
      expect.stringMatching(/^ {4}unnamed\s+50\s+50\s+100\s+50%\s+-$/),
      expect.stringMatching(/^verify\s+no data\s+-$/),
      expect.stringMatching(/^total\s+150\s+50\s+200\b/),
    ]);
  });

  it('merges fresh and cached tokens into one input column under input, output, tokens processed, share and duration', async () => {
    await writeLog([
      runLine(150, 'done', '2026-11-07T12:00:00.000Z', [session('overnight-session-1', 1000, 600, 200)]),
    ]);

    const { stdout, cells: lines } = await detailsOf('#150');

    const screen = stdout.split(CLEAR_SCREEN).at(-1)?.split('\n') ?? [];
    expect(screen).toContainEqual(
      expect.stringMatching(/^stage \/ session\s+input\s+output\s+tokens processed\s+share\s+duration$/),
    );
    expect(screen.join('\n')).not.toMatch(/\b(fresh|cached)\b/);
    expect(lines).toContainEqual(expect.stringMatching(/^ {4}plan step 1\s+1k\s+200\s+1\.2k\s+100%\s+-$/));
    expect(lines.at(-1)).toMatch(/^total\s+1k\s+200\s+1\.2k\s+-$/);
  });

  it('shows no data totals for an issue without any usage', async () => {
    const { cells: lines } = await detailsOf('#108');

    expect(lines.at(-1)).toMatch(/^total\s+no data\s+-$/);
  });

  it('heads the details with the first and latest run date, the runs by state and the agents used', async () => {
    const { header } = await detailsOf('#106');

    expect(header).toEqual([
      `Runs from ${localDate('2026-11-01T12:00:00.000Z')} to ${localDate('2026-11-05T12:00:00.000Z')}: 1 done, 1 failed, 1 stopped`,
      `  ${localDate('2026-11-03T12:00:00.000Z')}  -  cause not recorded`,
      'Agents: retired-agent, claude red, unknown',
      '█ input  ░ output',
    ]);
  });

  it('fits every line of the details into a narrow terminal, cutting long names and keeping bar, total and share', async () => {
    const { header, lines, panels } = await detailsOf('#109', 40);

    for (const line of [...header, ...lines, ...panels]) {
      expect(Array.from(line).length).toBeLessThanOrEqual(40);
    }
    expect(lines).toContainEqual(expect.stringMatching(/^ {4}a-v…\s+100\s+0%\s+-$/));
    // The duration column and the session indent narrow the name, so "plan step 1" is cut to "pla…" here.
    expect(lines).toContainEqual(expect.stringMatching(/^ {4}pla…\s+█+░+\s+1\.3M\s+100%\s+-$/));
  });

  it('draws a two-part input and output bar on every stage and session row with usage, the largest filling the bar', async () => {
    const { lines } = await detailsOf('#106');

    const barOf = (name: string): string => {
      const line = lines.find((row) => row.startsWith(`${name} `)) ?? '';
      return line.match(/[█▓░]+/)?.[0] ?? '';
    };
    expect(barOf('implement')).toMatch(/^█+░+$/);
    expect(barOf('  implement')).toMatch(/^█+░+$/);
    expect(barOf('  implement').length).toBeLessThan(barOf('implement').length);
    expect(barOf('    plan step 1')).toBe(barOf('  implement'));
    expect(barOf('  review')).toMatch(/^█+░*$/);
    expect(barOf('  review').length).toBeLessThan(barOf('  implement').length);
    expect(barOf('    fix blocking findings')).toBe(barOf('  review'));
    for (const name of ['refine', 'design', 'document', 'verify', '  summarize', '    summary', '    plan step 2', 'total']) {
      expect(barOf(name)).toBe('');
    }
  });

  it('colours session bars by their recorded peak against the limit, never by their summed tokens', async () => {
    const peaked = (label: string, fresh: number, cached: number, peak: number): unknown => ({
      ...(session(label, fresh + cached, cached, 0) as object),
      peakContext: { tokens: peak, kind: 'peak' },
    });
    await fs.writeFile(
      path.join(projectRoot, METRICS_LOG),
      `${runLine(120, 'done', '2026-11-06T12:00:00.000Z', [
        peaked('overnight-session-2', 200_000, 800_000, 130_000),
        peaked('overnight-session-3', 68_600, 1_500_000, 60_000),
        peaked('overnight-session-4', 200_000, 800_000, 110_000),
        session('summarize', 300_000, 0, 0),
        sessionWithoutUsage('fix-session-blocking'),
      ])}\n`,
    );

    const screen = (await stdoutPicking(['#120'], 100, { colors: true })).split(CLEAR_SCREEN).at(-1) ?? '';

    const rowOf = (name: string): string =>
      screen.split('\n').find((line) => stripVTControlCharacters(line).trimStart().startsWith(`${name} `)) ?? '';
    /** The colour code that opens the row's bar, checked to be closed right after the bar. */
    const barColour = (name: string): string => {
      const row = rowOf(name);
      const start = row.search(/[█░]/);
      const code = row.slice(row.lastIndexOf('\u001b[', start), start);
      expect(start).toBeGreaterThan(0);
      expect(row.slice(start).replace(/^[█░]+/, '').startsWith('\u001b[39m')).toBe(true);
      return code;
    };
    const brand = '\u001b[38;2;0;0;0m';
    expect(barColour('plan step 2')).toBe('\u001b[31m');
    expect(barColour('plan step 3')).toBe(brand);
    expect(rowOf('plan step 3')).not.toContain('\u001b[31m');
    expect(barColour('plan step 4')).toBe('\u001b[38;2;255;135;0m');
    expect(barColour('summary')).toBe(brand);
    for (const stage of ['implement', 'summarize']) {
      expect(barColour(stage)).toBe(brand);
    }
    expect(rowOf('fix')).not.toMatch(/[█░]/);
  });

  it('shows the summed duration after share on session, stage subtotal and totals rows, - without any, also when narrow', async () => {
    const timed = (session: unknown, durationMs: number): unknown => ({ ...(session as object), durationMs });
    await fs.writeFile(
      path.join(projectRoot, METRICS_LOG),
      `${[
        runLine(160, 'done', '2026-11-05T12:00:00.000Z', [
          timed(session('overnight-session-1', 1000, 0, 0), 600_000),
          timed(session('review-1', 1000, 0, 0), 120_000),
          timed(sessionWithoutUsage('summarize'), 42_000),
        ]),
        runLine(160, 'failed', '2026-11-06T12:00:00.000Z', [
          timed(session('overnight-session-1', 2000, 0, 0), 3_300_000),
          session('overnight-session-2', 1000, 0, 0),
        ]),
      ].join('\n')}\n`,
    );

    const { cells: lines } = await detailsOf('#160');

    expect(lines).toEqual([
      expect.stringMatching(/^refine\s+no data\s+-$/),
      expect.stringMatching(/^design\s+no data\s+-$/),
      expect.stringMatching(/^document\s+no data\s+-$/),
      expect.stringMatching(/^implement\s+5k\s+0\s+5k\s+100%\s+1h 07m$/),
      expect.stringMatching(/^ {2}implement\s+4k\s+0\s+4k\s+80%\s+1h 05m$/),
      expect.stringMatching(/^ {4}plan step 1\s+3k\s+0\s+3k\s+60%\s+1h 05m$/),
      expect.stringMatching(/^ {4}plan step 2\s+1k\s+0\s+1k\s+20%\s+-$/),
      expect.stringMatching(/^ {2}summarize\s+no data\s+42s$/),
      expect.stringMatching(/^ {4}summary\s+no data\s+42s$/),
      expect.stringMatching(/^ {2}review\s+1k\s+0\s+1k\s+20%\s+2m$/),
      expect.stringMatching(/^ {4}review 1\s+1k\s+0\s+1k\s+20%\s+2m$/),
      expect.stringMatching(/^verify\s+no data\s+-$/),
      expect.stringMatching(/^total\s+5k\s+0\s+5k\s+1h 07m$/),
    ]);
    const narrow = await detailsOf('#160', 40);
    for (const line of [...narrow.header, ...narrow.lines]) {
      expect(Array.from(line).length).toBeLessThanOrEqual(40);
    }
    expect(narrow.lines).toContainEqual(expect.stringMatching(/^ {4}pla…\s+█+\s+3k\s+60%\s+1h 05m$/));
    expect(narrow.lines.at(-1)).toMatch(/^total\s+5k\s+1h 07m$/);
  });

  it('colours no bar of the details without a colour palette', async () => {
    const stdout = await stdoutPicking(['#109'], 100, { colors: true, env: { NO_COLOR: '1' } });

    const screen = stdout.split(CLEAR_SCREEN).at(-1) ?? '';
    expect(screen).toMatch(/█/);
    expect(screen).not.toContain('\u001b');
  });
});

describe('runMetrics: issue details steps', () => {
  /** One logged step line of the issue with one session of the given usage, none when usage is undefined. */
  function stepLine(
    step: string,
    issue: number,
    timestamp: string,
    usage: readonly [fresh: number, cached: number, output: number] | undefined,
    durationMs: number,
  ): string {
    const stepSession =
      usage === undefined ? sessionWithoutUsage(step) : session(step, usage[0] + usage[1], usage[1], usage[2]);
    return JSON.stringify({
      timestamp,
      issue,
      step,
      state: 'done',
      agent: 'claude',
      durationMs,
      sessions: [{ ...(stepSession as object), durationMs }],
    });
  }

  function timed(loggedSession: unknown, durationMs: number): unknown {
    return { ...(loggedSession as object), durationMs };
  }

  /** The table row of a run of the step at the ISO timestamp: its name, then the given cells pattern. */
  function runRow(step: string, timestamp: string, cells: string): RegExp {
    return new RegExp(`^ {2}${step} ${localMinute(Date.parse(timestamp))}\\s+${cells}$`);
  }

  it("lists the five steps in workflow order, implement's stages and sessions underneath, and the total over all five steps", async () => {
    await writeLog([
      stepLine('verify', 170, '2026-11-05T12:00:00.000Z', [400, 0, 100], 120_000),
      stepLine('design', 170, '2026-11-02T12:00:00.000Z', [500, 0, 0], 60_000),
      runLine(170, 'done', '2026-11-04T12:00:00.000Z', [
        timed(session('overnight-session-1', 1000, 0, 0), 600_000),
        timed(session('overnight-session-2', 1000, 0, 0), 600_000),
      ]),
    ]);

    const { cells: lines } = await detailsOf('#170');

    expect(lines).toEqual([
      expect.stringMatching(/^refine\s+no data\s+-$/),
      expect.stringMatching(/^design\s+500\s+0\s+500\s+17%\s+1m$/),
      expect.stringMatching(runRow('design', '2026-11-02T12:00:00.000Z', '500\\s+0\\s+500\\s+17%\\s+1m')),
      expect.stringMatching(/^document\s+no data\s+-$/),
      expect.stringMatching(/^implement\s+2k\s+0\s+2k\s+67%\s+20m$/),
      expect.stringMatching(/^ {2}implement\s+2k\s+0\s+2k\s+67%\s+20m$/),
      expect.stringMatching(/^ {4}plan step 1\s+1k\s+0\s+1k\s+33%\s+10m$/),
      expect.stringMatching(/^ {4}plan step 2\s+1k\s+0\s+1k\s+33%\s+10m$/),
      expect.stringMatching(/^verify\s+400\s+100\s+500\s+17%\s+2m$/),
      expect.stringMatching(runRow('verify', '2026-11-05T12:00:00.000Z', '400\\s+100\\s+500\\s+17%\\s+2m')),
      expect.stringMatching(/^total\s+2\.9k\s+100\s+3k\s+23m$/),
    ]);
  });

  it("lists each run of a step that ran more than once with its date and time, added to the step's subtotal", async () => {
    await writeLog([
      stepLine('design', 171, '2026-11-03T12:00:00.000Z', [300, 0, 30], 120_000),
      stepLine('design', 171, '2026-11-02T12:00:00.000Z', [100, 0, 10], 60_000),
      runLine(171, 'done', '2026-11-04T12:00:00.000Z', [session('overnight-session-1', 560, 0, 0)]),
    ]);

    const { cells: lines } = await detailsOf('#171');

    const design = lines.findIndex((line) => /^design\s/.test(line));
    expect(lines.slice(design, design + 4)).toEqual([
      expect.stringMatching(/^design\s+400\s+40\s+440\s+44%\s+3m$/),
      expect.stringMatching(runRow('design', '2026-11-02T12:00:00.000Z', '100\\s+10\\s+110\\s+11%\\s+1m')),
      expect.stringMatching(runRow('design', '2026-11-03T12:00:00.000Z', '300\\s+30\\s+330\\s+33%\\s+2m')),
      expect.stringMatching(/^document\s+no data\s+-$/),
    ]);
  });

  it('shows no data for a step without records and a run without usage, leaving them out of totals and shares', async () => {
    await writeLog([
      stepLine('design', 172, '2026-11-02T12:00:00.000Z', [500, 0, 0], 60_000),
      runLine(172, 'done', '2026-11-04T12:00:00.000Z', [session('overnight-session-1', 500, 0, 0)]),
      stepLine('verify', 172, '2026-11-05T12:00:00.000Z', undefined, 60_000),
    ]);

    const { cells: lines } = await detailsOf('#172');

    expect(lines.filter((line) => !/^ {4}/.test(line))).toEqual([
      expect.stringMatching(/^refine\s+no data\s+-$/),
      expect.stringMatching(/^design\s+500\s+0\s+500\s+50%\s+1m$/),
      expect.stringMatching(runRow('design', '2026-11-02T12:00:00.000Z', '500\\s+0\\s+500\\s+50%\\s+1m')),
      expect.stringMatching(/^document\s+no data\s+-$/),
      expect.stringMatching(/^implement\s+500\s+0\s+500\s+50%\s+-$/),
      expect.stringMatching(/^ {2}implement\s+500\s+0\s+500\s+50%\s+-$/),
      expect.stringMatching(/^verify\s+no data\s+1m$/),
      expect.stringMatching(runRow('verify', '2026-11-05T12:00:00.000Z', 'no data\\s+1m')),
      expect.stringMatching(/^total\s+1k\s+0\s+1k\s/),
    ]);
  });

  it('shows unassigned for a run whose session could not be named, instead of no data', async () => {
    await writeLog([
      JSON.stringify({
        timestamp: '2026-11-05T12:00:00.000Z',
        issue: 175,
        step: 'verify',
        state: 'done',
        agent: 'unknown',
        durationMs: 60_000,
        unassigned: true,
        sessions: [{ session: 'verify', usage: null, peakContext: null, durationMs: 60_000 }],
      }),
      runLine(175, 'done', '2026-11-04T12:00:00.000Z', [session('overnight-session-1', 500, 0, 0)]),
    ]);

    const { cells: lines } = await detailsOf('#175');

    expect(lines).toContainEqual(
      expect.stringMatching(runRow('verify', '2026-11-05T12:00:00.000Z', 'unassigned\\s+1m')),
    );
  });

  it("shows a legacy issue's implement usage and no data for the other four steps", async () => {
    await writeLog([runLine(173, 'done', '2026-11-04T12:00:00.000Z', [session('overnight-session-1', 1000, 0, 0)])]);

    const { cells: lines } = await detailsOf('#173');

    expect(lines.filter((line) => !line.startsWith(' '))).toEqual([
      expect.stringMatching(/^refine\s+no data\s+-$/),
      expect.stringMatching(/^design\s+no data\s+-$/),
      expect.stringMatching(/^document\s+no data\s+-$/),
      expect.stringMatching(/^implement\s+1k\s+0\s+1k\s+100%\s+-$/),
      expect.stringMatching(/^verify\s+no data\s+-$/),
      expect.stringMatching(/^total\s+1k\s+0\s+1k\s+-$/),
    ]);
  });

  it('names each verification fix session and sorts them into a verify stage after the fix stage', async () => {
    await writeLog([
      runLine(174, 'done', '2026-11-04T12:00:00.000Z', [
        session('overnight-session-1', 1000, 0, 0),
        session('verify-fix-1', 1000, 0, 0),
        session('verify-fix-2', 500, 0, 0),
        session('fix-session-blocking', 500, 0, 0),
        session('some-other-label', 1000, 0, 0),
      ]),
    ]);

    const { cells: lines } = await detailsOf('#174');

    expect(lines.filter((line) => line.startsWith('  '))).toEqual([
      expect.stringMatching(/^ {2}implement\s+1k\s+0\s+1k\s+25%\s+-$/),
      expect.stringMatching(/^ {4}plan step 1\s+1k\s+0\s+1k\s+25%\s+-$/),
      expect.stringMatching(/^ {2}fix\s+500\s+0\s+500\s+13%\s+-$/),
      expect.stringMatching(/^ {4}fix blocking findings\s+500\s+0\s+500\s+13%\s+-$/),
      expect.stringMatching(/^ {2}verify\s+1\.5k\s+0\s+1\.5k\s+38%\s+-$/),
      expect.stringMatching(/^ {4}verification fix 1\s+1k\s+0\s+1k\s+25%\s+-$/),
      expect.stringMatching(/^ {4}verification fix 2\s+500\s+0\s+500\s+13%\s+-$/),
      expect.stringMatching(/^ {2}other\s+1k\s+0\s+1k\s+25%\s+-$/),
      expect.stringMatching(/^ {4}some-other-label\s+1k\s+0\s+1k\s+25%\s+-$/),
    ]);
  });
});

describe('runMetrics: pull request outcome', () => {
  it("shows the issue's linked pull request with its size, review rounds, comments and verification result", async () => {
    const openedAt = localTimestamp(2026, 1, 5, 12);
    const mergedAt = localTimestamp(2026, 1, 6, 10);
    await writeLog([
      runLine(180, 'done', localTimestamp(2026, 1, 4, 12), [session('overnight-session-1', 1000, 0, 0)]),
      outcomeLine(180, openedAt, 'pr', {
        number: 42,
        branch: 'yaawn/180-slug',
        state: 'open',
        openedAt,
        verifyResult: 'passed',
      }),
      outcomeLine(180, localTimestamp(2026, 1, 6, 12), 'pr', {
        number: 42,
        state: 'merged',
        mergedAt,
        additions: 120,
        deletions: 30,
        reviewRounds: 2,
        comments: 5,
      }),
    ]);

    const { stdout, panels } = await detailsOf('#180');

    expect(stdout).toContain('Unreadable lines: 0');
    expect(panels.slice(-4)).toEqual([
      'Pull request #42: merged',
      '  Opened 2026-01-05 12:00, merged 2026-01-06 10:00',
      '  Size +120 -30 lines, 2 review rounds, 5 comments',
      '  Verification: passed',
    ]);
  });

  it('says GitHub could not be reached when gh fails and still shows the logged pull request', async () => {
    await writeLog([
      runLine(180, 'done', '2026-11-04T12:00:00.000Z', [session('overnight-session-1', 1000, 0, 0)]),
      outcomeLine(180, '2026-11-06T12:00:00.000Z', 'pr', { number: 42, state: 'merged' }),
    ]);
    const failingGh: GhRunner = () => Promise.reject(new Error('gh: command not found'));

    const [report = '', details = ''] = (await stdoutPicking(['#180'], 100, {}, failingGh)).split(CLEAR_SCREEN);

    const shown = { offline: report.includes(messages.metricsOffline), pr: details.includes('Pull request #42: merged') };
    expect(shown).toEqual({ offline: true, pr: true });
  });
});

describe('runMetrics: lifecycle timeline', () => {
  /** The timeline row of a milestone: its local time as YYYY-MM-DD HH:MM, its name, then the stage's duration. */
  function timelineRow(time: string, name: string, duration: string): RegExp {
    return new RegExp(`^ {2}${time} {2}${name}\\s+${duration}$`);
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows the timeline from issue created through each workflow step, PR opened and merged, deployment and issue closed, with each stage's duration", async () => {
    await writeLog([
      outcomeLine(181, localTimestamp(2026, 1, 1, 8), 'issue', { createdAt: localTimestamp(2026, 1, 1, 8) }),
      JSON.stringify({
        timestamp: localTimestamp(2026, 1, 2, 12),
        issue: 181,
        step: 'design',
        state: 'done',
        sessions: [session('design', 500, 0, 0)],
      }),
      runLine(181, 'done', localTimestamp(2026, 1, 4, 12), [session('overnight-session-1', 1000, 0, 0)]),
      outcomeLine(181, localTimestamp(2026, 1, 5, 12), 'pr', {
        number: 42,
        branch: 'yaawn/181-slug',
        state: 'open',
        openedAt: localTimestamp(2026, 1, 5, 12),
      }),
      outcomeLine(181, localTimestamp(2026, 1, 6, 12, 30), 'pr', {
        number: 42,
        state: 'merged',
        mergedAt: localTimestamp(2026, 1, 6, 10),
      }),
      outcomeLine(181, localTimestamp(2026, 1, 6, 12, 30), 'deploy', {
        deployedAt: localTimestamp(2026, 1, 6, 11),
        environment: 'production',
        source: 'github-deployments',
      }),
      outcomeLine(181, localTimestamp(2026, 1, 6, 15), 'issue', { closedAt: localTimestamp(2026, 1, 6, 14) }),
    ]);

    const { stdout, panels } = await detailsOf('#181');

    expect(stdout).toContain('Unreadable lines: 0');
    expect(panels.slice(0, 9)).toEqual([
      "Timeline (each stage's duration since the one before)",
      expect.stringMatching(/^ {2}2026-01-01 08:00 {2}issue created$/),
      expect.stringMatching(timelineRow('2026-01-02 12:00', 'design', '28h 00m')),
      expect.stringMatching(timelineRow('2026-01-04 12:00', 'implement', '48h 00m')),
      expect.stringMatching(timelineRow('2026-01-05 12:00', 'PR #42 opened', '24h 00m')),
      expect.stringMatching(timelineRow('2026-01-06 10:00', 'PR #42 merged', '22h 00m')),
      expect.stringMatching(timelineRow('2026-01-06 11:00', 'deployed to production', '1h 00m')),
      expect.stringMatching(timelineRow('2026-01-06 14:00', 'issue closed', '3h 00m')),
      expect.stringMatching(/^ {20}end to end\s+126h 00m$/),
    ]);
    expect(panels.join('\n')).not.toContain('waiting');
  });

  it('leaves out the issue close of an issue reopened after it', async () => {
    await writeLog([
      outcomeLine(187, '2026-11-01T08:00:00.000Z', 'issue', {
        createdAt: '2026-11-01T08:00:00.000Z',
        closedAt: '2026-11-02T08:00:00.000Z',
      }),
      runLine(187, 'done', '2026-11-04T12:00:00.000Z', [session('overnight-session-1', 1000, 0, 0)]),
      outcomeLine(187, '2026-11-05T08:00:00.000Z', 'issue', { closedAt: null }),
    ]);

    const { panels } = await detailsOf('#187');

    expect(panels.join('\n')).not.toContain('issue closed');
  });

  it('shows how long a still-open pull request has been waiting for review and merge since it was opened', async () => {
    const openedAt = localTimestamp(2026, 1, 5, 12);
    await writeLog([
      runLine(182, 'done', localTimestamp(2026, 1, 4, 12), [session('overnight-session-1', 1000, 0, 0)]),
      outcomeLine(182, openedAt, 'pr', { number: 43, branch: 'yaawn/182-slug', state: 'open', openedAt }),
    ]);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 0, 7, 15, 30));

    const { panels } = await detailsOf('#182');

    expect(panels).toContain('  PR #43 waiting for review and merge: 51h 30m since 2026-01-05 12:00');
  });
});

describe('runMetrics: edge-case outcomes', () => {
  it('shows a spike without a pull request as no PR, skipping malformed pull request lines instead of showing their numbers', async () => {
    await writeLog([
      outcomeLine(183, '2026-11-01T08:00:00.000Z', 'issue', { labels: ['Yaawn: Spike'] }),
      runLine(183, 'done', '2026-11-04T12:00:00.000Z', [session('overnight-session-1', 1000, 0, 0)]),
      outcomeLine(183, '2026-11-05T12:00:00.000Z', 'pr', { number: -7, state: 'merged', additions: 999 }),
      '{"type":"outcome","timestamp":"2026-11-05T12:00:00.000Z","issue":183,"kind":"pr","number":',
    ]);

    const { stdout, panels } = await detailsOf('#183');

    expect(stdout).toContain('Unreadable lines: 2');
    expect(panels.at(-1)).toBe('Outcome: no PR (spike)');
    expect(panels.join('\n')).not.toMatch(/Pull request|999|#-7/);
  });

  it('shows a prototype without a merged pull request as not merged', async () => {
    await writeLog([
      outcomeLine(184, '2026-11-01T08:00:00.000Z', 'issue', { labels: ['Yaawn: Prototype'] }),
      runLine(184, 'done', '2026-11-04T12:00:00.000Z', [session('overnight-session-1', 1000, 0, 0)]),
    ]);

    const { panels } = await detailsOf('#184');

    expect(panels.at(-1)).toBe('Outcome: not merged (prototype)');
  });

  it('reports a logged pull request and its failed run although no run logged token usage', async () => {
    await writeLog([
      runLine(186, 'failed', localTimestamp(2026, 1, 4, 12), [sessionWithoutUsage('overnight-session-1')]),
      outcomeLine(186, localTimestamp(2026, 1, 6, 12), 'pr', { number: 44, state: 'merged' }),
    ]);

    const { stdout, panels } = await detailsOf('#186');

    const report = stdout.split(CLEAR_SCREEN)[0] ?? '';
    expect(report).not.toContain(messages.metricsNoData);
    expect(report).toContain(messages.metricsAggregatesTitleLogged);
    expect(panels).toContain('Pull request #44: merged');
    expect(panels).toContainEqual(expect.stringMatching(/^ {2}2026-01-04 12:00 {2}implement \(failed\)/));
  });

  it('shows failed and stopped runs in the timeline alongside the done run, each with its state', async () => {
    await writeLog([
      runLine(185, 'failed', localTimestamp(2026, 1, 2, 12), [session('overnight-session-1', 1000, 0, 0)]),
      runLine(185, 'stopped', localTimestamp(2026, 1, 3, 12), [session('overnight-session-1', 500, 0, 0)]),
      runLine(185, 'done', localTimestamp(2026, 1, 4, 12), [session('overnight-session-1', 800, 0, 0)]),
    ]);

    const { panels } = await detailsOf('#185');

    expect(panels.slice(1, 4)).toEqual([
      expect.stringMatching(/^ {2}2026-01-02 12:00 {2}implement \(failed\)$/),
      expect.stringMatching(/^ {2}2026-01-03 12:00 {2}implement \(stopped\)\s+24h 00m$/),
      expect.stringMatching(/^ {2}2026-01-04 12:00 {2}implement\s+24h 00m$/),
    ]);
  });
});

describe('runMetrics: aggregated outcomes', () => {
  const VALUE = 'Yaawn: Value: ';

  /** The step run of the issue at the time, spending the tokens. */
  function stepRun(issue: number, timestamp: string, tokens: number): string {
    return runLine(issue, 'done', timestamp, [session('overnight-session-1', tokens, 0, 0)]);
  }

  // Two resolved issues (Commercial 48 h, Efficiency 12 h), an open story with an open PR, an open spike without
  // runs and an open issue without labels.
  const AGGREGATE_LINES = [
    outcomeLine(201, '2026-11-01T00:00:00.000Z', 'issue', {
      createdAt: '2026-11-01T00:00:00.000Z',
      closedAt: '2026-11-03T01:00:00.000Z',
      labels: ['Yaawn: Story', `${VALUE}Commercial`],
    }),
    stepRun(201, '2026-11-02T00:00:00.000Z', 1000),
    outcomeLine(201, '2026-11-03T00:00:00.000Z', 'pr', { number: 51, state: 'merged', mergedAt: '2026-11-03T00:00:00.000Z' }),
    outcomeLine(202, '2026-11-02T00:00:00.000Z', 'issue', {
      createdAt: '2026-11-02T00:00:00.000Z',
      closedAt: '2026-11-02T13:00:00.000Z',
      labels: ['Yaawn: Bug'],
    }),
    outcomeLine(202, '2026-11-02T00:00:00.000Z', 'value-class', { label: `${VALUE}Efficiency` }),
    stepRun(202, '2026-11-02T06:00:00.000Z', 3000),
    outcomeLine(202, '2026-11-02T12:00:00.000Z', 'pr', { number: 52, state: 'merged', mergedAt: '2026-11-02T12:00:00.000Z' }),
    outcomeLine(202, '2026-11-02T12:30:00.000Z', 'deploy', { deployedAt: '2026-11-02T12:30:00.000Z' }),
    outcomeLine(203, '2026-11-04T00:00:00.000Z', 'issue', {
      createdAt: '2026-11-04T00:00:00.000Z',
      labels: ['Yaawn: Story', `${VALUE}Commercial`],
    }),
    stepRun(203, '2026-11-05T00:00:00.000Z', 1000),
    outcomeLine(203, '2026-11-06T00:00:00.000Z', 'pr', { number: 53, state: 'open', openedAt: '2026-11-06T00:00:00.000Z' }),
    outcomeLine(204, '2026-11-04T00:00:00.000Z', 'issue', {
      createdAt: '2026-11-04T00:00:00.000Z',
      labels: ['Yaawn: Spike', `${VALUE}Market`],
    }),
    outcomeLine(205, '2026-11-04T00:00:00.000Z', 'issue', { createdAt: '2026-11-04T00:00:00.000Z', labels: [] }),
  ];

  /** The aggregated outcomes section of the report: its title, then each line split into its columns. */
  async function aggregatedOutcomes(
    gh?: GhRunner,
    lines: readonly string[] = AGGREGATE_LINES,
  ): Promise<{ title: string; rows: string[][] }> {
    await writeLog(lines);
    const report = (await stdoutPicking([], 100, {}, gh)).split(CLEAR_SCREEN)[0] ?? '';
    const reportLines = report.split('\n');
    const start = reportLines.findIndex((line) => line.startsWith('Outcomes ('));
    expect(start).toBeGreaterThanOrEqual(0);
    const section = reportLines.slice(start + 1).filter((line) => line.trim() !== '');
    return { title: reportLines[start] ?? '', rows: section.map((line) => line.trim().split(/\s{2,}/)) };
  }

  it('shows token cost per resolved issue, cycle time by value class, and the share of the open backlog and of AI effort per value class, over the logged issues only and marked so', async () => {
    const { title, rows } = await aggregatedOutcomes();

    expect(title).toBe(messages.metricsAggregatesTitleLogged);
    expect(rows).toContainEqual(['Tokens processed per resolved issue: 2k (2 resolved issues)']);
    const valueRows = rows.slice(rows.findIndex((row) => row[0] === 'value class'));
    expect(valueRows.slice(0, 5)).toEqual([
      ['value class', 'open', 'backlog', 'tokens processed', 'effort', 'cycle time (median)'],
      ['Commercial', '1', '33%', '2k', '40%', '48h 00m'],
      ['Efficiency', '0', '0%', '3k', '60%', '12h 00m'],
      ['Market', '1', '33%', '0', '0%', '-'],
      ['no value class', '1', '33%', '0', '0%', '-'],
    ]);
  });

  it("groups the issues' outcomes by work-item type: merged, deployed, open and closed pull requests, no PR, and tokens", async () => {
    const { rows } = await aggregatedOutcomes();

    const typeRows = rows.slice(rows.findIndex((row) => row[0] === 'work-item type'));
    expect(typeRows).toEqual([
      ['work-item type', 'issues', 'merged', 'deployed', 'PR open', 'closed', 'no PR', 'tokens processed'],
      ['Story', '2', '1', '0', '1', '0', '0', '2k'],
      ['Bug', '1', '1', '1', '0', '0', '0', '3k'],
      ['Spike', '1', '0', '0', '0', '0', '1', '0'],
      ['no type', '1', '0', '0', '0', '0', '1', '0'],
    ]);
  });

  /** The work-item table at 80 columns with a recorded pull request of unknown state: its lines as printed. */
  async function workItemTableAt80WithUnknownState(): Promise<string[]> {
    await writeLog([
      ...AGGREGATE_LINES,
      outcomeLine(208, '2026-11-05T00:00:00.000Z', 'issue', { createdAt: '2026-11-05T00:00:00.000Z', labels: ['Yaawn: Story'] }),
      stepRun(208, '2026-11-06T00:00:00.000Z', 1_234_567),
      outcomeLine(208, '2026-11-07T00:00:00.000Z', 'pr', { number: 58 }),
    ]);
    const reportLines = ((await stdoutPicking([], 80)).split(CLEAR_SCREEN)[0] ?? '').split('\n');
    const start = reportLines.findIndex((line) => /\s{2}issues\s{2}.*\s{2}unknown\s{2}/.test(line));
    expect(start).toBeGreaterThanOrEqual(0);
    const end = reportLines.findIndex((line, index) => index > start && line.trim() === '');
    return reportLines.slice(start, end === -1 ? undefined : end);
  }

  it('shows the unknown column and the full tokens processed title in the work-item table at 80 columns', async () => {
    const typeTable = await workItemTableAt80WithUnknownState();

    expect(typeTable[0]?.trim().split(/\s{2,}/).slice(1)).toEqual([
      'issues',
      'merged',
      'deployed',
      'PR open',
      'closed',
      'no PR',
      'unknown',
      'tokens processed',
    ]);
  });

  it('fits every line of the work-item table into 80 columns when a pull request has an unknown state', async () => {
    const typeTable = await workItemTableAt80WithUnknownState();

    expect(typeTable.filter((line) => Array.from(line).length > 80)).toEqual([]);
  });

  it("folds an issue's lines in log order: a reopened issue counts as open, a removed value label as no value class", async () => {
    const { rows } = await aggregatedOutcomes(undefined, [
      outcomeLine(207, '2026-11-01T00:00:00.000Z', 'issue', {
        createdAt: '2026-11-01T00:00:00.000Z',
        closedAt: '2026-11-02T00:00:00.000Z',
        labels: ['Yaawn: Story', `${VALUE}Commercial`],
      }),
      outcomeLine(207, '2026-11-01T00:00:00.000Z', 'value-class', { label: `${VALUE}Commercial` }),
      stepRun(207, '2026-11-01T12:00:00.000Z', 1000),
      outcomeLine(207, '2026-11-03T00:00:00.000Z', 'issue', { closedAt: null, labels: ['Yaawn: Story'] }),
    ]);

    const valueRows = rows.slice(rows.findIndex((row) => row[0] === 'value class'));
    expect(valueRows.slice(0, 2)).toEqual([
      ['value class', 'open', 'backlog', 'tokens processed', 'effort', 'cycle time (median)'],
      ['no value class', '1', '100%', '1k', '100%', '-'],
    ]);
  });

  it('averages the cost over the resolved issues with complete usage only: missing usage is unknown, not zero', async () => {
    const merged = (issue: number, number: number): string =>
      outcomeLine(issue, '2026-11-03T00:00:00.000Z', 'pr', { number, state: 'merged' });

    const { rows } = await aggregatedOutcomes(undefined, [
      stepRun(211, '2026-11-01T00:00:00.000Z', 1000),
      merged(211, 61),
      runLine(212, 'done', '2026-11-01T00:00:00.000Z', [sessionWithoutUsage('overnight-session-1')]),
      merged(212, 62),
      runLine(213, 'done', '2026-11-01T00:00:00.000Z', [
        session('overnight-session-1', 3000, 0, 0),
        sessionWithoutUsage('review-1'),
      ]),
      merged(213, 63),
      merged(214, 64),
    ]);

    expect(rows).toContainEqual(['Tokens processed per resolved issue: 1k (partial: 1 of 4 resolved issues with complete usage)']);
  });

  it('shows no data for the cost when no resolved issue has complete usage', async () => {
    const { rows } = await aggregatedOutcomes(undefined, [
      runLine(215, 'done', '2026-11-01T00:00:00.000Z', [sessionWithoutUsage('overnight-session-1')]),
      outcomeLine(215, '2026-11-03T00:00:00.000Z', 'pr', { number: 65, state: 'merged' }),
    ]);

    expect(rows).toContainEqual(['Tokens processed per resolved issue: no data (none of 1 resolved issues has complete usage)']);
  });

  it("takes the open backlog from GitHub's open issues when gh lists them", async () => {
    const gh: GhRunner = (args) =>
      Promise.resolve(
        args[0] === 'issue' && args[1] === 'list'
          ? JSON.stringify([
              { number: 203, createdAt: '2026-11-04T00:00:00.000Z', labels: [{ name: 'Yaawn: Story' }, { name: `${VALUE}Commercial` }] },
              { number: 206, createdAt: '2026-11-07T00:00:00.000Z', labels: [{ name: `${VALUE}Future` }] },
            ])
          : 'null',
      );

    const { title, rows } = await aggregatedOutcomes(gh);

    expect(title).toBe(messages.metricsAggregatesTitle);
    const backlog = rows
      .slice(rows.findIndex((row) => row[0] === 'value class') + 1)
      .filter((row) => row[1] !== '0')
      .map((row) => row.slice(0, 3));
    expect(backlog.slice(0, 2)).toEqual([
      ['Commercial', '1', '50%'],
      ['Future', '1', '50%'],
    ]);
  });
});
