import { randomBytes } from 'node:crypto';
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type StepContext,
  agentHomes,
  finishStep,
  issueWorktreeOfStep,
  parseStepCommand,
  runStepUsage,
  startStep,
} from './step-usage.js';
import {
  antigravitySessions,
  claudeSessions,
  codexSessions,
  vibeSessions,
} from './step-session.js';
import {
  committedFiles,
  gitIn,
  head,
  initGitRepo,
  initRemote,
  lastMessage,
  pushedHead,
  warnings,
} from './temp-git.fixture.js';
import {
  type BareLayoutProject,
  bareLayoutProject,
  publishBranch,
} from '../../../lib/yaawn-bare-layout.fixture.js';

// Randomness is a system boundary: one test needs a predictable marker name.
vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  return { ...actual, randomBytes: vi.fn(actual.randomBytes) };
});

const claudeSessionId = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const startedAt = new Date('2026-11-07T10:00:00.000Z');
const finishedAt = new Date('2026-11-07T10:05:00.000Z');
// After the start and before the finish: when the step's own log was last
// written in tests where another session's log is written later.
const midStep = new Date('2026-11-07T10:04:00.000Z');

// One Claude message: its input counts the uncached input, cache writes and
// cache reads together; its cached tokens are the cache reads.
const claudeMessage = (
  timestamp: string,
  id: string,
  usage: { input: number; creation: number; read: number; output: number },
  isSidechain = false,
): string =>
  JSON.stringify({
    type: 'assistant',
    timestamp,
    isSidechain,
    message: {
      id,
      content: [{ type: 'text', text: 'never logged' }],
      usage: {
        input_tokens: usage.input,
        cache_creation_input_tokens: usage.creation,
        cache_read_input_tokens: usage.read,
        output_tokens: usage.output,
      },
    },
  });

let dir: string;
let mainCopy: string;
let worktree: string;
let claudeHome: string;
let vibeHome: string;
let codexHome: string;
let antigravityHome: string;
// The main transcript of the step's own Claude session.
let transcriptPath: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'yaawn-step-usage-'));
  mainCopy = path.join(dir, 'main');
  worktree = path.join(dir, 'yaawn-115-worktree');
  claudeHome = path.join(dir, 'claude');
  vibeHome = path.join(dir, 'vibe');
  codexHome = path.join(dir, 'codex');
  antigravityHome = path.join(dir, 'antigravity');
  mkdirSync(mainCopy);
  mkdirSync(worktree);
  const projectDir = path.join(claudeHome, 'projects', '-Users-dev-yaawn');
  mkdirSync(projectDir, { recursive: true });
  transcriptPath = path.join(projectDir, `${claudeSessionId}.jsonl`);
  writeFileSync(transcriptPath, '');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

// A command run in a session that names no session id: Vibe always, and in
// these tests a Claude session whose id is deliberately unknown, so the step's
// session is found by its start id alone. Tests that pass the Claude session
// id use `claudeContext`.
const context = (now: Date, issueWorktree: string | null = worktree): StepContext => ({
  mainCopy,
  claudeHome,
  vibeHome,
  codexHome,
  antigravityHome,
  identities: [],
  now,
  issueWorktree: () => Promise.resolve(issueWorktree),
});

const withIdentities = (
  now: Date,
  identities: StepContext['identities'],
): StepContext => ({ ...context(now), identities });

const appendLines = (file: string, lines: string[]): void =>
  appendFileSync(file, lines.join('\n') + '\n');

// What the agent writes to its own session log when `start` prints its line.
const startLine = (startId: string): string => `step-usage: started the step (start id ${startId})`;

const claudeStartOutput = (startId: string): string =>
  JSON.stringify({
    type: 'user',
    timestamp: '2026-11-07T10:00:01.000Z',
    message: { role: 'user', content: [{ type: 'tool_result', content: startLine(startId) }] },
  });

// Starts the step as Claude Code would run it: the start line lands in the
// Claude session's main transcript.
const startInClaude = (step: Parameters<typeof startStep>[0], ctx = context(startedAt)): string => {
  const startId = startStep(step, ctx);
  appendLines(transcriptPath, [claudeStartOutput(startId)]);
  return startId;
};

describe('step usage', () => {
  it("writes a Claude step's run line to the issue worktree's log, its session found by the start id alone, and clears its marker", async () => {
    startInClaude('design');
    appendLines(transcriptPath, [
      claudeMessage('2026-11-07T09:59:59.000Z', 'msg_before', { input: 0, creation: 0, read: 900, output: 900 }),
      claudeMessage('2026-11-07T10:01:00.000Z', 'msg_main', { input: 600, creation: 0, read: 400, output: 50 }),
      claudeMessage('2026-11-07T10:06:00.000Z', 'msg_after', { input: 0, creation: 0, read: 800, output: 800 }),
    ]);
    const subagents = path.join(path.dirname(transcriptPath), claudeSessionId, 'subagents');
    mkdirSync(subagents, { recursive: true });
    appendLines(path.join(subagents, 'agent-a1.jsonl'), [
      claudeMessage('2026-11-07T10:02:00.000Z', 'msg_subagent', { input: 1_000, creation: 0, read: 2_000, output: 70 }, true),
    ]);

    await finishStep('design', 115, context(finishedAt));

    const log = readFileSync(
      path.join(worktree, '.yaawn', 'metrics', 'runs', 'yaawn-115.jsonl'),
      'utf-8',
    );
    expect(existsSync(path.join(mainCopy, '.yaawn', 'metrics', 'runs', 'yaawn-115.jsonl'))).toBe(false);
    expect(log.trim().split('\n').map((line) => JSON.parse(line))).toEqual([
      {
        timestamp: finishedAt.toISOString(),
        issue: 115,
        step: 'design',
        state: 'done',
        agent: 'claude',
        durationMs: 300_000,
        sessions: [
          {
            session: 'design',
            usage: {
              allAgents: { inputTokens: 4_000, cachedTokens: 2_400, outputTokens: 120 },
            },
            peakContext: { tokens: 3_000, kind: 'peak' },
            durationMs: 300_000,
          },
        ],
      },
    ]);
    const markersDir = path.join(mainCopy, '.yaawn', 'metrics', 'step-markers');
    expect(existsSync(markersDir) ? readdirSync(markersDir) : []).toEqual([]);
  });

  it('prints the start id on start, so the agent writes it to its own session log', async () => {
    const stdout = vi.spyOn(console, 'log').mockImplementation(() => {});

    await runStepUsage(['start', 'design'], () => context(startedAt));

    expect(stdout).toHaveBeenCalledWith(
      expect.stringMatching(/^step-usage: started the design step \(start id [0-9a-f]{32}\)$/),
    );
    stdout.mockRestore();
  });
});

const logPath = (): string =>
  path.join(worktree, '.yaawn', 'metrics', 'runs', 'yaawn-115.jsonl');

const markersPath = (): string => path.join(mainCopy, '.yaawn', 'metrics', 'step-markers');

const markers = (): string[] => (existsSync(markersPath()) ? readdirSync(markersPath()) : []);

const loggedLines = (): unknown[] =>
  existsSync(logPath())
    ? readFileSync(logPath(), 'utf-8').trim().split('\n').map((line) => JSON.parse(line))
    : [];

// One message in the window: 1,000 input tokens, 400 of them cached reads.
const oneRecordInWindow = (): void =>
  appendLines(transcriptPath, [
    claudeMessage('2026-11-07T10:01:00.000Z', 'msg_window', { input: 600, creation: 0, read: 400, output: 50 }),
  ]);

describe('agent homes', () => {
  it("reads Claude's sessions from the folder CLAUDE_CONFIG_DIR names", () => {
    expect(agentHomes({ CLAUDE_CONFIG_DIR: '/custom/claude' }, '/home/dev').claudeHome).toBe(
      '/custom/claude',
    );
  });

  it("falls back to each agent's default folder below the home folder", () => {
    expect(agentHomes({}, '/home/dev')).toEqual({
      claudeHome: '/home/dev/.claude',
      vibeHome: '/home/dev/.vibe',
    });
  });
});

