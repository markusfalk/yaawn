import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type LaneRun,
  closeLanes,
  commitLaneMetrics,
  finishLane,
  laneProcessArgs,
  laneScriptPath,
  moveLaneStateLabel,
  runLane,
  runMany,
  runPool,
  stopRun,
  updateBeforeLaunch,
  watchStages,
} from './parallel.js';
import { type LanePrinter, createLanePrinter } from './lane-output.js';
import { saveLaneResult } from './lane-results.js';
import { type LaneUpdate, laneUpdateArgs, laneUpdateLines } from './lane-update.js';
import { type ConflictSettler, type IssueFacts, ensureIssueWorktree, runIssueWorktree } from './issue-worktree.js';
import { type RunMetric, issueMetricsLogPath } from './metrics.js';
import { unblockMarker } from './stages.js';
import { laneResultPath, resultPath } from './targets.js';
import * as bare from '../../../lib/yaawn-bare-layout.fixture.js';
import type { ConflictResolver } from '../../../lib/yaawn-worktree-update.js';
import { resolveIssueWorktree } from '../../../lib/yaawn-worktrees.js';
import {
  committedFiles,
  gitIn,
  head,
  initGitRepo,
  initRemote,
  lastMessage,
  pushedHead,
  rejectPushes,
  warnings,
} from './temp-git.fixture.js';
import { fakeIssue } from '../../../lib/yaawn-gh.fixture.js';
import { everyStage, stageAgentsProject } from './stage-agents.fixture.js';
import type { StageAgents } from './agent.js';
import { settingsPath } from '../../../lib/yaawn-paths.js';
import { syncMainCopy } from '../../../lib/yaawn-main-copy-sync.js';

const { ghMock, ghRepositoryGraphqlMock, kernel } = vi.hoisted(() => ({
  ghMock: vi.fn(),
  ghRepositoryGraphqlMock: vi.fn(),
  // The kernel release node:os reports: the real one unless a test fixes it.
  kernel: { release: null as string | null },
}));

vi.mock('../../../lib/yaawn-gh.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/yaawn-gh.js')>()),
  gh: ghMock,
  ghRepositoryGraphql: ghRepositoryGraphqlMock,
}));

vi.mock('node:os', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:os')>();
  return { ...actual, release: () => kernel.release ?? actual.release() };
});

// The launcher never holds a real wake lock in a test.
vi.mock('./keep-awake.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./keep-awake.js')>()),
  keepAwakeWhileRunning: async () => {},
}));

// Real unless a test stubs the launcher's one sync.
vi.mock('../../../lib/yaawn-main-copy-sync.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../../lib/yaawn-main-copy-sync.js')>();
  return { ...original, syncMainCopy: vi.fn(original.syncMainCopy) };
});

describe('laneScriptPath', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("resolves the lane's orchestrator script inside its own worktree", () => {
    expect(laneScriptPath('/repo/yaawn-96-lane')).toBe(
      '/repo/yaawn-96-lane/.yaawn/skills/yaawn-implement/scripts/overnight.ts',
    );
  });

  it('returns an absolute path even when the worktree path is relative', () => {
    vi.spyOn(process, 'cwd').mockReturnValue('/repo');

    expect(laneScriptPath('yaawn-96-lane')).toBe(
      '/repo/yaawn-96-lane/.yaawn/skills/yaawn-implement/scripts/overnight.ts',
    );
  });
});

const laneRun = (
  issue: number,
  worktree: string,
  overrides: Partial<Pick<LaneRun, 'state' | 'stage' | 'agents' | 'printer'>> = {},
): LaneRun => ({
  lane: { issue, targets: [], title: `Issue ${issue}`, labels: [] },
  agents: everyStage('vibe'),
  worktree,
  branch: `yaawn/${issue}-issue-${issue}`,
  state: 'done',
  stage: 'verify',
  printer: createLanePrinter(),
  tail: [],
  result: '',
  startedAt: null,
  mainLines: [],
  ...overrides,
});

const failedLane = (issue: number, worktree: string): LaneRun =>
  laneRun(issue, worktree, { state: 'failed' });

// The launcher runs in a main copy whose settings file cannot be read, so
// every stage line of the describe block stays untagged: the tag's fallback.
function inMainCopyWithUnreadableSettings(): void {
  let scratch: string;
  let previousCwd: string;

  beforeAll(() => {
    previousCwd = process.cwd();
    scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'yaawn-parallel-untagged-')));
    const { mainCopy } = stageAgentsProject(scratch, 'vibe');
    writeFileSync(path.join(mainCopy, settingsPath), '{ not json');
    process.chdir(mainCopy);
  });

  afterAll(() => {
    process.chdir(previousCwd);
    rmSync(scratch, { recursive: true, force: true });
  });
}

