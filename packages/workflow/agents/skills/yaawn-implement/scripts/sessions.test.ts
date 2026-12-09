import { type ChildProcess, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { plansDir, settingsPath } from '../../../lib/yaawn-paths.js';
import { reviewPerspectives } from '../../../lib/yaawn-review-perspectives.js';
import { type LaneSession, laneMetricsPath } from './metrics.js';
import { implementTranscriptPath, usageReportPath } from './session-files.js';
import type { SessionHandle, SessionSpec } from './session-specs.js';
import { parseUnblockMarker } from './stages.js';
import {
  CauseWaiter,
  type RetryClock,
  announceFinding,
  announceFix,
  announceReviewTurn,
  announceStep,
  announceUnblock,
  runSession,
  startSessionClock,
  stopSessionOnShutdown,
} from './sessions.js';

const spawned = vi.hoisted(() => ({
  env: [] as (NodeJS.ProcessEnv | undefined)[],
  args: [] as string[][],
  stdio: [] as unknown[],
  stdin: [] as string[],
  // One per spawn, in order; a spawn past the end exits 0 with no output.
  // A hanging spawn never exits on its own — only when it is killed.
  outcomes: [] as { code: number; stdout?: string; stderr?: string; hang?: boolean }[],
  hanging: null as ChildProcess | null,
}));

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  const { EventEmitter } = await import('node:events');
  const { PassThrough } = await import('node:stream');
  return {
    ...actual,
    spawn: (
      _command: string,
      args: string[],
      options: { env?: NodeJS.ProcessEnv; stdio?: unknown },
    ): ChildProcess => {
      spawned.env.push(options.env);
      spawned.args.push(args);
      spawned.stdio.push(options.stdio);
      const stdin = new PassThrough();
      const received: Buffer[] = [];
      stdin.on('data', (chunk: Buffer) => received.push(chunk));
      stdin.on('end', () => spawned.stdin.push(Buffer.concat(received).toString()));
      const outcome = spawned.outcomes.shift() ?? { code: 0 };
      const child = Object.assign(new EventEmitter(), {
        pid: outcome.hang ? 424_242 : undefined,
        stdin,
        stdout: new PassThrough(),
        stderr: new PassThrough(),
      });
      if (outcome.hang) {
        spawned.hanging = child as unknown as ChildProcess;
        return spawned.hanging;
      }
      setImmediate(() => {
        child.stdout.end(outcome.stdout ?? '');
        child.stderr.end(outcome.stderr ?? '');
        child.emit('exit', outcome.code, null);
      });
      return child as unknown as ChildProcess;
    },
  };
});

describe('startSessionClock', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-07T01:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps the start it read when created and reads the end and duration when called', () => {
    const clock = startSessionClock();
    vi.advanceTimersByTime(12 * 60_000 + 345);

    expect(clock()).toEqual({
      durationMs: 12 * 60_000 + 345,
      startedAt: '2026-11-07T01:00:00.000Z',
      endedAt: '2026-11-07T01:12:00.345Z',
    });
  });

  it('reads a later end on a later call, never moving the start', () => {
    const clock = startSessionClock();
    vi.advanceTimersByTime(1_000);
    clock();
    vi.advanceTimersByTime(4_000);

    expect(clock()).toEqual({
      durationMs: 5_000,
      startedAt: '2026-11-07T01:00:00.000Z',
      endedAt: '2026-11-07T01:00:05.000Z',
    });
  });

  it('reads a duration of 0 when the system clock jumps back during the session', () => {
    const clock = startSessionClock();
    vi.advanceTimersByTime(5_000);
    vi.setSystemTime(new Date('2026-11-07T00:00:00Z'));

    expect(clock().durationMs).toBe(0);
  });
});