describe('step usage hardening', () => {
  it('records nothing when the step has no start marker', async () => {
    oneRecordInWindow();

    expect(await finishStep('document', 115, context(finishedAt))).toBeNull();

    expect(loggedLines()).toEqual([]);
  });

  it('records nothing on a second finish without a new start', async () => {
    startInClaude('document');
    oneRecordInWindow();
    await finishStep('document', 115, context(finishedAt));

    expect(await finishStep('document', 115, context(finishedAt))).toBeNull();

    expect(loggedLines()).toHaveLength(1);
  });

  it('counts from the newest start when the same session started the step twice', async () => {
    startInClaude('verify', context(new Date('2026-11-07T08:00:00.000Z')));
    startInClaude('verify');
    appendLines(transcriptPath, [
      claudeMessage('2026-11-07T09:00:00.000Z', 'msg_early', { input: 0, creation: 0, read: 900, output: 900 }),
      claudeMessage('2026-11-07T10:01:00.000Z', 'msg_1', { input: 600, creation: 0, read: 400, output: 50 }),
    ]);

    const record = await finishStep('verify', 115, context(finishedAt));

    expect(record).toMatchObject({
      durationMs: 300_000,
      sessions: [{ usage: { allAgents: { inputTokens: 1_000, cachedTokens: 400, outputTokens: 50 } } }],
    });
  });

  it('clears every marker of a step the same session started twice', async () => {
    startInClaude('verify', context(new Date('2026-11-07T08:00:00.000Z')));
    startInClaude('verify');

    await finishStep('verify', 115, context(finishedAt));

    expect(markers()).toEqual([]);
  });

  it('logs no data and skips malformed lines when the window holds no usable record', async () => {
    startInClaude('refine');
    appendLines(transcriptPath, [
      'not json',
      '{"type":"assistant","timestamp":"2026-11-07T10:01:00.000Z","message":{"id":"msg_bad","usage":{"input_tokens":-5,"output_tokens":"many"}}}',
      '{"type":"assistant","timestamp":"garbage","message":{"id":"msg_late","usage":{"input_tokens":5,"output_tokens":5}}}',
    ]);

    const record = await finishStep('refine', 115, context(finishedAt));

    expect(record?.sessions[0]).toMatchObject({ usage: null, peakContext: null });
    expect(loggedLines()).toHaveLength(1);
  });

  it('records nothing without an issue and still clears the marker', async () => {
    startInClaude('refine');
    oneRecordInWindow();

    expect(await finishStep('refine', undefined, context(finishedAt))).toBeNull();

    expect(loggedLines()).toEqual([]);
    expect(markers()).toEqual([]);
  });

  it('records nothing when the issue has no worktree and still clears the marker', async () => {
    startInClaude('verify');
    oneRecordInWindow();

    expect(await finishStep('verify', 115, context(finishedAt, null))).toBeNull();

    expect(loggedLines()).toEqual([]);
    expect(markers()).toEqual([]);
  });

  it('stays silent on a finish when no session started the step', async () => {
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
    startInClaude('design');

    await finishStep('document', 115, context(finishedAt));

    expect(stderr).not.toHaveBeenCalled();
    stderr.mockRestore();
  });

  it('stays silent about a marker another session left more than twelve hours ago', async () => {
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
    startInClaude('document', context(new Date('2026-11-06T22:04:59.000Z')));

    await finishStep('document', 115, context(finishedAt));

    expect(stderr).not.toHaveBeenCalled();
    stderr.mockRestore();
  });

  it('deletes the markers past their lifetime at the next start', () => {
    startInClaude('document');
    const [expired] = markers();
    utimesSync(path.join(markersPath(), String(expired)), new Date(0), new Date(0));

    startInClaude('design');

    expect(markers()).not.toContain(expired);
  });

  it('names a marker after part of its start id only, so listing the markers reveals none', () => {
    const startId = startInClaude('document');

    expect(markers().join('\n')).not.toContain(startId);
  });

  it.skipIf(process.getuid?.() === 0)(
    'records the usage as not assigned and warns when the session log cannot be read',
    async () => {
      const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
      startInClaude('design');
      oneRecordInWindow();
      chmodSync(transcriptPath, 0o000);

      const record = await finishStep('design', 115, context(finishedAt));

      expect(record).toMatchObject({ unassigned: true, sessions: [{ usage: null, peakContext: null }] });
      expect(stderr).toHaveBeenCalledWith(
        expect.stringMatching(/^step-usage: could not search the claude session .*\(.+\)$/),
      );
      stderr.mockRestore();
    },
  );

  it('refuses to write a marker through a symlinked marker file', async () => {
    vi.mocked(randomBytes).mockImplementation(((size: number) => Buffer.alloc(size, 1)) as typeof randomBytes);
    const outside = path.join(dir, 'outside.json');
    writeFileSync(outside, 'keep');
    mkdirSync(markersPath(), { recursive: true });
    symlinkSync(outside, path.join(markersPath(), 'document-0101010101010101.json'));

    expect(() => startStep('document', context(startedAt))).toThrow();

    expect(readFileSync(outside, 'utf-8')).toBe('keep');
    vi.mocked(randomBytes).mockRestore();
  });

  it('refuses to write a marker into a symlinked marker folder', async () => {
    const outside = path.join(dir, 'outside');
    mkdirSync(outside);
    mkdirSync(path.join(mainCopy, '.yaawn', 'metrics'), { recursive: true });
    symlinkSync(outside, markersPath());

    expect(() => startStep('document', context(startedAt))).toThrow();

    expect(readdirSync(outside)).toEqual([]);
  });

  it('refuses to append through a symlinked log and still clears the marker', async () => {
    const outside = path.join(dir, 'outside.jsonl');
    writeFileSync(outside, '');
    startInClaude('document');
    oneRecordInWindow();
    mkdirSync(path.dirname(logPath()), { recursive: true });
    symlinkSync(outside, logPath());

    await expect(finishStep('document', 115, context(finishedAt))).rejects.toThrow();

    expect(readFileSync(outside, 'utf-8')).toBe('');
    expect(await finishStep('document', 115, context(finishedAt))).toBeNull();
  });

  it.each([
    [['begin', 'document']],
    [['start', 'implement']],
    [['start', 'document', '--issue', '5']],
    [['finish', 'document', '--issue', '0']],
    [['finish', 'document', '--issue', '-3']],
    [['finish', 'document', '--issue', '1e3']],
    [['finish', 'document', '--issue', '../5']],
    [['finish', 'document', '--issue']],
    [['finish', 'document', '--issue', '5', '6']],
  ])('rejects the command %j', (args) => {
    expect(() => parseStepCommand(args)).toThrow();
  });

  it('parses a finish with an issue', async () => {
    expect(parseStepCommand(['finish', 'verify', '--issue', '115'])).toEqual({
      command: 'finish',
      step: 'verify',
      issue: 115,
    });
  });

  it('never throws from the command line, even on invalid input or a failing write', async () => {
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
    startInClaude('document');
    mkdirSync(path.dirname(logPath()), { recursive: true });
    symlinkSync(path.join(dir, 'outside.jsonl'), logPath());

    await expect(runStepUsage(['finish', 'document', '--issue', 'x'], () => context(finishedAt))).resolves.toBeUndefined();
    await expect(
      runStepUsage(['finish', 'document', '--issue', '115', '--outcome', 'failed'], () => context(finishedAt)),
    ).resolves.toBeUndefined();

    expect(stderr).toHaveBeenCalledTimes(2);
    expect(existsSync(path.join(dir, 'outside.jsonl'))).toBe(false);
    stderr.mockRestore();
  });
});