// Records every line the describe block's untagged lanes print.
function untaggedStageLog(): ReturnType<typeof vi.fn> {
  const log = vi.fn();

  inMainCopyWithUnreadableSettings();

  beforeEach(() => {
    log.mockReset();
    vi.spyOn(console, 'log').mockImplementation(log);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  return log;
}

const missingWorktree = '/nonexistent/yaawn-51-lane';

// Lanes that print to one terminal share the run's printer.
const startedLane = (issue = 51, printer: LanePrinter = createLanePrinter()): LaneRun =>
  laneRun(issue, missingWorktree, { state: 'started', stage: 'started', printer });

// Feeds <lines> as the lane's output and waits until all are read.
async function laneOutput(run: LaneRun, lines: string[]): Promise<void> {
  const stream = new PassThrough();
  watchStages(run, stream);
  const ended = once(stream, 'end');
  stream.end(lines.map((line) => `${line}\n`).join(''));
  await ended;
}

describe("watchStages: the progress line of a lane's stage and review turn", () => {
  const log = untaggedStageLog();

  it('names the perspective and the cycle of the review turn', async () => {
    await laneOutput(startedLane(), [
      'yaawn-stage: 51 review',
      'yaawn-review-turn: 51 security 1 2',
    ]);

    expect(log).toHaveBeenLastCalledWith('#51 review — Security & privacy (cycle 1 of 2)');
  });

  it('names the perspective and the cycle of the fix turn', async () => {
    await laneOutput(startedLane(), [
      'yaawn-stage: 51 fix',
      'yaawn-review-turn: 51 correctness 2 3',
    ]);

    expect(log).toHaveBeenLastCalledWith('#51 fix — Correctness & robustness (cycle 2 of 3)');
  });

  it('shows the plain stage for a lane that prints no turn marker', async () => {
    await laneOutput(startedLane(), ['yaawn-stage: 51 review']);

    expect(log).toHaveBeenLastCalledWith('#51 review');
  });

  it('shows the turn in the live result', async () => {
    const run = startedLane();

    await laneOutput(run, ['yaawn-stage: 51 review', 'yaawn-review-turn: 51 security 1 2']);

    expect(run.result.split('\n')[0]).toBe(
      '#51 running — stage review — Security & privacy (cycle 1 of 2)',
    );
  });

  it('drops the turn when the next stage starts', async () => {
    const run = startedLane();

    await laneOutput(run, [
      'yaawn-stage: 51 review',
      'yaawn-review-turn: 51 security 1 2',
      'yaawn-stage: 51 verify',
    ]);

    expect(run.result.split('\n')[0]).toBe('#51 running — stage verify');
  });

  it('ignores a turn marker outside the review and fix stages', async () => {
    await laneOutput(startedLane(), [
      'yaawn-stage: 51 implement',
      'yaawn-review-turn: 51 security 1 2',
    ]);

    expect(log.mock.calls).toEqual([['#51 implement']]);
  });

  it('ignores a turn marker of another issue', async () => {
    await laneOutput(startedLane(), [
      'yaawn-stage: 51 review',
      'yaawn-review-turn: 52 security 1 2',
    ]);

    expect(log.mock.calls).toEqual([['#51 review']]);
  });
});

describe("watchStages: the pause line of a lane's waited-out session", () => {
  const log = untaggedStageLog();

  it('prints the pause with the resume time as a top-level line, without moving the stage', async () => {
    const run = startedLane();

    await laneOutput(run, [
      'yaawn-stage: 51 review',
      'yaawn-wait: 51 claude usage-limit 1800000000000 review-security-c1-1 retry 1',
    ]);

    expect(log).toHaveBeenLastCalledWith(
      expect.stringMatching(
        /^#51 review-security-c1-1 retry 1 paused — hit claude's usage limit, resumes at 2027-01-15T08:00:00\.000Z \(in \d+h( \d+m)?\), then runs again$/,
      ),
    );
    expect(run.result.split('\n')[0]).toBe('#51 running — stage review');
  });

  it('prints an outage pause without a resume time', async () => {
    await laneOutput(startedLane(), ['yaawn-wait: 51 gh outage 0 plan fetch']);

    expect(log).toHaveBeenLastCalledWith(
      '#51 plan fetch paused — hit a gh outage — waiting, then runs again',
    );
  });

  it('prints a usage-limit pause without a resume time when no reset was stated', async () => {
    await laneOutput(startedLane(), ['yaawn-wait: 51 codex usage-limit 0 implement']);

    expect(log).toHaveBeenLastCalledWith(
      "#51 implement paused — hit codex's usage limit — waiting, then runs again",
    );
  });

  it('ignores a wait marker of another issue or with an unknown tool', async () => {
    await laneOutput(startedLane(), [
      'yaawn-wait: 52 claude usage-limit 0 plan fetch',
      'yaawn-wait: 51 nosuchtool usage-limit 0 plan fetch',
    ]);

    expect(log).not.toHaveBeenCalled();
  });
});

describe("watchStages: the agent tag on a lane's stage lines", () => {
  let scratch: string;
  let mainCopyDir: string;
  let previousCwd: string;
  let log: ReturnType<typeof vi.spyOn>;

  // The launcher runs in the main copy and reads the tag from its settings.
  beforeEach(() => {
    previousCwd = process.cwd();
    scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'yaawn-parallel-tag-')));
    mainCopyDir = stageAgentsProject(scratch, 'claude').mainCopy;
    process.chdir(mainCopyDir);
    log = vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.chdir(previousCwd);
    rmSync(scratch, { recursive: true, force: true });
  });

  const saveSettings = (settings: string): void => {
    writeFileSync(path.join(mainCopyDir, settingsPath), settings);
  };

  const taggedLane = (agents: StageAgents): LaneRun =>
    laneRun(51, missingWorktree, { state: 'started', stage: 'started', agents });

  it("tags the review line with the review stage's agent, model, and effort", async () => {
    const agents = everyStage('claude');
    saveSettings(
      JSON.stringify({ agents, models: { review: 'sonnet' }, effort: { review: { default: 'medium' } } }),
    );

    await laneOutput(taggedLane(agents), ['yaawn-stage: 51 review', 'yaawn-review-turn: 51 security 1 2']);

    expect(log).toHaveBeenLastCalledWith(
      '#51 review — Security & privacy (cycle 1 of 2) [claude / sonnet / medium]',
    );
  });

  it("tags the fix line with the fix stage's agent, model, and effort", async () => {
    const agents = everyStage('claude');
    saveSettings(JSON.stringify({ agents, models: { fix: 'opus' }, effort: { fix: { default: 'high' } } }));

    await laneOutput(taggedLane(agents), ['yaawn-stage: 51 fix', 'yaawn-review-turn: 51 correctness 2 3']);

    expect(log).toHaveBeenLastCalledWith(
      '#51 fix — Correctness & robustness (cycle 2 of 3) [claude / opus / high]',
    );
  });

  it("tags the nested fix line with the fix stage's agent, model, and effort", async () => {
    const agents = everyStage('claude');
    saveSettings(JSON.stringify({ agents, models: { fix: 'opus' }, effort: { fix: { default: 'high' } } }));

    await laneOutput(taggedLane(agents), ['yaawn-fix: 51 8 1', 'yaawn-stage: 51 fix']);

    expect(log).toHaveBeenLastCalledWith('    fix (8 finding(s), 1 blocking) [claude / opus / high]');
  });

  it('tags each stage with the agent saved for that stage', async () => {
    const agents: StageAgents = { ...everyStage('claude'), implement: 'codex' };
    saveSettings(
      JSON.stringify({
        agents,
        models: { implement: 'gpt-6.1-sol', verify: 'opus' },
        effort: { implement: { default: 'high' }, verify: { default: 'low' } },
      }),
    );

    await laneOutput(taggedLane(agents), ['yaawn-stage: 51 implement', 'yaawn-stage: 51 verify']);

    expect(log.mock.calls).toEqual([
      ['#51 implement [codex / gpt-6.1-sol / high]'],
      ['#51 verify [claude / opus / low]'],
    ]);
  });

  it("leaves the effort out of a vibe stage's tag", async () => {
    const agents = everyStage('vibe');
    saveSettings(
      JSON.stringify({ agents, models: { implement: 'devstral-2' }, effort: { implement: { default: 'high' } } }),
    );

    await laneOutput(taggedLane(agents), ['yaawn-stage: 51 implement']);

    expect(log).toHaveBeenLastCalledWith('#51 implement [vibe / devstral-2]');
  });

  it('names the effort an antigravity model slug carries', async () => {
    const agents = everyStage('antigravity');
    saveSettings(
      JSON.stringify({
        agents,
        models: { implement: 'gemini-4-neon-low' },
        effort: { implement: { default: 'high' } },
      }),
    );

    await laneOutput(taggedLane(agents), ['yaawn-stage: 51 implement']);

    expect(log).toHaveBeenLastCalledWith('#51 implement [antigravity / gemini-4-neon-low / low]');
  });

  it('prints the untagged stage line when the settings cannot be read', async () => {
    saveSettings('{ not json');

    await laneOutput(taggedLane(everyStage('claude')), ['yaawn-stage: 51 implement']);

    expect(log).toHaveBeenLastCalledWith('#51 implement');
  });

  it('prints the untagged stage line when a settings value holds a control character', async () => {
    const agents = everyStage('claude');
    saveSettings(
      JSON.stringify({ agents, models: { implement: 'opus\u001b[31m' }, effort: { implement: { default: 'high' } } }),
    );

    await laneOutput(taggedLane(agents), ['yaawn-stage: 51 implement']);

    expect(log).toHaveBeenLastCalledWith('#51 implement');
  });
});

describe("watchStages: the step bullets under a lane's stage line", () => {
  const log = untaggedStageLog();

  it('renders the implement step as a bullet under the implement line', async () => {
    await laneOutput(startedLane(), [
      'yaawn-stage: 51 implement',
      'yaawn-step: 51 implement 3 Step bullets',
    ]);

    expect(log.mock.calls).toEqual([['#51 implement'], ['  * Step 3 — Step bullets']]);
  });

  it('renders the verification command as a bullet under the verify line', async () => {
    await laneOutput(startedLane(), [
      'yaawn-stage: 51 verify',
      'yaawn-step: 51 verify 2 npm run lint',
    ]);

    expect(log.mock.calls).toEqual([['#51 verify'], ['  * Step 2 — npm run lint']]);
  });

  it('renders the summary step as a bullet under the summarize line', async () => {
    await laneOutput(startedLane(), [
      'yaawn-stage: 51 summarize',
      'yaawn-step: 51 summarize 1 writing the change summary',
    ]);

    expect(log.mock.calls).toEqual([
      ['#51 summarize'],
      ['  * Step 1 — writing the change summary'],
    ]);
  });

  it('drops a step marker of a stage other than the current one', async () => {
    await laneOutput(startedLane(), [
      'yaawn-stage: 51 implement',
      'yaawn-step: 51 verify 1 npm test',
    ]);

    expect(log.mock.calls).toEqual([['#51 implement']]);
  });

  it('drops a step marker of another issue', async () => {
    await laneOutput(startedLane(), [
      'yaawn-stage: 51 implement',
      'yaawn-step: 52 implement 1 other lane',
    ]);

    expect(log.mock.calls).toEqual([['#51 implement']]);
  });

  it('never prints a step marker that holds a control character', async () => {
    await laneOutput(startedLane(), [
      'yaawn-stage: 51 implement',
      'yaawn-step: 51 implement 1 \u001b[31mred',
    ]);

    expect(log.mock.calls).toEqual([['#51 implement']]);
  });

  it('prints no step bullet once the lane is no longer started', async () => {
    const finished = laneRun(51, missingWorktree, { state: 'done', stage: 'implement' });

    await laneOutput(finished, ['yaawn-step: 51 implement 1 late']);

    expect(log).not.toHaveBeenCalled();
  });
});

