import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, it, expect, vi, type MockInstance } from 'vitest';
import type { RecordedOutcome } from '../../yaawn-implement/scripts/metrics-commit.js';
import {
  head,
  initGitRepo,
  initRemote,
  lastMessage,
  pushedHead,
  rejectPushes,
} from '../../yaawn-implement/scripts/temp-git.fixture.js';
import {
  type PushedState,
  assignIfUnassigned,
  createPullRequest,
  defaultBranchFailure,
  parseVerifyResult,
  pushedStateFailures,
  recordPullRequestOutcome,
} from './pull-request.js';

const { ghMock } = vi.hoisted(() => ({
  ghMock: vi.fn(),
}));

vi.mock('../../../lib/yaawn-gh.js', () => ({ gh: ghMock }));

const pushed = (overrides: Partial<PushedState>): PushedState => ({
  uncommittedChanges: '',
  hasUpstream: true,
  aheadCount: 0,
  ...overrides,
});

afterEach(() => {
  ghMock.mockReset();
});

describe('pushedStateFailures', () => {
  it('accepts a clean branch that is pushed to its upstream', () => {
    expect(pushedStateFailures(pushed({}))).toEqual([]);
  });

  it('refuses uncommitted changes', () => {
    expect(pushedStateFailures(pushed({ uncommittedChanges: ' M src/app.ts\n' }))).toHaveLength(1);
  });

  it('refuses a branch without an upstream', () => {
    expect(pushedStateFailures(pushed({ hasUpstream: false }))).toEqual([
      'the branch has no upstream — push it (git push -u), then run again',
    ]);
  });

  it('refuses commits that are not pushed', () => {
    expect(pushedStateFailures(pushed({ aheadCount: 2 }))).toEqual([
      '2 commit(s) not pushed — push them, then run again',
    ]);
  });
});

describe('defaultBranchFailure', () => {
  it('refuses the default branch', () => {
    expect(defaultBranchFailure('main', 'main')).toContain('create a branch');
  });

  it('accepts a feature branch', () => {
    expect(defaultBranchFailure('yaawn/25-verify-executed-plan-works', 'main')).toBeNull();
  });

  it('refuses a detached HEAD', () => {
    expect(defaultBranchFailure('', 'main')).toContain('detached');
  });
});

describe('parseVerifyResult', () => {
  it('reads a passed result', () => {
    expect(parseVerifyResult('# Verification: #25\n\nResult: passed\n')).toBe('passed');
  });

  it('reads a failed result', () => {
    expect(parseVerifyResult('# Verification: #25\n\nResult: failed\n')).toBe('failed');
  });

  it('treats a summary without a Result line as missing', () => {
    expect(parseVerifyResult('# Verification: #25\n')).toBe('missing');
  });

  it('treats an absent summary file as missing', () => {
    expect(parseVerifyResult(null)).toBe('missing');
  });
});

describe('createPullRequest', () => {
  it('opens a story pull request titled as a conventional commit, scoped to the changed domains and labelled with the issue type', async () => {
    ghMock.mockImplementation(async (args: readonly string[]) =>
      args[0] === 'issue'
        ? JSON.stringify({
            number: 25,
            title: 'Verify: executed plan works!',
            body: '',
            labels: [{ name: 'Yaawn: Story' }, { name: 'Yaawn: Verify' }],
          })
        : 'https://github.com/markusfalk/yaawn/pull/25\n',
    );
    const changedFilesSince = vi.fn(() => [
      'packages/workflow/agents/lib/yaawn-gh.ts',
      'packages/workflow/README.md',
    ]);

    const url = await createPullRequest(
      25,
      'yaawn/25-verify-executed-plan-works',
      'main',
      changedFilesSince,
    );

    expect(url).toBe('https://github.com/markusfalk/yaawn/pull/25');
    expect(changedFilesSince).toHaveBeenCalledWith('main');
    expect(ghMock).toHaveBeenCalledWith([
      'pr',
      'create',
      '--title',
      'feat(workflow): Verify: executed plan works!',
      '--body',
      'Closes #25',
      '--assignee',
      '@me',
      '--label',
      'Yaawn: Story',
      '--base',
      'main',
      '--head',
      'yaawn/25-verify-executed-plan-works',
    ]);
  });

  const answerIssue = (labels: readonly string[]): void => {
    ghMock.mockImplementation(async (args: readonly string[]) =>
      args[0] === 'issue'
        ? JSON.stringify({
            number: 25,
            title: 'Verify: executed plan works!',
            body: '',
            labels: labels.map((name) => ({ name })),
          })
        : 'https://github.com/markusfalk/yaawn/pull/25\n',
    );
  };

  const createArgs = (): readonly string[] =>
    ghMock.mock.calls.map(([args]) => args as readonly string[]).find((args) => args[0] === 'pr')!;

  const titleOf = (args: readonly string[]): string => args[args.indexOf('--title') + 1];

  const warnings = (log: MockInstance<typeof console.log>): string[] =>
    log.mock.calls.map(([line]) => String(line)).filter((line) => line.startsWith('WARN '));

  const open = (changedFiles: () => readonly string[]): Promise<string> =>
    createPullRequest(25, 'yaawn/25-verify-executed-plan-works', 'main', changedFiles);

  it('opens without a scope and without a warning when the change touches only root-level files', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    answerIssue(['Yaawn: Bug']);

    await open(() => ['README.md', 'package.json']);

    expect(titleOf(createArgs())).toBe('fix: Verify: executed plan works!');
    expect(warnings(log)).toEqual([]);
    log.mockRestore();
  });

  it('falls back to the chore type, opens without a label and warns when the issue has no type', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    answerIssue(['Yaawn: Verify']);

    await open(() => ['packages/workflow/agents/lib/yaawn-gh.ts']);

    const args = createArgs();
    expect(titleOf(args)).toBe('chore(workflow): Verify: executed plan works!');
    expect(args).not.toContain('--label');
    expect(warnings(log)).toEqual([
      'WARN #25 has no type label — the pull request opens with the chore type and no label',
    ]);
    log.mockRestore();
  });

  it('warns and opens without a scope when the diff against the base branch fails', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    answerIssue(['Yaawn: Refactor']);

    const url = await open(() => {
      throw new Error('fatal: bad revision main...HEAD\nmore detail');
    });

    expect(url).toBe('https://github.com/markusfalk/yaawn/pull/25');
    expect(titleOf(createArgs())).toBe('refactor: Verify: executed plan works!');
    expect(warnings(log)).toEqual([
      'WARN could not read the changed files against main — the pull request opens without a scope: fatal: bad revision main...HEAD',
    ]);
    log.mockRestore();
  });

  it('warns and opens without a scope when the diff against the base branch lists no files', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    answerIssue(['Yaawn: Other']);

    await open(() => []);

    expect(titleOf(createArgs())).toBe('chore: Verify: executed plan works!');
    expect(warnings(log)).toEqual([
      'WARN the diff against main lists no changed files — the pull request opens without a scope',
    ]);
    log.mockRestore();
  });
});