describe('runSession', () => {
  let dir: string;
  let previousCwd: string;
  let promptPath: string;

  // Read dir and promptPath when called, after beforeEach has set them.
  const issueOf = (number: number): SessionSpec['target'] => ({
    number,
    title: 't',
    body: '',
    labels: [],
    blockedBy: [],
  });
  const sessionOf = (
    agent: SessionSpec['agent'],
    overrides: Partial<SessionSpec> = {},
  ): SessionSpec => ({
    agent,
    target: issueOf(134),
    promptPath,
    kind: 'implement',
    label: 'implement',
    transcriptPath: path.join(dir, 'transcript.md'),
    usagePath: path.join(dir, 'usage'),
    ...overrides,
  });
  const handleOf = (
    agent: SessionSpec['agent'],
    overrides: Partial<SessionHandle> = {},
  ): SessionHandle => ({
    laneAgent: agent,
    laneIssue: 134,
    usage: new Map(),
    current: null,
    inFlight: null,
    timeouts: { verifyCommandMs: 60 * 60_000, sessionMs: 120 * 60_000 },
    stop: new AbortController(),
    outOfIssue: new Map(),
    yaawnDefects: new Map(),
    installedChanges: new Map(),
    blockers: new Map(),
    ...overrides,
  });
  const endHanging = (code: number | null, signal?: string | number): void => {
    const child = spawned.hanging;
    spawned.hanging = null;
    if (!child) return;
    (child.stdout as PassThrough | null)?.end();
    (child.stderr as PassThrough | null)?.end();
    child.emit('exit', code, signal);
  };
  const isoTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
  const isoWindow = expect.objectContaining({
    startedAt: expect.stringMatching(isoTimestamp),
    endedAt: expect.stringMatching(isoTimestamp),
  });

  beforeEach(() => {
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), 'yaawn-sessions-'));
    process.chdir(dir);
    // A repository of its own, so the settings file is read from this main copy.
    execFileSync('git', ['init', '-q'], { stdio: 'ignore' });
    mkdirSync(plansDir, { recursive: true });
    promptPath = path.join(dir, 'prompt.md');
    writeFileSync(promptPath, 'do the step');
    vi.stubEnv('CODEX_HOME', path.join(dir, 'codex-home'));
    spawned.env = [];
    spawned.args = [];
    spawned.stdio = [];
    spawned.stdin = [];
    spawned.outcomes = [];
    spawned.hanging = null;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  it('gives a vibe session the model configured for its stage through VIBE_ACTIVE_MODEL', async () => {
    writeFileSync(
      settingsPath,
      JSON.stringify({ models: { implement: 'my-vibe-model' } }),
    );
    const spec = sessionOf('vibe', {
      target: issueOf(126),
      transcriptPath: path.join(dir, 'transcript'),
    });

    await runSession(spec, [], handleOf('vibe', { laneIssue: 126 }));

    expect(spawned.env[0]?.VIBE_ACTIVE_MODEL).toBe('my-vibe-model');
  });

  it("pipes a codex session's prompt to its stdin and runs it in the lane's worktree", async () => {
    await runSession(sessionOf('codex'), [], handleOf('codex'));

    expect(spawned.stdio[0]).toEqual(['pipe', 'pipe', 'pipe']);
    expect(spawned.stdin).toEqual(['do the step']);
    expect(spawned.args[0]).not.toContain('do the step');
    const args = spawned.args[0] ?? [];
    expect(args[args.indexOf('--cd') + 1]).toBe(process.cwd());
  });

  it("records an antigravity session's usage from the result event it prints to stdout", async () => {
    spawned.outcomes = [
      {
        code: 0,
        stdout: [
          JSON.stringify({ type: 'init', conversation_id: 'c-1' }),
          JSON.stringify({
            type: 'result',
            status: 'SUCCESS',
            usage: { input_tokens: 2_000, output_tokens: 30, cache_read_tokens: 1_500 },
          }),
          '',
        ].join('\n'),
      },
    ];
    const handle = handleOf('antigravity');

    await runSession(sessionOf('antigravity'), [], handle);

    expect(handle.usage.get(134)?.[0]?.usage).toEqual({
      allAgents: { inputTokens: 2_000, cachedTokens: 1_500, outputTokens: 30 },
    });
  });

  it('records the wall-clock window a finished session ran in', async () => {
    const handle = handleOf('codex');
    const from = Date.now();

    await runSession(sessionOf('codex'), [], handle);

    const to = Date.now();
    const record = handle.usage.get(134)?.[0];
    const startedAt = Date.parse(record?.startedAt ?? '');
    const endedAt = Date.parse(record?.endedAt ?? '');

    expect(record).toEqual(isoWindow);
    expect(startedAt).toBeGreaterThanOrEqual(from);
    expect(endedAt).toBeGreaterThanOrEqual(startedAt);
    expect(endedAt).toBeLessThanOrEqual(to);
  });

  describe('a lane stopped while a session runs', () => {
    beforeEach(() => {
      vi.spyOn(process, 'kill').mockImplementation(() => true);
      vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      // The test runner's own stdin: never watch, drain, or close it.
      vi.spyOn(process.stdin, 'on').mockReturnThis();
      vi.spyOn(process.stdin, 'off').mockReturnThis();
      vi.spyOn(process.stdin, 'resume').mockReturnThis();
      vi.spyOn(process.stdin, 'destroy').mockReturnThis();
    });

    it("writes the in-flight session's wall-clock window into the lane metrics file", async () => {
      spawned.outcomes = [{ code: 0, hang: true }];
      const handle = handleOf('codex');
      const from = Date.now();
      const running = runSession(sessionOf('codex'), [], handle);
      const release = stopSessionOnShutdown(handle);
      // Only the lane's own handler, never the test runner's.
      const stopLane = process.listeners('SIGHUP').at(-1);

      stopLane?.('SIGHUP');
      const to = Date.now();
      const lane = JSON.parse(readFileSync(laneMetricsPath(134), 'utf-8')) as {
        sessions: LaneSession[];
      };
      release();
      endHanging(null, 'SIGTERM');
      await running;
      const record = lane.sessions[0];
      const startedAt = Date.parse(record?.startedAt ?? '');
      const endedAt = Date.parse(record?.endedAt ?? '');

      expect(record).toEqual(isoWindow);
      expect(startedAt).toBeGreaterThanOrEqual(from);
      expect(endedAt).toBeGreaterThanOrEqual(startedAt);
      expect(endedAt).toBeLessThanOrEqual(to);
    });
  });

  describe('an antigravity session after an earlier one on the same transcript', () => {
    const conversationId = '0f6c2a4e-8b1d-4c3e-9a57-2d8e1f0b6c3a';
    const agySpec = (): SessionSpec =>
      sessionOf('antigravity', {
        label: 'overnight-session-1',
        transcriptPath: implementTranscriptPath(134, 1, 'antigravity'),
      });
    const earlierTranscript = (...events: object[]): void => {
      writeFileSync(
        agySpec().transcriptPath,
        events.map((event) => `${JSON.stringify(event)}\n`).join(''),
      );
    };
    const conversationArgs = (args: string[] = []): string[] =>
      args.slice(args.indexOf('--conversation'));

    it('goes on with the conversation the earlier session left interrupted', async () => {
      earlierTranscript({ type: 'init', conversation_id: conversationId });

      await runSession(agySpec(), [], handleOf('antigravity'));

      expect(conversationArgs(spawned.args[0])).toEqual(['--conversation', conversationId]);
    });

    it('names the resumed conversation in the tail', async () => {
      earlierTranscript({ type: 'init', conversation_id: conversationId });
      const tail: string[] = [];

      await runSession(agySpec(), tail, handleOf('antigravity'));

      expect(tail).toContain(
        `overnight-session-1 resumes the interrupted agy conversation ${conversationId}`,
      );
    });

    it('starts fresh after an earlier session that finished', async () => {
      earlierTranscript(
        { type: 'init', conversation_id: conversationId },
        { type: 'result', status: 'SUCCESS', conversation_id: conversationId },
      );

      await runSession(agySpec(), [], handleOf('antigravity'));

      expect(spawned.args[0]).not.toContain('--conversation');
    });
  });

  // Each lane is its own process in its own worktree, so the lanes run here
  // one after the other, each with its worktree as the working directory.
  // parallel.test.ts launches real lane processes and has no seam to fake
  // the agent spawn inside them, so these lanes are proven here.
  describe('parallel antigravity lanes', () => {
    const lanes = [
      { issue: 201, conversation: 'conv-lane-a' },
      { issue: 202, conversation: 'conv-lane-b' },
    ];
    let handles: SessionHandle[];
    let specs: SessionSpec[];
    let laneDirs: string[];

    const laneStdout = (conversation: string): string =>
      [
        JSON.stringify({ type: 'init', conversation_id: conversation }),
        JSON.stringify({
          type: 'result',
          status: 'SUCCESS',
          conversation_id: conversation,
          usage: { input_tokens: 100, output_tokens: 10 },
        }),
        '',
      ].join('\n');

    async function runLane(laneDir: string, spec: SessionSpec): Promise<SessionHandle> {
      process.chdir(laneDir);
      const handle = handleOf('antigravity', { laneIssue: spec.target.number });
      await runSession(spec, [], handle);
      return handle;
    }

    beforeEach(async () => {
      laneDirs = lanes.map(({ issue }) => {
        const laneDir = path.join(dir, `yaawn-${issue}-lane`);
        mkdirSync(path.join(laneDir, plansDir), { recursive: true });
        execFileSync('git', ['init', '-q'], { cwd: laneDir, stdio: 'ignore' });
        writeFileSync(path.join(laneDir, 'prompt.md'), `lane ${issue} step`);
        return laneDir;
      });
      specs = lanes.map(({ issue }, index) =>
        sessionOf('antigravity', {
          target: issueOf(issue),
          promptPath: path.join(laneDirs[index], 'prompt.md'),
          label: 'overnight-session-1',
          transcriptPath: implementTranscriptPath(issue, 1, 'antigravity'),
          usagePath: usageReportPath(issue, 'overnight-session-1'),
        }),
      );
      // Lane A was interrupted in an earlier run; lane B never ran.
      writeFileSync(
        path.join(laneDirs[0], specs[0].transcriptPath),
        `${JSON.stringify({ type: 'init', conversation_id: 'conv-lane-a' })}\n`,
      );
      spawned.outcomes = lanes.map(({ conversation }) => ({
        code: 0,
        stdout: laneStdout(conversation),
      }));
      handles = [];
      for (const [index, spec] of specs.entries()) {
        handles.push(await runLane(laneDirs[index], spec));
      }
    });

    it("resumes lane A's conversation in lane A only, never in lane B", () => {
      expect(spawned.args.map((args) => args.includes('--conversation'))).toEqual([
        true,
        false,
      ]);
    });

    it("gives each lane's agy its own prompt", () => {
      expect(spawned.args.map((args) => args[args.indexOf('-p') + 1])).toEqual([
        'lane 201 step',
        'lane 202 step',
      ]);
    });

    it("writes each lane's transcript into its own worktree", () => {
      const transcripts = specs.map((spec, index) =>
        readFileSync(path.join(laneDirs[index], spec.transcriptPath), 'utf-8'),
      );

      expect(transcripts).toEqual(lanes.map(({ conversation }) => laneStdout(conversation)));
    });

    it("names each lane's session files after its own issue", () => {
      expect(specs.map(({ transcriptPath, usagePath }) => [transcriptPath, usagePath])).toEqual([
        [
          '.yaawn/plans/yaawn-201-overnight-session-1.jsonl',
          '.yaawn/plans/yaawn-201-overnight-session-1-usage',
        ],
        [
          '.yaawn/plans/yaawn-202-overnight-session-1.jsonl',
          '.yaawn/plans/yaawn-202-overnight-session-1-usage',
        ],
      ]);
    });

    it("records each lane's usage under its own issue", () => {
      expect(handles.map((handle, index) => handle.usage.has(lanes[index].issue))).toEqual([
        true,
        true,
      ]);
    });
  });

  describe('codex failures', () => {
    const now = new Date(2026, 10, 14, 1, 0).getTime();
    // codex exec prints its fatal errors as "ERROR: <message>" on stderr.
    const rateLimited =
      'ERROR: stream error: exceeded retry limit, last status: 429 Too Many Requests';
    const authExpired =
      'ERROR: Your access token could not be refreshed because your refresh token has expired. Please log out and sign in again.';
    let waits: number[];
    let clock: RetryClock;

    beforeEach(() => {
      waits = [];
      clock = {
        now: () => now,
        wait: (ms) => {
          waits.push(ms);
          return Promise.resolve();
        },
      };
    });

    it('probes a usage limit without a stated reset with pauses of 5, 10, 20, then 30 minutes, with no cap on the retries', async () => {
      spawned.outcomes = [
        ...Array.from({ length: 6 }, () => ({ code: 1, stderr: rateLimited })),
        { code: 0 },
      ];
      const handle = handleOf('codex');

      const code = await runSession(sessionOf('codex'), [], handle, clock);

      expect(code).toBe(0);
      expect(waits).toEqual([5, 10, 20, 30, 30, 30].map((minutes) => minutes * 60_000));
      expect(handle.usage.get(134)?.map(({ session }) => session)).toEqual([
        'implement',
        'implement retry 1',
        'implement retry 2',
        'implement retry 3',
        'implement retry 4',
        'implement retry 5',
        'implement retry 6',
      ]);
    });

    it('waits until the reset time a codex rate-limit error states, then runs again', async () => {
      spawned.outcomes = [
        {
          code: 1,
          stderr:
            "ERROR: You've hit your usage limit. Upgrade to Pro or try again at Nov 14th, 2026 3:45 AM.",
        },
        { code: 1, stderr: "ERROR: You've hit your usage limit. Try again in 1 hour 5 minutes." },
        { code: 0 },
      ];

      const code = await runSession(sessionOf('codex'), [], handleOf('codex'), clock);

      expect(code).toBe(0);
      expect(spawned.args).toHaveLength(3);
      expect(waits).toEqual([
        new Date(2026, 10, 14, 3, 45).getTime() - now + 30_000,
        65 * 60_000 + 30_000,
      ]);
    });

    it('announces the pause as a wait marker with the stated reset, so the launcher can print it', async () => {
      spawned.outcomes = [
        {
          code: 1,
          stderr:
            "ERROR: You've hit your usage limit. Upgrade to Pro or try again at Nov 14th, 2026 3:45 AM.",
        },
        { code: 0 },
      ];
      const log = vi.fn();
      vi.spyOn(console, 'log').mockImplementation(log);
      try {
        const code = await runSession(sessionOf('codex'), [], handleOf('codex'), clock);

        expect(code).toBe(0);
        expect(log).toHaveBeenCalledWith(
          `yaawn-wait: 134 codex usage-limit ${new Date(2026, 10, 14, 3, 45).getTime()} implement`,
        );
      } finally {
        vi.restoreAllMocks();
      }
    });

    it('announces an outage wait as a wait marker without a reset', async () => {
      spawned.outcomes = [
        { code: 1, stderr: 'ERROR: exceeded retry limit, last status: 503 Service Unavailable' },
        { code: 0 },
      ];
      const log = vi.fn();
      vi.spyOn(console, 'log').mockImplementation(log);
      try {
        const code = await runSession(sessionOf('codex'), [], handleOf('codex'), clock);

        expect(code).toBe(0);
        expect(log).toHaveBeenCalledWith('yaawn-wait: 134 codex outage 0 implement');
      } finally {
        vi.restoreAllMocks();
      }
    });

    it('waits out a stated reset more than 5 hours away, then runs the session again', async () => {
      spawned.outcomes = [
        { code: 1, stderr: "ERROR: You've hit your usage limit. Try again in 2 days 3 hours." },
        { code: 0 },
      ];

      const code = await runSession(sessionOf('codex'), [], handleOf('codex'), clock);

      expect(code).toBe(0);
      expect(spawned.args).toHaveLength(2);
      expect(waits).toEqual([51 * 60 * 60_000 + 30_000]);
    });

    it('waits out an outage 1, 2, 4, 8, 15, then 30 minutes, then stops the lane as an outside cause', async () => {
      spawned.outcomes = Array.from({ length: 7 }, () => ({
        code: 1,
        stderr: 'ERROR: exceeded retry limit, last status: 503 Service Unavailable',
      }));
      const handle = handleOf('codex');
      const tail: string[] = [];

      const code = await runSession(sessionOf('codex'), tail, handle, clock);
      const later = await runSession(sessionOf('codex'), tail, handle, clock);

      expect(code).toBe(1);
      expect(later).not.toBe(0);
      expect(spawned.args).toHaveLength(7);
      expect(waits).toEqual([1, 2, 4, 8, 15, 30].map((minutes) => minutes * 60_000));
      expect(handle.outsideCause).toEqual({ kind: 'lasting-outage', tool: 'codex' });
      expect(tail).toContain(
        "codex stayed unreachable for about an hour — check its service status and this machine's network, then relaunch the run",
      );
    });

    it("numbers a wait's rerun of a repair session after the repair's own retry number", async () => {
      spawned.outcomes = [{ code: 1, stderr: rateLimited }, { code: 0 }];
      const handle = handleOf('codex');

      await runSession(
        sessionOf('codex', { label: 'overnight-session-1 retry 2' }),
        [],
        handle,
        clock,
      );

      expect(handle.usage.get(134)?.map(({ session }) => session)).toEqual([
        'overnight-session-1 retry 2',
        'overnight-session-1 retry 3',
      ]);
    });

    it('ends a wait at once on a stop signal and starts no further session', async () => {
      spawned.outcomes = [{ code: 1, stderr: rateLimited }, { code: 0 }];
      const handle = handleOf('codex');
      const tail: string[] = [];
      const stoppingClock: RetryClock = {
        now: () => now,
        wait: () => {
          handle.stop.abort();
          return Promise.resolve();
        },
      };

      const code = await runSession(sessionOf('codex'), tail, handle, stoppingClock);

      expect(code).toBeNull();
      expect(spawned.args).toHaveLength(1);
      expect(tail.at(-1)).toBe('implement stopped while waiting: the lane is stopping');
    });

    it("fails the lane with a re-authentication message when codex's sign-in expired, never retrying", async () => {
      spawned.outcomes = [{ code: 1, stderr: authExpired }];
      const handle = handleOf('codex');
      const tail: string[] = [];

      await runSession(sessionOf('codex'), tail, handle, clock);
      const later = await runSession(sessionOf('codex'), tail, handle, clock);

      expect(spawned.args).toHaveLength(1);
      expect(waits).toEqual([]);
      expect(later).not.toBe(0);
      expect(tail.join('\n')).toMatch(
        /codex authentication expired — re-authentication needed: run `codex login`/,
      );
    });

    it('retries only a failed codex session whose error output names a recoverable cause', async () => {
      spawned.outcomes = [
        { code: 0, stderr: rateLimited },
        { code: 1, stdout: 'the report mentions a rate limit' },
        { code: 1, stderr: 'ERROR: the model refused' },
        { code: 1, stderr: rateLimited },
        { code: 0 },
      ];

      await runSession(sessionOf('codex'), [], handleOf('codex'), clock);
      await runSession(sessionOf('codex'), [], handleOf('codex'), clock);
      await runSession(sessionOf('codex'), [], handleOf('codex'), clock);
      expect(spawned.args).toHaveLength(3);
      await runSession(sessionOf('codex'), [], handleOf('codex'), clock);

      expect(spawned.args).toHaveLength(5);
      expect(waits).toEqual([5 * 60_000]);
    });
  });

  describe("every agent's failures", () => {
    const now = new Date(2026, 10, 14, 1, 0).getTime();
    let waits: number[];
    let clock: RetryClock;

    beforeEach(() => {
      waits = [];
      clock = {
        now: () => now,
        wait: (ms) => {
          waits.push(ms);
          return Promise.resolve();
        },
      };
    });

    it("stops the lane with a claude re-authentication line when claude's result event says its login expired, skipping later sessions", async () => {
      spawned.outcomes = [
        {
          code: 1,
          stdout: `${JSON.stringify({
            type: 'result',
            subtype: 'success',
            is_error: true,
            result: 'Login expired · Please run /login',
            api_error_status: 401,
          })}\n`,
        },
      ];
      const handle = handleOf('claude');
      const tail: string[] = [];

      await runSession(sessionOf('claude'), tail, handle, clock);
      const later = await runSession(sessionOf('claude'), tail, handle, clock);

      expect(handle.outsideCause).toEqual({ kind: 'expired-login', tool: 'claude' });
      expect(tail).toContain(
        'claude login expired — re-authentication needed: run `claude auth login` on this machine, then relaunch the run',
      );
      expect(spawned.args).toHaveLength(1);
      expect(waits).toEqual([]);
      expect(later).not.toBe(0);
    });

    it('waits out a vibe rate limit until its stated reset, then runs the session again', async () => {
      spawned.outcomes = [
        {
          code: 1,
          stderr:
            "You've hit your rate limit. Please wait for your limit to reset in 2 hours 5 minutes or switch to auto model to continue.",
        },
        { code: 0 },
      ];

      const code = await runSession(sessionOf('vibe'), [], handleOf('vibe'), clock);

      expect(code).toBe(0);
      expect(spawned.args).toHaveLength(2);
      expect(waits).toEqual([125 * 60_000 + 30_000]);
    });

    it("finds a full disk in a vibe session's error output even when more than 20 diagnostic lines follow it", async () => {
      const diagnostics = Array.from({ length: 40 }, (_, line) => `  at frame ${line}`);
      spawned.outcomes = [
        {
          code: 1,
          stderr: ['OSError: [Errno 28] No space left on device', ...diagnostics].join('\n'),
        },
      ];
      const handle = handleOf('vibe');

      await runSession(sessionOf('vibe'), [], handle, clock);

      expect(handle.outsideCause).toEqual({ kind: 'full-disk' });
    });

    it('stops the lane with a full-disk line when a vibe session ran out of disk space', async () => {
      spawned.outcomes = [
        { code: 1, stderr: 'OSError: [Errno 28] No space left on device' },
      ];
      const handle = handleOf('vibe');
      const tail: string[] = [];

      await runSession(sessionOf('vibe'), tail, handle, clock);

      expect(handle.outsideCause).toEqual({ kind: 'full-disk' });
      expect(tail).toContain(
        'the disk is full — free space on this machine, then relaunch the run',
      );
      expect(spawned.args).toHaveLength(1);
    });
  });

  describe('session timeout', () => {
    const groupGone = (): never => {
      throw Object.assign(new Error('no such process group'), { code: 'ESRCH' });
    };
    const timingOut = (sessionMs: number): SessionHandle =>
      handleOf('codex', { timeouts: { verifyCommandMs: 60 * 60_000, sessionMs } });

    it('stops a session that runs past the session timeout and returns a failed attempt without rerunning it', async () => {
      spawned.outcomes = [{ code: 0, hang: true }];
      const signals: (string | number | undefined)[] = [];
      vi.spyOn(process, 'kill').mockImplementation((_pid, signal) => {
        if (signal === 0) return spawned.hanging ? true : groupGone();
        signals.push(signal);
        endHanging(null, signal);
        return true;
      });
      const tail: string[] = [];

      const code = await runSession(sessionOf('codex'), tail, timingOut(20));

      expect({ code, sessions: spawned.args.length, signals }).toEqual({
        code: null,
        sessions: 1,
        signals: ['SIGTERM'],
      });
      expect(tail).toContain('implement ran past the session timeout of 20 ms and was stopped');
    });

    it("sends SIGKILL to a timed-out session's process group after the grace period when a member outlives its leader, before the session settles", async () => {
      spawned.outcomes = [{ code: 0, hang: true }];
      const signals: (string | number | undefined)[] = [];
      vi.spyOn(process, 'kill').mockImplementation((_pid, signal) => {
        if (signal === 0) return signals.includes('SIGKILL') ? groupGone() : true;
        signals.push(signal);
        endHanging(null, signal);
        return true;
      });
      let now = 0;
      const graceClock: RetryClock = {
        now: () => now,
        wait: (ms) => {
          now += ms;
          return Promise.resolve();
        },
      };

      await runSession(sessionOf('codex'), [], timingOut(20), graceClock);

      expect({ signals, waitedMs: now }).toEqual({
        signals: ['SIGTERM', 'SIGKILL'],
        waitedMs: 10_000,
      });
    });

    it('never fires a session timeout above the 2^31-1 ms timer limit early', async () => {
      spawned.outcomes = [{ code: 0, hang: true }];
      vi.spyOn(process, 'kill').mockImplementation(() => true);
      setTimeout(() => endHanging(0), 50);
      const tail: string[] = [];

      const code = await runSession(sessionOf('codex'), tail, timingOut(36_000 * 60_000));

      expect({ code, timedOut: tail.some((line) => line.includes('session timeout')) }).toEqual({
        code: 0,
        timedOut: false,
      });
    });
  });

  describe('CauseWaiter', () => {
    it('stops the lane naming gh when a gh outage outlasts the outage waits', async () => {
      const waits: number[] = [];
      const clock: RetryClock = {
        now: () => 0,
        wait: (ms) => {
          waits.push(ms);
          return Promise.resolve();
        },
      };
      const handle = handleOf('codex');
      const tail: string[] = [];
      const waiter = new CauseWaiter(handle, tail, clock);

      const reruns: boolean[] = [];
      for (let i = 0; i < 7; i += 1) {
        reruns.push(await waiter.waitOut({ kind: 'outage' }, 'gh', 'plan fetch'));
      }

      expect(reruns).toEqual([true, true, true, true, true, true, false]);
      expect(handle.outsideCause).toEqual({ kind: 'lasting-outage', tool: 'gh' });
    });
  });
});