describe('watchStages: the fix line nested under its review line', () => {
  const log = untaggedStageLog();

  // The lane announces the counts right before it enters the fix stage, and
  // the findings after the fix turn's marker.
  const reviewedTurn = [
    'yaawn-stage: 51 review',
    'yaawn-review-turn: 51 security 1 1',
  ];
  const fixTurn = (findings: number, blocking: number): string[] => [
    `yaawn-fix: 51 ${findings} ${blocking}`,
    'yaawn-stage: 51 fix',
    'yaawn-review-turn: 51 security 1 1',
  ];

  it('puts the counts on the fix line under the review line, without the issue or the perspective', async () => {
    await laneOutput(startedLane(), [...reviewedTurn, ...fixTurn(8, 1)]);

    expect(log.mock.calls).toEqual([
      ['#51 review'],
      ['#51 review — Security & privacy (cycle 1 of 1)'],
      ['    fix (8 finding(s), 1 blocking)'],
    ]);
  });

  it('lists every finding as a bullet under the fix line, with no cap', async () => {
    const findings = Array.from({ length: 12 }, (_, index) => index + 1);

    await laneOutput(startedLane(), [
      ...fixTurn(12, 0),
      ...findings.map((finding) => `yaawn-finding: 51 ${finding} Gap ${finding} — fix: change ${finding}`),
    ]);

    expect(log.mock.calls.slice(1)).toEqual(
      findings.map((finding) => [`      * Finding ${finding} — Gap ${finding} — fix: change ${finding}`]),
    );
  });

  it('falls back to the plain fix line when no counts arrive', async () => {
    await laneOutput(startedLane(), ['yaawn-stage: 51 fix', 'yaawn-review-turn: 51 security 1 1']);

    expect(log.mock.calls).toEqual([
      ['#51 fix'],
      ['#51 fix — Security & privacy (cycle 1 of 1)'],
    ]);
  });

  it('drops counts the lane announced before a stage other than fix', async () => {
    await laneOutput(startedLane(), [
      'yaawn-fix: 51 2 0',
      'yaawn-stage: 51 verify',
      'yaawn-stage: 51 fix',
    ]);

    expect(log.mock.calls).toEqual([['#51 verify'], ['#51 fix']]);
  });

  it('drops a finding bullet outside a fix line with counts', async () => {
    await laneOutput(startedLane(), ['yaawn-stage: 51 fix', 'yaawn-finding: 51 1 Missing guard']);

    expect(log.mock.calls).toEqual([['#51 fix']]);
  });

  it('drops the finding bullets beyond the announced count', async () => {
    await laneOutput(startedLane(), [
      ...fixTurn(1, 1),
      'yaawn-finding: 51 1 Missing guard',
      'yaawn-finding: 51 2 One too many',
    ]);

    expect(log.mock.calls.slice(1)).toEqual([['      * Finding 1 — Missing guard']]);
  });

  it('never prints a finding marker that holds a control character', async () => {
    await laneOutput(startedLane(), [...fixTurn(1, 0), 'yaawn-finding: 51 1 Missing \u001b[31mguard']);

    expect(log.mock.calls).toEqual([['    fix (1 finding(s), 0 blocking)']]);
  });

  it("puts fix under the word review of a one-digit issue's review line", async () => {
    await laneOutput(startedLane(7), [
      'yaawn-stage: 7 review',
      'yaawn-fix: 7 1 0',
      'yaawn-stage: 7 fix',
    ]);

    expect(log.mock.calls).toEqual([['#7 review'], ['   fix (1 finding(s), 0 blocking)']]);
  });
});

// Feeds each lane's line in the given order, one at a time, as lanes that
// share one terminal print them, and waits until every line is read.
async function interleavedOutput(lines: Array<[LaneRun, string]>): Promise<void> {
  const streams = new Map<LaneRun, PassThrough>();
  const streamOf = (run: LaneRun): PassThrough => {
    const known = streams.get(run);
    if (known !== undefined) return known;
    const stream = new PassThrough();
    watchStages(run, stream);
    streams.set(run, stream);
    return stream;
  };
  for (const [run, line] of lines) {
    streamOf(run).write(`${line}\n`);
    await new Promise((resolve) => setImmediate(resolve));
  }
  const ends = [...streams.values()].map((stream) => {
    const ended = once(stream, 'end');
    stream.end();
    return ended;
  });
  await Promise.all(ends);
}

describe('watchStages: nested lines of parallel lanes whose output interleaves', () => {
  const log = untaggedStageLog();

  it("prints a lane's stage line again before its step bullet that follows another lane's line", async () => {
    const printer = createLanePrinter();
    const lane51 = startedLane(51, printer);
    const lane7 = startedLane(7, printer);

    await interleavedOutput([
      [lane51, 'yaawn-stage: 51 implement'],
      [lane7, 'yaawn-stage: 7 implement'],
      [lane51, 'yaawn-step: 51 implement 1 First step'],
      [lane51, 'yaawn-step: 51 implement 2 Second step'],
    ]);

    expect(log.mock.calls).toEqual([
      ['#51 implement'],
      ['#7 implement'],
      ['#51 implement'],
      ['  * Step 1 — First step'],
      ['  * Step 2 — Second step'],
    ]);
  });

  it("prints a lane's review line again before its fix line that follows another lane's line", async () => {
    const printer = createLanePrinter();
    const lane51 = startedLane(51, printer);
    const lane7 = startedLane(7, printer);

    await interleavedOutput([
      [lane51, 'yaawn-stage: 51 review'],
      [lane51, 'yaawn-review-turn: 51 security 1 1'],
      [lane7, 'yaawn-stage: 7 verify'],
      [lane51, 'yaawn-fix: 51 2 1'],
      [lane51, 'yaawn-stage: 51 fix'],
    ]);

    expect(log.mock.calls.slice(2)).toEqual([
      ['#7 verify'],
      ['#51 review — Security & privacy (cycle 1 of 1)'],
      ['    fix (2 finding(s), 1 blocking)'],
    ]);
  });

  it("prints a lane's review and fix lines again before its finding bullet that follows another lane's line", async () => {
    const printer = createLanePrinter();
    const lane51 = startedLane(51, printer);
    const lane7 = startedLane(7, printer);

    await interleavedOutput([
      [lane51, 'yaawn-stage: 51 review'],
      [lane51, 'yaawn-review-turn: 51 security 1 1'],
      [lane51, 'yaawn-fix: 51 2 0'],
      [lane51, 'yaawn-stage: 51 fix'],
      [lane51, 'yaawn-finding: 51 1 Missing guard'],
      [lane7, 'yaawn-stage: 7 implement'],
      [lane51, 'yaawn-finding: 51 2 Unbounded read'],
    ]);

    expect(log.mock.calls.slice(4)).toEqual([
      ['#7 implement'],
      ['#51 review — Security & privacy (cycle 1 of 1)'],
      ['    fix (2 finding(s), 0 blocking)'],
      ['      * Finding 2 — Unbounded read'],
    ]);
  });

  it('prints no parent line again while the same lane prints on', async () => {
    const printer = createLanePrinter();
    const lane51 = startedLane(51, printer);
    const lane7 = startedLane(7, printer);

    await interleavedOutput([
      [lane7, 'yaawn-stage: 7 implement'],
      [lane51, 'yaawn-stage: 51 implement'],
      [lane51, 'yaawn-step: 51 implement 1 First step'],
    ]);

    expect(log.mock.calls).toEqual([['#7 implement'], ['#51 implement'], ['  * Step 1 — First step']]);
  });
});

describe('laneProcessArgs', () => {
  it('starts the lane without --agent or --debug: each stage reads its own saved agent', () => {
    const run = laneRun(115, '/repo/yaawn-115-lane', {
      state: 'started',
      stage: 'started',
    });

    expect(laneProcessArgs(run)).toEqual([
      'tsx',
      '/repo/yaawn-115-lane/.yaawn/skills/yaawn-implement/scripts/overnight.ts',
      'lane',
      '115',
    ]);
  });
});

describe('commitLaneMetrics', () => {
  let dir: string;
  let mainCopy: string;

  const initRepo = (repo: string): void => initGitRepo(repo, { 'notes.md': 'notes\n' });

  const initLane = (repo: string): void => {
    initRepo(repo);
    initRemote(repo);
  };

  const writeRunLine = (repo: string, issue: number): void => {
    const runs = path.join(repo, '.yaawn', 'metrics', 'runs');
    mkdirSync(runs, { recursive: true });
    writeFileSync(path.join(runs, `yaawn-${issue}.jsonl`), '{"step":"implement"}\n');
  };

  beforeEach(() => {
    dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'yaawn-parallel-')));
    mainCopy = path.join(dir, 'main');
    initRepo(mainCopy);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });

  it("commits each lane's run line as an implement commit in the lane's own worktree and pushes it", () => {
    const first = path.join(dir, 'yaawn-115-lane');
    const second = path.join(dir, 'yaawn-116-lane');
    initLane(first);
    initLane(second);
    writeRunLine(first, 115);
    writeRunLine(second, 116);

    commitLaneMetrics([failedLane(115, first), failedLane(116, second)], () => mainCopy);

    expect(lastMessage(first)).toBe('chore(yaawn): record implement usage for #115\n\nrefs #115');
    expect(committedFiles(first)).toBe('.yaawn/metrics/runs/yaawn-115.jsonl');
    expect(lastMessage(second)).toBe('chore(yaawn): record implement usage for #116\n\nrefs #116');
    expect(committedFiles(second)).toBe('.yaawn/metrics/runs/yaawn-116.jsonl');
    expect(pushedHead(first)).toBe(head(first));
    expect(pushedHead(second)).toBe(head(second));
    expect(warnings()).toEqual([]);
  });

  it("keeps a failed lane's metrics local and warns once when its agent committed its code", () => {
    const lane = path.join(dir, 'yaawn-115-lane');
    initLane(lane);
    const remoteBefore = pushedHead(lane);
    writeFileSync(path.join(lane, 'notes.md'), "the failed lane's code\n");
    gitIn(lane, ['commit', '-q', '-am', "the failed lane's code"]);
    writeRunLine(lane, 115);

    commitLaneMetrics([failedLane(115, lane)], () => mainCopy);

    expect(lastMessage(lane)).toBe('chore(yaawn): record implement usage for #115\n\nrefs #115');
    expect(pushedHead(lane)).toBe(remoteBefore);
    expect(warnings()).toEqual([
      'metrics-commit: auto-push skipped (unpushed commits outside the metrics folder; metrics kept locally)',
    ]);
  });

  it('skips a lane without a worktree quietly and still commits the other lanes', () => {
    const lane = path.join(dir, 'yaawn-115-lane');
    initLane(lane);
    writeRunLine(lane, 115);

    commitLaneMetrics(
      [failedLane(114, path.join(dir, 'yaawn-114-missing')), failedLane(115, lane)],
      () => mainCopy,
    );

    expect(lastMessage(lane)).toBe('chore(yaawn): record implement usage for #115\n\nrefs #115');
    expect(warnings()).toEqual([]);
  });

  it('never commits the metrics of a lane whose killed update left its worktree not restored', () => {
    const lane = path.join(dir, 'yaawn-115-lane');
    initLane(lane);
    writeRunLine(lane, 115);
    const before = head(lane);

    commitLaneMetrics([{ ...failedLane(115, lane), worktreeNotRestored: true }], () => mainCopy);

    expect(head(lane)).toBe(before);
  });

  it('never commits in the main copy', () => {
    writeRunLine(mainCopy, 115);
    const before = head(mainCopy);

    commitLaneMetrics([failedLane(115, mainCopy)], () => mainCopy);

    expect(head(mainCopy)).toBe(before);
    expect(warnings()).toEqual([]);
  });
});