describe('step usage auto-commit', () => {
  it('commits the appended run line as a metrics-only commit in the issue worktree and pushes it', async () => {
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
    initGitRepo(worktree);
    initRemote(worktree);
    writeFileSync(path.join(worktree, 'notes.md'), "the human's work\n");
    startInClaude('design');
    oneRecordInWindow();

    await finishStep('design', 115, context(finishedAt));

    expect(loggedLines()).toHaveLength(1);
    expect(lastMessage(worktree)).toBe('chore(yaawn): record design usage for #115\n\nrefs #115');
    expect(committedFiles(worktree)).toBe('.yaawn/metrics/runs/yaawn-115.jsonl');
    expect(gitIn(worktree, ['status', '--porcelain'])).toBe('?? notes.md\n');
    expect(pushedHead(worktree)).toBe(head(worktree));
    expect(stderr).not.toHaveBeenCalled();
    stderr.mockRestore();
  });

  it('commits all changes of a green step and pushes the issue branch, setting its upstream', async () => {
    const stdout = vi.spyOn(console, 'log').mockImplementation(() => {});
    const branch = 'yaawn/115-auto-push';
    initGitRepo(mainCopy);
    initRemote(mainCopy);
    gitIn(mainCopy, ['worktree', 'add', '-q', '-b', branch, worktree]);
    writeFileSync(path.join(worktree, 'notes.md'), "the step's work\n");
    startInClaude('design');
    oneRecordInWindow();

    await runStepUsage(
      ['finish', 'design', '--issue', '115', '--outcome', 'done'],
      () => context(finishedAt),
    );

    const remote = `${mainCopy}.git`;
    const remoteBranch = `refs/heads/${branch}`;
    const pushed = (args: string[]): string =>
      gitIn(remote, args.map((arg) => arg.replace('BRANCH', remoteBranch))).trim();
    expect(pushed(['for-each-ref', '--format=%(refname)', 'BRANCH'])).toBe(remoteBranch);
    expect(pushed(['log', '--format=%s', `${head(mainCopy)}..BRANCH`])).toBe('chore(yaawn): design step for #115');
    expect(pushed(['log', '-1', '--format=%b', 'BRANCH'])).toBe('Refs #115');
    expect(pushed(['show', '--name-only', '--format=', 'BRANCH']).split('\n').sort()).toEqual([
      '.yaawn/metrics/runs/yaawn-115.jsonl',
      'notes.md',
    ]);
    expect(pushed(['rev-parse', 'BRANCH'])).toBe(head(worktree));
    expect(gitIn(worktree, ['rev-parse', '--abbrev-ref', '@{u}']).trim()).toBe(`origin/${branch}`);
    expect(gitIn(worktree, ['status', '--porcelain'])).toBe('');
    const shortSha = gitIn(worktree, ['rev-parse', '--short', 'HEAD']).trim();
    expect(stdout).toHaveBeenCalledWith(`step-push: pushed design for #115 to ${branch} (${shortSha})`);
    stdout.mockRestore();
  });
});

describe('step usage on a step that did not end green', () => {
  const outcomeMissing = 'step-usage: --outcome missing — treated as failed';

  const finishDesign = (outcomeFlags: string[]): Promise<void> =>
    runStepUsage(['finish', 'design', '--issue', '115', ...outcomeFlags], () => context(finishedAt));

  const expectMetricsOnlyCommit = (): void => {
    expect(loggedLines()).toHaveLength(1);
    expect(lastMessage(worktree)).toBe('chore(yaawn): record design usage for #115\n\nrefs #115');
    expect(committedFiles(worktree)).toBe('.yaawn/metrics/runs/yaawn-115.jsonl');
    expect(gitIn(worktree, ['status', '--porcelain'])).toBe('?? notes.md\n');
    expect(pushedHead(worktree)).toBe(head(worktree));
  };

  it('commits and pushes only the metrics of a failed step and leaves its other changes uncommitted', async () => {
    const stdout = vi.spyOn(console, 'log').mockImplementation(() => {});
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
    initGitRepo(worktree);
    initRemote(worktree);
    writeFileSync(path.join(worktree, 'notes.md'), "the failed step's work\n");
    startInClaude('design');
    oneRecordInWindow();

    await finishDesign(['--outcome', 'failed']);

    expectMetricsOnlyCommit();
    expect(stdout).not.toHaveBeenCalled();
    expect(stderr).not.toHaveBeenCalled();
    stdout.mockRestore();
    stderr.mockRestore();
  });

  it("keeps the metrics local and warns once when the failed step's agent committed its work", async () => {
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
    initGitRepo(worktree);
    initRemote(worktree);
    const remoteBefore = pushedHead(worktree);
    writeFileSync(path.join(worktree, 'notes.md'), "the failed step's work\n");
    gitIn(worktree, ['add', 'notes.md']);
    gitIn(worktree, ['commit', '-q', '-m', "the failed step's work"]);
    startInClaude('design');
    oneRecordInWindow();

    await finishDesign(['--outcome', 'failed']);

    expect(lastMessage(worktree)).toBe('chore(yaawn): record design usage for #115\n\nrefs #115');
    expect(pushedHead(worktree)).toBe(remoteBefore);
    expect(warnings()).toEqual([
      'metrics-commit: auto-push skipped (unpushed commits outside the metrics folder; metrics kept locally)',
    ]);
    stderr.mockRestore();
  });

  it.each([
    ['no --outcome', []],
    ['an --outcome without a value', ['--outcome']],
    ['an unknown --outcome', ['--outcome', 'green']],
  ])('treats %s as failed and warns', async (_case, outcomeFlags) => {
    const stdout = vi.spyOn(console, 'log').mockImplementation(() => {});
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
    initGitRepo(worktree);
    initRemote(worktree);
    writeFileSync(path.join(worktree, 'notes.md'), "the step's work\n");
    startInClaude('design');
    oneRecordInWindow();

    await finishDesign(outcomeFlags);

    expectMetricsOnlyCommit();
    expect(stdout).not.toHaveBeenCalled();
    expect(warnings()).toEqual([outcomeMissing]);
    stdout.mockRestore();
    stderr.mockRestore();
  });

  it.each([
    ['done', ['--outcome', 'done']],
    ['failed', ['--outcome', 'failed']],
    ['missing', []],
  ])('never commits or pushes the main copy on a %s outcome', async (_case, outcomeFlags) => {
    const stdout = vi.spyOn(console, 'log').mockImplementation(() => {});
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
    initGitRepo(mainCopy);
    initRemote(mainCopy);
    writeFileSync(path.join(mainCopy, 'notes.md'), "the human's work\n");
    const before = head(mainCopy);
    startInClaude('design');
    oneRecordInWindow();

    await runStepUsage(
      ['finish', 'design', '--issue', '115', ...outcomeFlags],
      () => context(finishedAt, mainCopy),
    );

    expect(head(mainCopy)).toBe(before);
    expect(pushedHead(mainCopy)).toBe(before);
    expect(gitIn(mainCopy, ['diff', '--cached', '--name-only'])).toBe('');
    expect(gitIn(mainCopy, ['status', '--porcelain'])).toContain('?? notes.md');
    stdout.mockRestore();
    stderr.mockRestore();
  });
});