const laneHandle = (): SessionHandle => ({
  laneAgent: 'claude',
  laneIssue: 51,
  usage: new Map(),
  current: null,
  inFlight: null,
  timeouts: { verifyCommandMs: 60 * 60_000, sessionMs: 120 * 60_000 },
  stop: new AbortController(),
  outOfIssue: new Map(),
  yaawnDefects: new Map(),
  installedChanges: new Map(),
  blockers: new Map(),
});

describe('announceReviewTurn', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("prints the turn marker with the lane's issue, the perspective id, the cycle, and the configured cycles", () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const handle = laneHandle();
    const security = reviewPerspectives()[1];

    announceReviewTurn(handle, { perspective: security, cycle: 1 }, 2);

    expect(log.mock.calls).toEqual([['yaawn-review-turn: 51 security 1 2']]);
  });
});

describe('announceStep', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("prints the step marker with the lane's issue, the stage, the step, and the text", () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const handle = laneHandle();

    announceStep(handle, 'verify', 2, 'npm run lint');

    expect(log.mock.calls).toEqual([['yaawn-step: 51 verify 2 npm run lint']]);
  });
});

describe("announcing a fix turn's findings", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("prints the fix marker with the lane's issue, the finding count, and the blocking count", () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    announceFix(laneHandle(), 8, 1);

    expect(log.mock.calls).toEqual([['yaawn-fix: 51 8 1']]);
  });

  it("prints the finding marker with the lane's issue, the finding number, and the text", () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    announceFinding(laneHandle(), 3, 'Missing guard — fix: add the guard');

    expect(log.mock.calls).toEqual([['yaawn-finding: 51 3 Missing guard — fix: add the guard']]);
  });
});

describe('announceUnblock', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("prints the unblock marker with the lane's issue and the blocker's cause and hint", () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    announceUnblock(laneHandle(), { kind: 'blocked', at: { kind: 'plan-step', step: 3 } });

    expect(log.mock.calls).toEqual([['yaawn-unblock: 51 plan step 3 cannot pass — rework the plan']]);
  });

  it('prints a marker whose cause and hint parse back apart when the command holds the separator', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    announceUnblock(laneHandle(), {
      kind: 'gave-up',
      at: { kind: 'verification-command', step: 2, command: 'npm test — --run' },
    });

    const [[line]] = log.mock.calls as [[string]];
    expect(parseUnblockMarker(line, 51)).toEqual({
      cause: 'verification command 2 (npm test - --run) still fails',
      hint: 'fix it by hand, then relaunch the lane',
    });
  });
});