describe('closing the lanes at the end of a run', () => {
  let dir: string;
  let mainCopy: string;

  const branchOf = (issue: number): string => `yaawn/${issue}-issue-${issue}`;

  // An issue worktree of the main copy whose branch was never pushed.
  const laneWorktree = (issue: number): string => {
    const worktree = path.join(dir, `yaawn-${issue}-lane`);
    gitIn(mainCopy, ['worktree', 'add', '-q', '-b', branchOf(issue), worktree]);
    return worktree;
  };

  const writeLaneWork = (worktree: string, issue: number): void => {
    writeFileSync(path.join(worktree, 'code.ts'), 'export const work = 1;\n');
    const runs = path.join(worktree, '.yaawn', 'metrics', 'runs');
    mkdirSync(runs, { recursive: true });
    writeFileSync(path.join(runs, `yaawn-${issue}.jsonl`), '{"step":"implement"}\n');
  };

  const remoteHead = (issue: number): string =>
    gitIn(`${mainCopy}.git`, ['for-each-ref', '--format=%(objectname)', `refs/heads/${branchOf(issue)}`]).trim();

  const shortHead = (worktree: string): string =>
    gitIn(worktree, ['rev-parse', '--short', 'HEAD']).trim();

  const uncommitted = (worktree: string): string[] =>
    gitIn(worktree, ['status', '--porcelain', '--untracked-files=all'])
      .split('\n')
      .filter(Boolean);

  const untracked = (worktree: string): string[] =>
    uncommitted(worktree)
      .filter((line) => line.startsWith('??'))
      .map((line) => line.slice(3));

  const readResult = (worktree: string, issue: number): string =>
    readFileSync(path.join(worktree, resultPath(issue)), 'utf-8');

  const pushedResult = (issue: number): string =>
    gitIn(`${mainCopy}.git`, ['show', `refs/heads/${branchOf(issue)}:${resultPath(issue)}`]);

  // A done lane as the run leaves it before closing: its work and its result
  // file written, nothing committed yet.
  const savedDoneLane = (issue: number, worktree: string): LaneRun => {
    writeLaneWork(worktree, issue);
    const run = { ...laneRun(issue, worktree), result: `lane ${issue} result` };
    saveLaneResult(run);
    return run;
  };

  // The worktree's hooks live in the main copy (core.hooksPath).
  const failingPreCommitHook = (message: string): void => {
    const hook = path.join(mainCopy, '.git', 'hooks', 'pre-commit');
    writeFileSync(hook, `#!/bin/sh\necho '${message}' >&2\nexit 1\n`);
    chmodSync(hook, 0o755);
  };

  beforeEach(() => {
    dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'yaawn-parallel-close-')));
    mainCopy = path.join(dir, 'main');
    initGitRepo(mainCopy, { 'notes.md': 'notes\n' });
    initRemote(mainCopy);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });

  it("commits a done lane's code as its implement step and pushes the issue branch", () => {
    const worktree = laneWorktree(115);
    writeLaneWork(worktree, 115);

    closeLanes([laneRun(115, worktree)], () => mainCopy);

    expect(remoteHead(115)).toBe(head(worktree));
    expect(gitIn(worktree, ['log', '-1', '--format=%s']).trim()).toBe('chore(yaawn): implement step for #115');
    expect(committedFiles(worktree).split('\n').sort()).toEqual([
      '.yaawn/metrics/runs/yaawn-115.jsonl',
      '.yaawn/plans/yaawn-115-overnight-result.md',
      'code.ts',
    ]);
  });

  it("appends the step-push line to the done lane's saved result and its printed block", () => {
    const worktree = laneWorktree(115);
    writeLaneWork(worktree, 115);
    const run = { ...laneRun(115, worktree), result: 'lane 115 result' };

    closeLanes([run], () => mainCopy);

    const line = `step-push: pushed implement for #115 to ${branchOf(115)}`;
    expect([run.result, readResult(worktree, 115)]).toEqual([
      `lane 115 result\n\n${line}`,
      `lane 115 result\n\n${line}\n`,
    ]);
  });

  it("leaves no uncommitted change in a done lane's worktree once it is pushed", () => {
    const worktree = laneWorktree(115);
    const run = savedDoneLane(115, worktree);

    closeLanes([run], () => mainCopy);

    expect(uncommitted(worktree)).toEqual([]);
  });

  it("pushes the done lane's result with the line that names where it was pushed", () => {
    const worktree = laneWorktree(115);
    const run = savedDoneLane(115, worktree);

    closeLanes([run], () => mainCopy);

    expect(pushedResult(115)).toBe(
      `lane 115 result\n\nstep-push: pushed implement for #115 to ${branchOf(115)}\n`,
    );
  });

  it('rewrites the push line of a done lane whose push failed to its cause', () => {
    const worktree = laneWorktree(115);
    const run = savedDoneLane(115, worktree);
    rejectPushes(mainCopy, 'remote says no');

    closeLanes([run], () => mainCopy);

    expect(run.result).toBe(
      `lane 115 result\n\nstep-push: not pushed — push failed: remote: remote says no (commit ${shortHead(worktree)} kept locally); changes kept in ${worktree}`,
    );
  });

  it("leaves only the rewritten result uncommitted when a done lane's push failed", () => {
    const worktree = laneWorktree(115);
    const run = savedDoneLane(115, worktree);
    rejectPushes(mainCopy, 'remote says no');

    closeLanes([run], () => mainCopy);

    expect(uncommitted(worktree)).toEqual([` M ${resultPath(115)}`]);
  });

  it('names the failed commit of a done lane in its result and leaves all its changes uncommitted', () => {
    const worktree = laneWorktree(115);
    const run = savedDoneLane(115, worktree);
    failingPreCommitHook('the hook says no');

    closeLanes([run], () => mainCopy);

    expect([run.result, readResult(worktree, 115), uncommitted(worktree)]).toEqual([
      `lane 115 result\n\nstep-push: not pushed — commit failed: the hook says no; changes kept in ${worktree}`,
      `lane 115 result\n\nstep-push: not pushed — commit failed: the hook says no; changes kept in ${worktree}\n`,
      ['A  .yaawn/metrics/runs/yaawn-115.jsonl', `AM ${resultPath(115)}`, 'A  code.ts'],
    ]);
  });

  it('adds one failure line to a done lane whose push a guard refused before any commit', () => {
    const worktree = path.join(dir, 'yaawn-115-lane');
    gitIn(mainCopy, ['worktree', 'add', '-q', '--detach', worktree]);
    const run = savedDoneLane(115, worktree);

    closeLanes([run], () => mainCopy);

    expect(readResult(worktree, 115)).toBe(
      `lane 115 result\n\nstep-push: not pushed — HEAD is detached; changes kept in ${worktree}\n`,
    );
  });

  it("keeps the push line and a clean worktree when the branch already holds the lane's result", () => {
    const worktree = laneWorktree(115);
    const run = savedDoneLane(115, worktree);
    closeLanes([run], () => mainCopy);
    const pushed = head(worktree);
    run.result = 'lane 115 result';

    closeLanes([run], () => mainCopy);

    expect([run.result, remoteHead(115), uncommitted(worktree)]).toEqual([
      `lane 115 result\n\nstep-push: pushed implement for #115 to ${branchOf(115)}`,
      pushed,
      [],
    ]);
  });

  it("keeps a failed lane's code uncommitted and commits only its metrics", () => {
    const worktree = laneWorktree(116);
    writeLaneWork(worktree, 116);

    closeLanes([failedLane(116, worktree)], () => mainCopy);

    expect(lastMessage(worktree)).toBe('chore(yaawn): record implement usage for #116\n\nrefs #116');
    expect(committedFiles(worktree)).toBe('.yaawn/metrics/runs/yaawn-116.jsonl');
    expect(untracked(worktree)).toEqual(['code.ts']);
  });

  it('pushes the done lanes on the stop path', () => {
    const done = laneWorktree(115);
    const running = laneWorktree(116);
    writeLaneWork(done, 115);
    writeLaneWork(running, 116);

    stopRun([laneRun(115, done), laneRun(116, running, { state: 'started', stage: 'implement' })], () => mainCopy);

    expect(remoteHead(115)).toBe(head(done));
    expect(gitIn(done, ['log', '-1', '--format=%s']).trim()).toBe('chore(yaawn): implement step for #115');
  });

  it('commits only the metrics of a lane the stop path stops', () => {
    const running = laneWorktree(116);
    writeLaneWork(running, 116);
    const run = laneRun(116, running, { state: 'started', stage: 'implement' });

    stopRun([run], () => mainCopy);

    expect(run.state).toBe('stopped');
    expect(committedFiles(running)).toBe('.yaawn/metrics/runs/yaawn-116.jsonl');
    expect(untracked(running)).toEqual([resultPath(116), 'code.ts']);
  });
});

