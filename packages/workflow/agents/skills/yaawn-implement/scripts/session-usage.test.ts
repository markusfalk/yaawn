import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type AgentName, agentNames } from '../../../lib/yaawn-agents.js';
import { laneMetricsPath } from './metrics.js';
import { type ReviewState, type StoredTurn, writeReviewState } from './review-state.js';
import type { SessionHandle, SessionSpec } from './session-specs.js';
import {
  type SessionOutcome,
  noteReviewAtLaunch,
  noteReviewStored,
  readPeakContext,
  recordUsage,
  reportLaneMetric,
  writeLaneFile,
} from './session-usage.js';
import type { RunOutcome } from './target-run.js';

const rolloutId = '0f8fad5b-d9cb-469f-a165-70867728950e';
const pad = (value: number): string => String(value).padStart(2, '0');

const tokenCount = (input: number, cached: number, output: number): string =>
  JSON.stringify({
    timestamp: new Date().toISOString(),
    type: 'event_msg',
    payload: {
      type: 'token_count',
      info: {
        total_token_usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: output },
        last_token_usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: output },
      },
    },
  });

// A rollout as `codex exec --cd <worktree>` files it: under the local date,
// with the session's working directory in its first line.
const writeRollout = (codexHome: string, startedAt: Date, lines: string[]): void => {
  const dayDir = path.join(
    codexHome,
    'sessions',
    String(startedAt.getFullYear()),
    pad(startedAt.getMonth() + 1),
    pad(startedAt.getDate()),
  );
  mkdirSync(dayDir, { recursive: true });
  const meta = JSON.stringify({
    timestamp: startedAt.toISOString(),
    type: 'session_meta',
    payload: { id: rolloutId, timestamp: startedAt.toISOString(), cwd: process.cwd() },
  });
  writeFileSync(
    path.join(dayDir, `rollout-2026-11-14T10-00-00-${rolloutId}.jsonl`),
    [meta, ...lines].join('\n') + '\n',
  );
};

describe('recordUsage', () => {
  let codexHome: string;

  const sessionWindow = {
    startedAt: '2026-01-01T02:14:05.000Z',
    endedAt: '2026-01-01T03:01:47.000Z',
  };
  const outcomeOf = (
    durationMs: number,
    resultEvent: unknown = null,
  ): SessionOutcome => ({
    resultEvent,
    claudePeak: () => null,
    timing: { durationMs, ...sessionWindow },
  });

  const specFor = (agent: AgentName, label: string, usagePath: string): SessionSpec =>
    ({
      agent,
      target: { number: 134, title: 'Usage', body: '', labels: [], blockedBy: [] },
      label,
      usagePath,
    }) as unknown as SessionSpec;

  const handleFor = (laneAgent: AgentName): SessionHandle => ({
    laneAgent,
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
  });

  beforeEach(() => {
    codexHome = mkdtempSync(path.join(tmpdir(), 'yaawn-codex-home-'));
    vi.stubEnv('CODEX_HOME', codexHome);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(codexHome, { recursive: true, force: true });
  });

  it("records a Codex session's rollout usage and peak for its lane's metrics", () => {
    const durationMs = 60_000;
    writeRollout(codexHome, new Date(Date.now() - 30_000), [
      tokenCount(30_000, 20_000, 400),
      tokenCount(50_000, 45_000, 600),
    ]);
    const spec = specFor('codex', 'overnight-session-1', '');
    const handle = handleFor('codex');

    recordUsage(spec, outcomeOf(durationMs), [], handle);

    expect(handle.usage.get(134)).toEqual([
      {
        session: 'overnight-session-1',
        usage: {
          allAgents: { inputTokens: 80_000, cachedTokens: 65_000, outputTokens: 1_000 },
        },
        peakContext: { tokens: 50_000, kind: 'peak' },
        durationMs,
        ...sessionWindow,
        agent: 'codex',
      },
    ]);
  });

  it("records the agent of the session's own stage, not the lane's agent, also without usage", () => {
    const spec = specFor('claude', 'review-1', path.join(codexHome, 'missing-usage.json'));
    const handle = handleFor('vibe');

    recordUsage(spec, outcomeOf(1_000), [], handle);

    expect(handle.usage.get(134)).toEqual([
      expect.objectContaining({ session: 'review-1', usage: null, agent: 'claude' }),
    ]);
  });

  it("records an antigravity session's usage from its result event, with no peak and no tail line", () => {
    const spec = specFor('antigravity', 'overnight-session-1', path.join(codexHome, 'missing-usage'));
    const handle = handleFor('antigravity');
    const resultEvent = {
      type: 'result',
      status: 'SUCCESS',
      usage: { input_tokens: 5_000, output_tokens: 80, thinking_tokens: 20, cache_read_tokens: 4_000 },
    };
    const tail: string[] = [];

    recordUsage(spec, outcomeOf(2_000, resultEvent), tail, handle);

    expect({ sessions: handle.usage.get(134), tail }).toEqual({
      sessions: [
        {
          session: 'overnight-session-1',
          usage: { allAgents: { inputTokens: 5_000, cachedTokens: 4_000, outputTokens: 100 } },
          peakContext: null,
          durationMs: 2_000,
          ...sessionWindow,
          agent: 'antigravity',
        },
      ],
      tail: [],
    });
  });

  it("records the session's wall-clock start and end for every agent", () => {
    const sessions = agentNames.map((agent) => {
      const spec = specFor(agent, 'overnight-session-1', path.join(codexHome, 'missing-usage'));
      const handle = handleFor(agent);
      recordUsage(spec, outcomeOf(2_862_000), [], handle);
      return handle.usage.get(134)?.[0];
    });

    expect(sessions).toEqual(
      agentNames.map(() => expect.objectContaining({ durationMs: 2_862_000, ...sessionWindow })),
    );
  });
});