describe('step usage with a main update note', () => {
  const noteOf = (repo: string): string =>
    path.join(gitIn(repo, ['rev-parse', '--absolute-git-dir']).trim(), 'yaawn-main-update.json');

  const settled = [
    { file: 'src/a.ts', how: 'kept both changes' },
    { file: 'README.md', how: "took main's wording" },
  ];

  const writeNote = (repo: string, content: string): string => {
    const note = noteOf(repo);
    writeFileSync(note, content);
    return note;
  };

  const noteWith = (lines: unknown): string => `${JSON.stringify({ lines })}\n`;

  const mainLines = (): string[] =>
    vi
      .mocked(console.log)
      .mock.calls.map((call) => String(call[0]))
      .filter((line) => line.startsWith('main:'));

  // A failed step's worktree: its own repo with a remote.
  const failedStepWorktree = (): void => {
    initGitRepo(worktree);
    initRemote(worktree);
    startInClaude('design');
    oneRecordInWindow();
  };

  const finishFailed = (): Promise<void> =>
    runStepUsage(
      ['finish', 'design', '--issue', '115', '--outcome', 'failed'],
      () => context(finishedAt),
    );

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("prints each settled file as `main: <file> — <how>` at a green step's end and deletes the note", async () => {
    initGitRepo(mainCopy);
    initRemote(mainCopy);
    gitIn(mainCopy, ['worktree', 'add', '-q', '-b', 'yaawn/115-main-note', worktree]);
    const note = writeNote(worktree, noteWith(settled));
    startInClaude('design');
    oneRecordInWindow();

    await runStepUsage(
      ['finish', 'design', '--issue', '115', '--outcome', 'done'],
      () => context(finishedAt),
    );

    expect(mainLines()).toEqual([
      'main: src/a.ts — kept both changes',
      "main: README.md — took main's wording",
    ]);
    expect(existsSync(note)).toBe(false);
  });

  it("prints each settled file at a failed step's end and deletes the note", async () => {
    failedStepWorktree();
    const note = writeNote(worktree, noteWith(settled));

    await finishFailed();

    expect(mainLines()).toEqual([
      'main: src/a.ts — kept both changes',
      "main: README.md — took main's wording",
    ]);
    expect(existsSync(note)).toBe(false);
  });

  it('prints nothing without a note', async () => {
    failedStepWorktree();

    await finishFailed();

    expect(mainLines()).toEqual([]);
  });

  it('strips control characters, caps the length, and drops malformed lines of the note', async () => {
    failedStepWorktree();
    const note = writeNote(
      worktree,
      noteWith([
        { file: 'src/\u001b[31ma.ts', how: 'kept both\nchanges\r' },
        { file: 'b.ts' },
        { file: 7, how: 'a number' },
        'c.ts: a string',
        null,
        { file: '', how: 'no file' },
        { file: 'long.ts', how: 'x'.repeat(500) },
      ]),
    );

    await finishFailed();

    expect(mainLines()).toEqual([
      'main: src/ [31ma.ts — kept both changes',
      `main: long.ts — ${'x'.repeat(200)}`,
    ]);
    expect(existsSync(note)).toBe(false);
  });

  it.each([
    ['not JSON', 'kept both changes'],
    ['JSON of another shape', JSON.stringify({ files: settled })],
    ['JSON null', 'null'],
    ['over 64 KiB', noteWith([{ file: 'a.ts', how: 'y'.repeat(70 * 1024) }])],
  ])('prints nothing for a note that is %s and still deletes it', async (_case, content) => {
    failedStepWorktree();
    const note = writeNote(worktree, content);

    await finishFailed();

    expect(mainLines()).toEqual([]);
    expect(existsSync(note)).toBe(false);
  });

  it('never follows a symlinked note: prints nothing, removes the link, keeps its target', async () => {
    failedStepWorktree();
    const target = path.join(dir, 'outside.json');
    writeFileSync(target, noteWith(settled));
    const note = noteOf(worktree);
    symlinkSync(target, note);

    await finishFailed();

    expect(mainLines()).toEqual([]);
    expect(existsSync(note)).toBe(false);
    expect(readFileSync(target, 'utf-8')).toBe(noteWith(settled));
  });
});

const claudeContext = (now: Date, id = claudeSessionId): StepContext =>
  withIdentities(now, [{ agent: 'claude', sessionId: id }]);

const vibeSessionId = '3b241101-e2bb-4255-8caf-4136c566a962';

const unifiedVibeSession = (): string => {
  const sessionDir = path.join(vibeHome, 'logs', 'session', 'unified', vibeSessionId);
  mkdirSync(path.join(sessionDir, 'journal'), { recursive: true });
  writeFileSync(
    path.join(sessionDir, 'meta.json'),
    JSON.stringify({ session_id: vibeSessionId, parent_session_id: null, child_sessions: [], stats: null }),
  );
  return sessionDir;
};

// Starts the step as Vibe would run it: the command's output lands in a
// content chunk of the session's own folder.
const startInVibe = (step: Parameters<typeof startStep>[0], sessionDir: string): void => {
  const startId = startStep(step, context(startedAt));
  mkdirSync(path.join(sessionDir, 'chunks'), { recursive: true });
  writeFileSync(
    path.join(sessionDir, 'chunks', `${startId.slice(0, 8)}.json`),
    JSON.stringify([{ role: 'tool', content: [{ text: JSON.stringify({ stdout: startLine(startId) }) }] }]),
  );
};

const vibeCall = (
  timestamp: string,
  actionId: string,
  usage: { input: number; cached: number; output: number },
): string =>
  JSON.stringify({
    type: 'core_input',
    sequence: 1,
    payload: {
      input: {
        command: {
          type: 'completion_succeeded',
          action_id: actionId,
          result: {
            finish_reason: 'stop',
            parts: [{ type: 'text', text: 'never logged' }],
            usage: {
              input_tokens: usage.input,
              cached_input_tokens: usage.cached,
              output_tokens: usage.output,
              cache_write_tokens: 0,
              reasoning_tokens: 0,
            },
          },
        },
        determinism: { random_seed: 1, time_unix_ms: Date.parse(timestamp) },
      },
    },
  });

// A unified session beside the parent, linked to it or a stranger.
const childVibeSession = (id: string, parentId: string | null, calls: string[]): string => {
  const childDir = path.join(vibeHome, 'logs', 'session', 'unified', id);
  mkdirSync(path.join(childDir, 'journal'), { recursive: true });
  writeFileSync(
    path.join(childDir, 'meta.json'),
    JSON.stringify({ session_id: id, parent_session_id: parentId, child_sessions: [] }),
  );
  writeFileSync(path.join(childDir, 'journal', '000001.jsonl'), calls.join('\n') + '\n');
  return childDir;
};

const writeVibeJournal = (sessionDir: string, name: string, lines: string[]): void =>
  writeFileSync(path.join(sessionDir, 'journal', name), lines.join('\n') + '\n');