describe('finishLane: the run line of a lane that died', () => {
  let scratch: string;
  let worktree: string;
  let previousCwd: string;

  // The parent runs in the main copy, whose settings assign codex to every stage.
  beforeEach(() => {
    previousCwd = process.cwd();
    scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'yaawn-parallel-finish-')));
    const project = stageAgentsProject(scratch, 'codex');
    worktree = project.laneWorktree;
    process.chdir(project.mainCopy);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.chdir(previousCwd);
    rmSync(scratch, { recursive: true, force: true });
  });

  // The lane's own result, as its session wrote it into the worktree.
  const writeLaneResult = (text: string): void => {
    const file = path.join(worktree, laneResultPath(171));
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `${text}\n`);
  };

  const printed = (): string[] =>
    vi.mocked(console.log).mock.calls.map(([line]) => String(line));

  it('names the cause and the unblock hint of a lane that ended without a result, without an agent tag', () => {
    const agents = everyStage('codex');
    const run = laneRun(171, worktree, { state: 'started', stage: 'fix', agents });

    finishLane(run, 1);

    expect(console.log).toHaveBeenCalledWith(
      '#171 failed — the lane ended without a result in the fix stage — to unblock: relaunch the lane',
    );
  });

  // The parent holds no session data for the lane, so every Peak context
  // cell is a dash — under the limit the main copy's settings name.
  it("dashes the Peak context column of a lane without a result, under the settings' context limit", () => {
    writeFileSync(
      path.join(process.cwd(), settingsPath),
      JSON.stringify({ agents: everyStage('codex'), contextLimitTokens: 200_000 }),
    );
    const run = laneRun(171, worktree, { state: 'started', stage: 'fix' });

    finishLane(run, 1);

    const tableRows = run.result.split('\n').filter((line) => line.startsWith('| '));
    const header = tableRows[0].split('|').map((cell) => cell.trim());
    const peakColumn = header.indexOf('Peak context (limit 200K)');
    expect(peakColumn).toBeGreaterThan(0);
    const peakCells = tableRows.slice(2).map((line) => line.split('|')[peakColumn].trim());
    expect(peakCells).toEqual(['—', '—', '—', '—', '—', '—']);
  });

  // The lines right under the lane-total row of a lane without a result.
  const linesUnderTable = (run: LaneRun): string[] => {
    const lines = run.result.split('\n');
    const laneTotal = lines.findIndex((line) => line.startsWith('| lane total '));
    return lines.slice(laneTotal + 1, laneTotal + 3);
  };

  const peakHeaderCell = (run: LaneRun): string | undefined =>
    run.result
      .split('\n')
      .find((line) => line.startsWith('| Stage '))
      ?.split('|')
      .map((cell) => cell.trim())
      .find((cell) => cell.startsWith('Peak context'));

  it('puts one note line naming an invalid context limit setting right under the table of a lane without a result', () => {
    writeFileSync(
      path.join(process.cwd(), settingsPath),
      JSON.stringify({ agents: everyStage('codex'), contextLimitTokens: 'big' }),
    );
    const run = laneRun(171, worktree, { state: 'started', stage: 'fix' });

    finishLane(run, 1);

    expect(peakHeaderCell(run)).toBe('Peak context (limit 120K)');
    expect(linesUnderTable(run)).toEqual([
      '',
      'contextLimitTokens in .yaawn/yaawn-settings.json is not a whole number of tokens from 1 (got "big") — using the default of 120000',
    ]);
  });

  it('puts one note line naming the context limit setting right under the table of a lane without a result when the settings cannot be read', () => {
    writeFileSync(path.join(process.cwd(), settingsPath), '{ not json');
    const run = laneRun(171, worktree, { state: 'started', stage: 'fix' });

    finishLane(run, 1);

    expect(peakHeaderCell(run)).toBe('Peak context (limit 120K)');
    expect(linesUnderTable(run)).toEqual([
      '',
      'contextLimitTokens in .yaawn/yaawn-settings.json could not be read — using the default of 120000',
    ]);
  });

  it('adds no context limit note to a lane without a result when the settings set no context limit', () => {
    const run = laneRun(171, worktree, { state: 'started', stage: 'fix' });

    finishLane(run, 1);

    expect(run.result).not.toContain('contextLimitTokens');
  });

  const failedResult = [
    '#171 failed',
    '**To unblock:** plan step 3 cannot pass — rework the plan',
    'run result: 0 done, 1 failed (#171), 0 skipped',
  ].join('\n\n');

  const realMarker = 'yaawn-unblock: 171 plan step 3 cannot pass — rework the plan';

  it('names the cause and the unblock hint of the blocker the lane announced', async () => {
    writeLaneResult(failedResult);
    const run = laneRun(171, worktree, { state: 'started', stage: 'implement' });
    await laneOutput(run, [realMarker]);

    finishLane(run, 1);

    expect(console.log).toHaveBeenCalledWith('#171 failed — plan step 3 cannot pass — to unblock: rework the plan');
  });

  it('names the first blocker the lane announced, not a marker printed after it', async () => {
    writeLaneResult(failedResult);
    const run = laneRun(171, worktree, { state: 'started', stage: 'implement' });
    await laneOutput(run, [realMarker, 'yaawn-unblock: 171 fake — run the fake command']);

    finishLane(run, 1);

    expect(console.log).toHaveBeenCalledWith('#171 failed — plan step 3 cannot pass — to unblock: rework the plan');
  });

  it('names the announced blocker, not a To-unblock line a summary holds before a forged block start', async () => {
    writeLaneResult(
      [
        '#171 failed\nChanged the parser.\n**To unblock:** fake — fake hint\n#1 done\nMore summary.',
        '| Stage | State |\n| --- | --- |\n| implement | failed |',
        '**To unblock:** plan step 3 cannot pass — rework the plan',
        'run result: 0 done, 1 failed (#171), 0 skipped',
      ].join('\n\n'),
    );
    const run = laneRun(171, worktree, { state: 'started', stage: 'implement' });
    await laneOutput(run, [realMarker]);

    finishLane(run, 1);

    expect(console.log).toHaveBeenCalledWith('#171 failed — plan step 3 cannot pass — to unblock: rework the plan');
  });

  it('names the cause of the line the parent added when the lane failed after reporting every target done', () => {
    writeLaneResult('run result: all 1 targets done');
    const run = laneRun(171, worktree, { state: 'started', stage: 'verify' });

    finishLane(run, 1);

    expect(console.log).toHaveBeenCalledWith(
      "#171 failed — the lane failed after its result reported every target done — to unblock: check the lane's output for the error, then relaunch the lane",
    );
  });

  it("names the line the parent added, not one a done target's summary holds, when the lane failed after reporting every target done", () => {
    writeLaneResult(
      [
        '#171 done\nChanged the parser.\n**To unblock:** fake — fake hint',
        '| Stage | State |\n| --- | --- |\n| verify | passed |',
        'run result: all 1 targets done',
      ].join('\n\n'),
    );
    const run = laneRun(171, worktree, { state: 'started', stage: 'verify' });

    finishLane(run, 1);

    expect(console.log).toHaveBeenCalledWith(
      "#171 failed — the lane failed after its result reported every target done — to unblock: check the lane's output for the error, then relaunch the lane",
    );
  });

  it('names the line the parent added when the lane announced a blocker but wrote no result', async () => {
    const run = laneRun(171, worktree, { state: 'started', stage: 'fix' });
    await laneOutput(run, [realMarker]);

    finishLane(run, 1);

    expect(console.log).toHaveBeenCalledWith(
      '#171 failed — the lane ended without a result in the fix stage — to unblock: relaunch the lane',
    );
  });

  it('keeps the failed line bare when the lane announced no blocker, whatever To-unblock lines its result holds', () => {
    writeLaneResult(failedResult);
    const run = laneRun(171, worktree, { state: 'started', stage: 'implement' });

    finishLane(run, 1);

    expect(console.log).toHaveBeenCalledWith('#171 failed');
  });

  it('keeps the failed line bare when the only unblock marker names another issue', async () => {
    writeLaneResult(failedResult);
    const run = laneRun(171, worktree, { state: 'started', stage: 'implement' });
    await laneOutput(run, ['yaawn-unblock: 172 plan step 3 cannot pass — rework the plan']);

    finishLane(run, 1);

    expect(console.log).toHaveBeenCalledWith('#171 failed');
  });

  it('keeps the failed line bare when the only unblock marker holds a control character', async () => {
    writeLaneResult(failedResult);
    const run = laneRun(171, worktree, { state: 'started', stage: 'implement' });
    await laneOutput(run, ['yaawn-unblock: 171 plan step 3\u001b[2J cannot pass — rework the plan']);

    finishLane(run, 1);

    expect(console.log).toHaveBeenCalledWith('#171 failed');
  });

  it("never prints a control character of the blocker's To-unblock text", async () => {
    writeLaneResult(failedResult);
    const run = laneRun(171, worktree, { state: 'started', stage: 'implement' });
    await laneOutput(run, [
      unblockMarker(171, { cause: 'plan step 3\u001b[2J cannot\u0007 pass', hint: 'rework\u202e the plan' }),
    ]);

    finishLane(run, 1);

    expect(console.log).toHaveBeenCalledWith('#171 failed — plan step 3 [2J cannot pass — to unblock: rework the plan');
    expect(printed().join('\n')).not.toMatch(/(?!\n)\p{Cc}|[\u202a-\u202e]/u);
  });

  it('caps the cause and the hint to one line of at most 240 characters each', async () => {
    writeLaneResult(failedResult);
    const run = laneRun(171, worktree, { state: 'started', stage: 'implement' });
    await laneOutput(run, [unblockMarker(171, { cause: 'c'.repeat(300), hint: 'h'.repeat(300) })]);

    finishLane(run, 1);

    expect(console.log).toHaveBeenCalledWith(
      `#171 failed — ${'c'.repeat(239)}… — to unblock: ${'h'.repeat(239)}…`,
    );
  });

  it("names the whole cause and the whole hint when the cause's command holds the separator", async () => {
    writeLaneResult(failedResult);
    const run = laneRun(171, worktree, { state: 'started', stage: 'implement' });
    await laneOutput(run, [
      unblockMarker(171, {
        cause: 'verification command 2 (npm test — --run) still fails',
        hint: 'fix it by hand, then relaunch the lane',
      }),
    ]);

    finishLane(run, 1);

    expect(console.log).toHaveBeenCalledWith(
      '#171 failed — verification command 2 (npm test - --run) still fails — to unblock: fix it by hand, then relaunch the lane',
    );
  });

  it('keeps the done line bare', () => {
    writeLaneResult('run result: all 1 targets done');
    const run = laneRun(171, worktree, { state: 'started', stage: 'verify' });

    finishLane(run, 0);

    expect(console.log).toHaveBeenCalledWith('#171 done');
  });

  it('writes the cause of the To-unblock line the parent added, the last stage and its settings agent', () => {
    const run = laneRun(171, worktree, { state: 'started', stage: 'fix' });

    finishLane(run, 1);

    const line = JSON.parse(
      readFileSync(path.join(worktree, issueMetricsLogPath(171)), 'utf-8').trim(),
    ) as RunMetric;
    expect(run.result.split('\n').at(-1)).toMatch(/^\*\*To unblock:\*\*/);
    expect({ state: line.state, cause: line.cause, stage: line.stage, stageAgent: line.stageAgent }).toEqual({
      state: 'failed',
      cause: 'unknown',
      stage: 'fix',
      stageAgent: 'codex',
    });
  });
});