// The fragment readPeakContext reports for an agent it cannot read.
const noPeakReader = /no peak reader/;

describe('readPeakContext', () => {
  let codexHome: string;

  beforeEach(() => {
    codexHome = mkdtempSync(path.join(tmpdir(), 'yaawn-codex-home-'));
    vi.stubEnv('CODEX_HOME', codexHome);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(codexHome, { recursive: true, force: true });
  });

  const peakTail = (agent: string): string => {
    const spec = {
      agent,
      target: { number: 134, title: 'Peak', body: '', labels: [], blockedBy: [] },
      label: 'review-1',
      usagePath: path.join(codexHome, 'missing-usage'),
    } as unknown as SessionSpec;
    const tail: string[] = [];

    readPeakContext(spec, () => ({ tokens: 1_000, kind: 'peak' }), tail, 1_000);

    return tail.join('\n');
  };

  it('reports a missing peak reader for an agent outside the registry', () => {
    expect(peakTail('retired-agent')).toMatch(noPeakReader);
  });

  // A registry agent's peak may be missing here; only a missing reader fails.
  it.each(agentNames)('has a peak reader for the registry agent %s', (agent) => {
    expect(peakTail(agent)).not.toMatch(noPeakReader);
  });
});

describe('reportLaneMetric', () => {
  let previousCwd: string;
  let dir: string;

  const outcome = (state: 'done' | 'failed'): RunOutcome => ({
    states: new Map([[134, state]]),
    usage: new Map(),
    progress: new Map(),
    outOfIssue: new Map(),
    yaawnDefects: new Map(),
    installedChanges: new Map(),
    blockers: new Map(),
    prototypes: new Set(),
    lastStages: new Map(),
  });

  const laneFile = (): Record<string, unknown> =>
    JSON.parse(readFileSync(laneMetricsPath(134), 'utf-8')) as Record<string, unknown>;

  beforeEach(() => {
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), 'yaawn-lane-metric-file-'));
    process.chdir(dir);
    mkdirSync('.yaawn/plans', { recursive: true });
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  it("adds a failed lane's cause, stage and stage agent to its metrics file", () => {
    reportLaneMetric(134, outcome('failed'), 'vibe', {
      cause: 'weakened-test',
      stage: 'fix',
      stageAgent: 'claude',
    });

    expect(laneFile()).toEqual({
      issue: 134,
      state: 'failed',
      agent: 'vibe',
      cause: 'weakened-test',
      stage: 'fix',
      stageAgent: 'claude',
      sessions: [],
    });
  });

  it("adds no failure to a done lane's metrics file", () => {
    reportLaneMetric(134, outcome('done'), 'vibe', null);

    expect(laneFile()).toEqual({ issue: 134, state: 'done', agent: 'vibe', sessions: [] });
  });
});