describe('assignIfUnassigned', () => {
  const url = 'https://github.com/owner/repo/pull/90';

  it('assigns the current GitHub user to a pull request without assignee', async () => {
    ghMock.mockResolvedValueOnce('0\n').mockResolvedValueOnce('');

    await assignIfUnassigned(url);

    expect(ghMock).toHaveBeenLastCalledWith(['pr', 'edit', url, '--add-assignee', '@me']);
  });

  it('leaves a pull request that already has an assignee as it is', async () => {
    ghMock.mockResolvedValueOnce('1\n');

    await assignIfUnassigned(url);

    expect(ghMock).toHaveBeenCalledOnce();
  });
});

describe('recordPullRequestOutcome', () => {
  const url = 'https://github.com/markusfalk/yaawn/pull/42';
  const now = new Date('2026-11-17T10:00:00.000Z');
  let tempDir: string | undefined;

  // The folder holding the worktree stands in for the main copy: it only
  // has to exist and differ from the worktree.
  const recordIn = (dir: string): Promise<RecordedOutcome> =>
    recordPullRequestOutcome({
      issue: 25,
      url,
      branch: 'yaawn/25',
      verifyResult: 'passed',
      worktree: dir,
      now,
      mainCopyOf: () => path.dirname(dir),
    });

  // A git worktree whose branch tracks a bare remote, so a recording can
  // commit and push.
  const createWorktree = (): string => {
    tempDir = realpathSync(mkdtempSync(path.join(tmpdir(), 'yaawn-pr-outcome-')));
    const worktree = path.join(tempDir, 'yaawn-25-worktree');
    initGitRepo(worktree);
    initRemote(worktree);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    return worktree;
  };

  const logPathIn = (dir: string): string =>
    path.join(dir, '.yaawn', 'metrics', 'runs', 'yaawn-25.jsonl');

  afterEach(() => {
    vi.restoreAllMocks();
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
    tempDir = undefined;
  });

  it("records the opened pull request with its number, branch, open time and verification result in the issue's log", async () => {
    const dir = createWorktree();
    ghMock.mockResolvedValue('{"number":42,"createdAt":"2026-11-10T09:00:00Z"}\n');

    const recorded = await recordIn(dir);

    expect(ghMock).toHaveBeenCalledWith(['pr', 'view', url, '--json', 'number,createdAt']);
    expect(recorded).toEqual({ logPath: logPathIn(dir), pushed: true, failure: null });
    const lines = readFileSync(logPathIn(dir), 'utf-8').trim().split('\n');
    expect(lines.map((line) => JSON.parse(line))).toEqual([
      {
        type: 'outcome',
        timestamp: now.toISOString(),
        issue: 25,
        kind: 'pr',
        number: 42,
        branch: 'yaawn/25',
        state: 'open',
        openedAt: '2026-11-10T09:00:00Z',
        verifyResult: 'passed',
      },
    ]);
  });

  const writeLog = (dir: string, content: string): void => {
    mkdirSync(path.dirname(logPathIn(dir)), { recursive: true });
    writeFileSync(logPathIn(dir), content);
  };

  it("commits and pushes the recorded line to the branch's upstream", async () => {
    const dir = createWorktree();
    ghMock.mockResolvedValue('{"number":42,"createdAt":"2026-11-10T09:00:00Z"}\n');

    await recordIn(dir);

    expect(lastMessage(dir)).toBe('chore(yaawn): record pull request outcome for #25\n\nrefs #25');
    expect(pushedHead(dir)).toBe(head(dir));
  });

  it('reports the line as not pushed, with the reason, when the remote rejects the push', async () => {
    const dir = createWorktree();
    rejectPushes(dir);
    const before = pushedHead(dir);
    ghMock.mockResolvedValue('{"number":42,"createdAt":"2026-11-10T09:00:00Z"}\n');

    expect(await recordIn(dir)).toEqual({
      logPath: logPathIn(dir),
      pushed: false,
      failure: 'auto-push skipped (remote: push rejected)',
    });
    expect(pushedHead(dir)).toBe(before);
  });

  it('does not record the pull request again when its log already holds it, but commits and pushes the line an earlier finish left behind', async () => {
    const dir = createWorktree();
    const existing =
      '{"type":"run","timestamp":"2026-11-09T08:00:00.000Z","issue":25}\n' +
      '{"type":"outcome","timestamp":"2026-11-10T09:05:00.000Z","issue":25,"kind":"pr","number":42,"branch":"yaawn/25","state":"open","openedAt":"2026-11-10T09:00:00.000Z","verifyResult":"passed"}\n';
    writeLog(dir, existing);
    ghMock.mockResolvedValue('{"number":42,"createdAt":"2026-11-10T09:00:00Z"}\n');

    expect(await recordIn(dir)).toEqual({ logPath: logPathIn(dir), pushed: true, failure: null });
    expect(readFileSync(logPathIn(dir), 'utf-8')).toBe(existing);
    expect(lastMessage(dir)).toBe('chore(yaawn): record verify usage for #25\n\nrefs #25');
    expect(pushedHead(dir)).toBe(head(dir));
  });

  it('completes a pull request line that lacks the branch, open time and verification result', async () => {
    const dir = createWorktree();
    writeLog(
      dir,
      '{"type":"outcome","timestamp":"2026-11-10T09:05:00.000Z","issue":25,"kind":"pr","number":42,"state":"open"}\n',
    );
    ghMock.mockResolvedValue('{"number":42,"createdAt":"2026-11-10T09:00:00Z"}\n');

    expect((await recordIn(dir)).logPath).toBe(logPathIn(dir));
  });

  it('records the pull request when its only line lacks the issue and timestamp', async () => {
    const dir = createWorktree();
    writeLog(dir, '{"type":"outcome","kind":"pr","number":42,"branch":"yaawn/25","openedAt":"2026-11-10T09:00:00Z","verifyResult":"passed"}\n');
    ghMock.mockResolvedValue('{"number":42,"createdAt":"2026-11-10T09:00:00Z"}\n');

    expect((await recordIn(dir)).logPath).toBe(logPathIn(dir));
  });

  it('records the pull request when its only line names another issue', async () => {
    const dir = createWorktree();
    writeLog(
      dir,
      '{"type":"outcome","timestamp":"2026-11-10T09:05:00.000Z","issue":26,"kind":"pr","number":42,"branch":"yaawn/25","openedAt":"2026-11-10T09:00:00Z","verifyResult":"passed"}\n',
    );
    ghMock.mockResolvedValue('{"number":42,"createdAt":"2026-11-10T09:00:00Z"}\n');

    expect((await recordIn(dir)).logPath).toBe(logPathIn(dir));
  });

  it('records the pull request again when the verification result changed', async () => {
    const dir = createWorktree();
    writeLog(
      dir,
      '{"type":"outcome","timestamp":"2026-11-10T09:05:00.000Z","issue":25,"kind":"pr","number":42,"branch":"yaawn/25","openedAt":"2026-11-10T09:00:00Z","verifyResult":"failed"}\n',
    );
    ghMock.mockResolvedValue('{"number":42,"createdAt":"2026-11-10T09:00:00Z"}\n');

    expect((await recordIn(dir)).logPath).toBe(logPathIn(dir));
  });

  it.skipIf(process.platform === 'win32')(
    'refuses a named pipe at the log path instead of waiting for a writer',
    async () => {
      const dir = createWorktree();
      mkdirSync(path.dirname(logPathIn(dir)), { recursive: true });
      execFileSync('mkfifo', [logPathIn(dir)]);
      ghMock.mockResolvedValue('{"number":42,"createdAt":"2026-11-10T09:00:00Z"}\n');

      await expect(
        recordIn(dir),
      ).rejects.toThrow('is not a regular file');
    },
  );

  it('refuses an invalid gh answer without touching the log', async () => {
    const dir = createWorktree();
    ghMock.mockResolvedValue('{"number":"42; rm -rf","createdAt":"x"}\n');

    await expect(
      recordIn(dir),
    ).rejects.toThrow();
    expect(existsSync(logPathIn(dir))).toBe(false);
  });
});