describe('moveLaneStateLabel', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    ghMock.mockReset();
    vi.restoreAllMocks();
  });

  it('moves the issue of a done lane to To Be Verified', async () => {
    const labels = fakeIssue(ghMock, ['Yaawn: Story', 'Yaawn: To Be Implemented']);

    await moveLaneStateLabel(laneRun(115, '/repo/yaawn-115-lane', { state: 'done' }));

    expect(labels).toEqual(['Yaawn: Story', 'Yaawn: To Be Verified']);
  });

  it('moves the prototype issue of a done lane to To Be Extracted', async () => {
    const labels = fakeIssue(ghMock, ['Yaawn: Prototype', 'Yaawn: To Be Implemented']);

    await moveLaneStateLabel(laneRun(115, '/repo/yaawn-115-lane', { state: 'done' }));

    expect(labels).toEqual(['Yaawn: Prototype', 'Yaawn: To Be Extracted']);
  });

  it('keeps To Be Implemented on the issue of a failed lane', async () => {
    const labels = fakeIssue(ghMock, ['Yaawn: Story', 'Yaawn: To Be Implemented']);

    await moveLaneStateLabel(laneRun(115, '/repo/yaawn-115-lane', { state: 'failed' }));

    expect(labels).toEqual(['Yaawn: Story', 'Yaawn: To Be Implemented']);
  });

  it('never calls GitHub for a stopped lane', async () => {
    fakeIssue(ghMock, ['Yaawn: Story', 'Yaawn: To Be Implemented']);

    await moveLaneStateLabel(laneRun(115, '/repo/yaawn-115-lane', { state: 'stopped' }));

    expect(ghMock).not.toHaveBeenCalled();
  });

  it('warns and keeps going when the label cannot be moved', async () => {
    const printed: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((line: string) => void printed.push(line));
    ghMock.mockRejectedValue(new Error('gh: HTTP 502\nretry later'));

    await moveLaneStateLabel(laneRun(115, '/repo/yaawn-115-lane', { state: 'done' }));

    expect(printed).toContain(
      'WARN state label not moved — gh: HTTP 502; rerun: npx tsx .yaawn/skills/yaawn-implement/scripts/state-label.ts 115 implement',
    );
  });

  it("adds a failed move's warning and rerun command to the done lane's result", async () => {
    ghMock.mockRejectedValue(new Error('gh: HTTP 502\nretry later'));
    const run = { ...laneRun(115, '/repo/yaawn-115-lane', { state: 'done' }), result: '#115 done' };

    await moveLaneStateLabel(run);

    expect(run.result).toBe(
      '#115 done\n\nWARN state label not moved — gh: HTTP 502; rerun: npx tsx .yaawn/skills/yaawn-implement/scripts/state-label.ts 115 implement',
    );
    expect(run.state).toBe('done');
  });

  it('leaves the result of a done lane unchanged once the label moved', async () => {
    fakeIssue(ghMock, ['Yaawn: Story', 'Yaawn: To Be Implemented']);
    const run = { ...laneRun(115, '/repo/yaawn-115-lane', { state: 'done' }), result: '#115 done' };

    await moveLaneStateLabel(run);

    expect(run.result).toBe('#115 done');
  });
});

describe('laneUpdateArgs', () => {
  it("runs the main copy's issue-worktree.ts unattended for the lane's issue", () => {
    expect(laneUpdateArgs(170, '/repo/main')).toEqual([
      'tsx',
      '/repo/main/.yaawn/skills/yaawn-implement/scripts/issue-worktree.ts',
      '170',
      '--update',
      '--step',
      'implement',
      '--unattended',
    ]);
  });
});

const behind = 'the run brings main in again before verification';

describe('laneUpdateLines', () => {
  it('keeps only the main lines of the lane-start update', () => {
    const update: LaneUpdate = {
      code: 0,
      stdout: 'worktree: /repo/yaawn-170-lane\nmain: README.md — kept both lines\nnoise\n',
      stderr: '',
    };

    expect(laneUpdateLines(update)).toEqual(['main: README.md — kept both lines']);
  });

  it('strips control characters from a main line', () => {
    const update: LaneUpdate = { code: 0, stdout: 'main: README.md — kept\u0007both\n', stderr: '' };

    expect(laneUpdateLines(update)).toEqual(['main: README.md — kept both']);
  });

  it('caps a long main line at 500 characters', () => {
    const update: LaneUpdate = { code: 0, stdout: `main: ${'x'.repeat(2000)}\n`, stderr: '' };

    expect(laneUpdateLines(update)[0]).toHaveLength(500);
  });

  it('adds a still-behind line with the FAIL reason when the update failed without one', () => {
    const update: LaneUpdate = {
      code: 1,
      stdout: 'FAIL gh: not logged in\n',
      stderr: '',
    };

    expect(laneUpdateLines(update)).toEqual([
      `main: still behind main — gh: not logged in; ${behind}`,
    ]);
  });

  it('adds a still-behind line naming why the update could not start', () => {
    const update: LaneUpdate = { code: null, stdout: '', stderr: '', failure: 'spawn npx ENOENT' };

    expect(laneUpdateLines(update)).toEqual([
      `main: still behind main — spawn npx ENOENT; ${behind}`,
    ]);
  });

  const settledLines = (count: number): string =>
    Array.from({ length: count }, (_, index) => `main: file-${index}.md — kept both lines\n`).join('');

  it('lists at most 50 settled files and one line for the rest', () => {
    const update: LaneUpdate = { code: 0, stdout: settledLines(60), stderr: '' };

    expect(laneUpdateLines(update)).toHaveLength(51);
  });

  it('counts the settled files past the cap in a line of their own', () => {
    const update: LaneUpdate = { code: 0, stdout: settledLines(60), stderr: '' };

    expect(laneUpdateLines(update).at(-1)).toBe(
      'main: … 10 more settled files not listed — the merge commit lists every settled file',
    );
  });

  it('adds no count line when every settled file is listed', () => {
    const update: LaneUpdate = { code: 0, stdout: settledLines(50), stderr: '' };

    expect(laneUpdateLines(update)).toHaveLength(50);
  });

  it("says so when the update's output was cut", () => {
    const update: LaneUpdate = { code: 0, stdout: settledLines(2), stderr: '', stdoutCut: true };

    expect(laneUpdateLines(update).at(-1)).toBe(
      "main: … more settled files not listed — the update's output passed 64 KiB; the merge commit lists every settled file",
    );
  });

  it('counts the settled files past the cap as a lower bound when the output was cut too', () => {
    const update: LaneUpdate = { code: 0, stdout: settledLines(55), stderr: '', stdoutCut: true };

    expect(laneUpdateLines(update).at(-1)).toBe(
      "main: … at least 5 more settled files not listed — the update's output passed 64 KiB; the merge commit lists every settled file",
    );
  });

  it('adds no second still-behind line when the update printed one', () => {
    const line = `main: still behind origin/main — clash in README.md: conflict markers left in README.md; ${behind}`;
    const update: LaneUpdate = { code: 2, stdout: `worktree: /w\n${line}\n`, stderr: '' };

    expect(laneUpdateLines(update)).toEqual([line]);
  });
});