describe('step usage for Claude and Vibe', () => {
  it("logs a Claude step's usage over the window, each message once, subagent transcripts included", async () => {
    const startId = startStep('design', claudeContext(startedAt));
    appendLines(transcriptPath, [
      claudeStartOutput(startId),
      claudeMessage('2026-11-07T09:59:00.000Z', 'msg_old', { input: 9, creation: 9, read: 9, output: 9 }),
      claudeMessage('2026-11-07T10:01:00.000Z', 'msg_1', { input: 10, creation: 100, read: 1_000, output: 5 }),
      claudeMessage('2026-11-07T10:01:00.000Z', 'msg_1', { input: 10, creation: 100, read: 1_000, output: 5 }),
      claudeMessage('2026-11-07T10:02:00.000Z', 'msg_2', { input: 20, creation: 0, read: 3_000, output: 7 }, true),
      claudeMessage('2026-11-07T10:06:00.000Z', 'msg_new', { input: 9, creation: 9, read: 9, output: 9 }),
    ]);
    const subagents = path.join(path.dirname(transcriptPath), claudeSessionId, 'subagents');
    mkdirSync(subagents, { recursive: true });
    appendLines(path.join(subagents, 'agent-a1.jsonl'), [
      claudeMessage('2026-11-07T10:02:00.000Z', 'msg_2', { input: 20, creation: 0, read: 3_000, output: 7 }, true),
      claudeMessage('2026-11-07T10:03:00.000Z', 'msg_3', { input: 30, creation: 200, read: 500, output: 11 }, true),
    ]);

    const record = await finishStep('design', 115, claudeContext(finishedAt));

    expect(record).toMatchObject({ agent: 'claude', step: 'design', issue: 115 });
    expect(record?.sessions[0]).toEqual({
      session: 'design',
      usage: {
        allAgents: { inputTokens: 4_860, cachedTokens: 4_500, outputTokens: 23 },
      },
      peakContext: { tokens: 3_020, kind: 'peak' },
      durationMs: 300_000,
    });
    expect(readFileSync(logPath(), 'utf-8')).not.toContain('never logged');
  });

  it("logs a unified Vibe step's usage and peak over the window from the session journal", async () => {
    const sessionDir = unifiedVibeSession();
    startInVibe('verify', sessionDir);
    writeVibeJournal(sessionDir, '000001.jsonl', [
      vibeCall('2026-11-07T09:59:00.000Z', 'act-old', { input: 9_000, cached: 9, output: 9 }),
      vibeCall('2026-11-07T10:01:00.000Z', 'act-1', { input: 2_000, cached: 500, output: 40 }),
      vibeCall('2026-11-07T10:03:00.000Z', 'act-2', { input: 5_000, cached: 3_000, output: 60 }),
      vibeCall('2026-11-07T10:06:00.000Z', 'act-new', { input: 9_000, cached: 9, output: 9 }),
    ]);

    const record = await finishStep('verify', 115, context(finishedAt));

    expect(record).toMatchObject({ agent: 'vibe', durationMs: 300_000 });
    expect(record?.sessions[0]).toEqual({
      session: 'verify',
      usage: {
        allAgents: { inputTokens: 7_000, cachedTokens: 3_500, outputTokens: 100 },
      },
      peakContext: { tokens: 5_000, kind: 'peak' },
      durationMs: 300_000,
    });
    expect(readFileSync(logPath(), 'utf-8')).not.toContain('never logged');
  });

  it("adds the windowed usage of a unified Vibe session's child sessions to the step total", async () => {
    const sessionDir = unifiedVibeSession();
    const listedChildId = '5d3a2c1b-0f9e-4d8c-b7a6-958473625140';
    const linkedChildId = '6e4b3d2c-1a0f-4e9d-c8b7-a69584736251';
    const grandchildId = '7f5c4e3d-2b1a-4f0e-d9c8-b7a695847362';
    const strangerId = '8a6d5f4e-3c2b-4a1f-e0d9-c8b7a6958473';
    writeFileSync(
      path.join(sessionDir, 'meta.json'),
      JSON.stringify({ session_id: vibeSessionId, parent_session_id: null, child_sessions: [listedChildId] }),
    );
    childVibeSession(listedChildId, null, [
      vibeCall('2026-11-07T10:02:00.000Z', 'act-listed', { input: 300, cached: 100, output: 3 }),
      vibeCall('2026-11-07T10:07:00.000Z', 'act-listed-late', { input: 9_000, cached: 9, output: 9 }),
    ]);
    childVibeSession(linkedChildId, vibeSessionId, [
      vibeCall('2026-11-07T10:02:30.000Z', 'act-linked', { input: 400, cached: 200, output: 4 }),
    ]);
    childVibeSession(grandchildId, linkedChildId, [
      vibeCall('2026-11-07T10:03:30.000Z', 'act-grandchild', { input: 500, cached: 0, output: 5 }),
    ]);
    childVibeSession(strangerId, null, [
      vibeCall('2026-11-07T10:02:00.000Z', 'act-stranger', { input: 9_000, cached: 9, output: 9 }),
    ]);
    startInVibe('refine', sessionDir);
    writeVibeJournal(sessionDir, '000001.jsonl', [
      vibeCall('2026-11-07T10:01:00.000Z', 'act-1', { input: 2_000, cached: 500, output: 40 }),
    ]);

    const record = await finishStep('refine', 115, context(finishedAt));

    expect(record?.sessions[0]?.usage).toEqual({
      allAgents: { inputTokens: 3_200, cachedTokens: 800, outputTokens: 52 },
    });
  });
});

describe('unified Vibe step usage hardening', () => {
  const childId = '5d3a2c1b-0f9e-4d8c-b7a6-958473625140';

  const withSessionMeta = (sessionDir: string, childIds: string[]): void =>
    writeFileSync(
      path.join(sessionDir, 'meta.json'),
      JSON.stringify({ session_id: vibeSessionId, parent_session_id: null, child_sessions: childIds }),
    );

  it('counts a call journaled twice under one action_id once', async () => {
    const sessionDir = unifiedVibeSession();
    startInVibe('design', sessionDir);
    const call = vibeCall('2026-11-07T10:01:00.000Z', 'act-1', { input: 2_000, cached: 500, output: 40 });
    writeVibeJournal(sessionDir, '000001.jsonl', [call]);
    writeVibeJournal(sessionDir, '000002.jsonl', [call]);

    const record = await finishStep('design', 115, context(finishedAt));

    expect(record?.sessions[0]?.usage).toEqual({
      allAgents: { inputTokens: 2_000, cachedTokens: 500, outputTokens: 40 },
    });
  });

  it("counts calls exactly at the step's start and finish, and none a millisecond outside", async () => {
    const sessionDir = unifiedVibeSession();
    startInVibe('design', sessionDir);
    writeVibeJournal(sessionDir, '000001.jsonl', [
      vibeCall('2026-11-07T09:59:59.999Z', 'act-before', { input: 9_000, cached: 9, output: 9 }),
      vibeCall('2026-11-07T10:00:00.000Z', 'act-start', { input: 100, cached: 10, output: 1 }),
      vibeCall('2026-11-07T10:05:00.000Z', 'act-finish', { input: 200, cached: 20, output: 2 }),
      vibeCall('2026-11-07T10:05:00.001Z', 'act-after', { input: 9_000, cached: 9, output: 9 }),
    ]);

    const record = await finishStep('design', 115, context(finishedAt));

    expect(record?.sessions[0]).toMatchObject({
      usage: { allAgents: { inputTokens: 300, cachedTokens: 30, outputTokens: 3 } },
      peakContext: { tokens: 200, kind: 'peak' },
    });
  });

  it('logs no data when the window holds no call', async () => {
    const sessionDir = unifiedVibeSession();
    startInVibe('document', sessionDir);
    writeVibeJournal(sessionDir, '000001.jsonl', [
      vibeCall('2026-11-07T09:59:00.000Z', 'act-old', { input: 9_000, cached: 9, output: 9 }),
    ]);

    const record = await finishStep('document', 115, context(finishedAt));

    expect(record?.sessions[0]).toMatchObject({ usage: null, peakContext: null });
    expect(loggedLines()).toHaveLength(1);
  });

  it('skips malformed and oversized journal lines and still counts the lines after them', async () => {
    const sessionDir = unifiedVibeSession();
    startInVibe('document', sessionDir);
    const oversized = JSON.stringify({
      ...JSON.parse(vibeCall('2026-11-07T10:01:00.000Z', 'act-giant', { input: 9_000, cached: 9, output: 9 })),
      padding: 'x'.repeat(1024 * 1024),
    });
    writeVibeJournal(sessionDir, '000001.jsonl', [
      'not json core_input',
      oversized,
      '{"type":"core_input","payload":{"input":{"command":{"action_id":"act-bad","result":{"usage":{"input_tokens":-5}}},"determinism":{"time_unix_ms":"soon"}}}}',
      vibeCall('2026-11-07T10:02:00.000Z', 'act-1', { input: 1_000, cached: 400, output: 50 }),
    ]);

    const record = await finishStep('document', 115, context(finishedAt));

    expect(record?.sessions[0]).toMatchObject({
      usage: { allAgents: { inputTokens: 1_000, cachedTokens: 400, outputTokens: 50 } },
      peakContext: { tokens: 1_000, kind: 'peak' },
    });
  });

  it.each([
    [
      'a symlinked journal folder',
      (sessionDir: string): void => {
        const outside = path.join(dir, 'outside-journal');
        mkdirSync(outside);
        writeFileSync(
          path.join(outside, '000001.jsonl'),
          vibeCall('2026-11-07T10:01:00.000Z', 'act-outside', { input: 9_000, cached: 9, output: 9 }) + '\n',
        );
        rmSync(path.join(sessionDir, 'journal'), { recursive: true });
        symlinkSync(outside, path.join(sessionDir, 'journal'));
      },
    ],
    [
      'a child session without a journal',
      (sessionDir: string): void => {
        withSessionMeta(sessionDir, [childId]);
        const childDir = childVibeSession(childId, null, []);
        rmSync(path.join(childDir, 'journal'), { recursive: true });
      },
    ],
  ])('logs no data, warns and clears the marker with %s', async (_case, breakJournal) => {
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
    const sessionDir = unifiedVibeSession();
    startInVibe('verify', sessionDir);
    breakJournal(sessionDir);

    const record = await finishStep('verify', 115, context(finishedAt));

    expect(record?.sessions[0]).toMatchObject({ usage: null, peakContext: null });
    expect(loggedLines()).toHaveLength(1);
    expect(markers()).toEqual([]);
    expect(stderr).toHaveBeenCalledWith(
      expect.stringMatching(/^step-usage: could not read the Vibe usage .*no data$/),
    );
    expect(stderr).toHaveBeenCalledWith(
      expect.stringMatching(/^step-usage: could not read the Vibe peak context .*no data$/),
    );
    stderr.mockRestore();
  });

  it("takes a child session's larger call as the step's peak context", async () => {
    const sessionDir = unifiedVibeSession();
    withSessionMeta(sessionDir, [childId]);
    childVibeSession(childId, vibeSessionId, [
      vibeCall('2026-11-07T10:02:00.000Z', 'act-child', { input: 8_000, cached: 6_000, output: 20 }),
    ]);
    startInVibe('design', sessionDir);
    writeVibeJournal(sessionDir, '000001.jsonl', [
      vibeCall('2026-11-07T10:01:00.000Z', 'act-1', { input: 2_000, cached: 500, output: 40 }),
    ]);

    const record = await finishStep('design', 115, context(finishedAt));

    expect(record?.sessions[0]?.peakContext).toEqual({ tokens: 8_000, kind: 'peak' });
  });
});