describe("the lane's review in its metrics file", () => {
  let previousCwd: string;
  let dir: string;

  const fingerprint = 'a'.repeat(64);

  const turn = (perspective: string, cycle: number, fields: Partial<StoredTurn> = {}): StoredTurn => ({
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
    fixLinesBefore: (fields.numbers ?? []).map(() => 0),
    snapshot: fingerprint,
    finished: true,
    ...fields,
  });

  // Correctness raised blocking finding 1 in two parts and its fix applied
  // it; security raised nothing; the review ended at the configured cycles.
  const finishedState: ReviewState = {
    version: 1,
    cycles: 1,
    cycle: 1,
    turns: [
      turn('correctness', 1, { parts: 2, blocking: 1, applied: 1, numbers: [1], blockingNumbers: [1] }),
      turn('security', 1),
    ],
    end: { ending: { kind: 'configured' }, cyclesRun: 1, findingsRaised: true },
  };

  // Cycle 1 finished both turns; the lane failed while correctness reviewed
  // cycle 2.
  const failedMidReview: ReviewState = {
    version: 1,
    cycles: 2,
    cycle: 2,
    turns: [
      turn('correctness', 1, { blocking: 1, applied: 1, numbers: [1], blockingNumbers: [1] }),
      turn('security', 1),
      turn('correctness', 2, { state: 'started', parts: 0, finished: false }),
    ],
    end: null,
  };

  const reportWithFindingOne = [
    '# Review: #134',
    '',
    '## Verdict',
    '',
    'blocking: 1',
    'findings: 1',
    '',
    '## Blocking findings',
    '',
    '### 1. Missing guard',
    '',
    '- **Perspective:** Correctness & robustness',
    '- **Cycle:** 1',
    '- **Severity:** blocking',
    '- **Action:** fixed',
    '',
    '## Non-blocking findings',
    '',
    'No findings.',
    '',
  ].join('\n');

  const outcome = (state: 'done' | 'failed'): RunOutcome => ({
    states: new Map([[134, state]]),
    usage: new Map(),
    progress: new Map(),
    outOfIssue: new Map(),
    yaawnDefects: new Map(),
    installedChanges: new Map(),
    blockers: new Map(),
    prototypes: new Set(),
    lastStages: new Map(),
  });

  const handle = (): SessionHandle => ({
    laneAgent: 'vibe',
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
  });

  const laneFile = (): Record<string, unknown> =>
    JSON.parse(readFileSync(laneMetricsPath(134), 'utf-8')) as Record<string, unknown>;

  beforeEach(() => {
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), 'yaawn-lane-review-'));
    process.chdir(dir);
    mkdirSync('.yaawn/plans', { recursive: true });
    writeFileSync('.yaawn/plans/yaawn-134-review.md', reportWithFindingOne);
  });

  afterEach(() => {
    // A fresh review leaves out nothing: no test sees another's lane start.
    noteReviewStored(134, true);
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  it("writes the review of a finished review into the lane's final write", () => {
    writeReviewState(134, finishedState);

    reportLaneMetric(134, outcome('done'), 'vibe', null);

    expect(laneFile().review).toEqual({
      cycles: 1,
      cyclesRun: 1,
      ending: 'configured',
      parts: 2,
      switchedOff: [],
      turns: [
        {
          cycle: 1,
          perspective: 'correctness',
          state: 'reviewed',
          blocking: 1,
          nonBlocking: 0,
          applied: 1,
          rejected: 0,
        },
        {
          cycle: 1,
          perspective: 'security',
          state: 'reviewed',
          blocking: 0,
          nonBlocking: 0,
          applied: 0,
          rejected: 0,
        },
      ],
    });
  });

  it('records the two finished turns and no ending of a lane that failed mid-review', () => {
    writeReviewState(134, failedMidReview);

    writeLaneFile(handle(), 'failed');

    expect(laneFile().review).toEqual({
      cycles: 2,
      cyclesRun: 1,
      parts: 1,
      switchedOff: [],
      turns: [
        {
          cycle: 1,
          perspective: 'correctness',
          state: 'reviewed',
          blocking: 1,
          nonBlocking: 0,
          applied: 1,
          rejected: 0,
        },
        {
          cycle: 1,
          perspective: 'security',
          state: 'reviewed',
          blocking: 0,
          nonBlocking: 0,
          applied: 0,
          rejected: 0,
        },
      ],
    });
  });

  it('writes no review for a lane without a stored review position', () => {
    writeLaneFile(handle(), 'failed');

    expect(laneFile()).not.toHaveProperty('review');
  });

  it("writes the lane's metrics file without a review when the stored position is invalid", () => {
    writeFileSync('.yaawn/plans/yaawn-134-review-state.json', '{not json');

    reportLaneMetric(134, outcome('done'), 'vibe', null);

    expect(laneFile()).toEqual({ issue: 134, state: 'done', agent: 'vibe', sessions: [] });
  });

  describe('on a relaunch', () => {
    // The relaunch continued the stored review: both perspectives finished
    // their second cycle and the review ended at the configured cycles.
    const continuedToEnd: ReviewState = {
      ...failedMidReview,
      turns: [
        ...failedMidReview.turns.slice(0, 2),
        turn('correctness', 2),
        turn('security', 2),
      ],
      end: { ending: { kind: 'configured' }, cyclesRun: 2, findingsRaised: true },
    };

    it('records only the turns and the ending this run reached when it continues a stored review', () => {
      writeReviewState(134, failedMidReview);
      noteReviewAtLaunch(134);
      writeReviewState(134, continuedToEnd);
      noteReviewStored(134, false);

      reportLaneMetric(134, outcome('done'), 'vibe', null);

      expect(laneFile().review).toEqual({
        cycles: 2,
        cyclesRun: 2,
        ending: 'configured',
        parts: 1,
        switchedOff: [],
        turns: ['correctness', 'security'].map((perspective) => ({
          cycle: 2,
          perspective,
          state: 'reviewed',
          blocking: 0,
          nonBlocking: 0,
          applied: 0,
          rejected: 0,
        })),
      });
    });

    it('writes no review for a run that stored no review position of its own', () => {
      writeReviewState(134, finishedState);
      noteReviewAtLaunch(134);

      reportLaneMetric(134, outcome('done'), 'vibe', null);

      expect(laneFile()).not.toHaveProperty('review');
    });

    it('records every turn of a review this run started afresh', () => {
      writeReviewState(134, finishedState);
      noteReviewAtLaunch(134);
      noteReviewStored(134, true);

      reportLaneMetric(134, outcome('done'), 'vibe', null);

      expect((laneFile().review as { turns: unknown[] }).turns).toHaveLength(2);
    });
  });
});