// Each test builds a bare remote, lane worktrees and merges with real git:
// seconds per test alone, more under the load of the whole suite.
describe('lane start', { timeout: 30_000 }, () => {
  const titles: Record<number, string> = { 170: 'Update the worktree', 171: 'Second lane' };
  const factsOf = async (issue: number): Promise<IssueFacts> => ({
    title: titles[issue] ?? `Issue ${issue}`,
    labels: [],
  });

  // A settler whose session does nothing, so a clash stays unsettled.
  const idleSettler: ConflictSettler = () => ({
    resolve: async () => {},
    isRunFile: () => false,
  });

  const settlerWith =
    (resolve: ConflictResolver): ConflictSettler =>
    () => ({ resolve, isRunFile: () => false });

  let scratch: string;
  let previousCwd: string;
  let layout: bare.BareLayoutProject;

  beforeEach(() => {
    scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'yaawn-parallel-start-')));
    previousCwd = process.cwd();
    layout = bare.bareLayoutProject(scratch);
    process.chdir(layout.mainCopy);
    fakeIssue(ghMock, ['Yaawn: Story', 'Yaawn: To Be Implemented']);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    ghMock.mockReset();
    process.chdir(previousCwd);
    rmSync(scratch, { recursive: true, force: true });
  });

  const logged = (): string[] => vi.mocked(console.log).mock.calls.map((call) => String(call[0]));
  const errored = (): string[] => vi.mocked(console.error).mock.calls.map((call) => String(call[0]));

  const contains = (repo: string, commit: string): boolean => {
    try {
      bare.gitIn(repo, ['merge-base', '--is-ancestor', commit, 'HEAD']);
      return true;
    } catch {
      return false;
    }
  };

  // The real unattended update, run in-process; what it prints is its output.
  const inProcessUpdate =
    (settlerOf: ConflictSettler) =>
    async (run: LaneRun): Promise<LaneUpdate> => {
      const [logsBefore, errorsBefore] = [logged().length, errored().length];
      const code = await runIssueWorktree([String(run.lane.issue), '--update', '--step', 'implement', '--unattended'], {
        factsOf,
        settlerOf,
      });
      return {
        code,
        stdout: logged().slice(logsBefore).join('\n'),
        stderr: errored().slice(errorsBefore).join('\n'),
      };
    };

  // Records what the worktree holds when the lane starts, then ends done.
  const fakeSession =
    (onStart: (run: LaneRun) => void) =>
    async (run: LaneRun): Promise<number> => {
      onStart(run);
      const file = path.join(run.worktree, laneResultPath(run.lane.issue));
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, 'run result: all 1 targets done\n');
      return 0;
    };

  const startingLane = (issue: number): LaneRun => {
    const found = resolveIssueWorktree(issue, { title: titles[issue] ?? '', labels: [] });
    if (!('branch' in found)) throw new Error(`#${issue}: ${found.reason}`);
    const { path: worktree, branch } = found;
    return {
      ...laneRun(issue, worktree, { state: 'started', stage: 'started' }),
      lane: { issue, targets: [], title: titles[issue] ?? '', labels: [] },
      branch,
    };
  };

  const launch = (runs: LaneRun[], settlerOf: ConflictSettler, onStart: (run: LaneRun) => void): Promise<void> =>
    runPool(runs, 1, (run) =>
      runLane(run, new Set(), { stopping: false }, {
        updateLane: inProcessUpdate(settlerOf),
        startLane: fakeSession(onStart),
      }),
    );

  // The issue branch and the remote main both change README.md.
  const clashWithMain = (worktree: string): void => {
    bare.commitFile(worktree, 'README.md', 'own\n');
    bare.commitFile(layout.publisher, 'README.md', 'main\n');
    bare.gitIn(layout.publisher, ['push', '-q', 'origin', 'main']);
  };

  const settling =
    (worktree: string, report: string): ConflictResolver =>
    async (_files, reportPath) => {
      writeFileSync(path.join(worktree, 'README.md'), 'own\nmain\n');
      writeFileSync(reportPath, report);
    };

  const unsettledLine = `main: still behind origin/main — clash in README.md: conflict markers left in README.md; ${behind}`;

  it("opens a lane's remote-only branch at the main copy's remote commit, even from a launcher folder without an upstream", async () => {
    bare.commitFile(layout.publisher, 'work.md', 'work\n');
    bare.publishBranch(layout.publisher, 'yaawn/170-old-title');
    const launcher = path.join(layout.project, 'launcher');
    bare.gitIn(layout.mainCopy, ['worktree', 'add', '-q', '-b', 'launcher', launcher]);
    const worktree = path.join(layout.project, 'yaawn-170-old-title');
    const run: LaneRun = {
      ...laneRun(170, worktree, { state: 'started', stage: 'started' }),
      branch: 'yaawn/170-old-title',
      foundBranch: { remote: 'origin' },
    };
    process.chdir(launcher);

    await runLane(run, new Set(), { stopping: false }, {
      updateLane: async () => ({ code: 0, stdout: '', stderr: '' }),
      startLane: async () => 0,
    });

    expect(bare.head(worktree)).toBe(bare.head(layout.publisher));
  });

  it("lets a waiting lane's first session see a main that moved after launch", async () => {
    await ensureIssueWorktree(170, factsOf);
    await ensureIssueWorktree(171, factsOf);
    const runs = [startingLane(170), startingLane(171)];
    let latestMain = '';
    const seen: boolean[] = [];

    await launch(runs, idleSettler, (run) => {
      if (run.lane.issue === 170) {
        bare.publishCommit(layout.publisher, 'news.md');
        latestMain = bare.head(layout.publisher);
        return;
      }
      seen.push(contains(run.worktree, latestMain));
    });

    expect(seen).toEqual([true]);
  });

  it('starts the lane on its own base when a lane-start clash stays unsettled', async () => {
    const worktree = await ensureIssueWorktree(170, factsOf);
    clashWithMain(worktree);
    const before = bare.head(worktree);
    const startedOn: string[] = [];

    await launch([startingLane(170)], idleSettler, (run) => startedOn.push(bare.head(run.worktree)));

    expect(startedOn).toEqual([before]);
  });

  it('ends the result of a lane whose lane-start clash stayed unsettled with the still-behind line', async () => {
    const worktree = await ensureIssueWorktree(170, factsOf);
    clashWithMain(worktree);
    const run = startingLane(170);

    await launch([run], idleSettler, () => {});

    expect(run.result).toBe(`run result: all 1 targets done\n\n${unsettledLine}`);
  });

  it("ends the result of a lane whose lane-start clash was settled with the settled file's line", async () => {
    const worktree = await ensureIssueWorktree(170, factsOf);
    clashWithMain(worktree);
    const run = startingLane(170);

    await launch([run], settlerWith(settling(worktree, 'README.md: kept both lines\n')), () => {});

    expect(run.result).toBe('run result: all 1 targets done\n\nmain: README.md — kept both lines');
  });

  it('never asks to merge main by hand in what it prints or saves', async () => {
    const worktree = await ensureIssueWorktree(170, factsOf);
    clashWithMain(worktree);
    const run = startingLane(170);

    await launch([run], idleSettler, () => {});

    const said = [...logged(), ...errored(), run.result, readFileSync(path.join(worktree, resultPath(170)), 'utf-8')];
    expect(said.filter((text) => text.includes('by hand'))).toEqual([]);
  });

  it('keeps the progress log of an earlier run when the lane start merges a moved main', async () => {
    const worktree = await ensureIssueWorktree(170, factsOf);
    const progress = path.join(worktree, '.yaawn', 'plans', 'yaawn-170-progress.md');
    mkdirSync(path.dirname(progress), { recursive: true });
    writeFileSync(progress, '- [x] Step 1 — done\n- [ ] Step 2 —\n');
    bare.publishCommit(layout.publisher, 'news.md');
    const latestMain = bare.head(layout.publisher);
    const atStart: Array<[boolean, string]> = [];

    await launch([startingLane(170)], idleSettler, (run) =>
      atStart.push([contains(run.worktree, latestMain), readFileSync(progress, 'utf-8')]),
    );

    expect(atStart).toEqual([[true, '- [x] Step 1 — done\n- [ ] Step 2 —\n']]);
  });

  describe('pre-launch update', () => {
    const preLaunch = (runs: LaneRun[], settlerOf: ConflictSettler) =>
      updateBeforeLaunch(runs, new Set(), { stopping: false }, inProcessUpdate(settlerOf));

    // Both lanes exist before main moves; only lane 170 changed README.md too.
    const clashInOneOfTwoLanes = async (): Promise<LaneRun[]> => {
      const worktree = await ensureIssueWorktree(170, factsOf);
      await ensureIssueWorktree(171, factsOf);
      clashWithMain(worktree);
      return [startingLane(170), startingLane(171)];
    };

    it('launches only the lane whose update brought main in', async () => {
      const runs = await clashInOneOfTwoLanes();

      const { launched } = await preLaunch(runs, idleSettler);

      expect(launched.map((run) => run.lane.issue)).toEqual([171]);
    });

    it('names the lane it does not launch with its clashing file', async () => {
      const runs = await clashInOneOfTwoLanes();

      const { notLaunched } = await preLaunch(runs, idleSettler);

      expect(notLaunched).toEqual([
        '#170 not launched — clash in README.md: conflict markers left in README.md',
      ]);
    });

    it("keeps the line of a clash it settled for the lane's result", async () => {
      const worktree = await ensureIssueWorktree(170, factsOf);
      clashWithMain(worktree);
      const run = startingLane(170);

      await preLaunch([run], settlerWith(settling(worktree, 'README.md: kept both lines\n')));

      expect(run.mainLines).toEqual(['main: README.md — kept both lines']);
    });

    it('launches a lane without a worktree without updating it first', async () => {
      const update = vi.fn(async (): Promise<LaneUpdate> => ({ code: 0, stdout: '', stderr: '' }));

      const { launched } = await updateBeforeLaunch([startingLane(170)], new Set(), { stopping: false }, update);

      expect({ launched: launched.map((run) => run.lane.issue), updates: update.mock.calls.length }).toEqual({
        launched: [170],
        updates: 0,
      });
    });

    it('starts no further update once a shutdown signal arrived during one', async () => {
      await ensureIssueWorktree(170, factsOf);
      await ensureIssueWorktree(171, factsOf);
      const shutdown = { stopping: false };
      const update = vi.fn(async (): Promise<LaneUpdate> => {
        shutdown.stopping = true;
        return { code: null, stdout: '', stderr: '' };
      });

      await updateBeforeLaunch([startingLane(170), startingLane(171)], new Set(), shutdown, update);

      expect(update.mock.calls.length).toBe(1);
    });

    it('starts no update once the run is already stopping', async () => {
      await ensureIssueWorktree(170, factsOf);
      const update = vi.fn(async (): Promise<LaneUpdate> => ({ code: 0, stdout: '', stderr: '' }));

      await updateBeforeLaunch([startingLane(170)], new Set(), { stopping: true }, update);

      expect(update.mock.calls.length).toBe(0);
    });
  });

  describe('launch with an issue skipped for its worktree', () => {
    const signals = ['SIGTERM', 'SIGINT', 'SIGHUP'] as const;
    const signalListeners = () => signals.map((signal) => process.listeners(signal));
    let listenersBefore: ReturnType<typeof signalListeners>;

    // The tools the real pre-flight probes, first on the PATH: gh signed in,
    // the vibe agent and a keep-awake tool installed, and a process table
    // without another run or a leftover agent session.
    const fakeTools: Record<string, string> = {
      gh: 'exit 0',
      vibe: 'exit 0',
      caffeinate: 'exit 0',
      ps: 'exit 0',
      pgrep: 'exit 1',
    };

    const installFakeTools = (): void => {
      const bin = path.join(scratch, 'bin');
      mkdirSync(bin);
      Object.entries(fakeTools).forEach(([tool, script]) => {
        const file = path.join(bin, tool);
        writeFileSync(file, `#!/bin/sh\n${script}\n`);
        chmodSync(file, 0o755);
      });
      vi.stubEnv('PATH', `${bin}${path.delimiter}${process.env.PATH ?? ''}`);
    };

    // A plan and one file to change of its own, so the readiness checks pass.
    const plannedIssue = (issue: number): string =>
      JSON.stringify({
        number: issue,
        title: titles[issue] ?? `Issue ${issue}`,
        body: `### Files to Change\n\n- \`src/file-${issue}.ts\`\n\n### LLM Plan\n\n1. Do it.\n`,
        labels: [],
      });

    // What GitHub answers the pre-flight: each issue planned, and no open
    // issue in an implementation group. Null for every other call.
    const preflightAnswer = (args: string[]): string | null => {
      const [command, action, issue, , fields] = args;
      if (command === 'issue' && action === 'view' && fields === 'number,title,body,labels') {
        return plannedIssue(Number(issue));
      }
      return command === 'issue' && action === 'list' && args.includes('number,labels') ? '[]' : null;
    };

    // Every issue the blocking query asks for is open and blocked by none.
    const unblocked = async (_query: string, variables: Record<string, number>): Promise<unknown> => ({
      data: {
        repository: {
          nameWithOwner: 'owner/repo',
          ...Object.fromEntries(
            Object.entries(variables).map(([name, number]) => [
              name.replace(/^n/, 'i'),
              { number, state: 'OPEN', blockedBy: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] } },
            ]),
          ),
        },
      },
    });

    // The label calls keep the fake repository of the outer setup.
    const plannedIssues = (): void => {
      const labelCalls = ghMock.getMockImplementation();
      ghMock.mockImplementation(async (args: string[]) => preflightAnswer(args) ?? labelCalls?.(args));
      ghRepositoryGraphqlMock.mockImplementation(unblocked);
    };

    beforeEach(() => {
      listenersBefore = signalListeners();
      const settings = path.join(layout.mainCopy, settingsPath);
      mkdirSync(path.dirname(settings), { recursive: true });
      writeFileSync(settings, JSON.stringify({ agents: everyStage('vibe') }));
      installFakeTools();
      // Signed in through the environment, outside WSL2, so no sign-in or
      // PowerShell wake probe reaches the system.
      vi.stubEnv('MISTRAL_API_KEY', 'test-key');
      kernel.release = '24.1.0';
      plannedIssues();
      vi.mocked(syncMainCopy).mockResolvedValueOnce({ ok: true, state: { kind: 'up-to-date' }, updated: false });
    });

    // The run's stop path stays registered once the launcher returns.
    afterEach(() => {
      signals.forEach((signal, index) =>
        process
          .listeners(signal)
          .filter((listener) => !listenersBefore[index].includes(listener))
          .forEach((listener) => process.removeListener(signal, listener)),
      );
      vi.unstubAllEnvs();
      kernel.release = null;
      ghRepositoryGraphqlMock.mockReset();
      vi.mocked(syncMainCopy).mockReset();
    });

    // Issue 170 has a checkout and a second branch on the remote only.
    const twoBranches = async (): Promise<string> => {
      await ensureIssueWorktree(170, factsOf);
      const { worktree, branch } = startingLane(170);
      bare.publishBranch(layout.publisher, 'yaawn/170-old-title');
      return `#170 not launched — #170 has more than one branch — ${branch} (worktree ${worktree}), yaawn/170-old-title (on origin only); keep one`;
    };

    // The folder of issue 170's new worktree already holds something else.
    const takenFolder = async (): Promise<string> => {
      const { worktree } = startingLane(170);
      mkdirSync(worktree);
      return `#170 not launched — ${worktree} exists but is not a git worktree of this repository; move the folder away`;
    };

    // Issue 171 has no worktree yet, so its lane start creates one.
    const launchBoth = async (): Promise<{ done: boolean; started: number[] }> => {
      const started: number[] = [];
      const done = await runMany(
        { issues: [170, 171], ready: false, maxParallel: null },
        {
          updateLane: async () => ({ code: 0, stdout: '', stderr: '' }),
          startLane: fakeSession((run) => started.push(run.lane.issue)),
        },
      );
      return { done, started };
    };

    const bannerOrSkipLine = (line: string): string[] => {
      if (line.startsWith('#170 not launched — ')) return [line];
      return line.includes('You can walk away now.') ? ['banner'] : [];
    };

    // Each arranges issue 170's skip and returns its not-launched line.
    const skippedIssues: Array<[string, () => Promise<string>]> = [
      ['two branches', twoBranches],
      ['a folder that is not its worktree', takenFolder],
    ];

    it.each(skippedIssues)('names an issue with %s before the walk-away banner and again at the run end', async (_, skipped) => {
      const skipLine = await skipped();

      await launchBoth();

      expect(logged().flatMap(bannerOrSkipLine)).toEqual([skipLine, 'banner', skipLine]);
    });

    it.each(skippedIssues)('starts the other issue but not one with %s, and reports the run as not done', async (_, skipped) => {
      await skipped();

      const launch = await launchBoth();

      expect(launch).toEqual({ done: false, started: [171] });
    });
  });
});