const codexRolloutId = '3c1e9f7a-2b4d-4e6f-8a0b-1c2d3e4f5a6b';

const codexUsage = (input: number, cached: number, output: number) => ({
  input_tokens: input,
  cached_input_tokens: cached,
  output_tokens: output,
});

const codexTokenCount = (
  timestamp: string,
  last: ReturnType<typeof codexUsage>,
  total: ReturnType<typeof codexUsage>,
): string =>
  JSON.stringify({
    timestamp,
    type: 'event_msg',
    payload: {
      type: 'token_count',
      info: { total_token_usage: total, last_token_usage: last },
    },
  });

const codexStartOutput = (startId: string): string =>
  JSON.stringify({
    timestamp: '2026-11-07T10:00:01.000Z',
    type: 'response_item',
    payload: { type: 'function_call_output', call_id: 'call_1', output: startLine(startId) },
  });

const codexRollout = (day: string, id: string): string => {
  const dayDir = path.join(codexHome, 'sessions', ...day.split('-'));
  mkdirSync(dayDir, { recursive: true });
  const rollout = path.join(dayDir, `rollout-${day}T10-00-00-${id}.jsonl`);
  writeFileSync(rollout, '');
  return rollout;
};

describe('step usage for Codex', () => {
  it("logs a Codex step's usage and peak over the window from its own rollout, a repeated event once", async () => {
    const rollout = codexRollout('2026-11-07', codexRolloutId);
    const codex = withIdentities(startedAt, [{ agent: 'codex', sessionId: codexRolloutId }]);
    const startId = startStep('design', codex);
    appendLines(rollout, [
      codexStartOutput(startId),
      codexTokenCount('2026-11-07T09:59:00.000Z', codexUsage(9_000, 9, 9), codexUsage(9_000, 9, 9)),
      codexTokenCount('2026-11-07T10:01:00.000Z', codexUsage(1_000, 400, 50), codexUsage(10_000, 409, 59)),
      codexTokenCount('2026-11-07T10:01:01.000Z', codexUsage(1_000, 400, 50), codexUsage(10_000, 409, 59)),
      codexTokenCount('2026-11-07T10:02:00.000Z', codexUsage(3_000, 2_000, 70), codexUsage(13_000, 2_409, 129)),
      codexTokenCount('2026-11-07T10:06:00.000Z', codexUsage(8_000, 8, 8), codexUsage(21_000, 2_417, 137)),
    ]);

    const record = await finishStep('design', 115, { ...codex, now: finishedAt });

    expect(record?.sessions[0]).toEqual({
      session: 'design',
      usage: {
        allAgents: { inputTokens: 4_000, cachedTokens: 2_400, outputTokens: 120 },
      },
      peakContext: { tokens: 3_000, kind: 'peak' },
      durationMs: 300_000,
    });
  });
});

const antigravityConversationId = 'c56a4180-65aa-42ec-a945-5fd21dec0538';

// An empty transcript in the agy conversation's brain folder.
const antigravityTranscript = (): string => {
  const conversationDir = path.join(antigravityHome, 'brain', antigravityConversationId);
  mkdirSync(conversationDir, { recursive: true });
  const transcript = path.join(conversationDir, 'transcript.jsonl');
  writeFileSync(transcript, '');
  return transcript;
};

// One agy model turn. The transcript's schema is undocumented: the usage
// field names are the docs' result-event names.
const antigravityTurn = (
  timestamp: string,
  usage: { input: number; cacheRead: number; output: number; thinking: number },
): string =>
  JSON.stringify({
    timestamp,
    type: 'model_response',
    usage: {
      input_tokens: usage.input,
      cache_read_tokens: usage.cacheRead,
      output_tokens: usage.output,
      thinking_tokens: usage.thinking,
    },
  });

const antigravityStartOutput = (startId: string): string =>
  JSON.stringify({
    timestamp: '2026-11-07T10:00:01.000Z',
    type: 'tool_result',
    output: startLine(startId),
  });

describe('step usage for Antigravity', () => {
  it("logs an Antigravity step's usage over the window from its brain transcript, with no peak context", async () => {
    const transcript = antigravityTranscript();
    const startId = startStep('design', context(startedAt));
    appendLines(transcript, [
      antigravityStartOutput(startId),
      antigravityTurn('2026-11-07T09:59:00.000Z', { input: 9_000, cacheRead: 9, output: 9, thinking: 9 }),
      antigravityTurn('2026-11-07T10:01:00.000Z', { input: 1_000, cacheRead: 400, output: 30, thinking: 20 }),
      antigravityTurn('2026-11-07T10:02:00.000Z', { input: 3_000, cacheRead: 2_000, output: 60, thinking: 10 }),
      antigravityTurn('2026-11-07T10:06:00.000Z', { input: 8_000, cacheRead: 8, output: 8, thinking: 8 }),
    ]);

    const record = await finishStep('design', 115, context(finishedAt));

    expect(record?.agent).toBe('antigravity');
    expect(record?.sessions[0]).toEqual({
      session: 'design',
      usage: {
        allAgents: { inputTokens: 4_000, cachedTokens: 2_400, outputTokens: 120 },
      },
      peakContext: null,
      durationMs: 300_000,
    });
  });

  it('skips malformed and usage-less agy transcript lines without hiding the valid ones', async () => {
    const transcript = antigravityTranscript();
    const startId = startStep('design', context(startedAt));
    appendLines(transcript, [
      antigravityStartOutput(startId),
      'not json',
      JSON.stringify({ type: 'model_response', usage: { input_tokens: 7, output_tokens: 7 } }),
      JSON.stringify({ timestamp: '2026-11-07T10:01:30.000Z', usage: { input_tokens: -1, output_tokens: 5 } }),
      JSON.stringify({ timestamp: '2026-11-07T10:01:40.000Z', type: 'tool_result', output: 'done' }),
      antigravityTurn('2026-11-07T10:02:00.000Z', { input: 1_000, cacheRead: 400, output: 30, thinking: 20 }),
    ]);

    const record = await finishStep('design', 115, context(finishedAt));

    expect(record?.sessions[0]?.usage).toEqual({
      allAgents: { inputTokens: 1_000, cachedTokens: 400, outputTokens: 50 },
    });
  });

  it('logs no data for an Antigravity step whose window holds no usage line', async () => {
    const transcript = antigravityTranscript();
    const startId = startStep('design', context(startedAt));
    appendLines(transcript, [
      antigravityStartOutput(startId),
      antigravityTurn('2026-11-07T10:06:00.000Z', { input: 8_000, cacheRead: 8, output: 8, thinking: 8 }),
    ]);

    const record = await finishStep('design', 115, context(finishedAt));

    expect(record?.agent).toBe('antigravity');
    expect(record?.sessions[0]).toMatchObject({ usage: null, peakContext: null });
  });
});

describe('session listing', () => {
  it('ignores Claude project folders that are not plain names', () => {
    const planted = path.join(claudeHome, 'projects', '..evil');
    mkdirSync(planted);
    writeFileSync(path.join(planted, '2a8f5c1e-6b3d-4e7a-9c0f-1d2e3f4a5b6c.jsonl'), '');

    expect(claudeSessions(claudeHome).map((session) => session.sessionId)).toEqual([claudeSessionId]);
  });

  it('ignores a symlinked or non-UUID Claude transcript', () => {
    const outside = path.join(dir, 'outside.jsonl');
    writeFileSync(outside, '');
    rmSync(transcriptPath);
    symlinkSync(outside, transcriptPath);
    writeFileSync(path.join(path.dirname(transcriptPath), 'not-a-uuid.jsonl'), '');

    expect(claudeSessions(claudeHome)).toEqual([]);
  });

  it('lists a Vibe session only with a real meta.json, legacy and unified alike', () => {
    const sessionsDir = path.join(vibeHome, 'logs', 'session');
    mkdirSync(path.join(sessionsDir, 'continue-pointers'), { recursive: true });
    mkdirSync(path.join(sessionsDir, 'unified', 'not-a-uuid'), { recursive: true });
    writeFileSync(path.join(sessionsDir, 'unified', 'not-a-uuid', 'meta.json'), '{}');
    const legacyDir = path.join(sessionsDir, 'session_20261107_095000_abcd1234');
    mkdirSync(legacyDir);
    writeFileSync(path.join(legacyDir, 'meta.json'), '{}');
    unifiedVibeSession();

    expect(vibeSessions(vibeHome).map(({ format, sessionId: id }) => `${format} ${id}`).sort()).toEqual([
      'legacy session_20261107_095000_abcd1234',
      `unified ${vibeSessionId}`,
    ]);
  });

  it('lists only real Codex rollouts with a rollout name', () => {
    const real = codexRollout('2026-10-31', codexRolloutId);
    const newerDay = path.join(codexHome, 'sessions', '2026', '11', '07');
    mkdirSync(newerDay, { recursive: true });
    symlinkSync(real, path.join(newerDay, 'rollout-2026-11-07T10-00-00-0f8fad5b-d9cb-469f-a165-70867728950e.jsonl'));
    writeFileSync(path.join(newerDay, 'rollout-not-a-uuid.jsonl'), '');

    expect(codexSessions(codexHome).map((session) => session.rolloutPath)).toEqual([real]);
  });

  it('lists only real Antigravity brain folders with a UUID name', () => {
    const real = path.dirname(antigravityTranscript());
    const brain = path.join(antigravityHome, 'brain');
    mkdirSync(path.join(brain, 'not-a-uuid'));
    const outside = path.join(dir, 'outside-brain');
    mkdirSync(outside);
    symlinkSync(outside, path.join(brain, '0f8fad5b-d9cb-469f-a165-70867728950e'));
    writeFileSync(path.join(brain, '1e2d3c4b-5a69-4788-9a0b-c1d2e3f4a5b6'), '');

    expect(antigravitySessions(antigravityHome).map((session) => session.sessionDir)).toEqual([real]);
  });
});

// Another agent session, e.g. an overnight run, whose log is written to
// after the step's own one, all through the step.
const otherClaudeSessionId = '9b7e6a5f-4d3c-4b2a-8f1e-d9c8b7a69584';

const otherClaudeSession = (): string => {
  const otherProject = path.join(claudeHome, 'projects', '-Users-dev-overnight');
  mkdirSync(otherProject, { recursive: true });
  const otherTranscript = path.join(otherProject, `${otherClaudeSessionId}.jsonl`);
  appendLines(otherTranscript, [
    claudeMessage('2026-11-07T10:02:00.000Z', 'msg_other', { input: 0, creation: 0, read: 9_000, output: 900 }),
  ]);
  return otherTranscript;
};

describe('step usage while another agent session is active', () => {
  it("records the step's own Claude session, not the one written to most recently", async () => {
    startInClaude('design', claudeContext(startedAt));
    oneRecordInWindow();
    utimesSync(transcriptPath, midStep, midStep);
    otherClaudeSession();

    const record = await finishStep('design', 115, claudeContext(finishedAt));

    expect(record?.sessions[0]?.usage).toEqual({
      allAgents: { inputTokens: 1_000, cachedTokens: 400, outputTokens: 50 },
    });
  });

  it("names the step's own agent while a session of another agent is written to more recently", async () => {
    const startId = startStep('refine', claudeContext(startedAt));
    appendLines(transcriptPath, [
      claudeStartOutput(startId),
      claudeMessage('2026-11-07T10:01:00.000Z', 'msg_1', { input: 10, creation: 0, read: 90, output: 5 }),
    ]);
    utimesSync(transcriptPath, midStep, midStep);
    appendLines(codexRollout('2026-11-07', codexRolloutId), [
      codexTokenCount('2026-11-07T10:02:00.000Z', codexUsage(9_000, 9, 9), codexUsage(9_000, 9, 9)),
    ]);

    const record = await finishStep('refine', 115, claudeContext(finishedAt));

    expect(record?.agent).toBe('claude');
  });

  it("finds a Vibe step's own session by its start id, as Vibe names no session to its commands", async () => {
    const sessionDir = unifiedVibeSession();
    startInVibe('verify', sessionDir);
    writeVibeJournal(sessionDir, '000001.jsonl', [
      vibeCall('2026-11-07T10:01:00.000Z', 'act-1', { input: 2_000, cached: 500, output: 40 }),
    ]);
    otherClaudeSession();

    const record = await finishStep('verify', 115, context(finishedAt));

    expect(record?.sessions[0]?.usage).toEqual({
      allAgents: { inputTokens: 2_000, cachedTokens: 500, outputTokens: 40 },
    });
  });

  it('records each of two Claude sessions that run the same step at once under its own usage', async () => {
    const project = path.dirname(transcriptPath);
    const otherClaudeId = '2a8f5c1e-6b3d-4e7a-9c0f-1d2e3f4a5b6c';
    for (const [id, input] of [[claudeSessionId, 10], [otherClaudeId, 9_000]] as const) {
      const startId = startStep('design', claudeContext(startedAt, id));
      appendLines(path.join(project, `${id}.jsonl`), [
        claudeStartOutput(startId),
        claudeMessage('2026-11-07T10:01:00.000Z', `msg_${id}`, { input, creation: 0, read: 0, output: 1 }),
      ]);
    }

    const record = await finishStep('design', 115, claudeContext(finishedAt));

    expect(record?.sessions[0]?.usage).toEqual({
      allAgents: { inputTokens: 10, cachedTokens: 0, outputTokens: 1 },
    });
  });

  it('leaves the marker of another session that runs the same step at once', async () => {
    const otherClaudeId = '2a8f5c1e-6b3d-4e7a-9c0f-1d2e3f4a5b6c';
    startStep('design', claudeContext(startedAt));
    startStep('design', claudeContext(startedAt, otherClaudeId));

    await finishStep('design', 115, claudeContext(finishedAt));

    expect(markers()).toHaveLength(1);
  });

  it('says so and records nothing when only another session started the step', async () => {
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
    startStep('document', claudeContext(startedAt, '2a8f5c1e-6b3d-4e7a-9c0f-1d2e3f4a5b6c'));

    const record = await finishStep('document', 115, claudeContext(finishedAt));

    expect(record).toBeNull();
    expect(stderr).toHaveBeenCalledWith(
      'step-usage: not recorded (the document step was started in another session — this session has no start marker for it)',
    );
    stderr.mockRestore();
  });

  it('picks the session its session id names when two session logs hold the start id', async () => {
    const startId = startInClaude('design', claudeContext(startedAt));
    oneRecordInWindow();
    appendLines(otherClaudeSession(), [claudeStartOutput(startId)]);

    const record = await finishStep('design', 115, claudeContext(finishedAt));

    expect(record?.sessions[0]?.usage).toEqual({
      allAgents: { inputTokens: 1_000, cachedTokens: 400, outputTokens: 50 },
    });
  });
});

describe('step usage that cannot be assigned', () => {
  it("records the usage as not assigned, never another session's, when no session log holds the start id", async () => {
    startStep('design', context(startedAt));
    otherClaudeSession();

    const record = await finishStep('design', 115, context(finishedAt));

    expect(loggedLines()).toEqual([
      {
        timestamp: finishedAt.toISOString(),
        issue: 115,
        step: 'design',
        state: 'done',
        agent: 'unknown',
        durationMs: 300_000,
        unassigned: true,
        sessions: [{ session: 'design', usage: null, peakContext: null, durationMs: 300_000 }],
      },
    ]);
    expect(record?.unassigned).toBe(true);
  });

  it('says why the usage is not assigned when no session log holds the start id', async () => {
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
    rmSync(claudeHome, { recursive: true });
    startStep('design', context(startedAt));

    await finishStep('design', 115, context(finishedAt));

    expect(stderr).toHaveBeenCalledWith(
      "step-usage: usage not assigned (the design step's start id is in no agent session log); recorded as not assigned",
    );
    stderr.mockRestore();
  });

  it('records the usage as not assigned when two session logs hold the start id and no session id picks one', async () => {
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
    const startId = startInClaude('design');
    oneRecordInWindow();
    appendLines(otherClaudeSession(), [claudeStartOutput(startId)]);

    const record = await finishStep('design', 115, context(finishedAt));

    expect(record).toMatchObject({ agent: 'unknown', unassigned: true, sessions: [{ usage: null }] });
    expect(stderr).toHaveBeenCalledWith(
      "step-usage: usage not assigned (the design step's start id is in 2 agent session logs, and no session id picks one); recorded as not assigned",
    );
    stderr.mockRestore();
  });

  it('records the usage and duration as not assigned when two sessions without a session id started the step', async () => {
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
    startInClaude('verify');
    const otherStartId = startStep('verify', context(startedAt));
    appendLines(otherClaudeSession(), [claudeStartOutput(otherStartId)]);

    const record = await finishStep('verify', 115, context(finishedAt));

    expect(record).toEqual({
      timestamp: finishedAt.toISOString(),
      issue: 115,
      step: 'verify',
      state: 'done',
      agent: 'unknown',
      unassigned: true,
      sessions: [{ session: 'verify', usage: null, peakContext: null }],
    });
    expect(stderr).toHaveBeenCalledWith(
      'step-usage: usage not assigned (2 sessions without a session id started the verify step, and this one cannot be told apart); recorded as not assigned',
    );
    stderr.mockRestore();
  });

  it('keeps both markers when two sessions without a session id started the step, as one still runs', async () => {
    startInClaude('verify');
    const otherStartId = startStep('verify', context(startedAt));
    appendLines(otherClaudeSession(), [claudeStartOutput(otherStartId)]);

    await finishStep('verify', 115, context(finishedAt));

    expect(markers()).toHaveLength(2);
  });
});

describe('step usage after a rename', { timeout: 30_000 }, () => {
  const oldBranch = 'yaawn/115-old-name';
  const renamedFacts = async () => ({ title: 'New name', labels: [] });
  let layout: BareLayoutProject;
  let oldCheckout: string;
  let previousCwd: string;

  beforeEach(() => {
    previousCwd = process.cwd();
    // Git prints real paths: the scratch folder's must match them.
    layout = bareLayoutProject(path.join(realpathSync(dir), 'scratch'));
    oldCheckout = path.join(layout.project, 'yaawn-115-old-name');
    gitIn(layout.mainCopy, ['worktree', 'add', '-q', '-b', oldBranch, oldCheckout]);
    process.chdir(layout.mainCopy);
  });

  afterEach(() => {
    process.chdir(previousCwd);
  });

  // The recorder's real lookup, with the issue's title read from a fake.
  const renamedContext = (now: Date): StepContext => ({
    ...context(now),
    mainCopy: layout.mainCopy,
    issueWorktree: (issue, step) => issueWorktreeOfStep(issue, step, renamedFacts),
  });

  const runLog = (folder: string): string =>
    path.join(folder, '.yaawn', 'metrics', 'runs', 'yaawn-115.jsonl');

  const finishWithRecorder = (step: 'design' | 'verify'): Promise<void> =>
    runStepUsage(['finish', step, '--issue', '115', '--outcome', 'done'], () =>
      renamedContext(finishedAt),
    );

  it("records a renamed issue's design step in the old checkout's metrics log", async () => {
    startInClaude('design', renamedContext(startedAt));

    await finishWithRecorder('design');

    expect([existsSync(runLog(oldCheckout)), existsSync(path.join(layout.project, 'yaawn-115-new-name'))]).toEqual([
      true,
      false,
    ]);
  });

  it("records a renamed issue's verify step in the old checkout's metrics log", async () => {
    startInClaude('verify', renamedContext(startedAt));

    await finishWithRecorder('verify');

    expect(existsSync(runLog(oldCheckout))).toBe(true);
  });

  it('prints one line naming both branches and records nothing when the issue has two branches', async () => {
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
    publishBranch(layout.publisher, 'yaawn/115-other-name');
    startInClaude('verify', renamedContext(startedAt));

    await finishWithRecorder('verify');

    expect([stderr.mock.calls, existsSync(runLog(oldCheckout))]).toEqual([
      [
        [
          `step-usage: not recorded (#115 has more than one branch — ${oldBranch} (worktree ${oldCheckout}), yaawn/115-other-name (on origin only); keep one, then rerun)`,
        ],
      ],
      false,
    ]);
    stderr.mockRestore();
  });

  it('creates no worktree and records nothing for a design step when the issue has two branches', async () => {
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
    publishBranch(layout.publisher, 'yaawn/115-other-name');
    startInClaude('design', renamedContext(startedAt));

    await finishWithRecorder('design');

    expect([
      existsSync(runLog(oldCheckout)),
      gitIn(layout.mainCopy, ['worktree', 'list', '--porcelain']).match(/yaawn-115-/g),
    ]).toEqual([false, ['yaawn-115-']]);
    stderr.mockRestore();
  });

  it('prints one line naming both branches for a design step when the other branch is a prototype branch', async () => {
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
    publishBranch(layout.publisher, 'prototype/yaawn-115-other-name');
    startInClaude('design', renamedContext(startedAt));

    await finishWithRecorder('design');

    expect(stderr.mock.calls).toEqual([
      [
        `step-usage: not recorded (#115 has more than one branch — ${oldBranch} (worktree ${oldCheckout}), prototype/yaawn-115-other-name (on origin only); keep one, then rerun)`,
      ],
    ]);
    stderr.mockRestore();
  });

  it('creates no worktree and records nothing for a design step when the other branch is a prototype branch', async () => {
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
    publishBranch(layout.publisher, 'prototype/yaawn-115-other-name');
    startInClaude('design', renamedContext(startedAt));

    await finishWithRecorder('design');

    expect([
      existsSync(runLog(oldCheckout)),
      gitIn(layout.mainCopy, ['worktree', 'list', '--porcelain']).match(/yaawn-115-/g),
    ]).toEqual([false, ['yaawn-115-']]);
    stderr.mockRestore();
  });
});
