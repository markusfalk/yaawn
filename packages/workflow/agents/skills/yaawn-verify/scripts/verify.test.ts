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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type BareLayoutProject,
  bareLayoutProject,
  commitFile,
  publishBranch,
} from '../../../lib/yaawn-bare-layout.fixture.js';
import { gh, succeeds } from '../../../lib/yaawn-gh.js';
import { fakeIssue } from '../../../lib/yaawn-gh.fixture.js';
import type { Issue } from '../../../lib/yaawn-issues.js';
import { removeGroupLabels } from '../../../lib/yaawn-labels.js';
import { plansDir } from '../../../lib/yaawn-paths.js';
import type { LeftoverSession } from '../../../lib/yaawn-processes.js';
import {
  suitesPath,
  summaryPath,
  verifyOvernightPath,
  workingTreeFingerprint,
  writeVerifyOvernight,
} from '../../../lib/yaawn-verification.js';
import {
  type WorktreeCheck,
  checkWorktree,
} from '../../../lib/yaawn-worktree-check.js';
import {
  type RemovalFacts,
  type WorktreeRemoval,
  checkedOutBranch,
  readWorktreeState,
} from '../../../lib/yaawn-worktree-removal.js';
import {
  currentToplevel,
  uncommittedChanges,
} from '../../../lib/yaawn-worktrees.js';
import {
  allowPushes,
  committedFiles,
  gitIn,
  head,
  initGitRepo,
  initRemote,
  lastMessage,
  pushedHead,
  rejectPushes,
} from '../../yaawn-implement/scripts/temp-git.fixture.js';
import {
  createPullRequest,
  currentBranch,
  openPullRequestUrl,
  readPushedState,
} from './pull-request.js';
import {
  type MainUpdate,
  abortMainConflict,
  resolveMainConflict,
  updateFromMain,
} from './main-update.js';
import { readPullRequestSetting } from './settings.js';
import {
  type RemovalProbe,
  type WorktreeRemover,
  type WorktreeSwitch,
  abortMain,
  clearCriteriaOrWarn,
  finish,
  parseInvocation,
  parseStepStates,
  preflight,
  pullRequestNotEnabledNotice,
  removeWorktree,
  resolveMain,
  runActivePattern,
  step,
  stepRefusal,
  summary,
  worktreeCheckPasses,
} from './verify.js';

const { unresolvedMessage } = vi.hoisted(() => ({
  unresolvedMessage: 'could not resolve the worktree for #80',
}));

// The gh CLI is never reached: a test that needs its answer stubs it.
vi.mock('../../../lib/yaawn-gh.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  gh: vi.fn(async () => {
    throw new Error('gh is not available in tests');
  }),
  succeeds: vi.fn(async (command: string) => command !== 'pgrep'),
}));

vi.mock('../../../lib/yaawn-issues.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  resolveTargets: vi.fn(async () => [issue]),
}));

vi.mock('../../../lib/yaawn-labels.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  removeGroupLabels: vi.fn(async () => undefined),
}));

vi.mock('./pull-request.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  currentBranch: vi.fn(() => 'yaawn/80-verify-executed-plan-works-from-any-worktree'),
  defaultBranch: vi.fn(async () => 'main'),
  readPushedState: vi.fn(() => ({
    uncommittedChanges: '',
    hasUpstream: true,
    aheadCount: 0,
  })),
  openPullRequestUrl: vi.fn(async () => null),
  createPullRequest: vi.fn(async () => 'https://github.com/owner/repo/pull/81'),
}));

// The branch is up to date with main unless a test says otherwise.
vi.mock('./main-update.js', () => ({
  updateFromMain: vi.fn((): MainUpdate => ({ kind: 'up-to-date' })),
  resolveMainConflict: vi.fn(() => ({ kind: 'none' })),
  abortMainConflict: vi.fn(() => ({ kind: 'none' })),
}));

vi.mock('../../../lib/yaawn-worktrees.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  currentToplevel: vi.fn(() => worktreePath),
  uncommittedChanges: vi.fn(async () => ''),
}));

vi.mock('../../../lib/yaawn-worktree-check.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  checkWorktree: vi.fn(() => ({
    status: 'fail',
    path: null,
    message: unresolvedMessage,
  })),
}));

const issue: Issue = {
  number: 80,
  title: 'Verify executed plan works from any worktree',
  body: '',
  labels: [],
  blockedBy: [],
};

const worktreePath =
  '/home/dev/repo/yaawn-80-verify-executed-plan-works-from-any-worktree';

const switchReturning = (result: WorktreeCheck): WorktreeSwitch => ({
  check: vi.fn(() => result),
  open: vi.fn(),
  chdir: vi.fn(),
});

const printed = (log: ReturnType<typeof vi.spyOn>): string =>
  log.mock.calls.map((call: unknown[]) => call.join(' ')).join('\n');

let log: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('worktreeCheckPasses', () => {
  it('moves into the resolved worktree when the check is ok', async () => {
    const worktreeSwitch = switchReturning({
      status: 'ok',
      path: worktreePath,
      message: `using ${worktreePath}`,
    });

    expect(worktreeCheckPasses(issue, worktreeSwitch)).toBe(true);
    expect(worktreeSwitch.check).toHaveBeenCalledWith(
      issue.number,
      issue.labels,
      issue.title,
    );
    expect(worktreeSwitch.chdir).toHaveBeenCalledWith(worktreePath);
    expect(printed(log)).toContain(`worktree: using ${worktreePath}`);
  });

  it('moves into the resolved worktree and prints the warning when the check warns', async () => {
    const worktreeSwitch = switchReturning({
      status: 'warn',
      path: worktreePath,
      message: 'main copy is behind',
    });

    expect(worktreeCheckPasses(issue, worktreeSwitch)).toBe(true);
    expect(worktreeSwitch.chdir).toHaveBeenCalledWith(worktreePath);
    expect(printed(log)).toContain('WARN main copy is behind');
  });

  it('fails without moving when the check fails', async () => {
    const worktreeSwitch = switchReturning({
      status: 'fail',
      path: worktreePath,
      message: unresolvedMessage,
    });

    expect(worktreeCheckPasses(issue, worktreeSwitch)).toBe(false);
    expect(worktreeSwitch.chdir).not.toHaveBeenCalled();
    expect(printed(log)).toContain(`FAIL ${unresolvedMessage}`);
  });

  it('fails without moving when no worktree path is resolved', async () => {
    const worktreeSwitch = switchReturning({
      status: 'ok',
      path: null,
      message: unresolvedMessage,
    });

    expect(worktreeCheckPasses(issue, worktreeSwitch)).toBe(false);
    expect(worktreeSwitch.chdir).not.toHaveBeenCalled();
    expect(printed(log)).toContain(`FAIL ${unresolvedMessage}`);
  });
});

// Issue #80 was renamed; its branch keeps the old name and has no worktree.
describe('worktreeCheckPasses with a found branch to open', () => {
  const oldFolder = '/home/dev/repo/yaawn-80-old-title';
  const oldBranch = 'yaawn/80-old-title';
  const openSwitch = (): WorktreeSwitch =>
    switchReturning({
      status: 'open',
      path: oldFolder,
      branch: oldBranch,
      remote: 'origin',
      message: `verifying in the issue's worktree ${oldFolder}, opened from its branch ${oldBranch}`,
    });

  it('opens the old branch under its own name from the remote it was found on', () => {
    const worktreeSwitch = openSwitch();
    worktreeCheckPasses(issue, worktreeSwitch);
    expect(worktreeSwitch.open).toHaveBeenCalledWith({
      path: oldFolder,
      branch: oldBranch,
      remote: 'origin',
    });
  });

  it('verifies in the opened worktree', () => {
    const worktreeSwitch = openSwitch();
    worktreeCheckPasses(issue, worktreeSwitch);
    expect(worktreeSwitch.chdir).toHaveBeenCalledWith(oldFolder);
  });

  it('names the opened worktree', () => {
    worktreeCheckPasses(issue, openSwitch());
    expect(printed(log)).toContain(
      `worktree: verifying in the issue's worktree ${oldFolder}, opened from its branch ${oldBranch}`,
    );
  });

  it('fails without moving when the branch cannot be opened', () => {
    const worktreeSwitch = openSwitch();
    vi.mocked(worktreeSwitch.open).mockImplementation(() => {
      throw new Error('remote unreachable');
    });
    expect(worktreeCheckPasses(issue, worktreeSwitch)).toBe(false);
    expect(worktreeSwitch.chdir).not.toHaveBeenCalled();
  });

  it('names the branch and the reason when it cannot be opened', () => {
    const worktreeSwitch = openSwitch();
    vi.mocked(worktreeSwitch.open).mockImplementation(() => {
      throw new Error('remote unreachable');
    });
    worktreeCheckPasses(issue, worktreeSwitch);
    expect(printed(log)).toContain(
      `FAIL could not open #80's branch ${oldBranch} at ${oldFolder}: remote unreachable`,
    );
  });
});

// The real switch — resolver, open, chdir — in a bare-layout project: issue
// #80 was renamed to "New title", and its branch keeps the old name.
describe('worktreeCheckPasses in a real bare-layout project', () => {
  const renamed: Issue = { ...issue, title: 'New title' };
  const oldBranch = 'yaawn/80-old-title';
  const newBranch = 'yaawn/80-new-title';
  let scratch: string;
  let previousCwd: string;
  let project: BareLayoutProject;

  const oldFolder = (): string => path.join(project.project, 'yaawn-80-old-title');
  const newFolder = (): string => path.join(project.project, 'yaawn-80-new-title');

  // A checkout of the project that is not the main copy, on a branch
  // without an upstream.
  const sessionCheckout = (): string => {
    const checkout = path.join(project.project, 'session');
    gitIn(project.mainCopy, ['worktree', 'add', '-q', '-b', 'session', checkout]);
    return checkout;
  };

  // Pushes a commit of its own as `oldBranch` to origin; returns it.
  const publishOldBranch = (): string => {
    commitFile(project.publisher, 'old-title.md', 'old title\n');
    publishBranch(project.publisher, oldBranch);
    return head(project.publisher);
  };

  beforeEach(async () => {
    scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'yaawn-verify-switch-')));
    previousCwd = process.cwd();
    project = bareLayoutProject(scratch);
    const worktreeCheck = await vi.importActual<
      typeof import('../../../lib/yaawn-worktree-check.js')
    >('../../../lib/yaawn-worktree-check.js');
    vi.mocked(checkWorktree).mockImplementation(worktreeCheck.checkWorktree);
  });

  afterEach(() => {
    process.chdir(previousCwd);
    vi.mocked(checkWorktree).mockImplementation(() => ({
      status: 'fail',
      path: null,
      message: unresolvedMessage,
    }));
    rmSync(scratch, { recursive: true, force: true });
  });

  it('opens the remote-only old branch and verifies there, from a checkout without an upstream', () => {
    const originCommit = publishOldBranch();
    process.chdir(sessionCheckout());

    expect(worktreeCheckPasses(renamed)).toBe(true);
    expect(process.cwd()).toBe(oldFolder());
    expect(gitIn(oldFolder(), ['branch', '--show-current']).trim()).toBe(oldBranch);
    expect(gitIn(oldFolder(), ['rev-parse', '--abbrev-ref', '@{upstream}']).trim()).toBe(
      `origin/${oldBranch}`,
    );
    expect(head(oldFolder())).toBe(originCommit);
  });

  it("opens the old branch from the main copy's upstream, from a checkout tracking another remote", () => {
    const originCommit = publishOldBranch();
    const fork = path.join(scratch, 'fork.git');
    execFileSync('git', ['init', '-q', '--bare', fork], { stdio: 'ignore' });
    commitFile(project.publisher, 'fork.md', 'fork\n');
    gitIn(project.publisher, ['push', '-q', fork, 'main', `main:refs/heads/${oldBranch}`]);
    gitIn(project.mainCopy, ['remote', 'add', 'fork', fork]);
    const checkout = sessionCheckout();
    gitIn(checkout, ['config', 'branch.session.remote', 'fork']);
    gitIn(checkout, ['config', 'branch.session.merge', 'refs/heads/main']);
    process.chdir(checkout);

    expect(worktreeCheckPasses(renamed)).toBe(true);
    expect(process.cwd()).toBe(oldFolder());
    expect(gitIn(oldFolder(), ['rev-parse', '--abbrev-ref', '@{upstream}']).trim()).toBe(
      `origin/${oldBranch}`,
    );
    expect(head(oldFolder())).toBe(originCommit);
  });

  it('stops on two branches without opening a worktree or moving', () => {
    gitIn(project.mainCopy, ['branch', oldBranch]);
    publishBranch(project.publisher, newBranch);
    process.chdir(project.mainCopy);

    expect(worktreeCheckPasses(renamed)).toBe(false);
    expect(printed(log)).toContain(
      `FAIL #80 has more than one branch — ${oldBranch} (local branch, no worktree), ${newBranch} (on origin only); keep one, then rerun`,
    );
    expect(existsSync(oldFolder())).toBe(false);
    expect(existsSync(newFolder())).toBe(false);
    expect(process.cwd()).toBe(project.mainCopy);
  });
});

describe('preflight', () => {
  it("fails with a clear message when the issue's worktree cannot be resolved", async () => {
    const cwd = process.cwd();

    expect(await preflight(issue.number)).toBe(false);
    expect(printed(log)).toContain(`FAIL ${unresolvedMessage}`);
    expect(process.cwd()).toBe(cwd);
  });

  it('reads no issue body when the worktree cannot be resolved', async () => {
    vi.mocked(gh).mockClear();

    await preflight(issue.number);

    expect(bodyReads()).toEqual([]);
  });

  it("looks for an active run by the issue's verify steps", async () => {
    vi.mocked(succeeds).mockClear();

    await preflight(issue.number);

    expect(succeeds).toHaveBeenCalledWith('pgrep', [
      '-f',
      'yaawn-verify/scripts/verify.ts step 80 ',
    ]);
  });

  it('does not check for a keep-awake tool', async () => {
    vi.mocked(succeeds).mockClear();

    await preflight(issue.number);

    expect(vi.mocked(succeeds).mock.calls.map(([command]) => command)).toEqual([
      'gh',
      'pgrep',
    ]);
  });
});

describe('runActivePattern', () => {
  it('matches a step of the issue', async () => {
    const pattern = new RegExp(runActivePattern(94));

    expect(
      pattern.test(
        'tsx .yaawn/skills/yaawn-verify/scripts/verify.ts step 94 2',
      ),
    ).toBe(true);
  });

  it('does not match a step of an issue whose number starts the same', async () => {
    const pattern = new RegExp(runActivePattern(9));

    expect(
      pattern.test(
        'tsx .yaawn/skills/yaawn-verify/scripts/verify.ts step 94 2',
      ),
    ).toBe(false);
  });
});

describe('parseInvocation', () => {
  it('reads the issue and the step number for step', async () => {
    expect(parseInvocation(['step', '94', '2'])).toEqual({
      command: 'step',
      issue: 94,
      stepNumber: 2,
    });
  });

  it('rejects step without a step number', async () => {
    expect(() => parseInvocation(['step', '94'])).toThrow('Usage:');
  });

  it('rejects a step number that is not a positive integer', async () => {
    expect(() => parseInvocation(['step', '94', '0'])).toThrow('Usage:');
  });

  it('rejects a command passed in place of the step number', async () => {
    expect(() => parseInvocation(['step', '94', 'rm -rf /'])).toThrow('Usage:');
  });

  it('rejects an extra argument for the other commands', async () => {
    expect(() => parseInvocation(['summary', '94', '1'])).toThrow('Usage:');
  });

  it('rejects an issue that is not a positive integer', async () => {
    expect(() => parseInvocation(['summary', '-1'])).toThrow('Usage:');
  });

  it('reads the issue for clear-criteria', async () => {
    expect(parseInvocation(['clear-criteria', '12'])).toEqual({
      command: 'clear-criteria',
      issue: 12,
      stepNumber: null,
    });
  });

  it('rejects clear-criteria without an issue', async () => {
    expect(() => parseInvocation(['clear-criteria'])).toThrow('Usage:');
  });

  it('rejects clear-criteria with a hash before the issue', async () => {
    expect(() => parseInvocation(['clear-criteria', '#12'])).toThrow('Usage:');
  });

  it('rejects clear-criteria with a non-digit issue', async () => {
    expect(() => parseInvocation(['clear-criteria', '12a'])).toThrow('Usage:');
  });

  it('names clear-criteria in the usage', async () => {
    expect(() => parseInvocation([])).toThrow(
      '<preflight|resolve-main|abort-main|step|summary|finish|clear-criteria|reset-group-labels|remove-worktree>',
    );
  });
});

describe('parseStepStates', () => {
  it('lets a later line win and ignores anything else', async () => {
    const states = parseStepStates(
      'step-1 failed\nstep-1 passed\ngarbage\nstep-2 skipped\n',
    );

    expect([...states]).toEqual([[1, 'passed']]);
  });
});

describe('stepRefusal', () => {
  it('refuses a step beyond the configured commands', async () => {
    expect(stepRefusal(3, 2, new Map())).toMatch(/^step 3 is out of range/);
  });

  it('refuses step 0', async () => {
    expect(stepRefusal(0, 2, new Map())).toMatch(/^step 0 is out of range/);
  });

  it('refuses when an earlier step is missing', async () => {
    expect(stepRefusal(3, 3, new Map([[1, 'passed']]))).toBe(
      'step 3 refused — step-2 has not passed',
    );
  });

  it('refuses when an earlier step failed', async () => {
    expect(stepRefusal(2, 2, new Map([[1, 'failed']]))).toBe(
      'step 2 refused — step-1 has not passed',
    );
  });

  it('allows step 1 without any recorded state', async () => {
    expect(stepRefusal(1, 2, new Map())).toBeNull();
  });

  it('allows a step once every earlier step passed', async () => {
    expect(
      stepRefusal(
        3,
        3,
        new Map([
          [1, 'passed'],
          [2, 'passed'],
        ]),
      ),
    ).toBeNull();
  });
});

describe('verification steps', () => {
  const plans = '.yaawn/plans';
  const stepLog = (number: number): string =>
    `${plans}/yaawn-80-verify-step-${number}.log`;
  const statesFile = `${plans}/yaawn-80-verify-steps.txt`;
  const summaryFile = `${plans}/yaawn-80-verify-summary.md`;
  let cwd: string;
  let dir: string;

  const configure = (...commands: string[]): void => {
    writeFileSync(
      '.yaawn/yaawn-verification-commands.md',
      `# Verification commands\n\n${commands.map((command) => `- \`${command}\``).join('\n')}\n`,
    );
  };

  const read = (file: string): string => readFileSync(file, 'utf-8');

  beforeEach(() => {
    cwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), 'yaawn-verify-'));
    process.chdir(dir);
    mkdirSync(plans, { recursive: true });
  });

  afterEach(() => {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  });

  describe('step', () => {
    it('prints the one result line naming the command and its log', async () => {
      configure('echo hello');

      await step(issue.number, 1, okSwitch());

      expect(log.mock.calls.at(-1)?.join(' ')).toBe(
        `step-1 passed — echo hello — ${stepLog(1)}`,
      );
    });

    it("writes the command's output to the log", async () => {
      configure("printf 'step-%s' output");

      await step(issue.number, 1, okSwitch());

      expect(read(stepLog(1))).toContain('step-output');
    });

    it("does not print the command's output", async () => {
      configure("printf 'step-%s' output");

      await step(issue.number, 1, okSwitch());

      expect(printed(log)).not.toContain('step-output');
    });

    it('records a passing step', async () => {
      configure('true');

      expect(await step(issue.number, 1, okSwitch())).toBe(true);
      expect(read(statesFile)).toBe('step-1 passed\n');
    });

    it('records a failing step', async () => {
      configure('echo broken && exit 1');

      expect(await step(issue.number, 1, okSwitch())).toBe(false);
      expect(read(statesFile)).toBe('step-1 failed\n');
    });

    it('resets the earlier summary, step logs, and state on step 1', async () => {
      configure('true');
      writeFileSync(summaryFile, 'Result: passed\n');
      writeFileSync(stepLog(2), 'old output\n');
      writeFileSync(statesFile, 'step-1 passed\nstep-2 passed\n');

      await step(issue.number, 1, okSwitch());

      expect([
        existsSync(summaryFile),
        existsSync(stepLog(2)),
        read(statesFile),
      ]).toEqual([false, false, 'step-1 passed\n']);
    });

    it('refuses a step beyond the configured commands without running anything', async () => {
      configure('true');
      writeFileSync(statesFile, 'step-1 passed\n');

      expect(await step(issue.number, 2, okSwitch())).toBe(false);
      expect(existsSync(stepLog(2))).toBe(false);
    });

    it('refuses when an earlier step is missing', async () => {
      configure('true', 'touch ran');

      expect(await step(issue.number, 2, okSwitch())).toBe(false);
      expect(existsSync('ran')).toBe(false);
    });

    it('refuses when an earlier step failed', async () => {
      configure('false', 'touch ran');
      writeFileSync(statesFile, 'step-1 failed\n');

      expect(await step(issue.number, 2, okSwitch())).toBe(false);
      expect(existsSync('ran')).toBe(false);
    });

    it('runs the next step once the earlier ones passed', async () => {
      configure('true', 'touch ran');
      writeFileSync(statesFile, 'step-1 passed\n');

      expect(await step(issue.number, 2, okSwitch())).toBe(true);
      expect(existsSync('ran')).toBe(true);
    });
  });

  describe('summary', () => {
    afterEach(() => {
      vi.mocked(gh).mockReset();
    });

    it('passes when every command passed', async () => {
      configure('true', 'true');
      writeFileSync(statesFile, 'step-1 passed\nstep-2 passed\n');

      expect(await summary(issue.number, okSwitch())).toBe(true);
      expect(read(summaryFile)).toContain('Result: passed');
    });

    it("fails with the failing step's log tail", async () => {
      configure('true', 'false');
      writeFileSync(statesFile, 'step-1 passed\nstep-2 failed\n');
      writeFileSync(stepLog(2), 'assertion went wrong\n');

      expect(await summary(issue.number, okSwitch())).toBe(false);
      expect(read(summaryFile)).toContain(
        '## step-2 — failing output (last 40 lines)\n\n```\nassertion went wrong\n```',
      );
    });

    it('marks the commands after a failure as skipped', async () => {
      configure('false', 'true');
      writeFileSync(statesFile, 'step-1 failed\n');

      await summary(issue.number, okSwitch());

      expect(read(summaryFile)).toContain(`| true | skipped | ${stepLog(2)} |`);
    });

    it('fails when the state file is missing', async () => {
      configure('true');

      expect(await summary(issue.number, okSwitch())).toBe(false);
      expect(read(summaryFile)).toContain('Result: failed');
    });

    it('moves a failed issue back to To Be Implemented', async () => {
      const labels = fakeIssue(vi.mocked(gh), ['Yaawn: Story', 'Yaawn: To Be Verified']);
      configure('true', 'false');
      writeFileSync(statesFile, 'step-1 passed\nstep-2 failed\n');

      await summary(issue.number, okSwitch());

      expect(labels).toEqual(['Yaawn: Story', 'Yaawn: To Be Implemented']);
    });

    it('keeps the state label when every command passed', async () => {
      const labels = fakeIssue(vi.mocked(gh), ['Yaawn: Story', 'Yaawn: To Be Verified']);
      configure('true');
      writeFileSync(statesFile, 'step-1 passed\n');

      await summary(issue.number, okSwitch());

      expect(labels).toEqual(['Yaawn: Story', 'Yaawn: To Be Verified']);
    });

    it('clears every box of the acceptance criteria when a command failed', async () => {
      const written = ghServingBody(tickedStoryBody);
      configure('true', 'false');
      writeFileSync(statesFile, 'step-1 passed\nstep-2 failed\n');

      await summary(issue.number, okSwitch());

      expect(written).toEqual([storyBody]);
    });

    it('clears the boxes before the label moves back to implement', async () => {
      const writes = ghServingBodyAndLabels(tickedStoryBody, [
        'Yaawn: Story',
        'Yaawn: To Be Verified',
      ]);
      configure('false');
      writeFileSync(statesFile, 'step-1 failed\n');

      await summary(issue.number, okSwitch());

      expect(writes.join(' ')).toMatch(/^write body( edit labels)+$/);
    });

    it('reads no issue body when every command passed', async () => {
      ghServingBody(tickedStoryBody);
      configure('true');
      writeFileSync(statesFile, 'step-1 passed\n');

      await summary(issue.number, okSwitch());

      expect(bodyReads()).toEqual([]);
    });

    it('still fails and warns with the rerun command when the label cannot be moved', async () => {
      configure('false');
      writeFileSync(statesFile, 'step-1 failed\n');

      expect(await summary(issue.number, okSwitch())).toBe(false);
      expect(printed(log)).toContain(
        'WARN state label not moved — gh is not available in tests; rerun: npx tsx .yaawn/skills/yaawn-implement/scripts/state-label.ts 80 back implement',
      );
    });

    it('prints one line per command and the result', async () => {
      configure('true', 'false');
      writeFileSync(statesFile, 'step-1 passed\nstep-2 failed\n');

      await summary(issue.number, okSwitch());

      expect(printed(log)).toContain(
        [
          'step-1 passed — true',
          'step-2 failed — false',
          `Result: failed — ${summaryFile}`,
        ].join('\n'),
      );
    });
  });

  describe('preflight: overnight verification', () => {
    const record = verifyOvernightPath(issue.number);
    const relaunch =
      'FAIL overnight verification failed — relaunch /yaawn-implement 80';

    const recordOvernight = (outcome: 'passed' | 'failed'): void => {
      writeFileSync(
        statesFile,
        outcome === 'passed'
          ? 'step-1 passed\nstep-2 passed\n'
          : 'step-1 passed\nstep-2 failed\n',
      );
      writeVerifyOvernight(issue.number, {
        outcome,
        fingerprint: workingTreeFingerprint(),
        commands: ['true', 'echo two'],
        finishedAt: '2026-11-07T03:00:00.000Z',
        ...(outcome === 'failed'
          ? {
              failure: {
                step: 2,
                command: 'echo two',
                log: stepLog(2),
                cause: 'own' as const,
              },
            }
          : {}),
      });
    };

    beforeEach(() => {
      execFileSync('git', ['init', '--quiet']);
      writeFileSync(`${plans}/yaawn-80-progress.md`, '- [x] Step 1\n');
      writeFileSync('app.txt', 'code\n');
      configure('true', 'echo two');
    });

    it('skips the commands and prints the overnight results when the record passed on this code', async () => {
      recordOvernight('passed');

      expect(await preflight(issue.number, okSwitch())).toBe(true);
      expect(printed(log)).toContain(
        [
          `step-1 passed — true — ${stepLog(1)}`,
          `step-2 passed — echo two — ${stepLog(2)}`,
          'overnight verification passed on this code — no command runs; go straight to the manual checks',
        ].join('\n'),
      );
    });

    it('stops with the relaunch hint when the record failed on this code', async () => {
      recordOvernight('failed');

      expect(await preflight(issue.number, okSwitch())).toBe(false);
      expect(printed(log)).toContain(relaunch);
    });

    it('clears every box of the acceptance criteria when the record failed on this code', async () => {
      const written = ghServingBody(tickedStoryBody);
      recordOvernight('failed');

      await preflight(issue.number, okSwitch());

      expect(written).toEqual([storyBody]);
    });

    it('clears the boxes before it prints the relaunch hint', async () => {
      ghServingBody(tickedStoryBody);
      recordOvernight('failed');

      await preflight(issue.number, okSwitch());

      expect(printed(log)).toMatch(
        /acceptance criteria: cleared 3 boxes in #80\n(.*\n)*FAIL overnight verification failed/,
      );
    });

    it('reads no issue body when the record passed on this code', async () => {
      vi.mocked(gh).mockClear();
      recordOvernight('passed');

      await preflight(issue.number, okSwitch());

      expect(bodyReads()).toEqual([]);
    });

    it('reads no issue body when the record failed and the plan is not fully executed', async () => {
      vi.mocked(gh).mockClear();
      writeFileSync(`${plans}/yaawn-80-progress.md`, '- [ ] Step 1\n');
      recordOvernight('failed');

      await preflight(issue.number, okSwitch());

      expect(bodyReads()).toEqual([]);
    });

    it('reads no issue body when the record does not match this code', async () => {
      vi.mocked(gh).mockClear();
      recordOvernight('failed');
      writeFileSync('app.txt', 'changed\n');

      await preflight(issue.number, okSwitch());

      expect(bodyReads()).toEqual([]);
    });

    it('runs live after the code changed, and step 1 deletes the record', async () => {
      recordOvernight('passed');
      writeFileSync('app.txt', 'changed\n');

      expect(await preflight(issue.number, okSwitch())).toBe(true);
      expect(printed(log)).toContain(
        'overnight verification does not match this code — the commands run live',
      );
      expect(printed(log)).not.toContain('no command runs');

      await step(issue.number, 1, okSwitch());

      expect(existsSync(record)).toBe(false);
    });

    it('runs live when the commands changed since the overnight pass', async () => {
      recordOvernight('passed');
      configure('true', 'echo three');

      expect(await preflight(issue.number, okSwitch())).toBe(true);
      expect(printed(log)).toContain(
        'overnight verification does not match this code — the commands run live',
      );
    });

    it('merges main before it reads the record, so the commands run live on the merged code', async () => {
      recordOvernight('passed');
      vi.mocked(updateFromMain).mockImplementationOnce(() => {
        writeFileSync('app.txt', 'code with main\n');
        return {
          kind: 'merged',
          main: 'origin/main',
          push: { pushed: true, failure: null },
        };
      });

      expect(await preflight(issue.number, okSwitch())).toBe(true);
      expect(printed(log)).toContain(
        [
          "main: merged origin/main into the issue's branch and pushed it — the verification runs on the merged code",
          'overnight verification does not match this code — the commands run live',
        ].join('\n'),
      );
    });

    it('keeps a conflict with main for the session to resolve, without reading the record', async () => {
      recordOvernight('passed');
      vi.mocked(updateFromMain).mockReturnValueOnce({
        kind: 'conflict',
        main: 'origin/main',
        files: ['app.txt'],
        merge: 'waiting',
      });

      expect(await preflight(issue.number, okSwitch())).toBe(false);
      expect(updateFromMain).toHaveBeenLastCalledWith(
        { worktree: process.cwd(), issue: issue.number },
        'keep',
      );
      expect(printed(log)).toContain(
        "CONFLICT merging origin/main conflicts in app.txt; the merge waits in the issue's worktree — resolve the conflicts, then run verify.ts resolve-main 80",
      );
      expect(printed(log)).not.toContain('no command runs');
    });

    it('stops with the files named when a conflict could not be kept', async () => {
      vi.mocked(updateFromMain).mockReturnValueOnce({
        kind: 'conflict',
        main: 'origin/main',
        files: ['app.txt'],
        merge: { kind: 'aborted' },
      });

      expect(await preflight(issue.number, okSwitch())).toBe(false);
      expect(printed(log)).toContain(
        "FAIL merging origin/main conflicts in app.txt; the merge was aborted — merge origin/main into the issue's branch by hand, resolve the conflicts, commit and push, then run /yaawn-verify 80 again",
      );
    });

    it.each<[string, MainUpdate, string]>([
      [
        'cannot be checked',
        { kind: 'not-checked', reason: 'fetch failed: unreachable' },
        'WARN main not checked: fetch failed: unreachable — finish checks again before the pull request',
      ],
      [
        'cannot be merged',
        {
          kind: 'not-merged',
          main: 'origin/main',
          reason: 'uncommitted changes in the worktree',
          inProgress: false,
        },
        'WARN origin/main not merged: uncommitted changes in the worktree — finish checks again before the pull request',
      ],
    ])('only warns when main %s, and still verifies', async (_, update, warning) => {
      vi.mocked(updateFromMain).mockReturnValueOnce(update);

      expect(await preflight(issue.number, okSwitch())).toBe(true);
      expect(printed(log)).toContain(warning);
    });

    it('stops while a merge, rebase, or cherry-pick is in progress', async () => {
      vi.mocked(updateFromMain).mockReturnValueOnce({
        kind: 'not-merged',
        main: 'origin/main',
        reason: 'a merge is in progress',
        inProgress: true,
      });

      expect(await preflight(issue.number, okSwitch())).toBe(false);
      expect(printed(log)).toContain(
        "FAIL origin/main not merged: a merge is in progress — a merge, rebase, or cherry-pick is in progress in the issue's worktree; finish or abort it, then run again",
      );
    });

    it('runs live when the step states do not show every command as passed', async () => {
      recordOvernight('passed');
      writeFileSync(statesFile, 'step-1 passed\n');

      expect(await preflight(issue.number, okSwitch())).toBe(true);
      expect(printed(log)).not.toContain('no command runs');
    });
  });
});

const mainCopy = '/home/dev/repo/main';
const branch = 'yaawn/80-verify-executed-plan-works-from-any-worktree';

const cleanFacts: RemovalFacts = {
  issue: issue.number,
  check: { status: 'ok', path: worktreePath, message: `using ${worktreePath}` },
  mainCopy,
  toplevel: worktreePath,
  branch,
  state: { untracked: [], uncommitted: [], hasUpstream: true, unpushed: 0 },
};

const probeWith = (overrides: Partial<RemovalProbe> = {}): RemovalProbe => ({
  toplevel: vi.fn(() => mainCopy),
  facts: vi.fn(() => cleanFacts),
  ...overrides,
});

const removerWith = (
  overrides: Partial<WorktreeRemover> = {},
): WorktreeRemover => ({
  ...probeWith(),
  isRunActive: vi.fn(async () => false),
  agentSessions: vi.fn(async () => []),
  remove: vi.fn((): WorktreeRemoval => ({
    kind: 'removed',
    worktree: worktreePath,
    branch,
  })),
  ...overrides,
});

const okSwitch = (): WorktreeSwitch =>
  switchReturning({
    status: 'ok',
    path: worktreePath,
    message: `using ${worktreePath}`,
  });

const storyBody = [
  '## Acceptance Criteria',
  '',
  '- [ ] **Given** a basket',
  '  - [ ] **When** an item is added',
  '    - [ ] **then** the basket holds it',
  '',
  '## Notes',
].join('\n');

const tickedStoryBody = [
  '## Acceptance Criteria',
  '',
  '- [x] **Given** a basket',
  '  - [x] **When** an item is added',
  '    - [x] **then** the basket holds it',
  '',
  '## Notes',
].join('\n');

const isBodyRead = (args: string[]): boolean =>
  args[1] === 'view' && args.includes('body');

const bodyReads = (): unknown[] =>
  vi.mocked(gh).mock.calls.filter(([args]) => isBodyRead(args));

// A fake issue: a read returns the last written body, a write is recorded.
const ghServingBody = (body: string): string[] => {
  const written: string[] = [];
  vi.mocked(gh).mockImplementation(async (args: string[]) => {
    if (isBodyRead(args)) return `${written.at(-1) ?? body}\n`;
    if (args.includes('--body-file')) {
      written.push(readFileSync(args[args.indexOf('--body-file') + 1], 'utf-8'));
    }
    return '';
  });
  return written;
};

// fakeIssue's labels plus ghServingBody's body; returns the writes in order.
const ghServingBodyAndLabels = (body: string, labels: string[]): string[] => {
  const writes: string[] = [];
  let current = body;
  fakeIssue(vi.mocked(gh), labels);
  const labelIssue = vi.mocked(gh).getMockImplementation();
  vi.mocked(gh).mockImplementation(async (args: string[]) => {
    if (isBodyRead(args)) return `${current}\n`;
    if (args.includes('--body-file')) {
      current = readFileSync(args[args.indexOf('--body-file') + 1], 'utf-8');
      writes.push('write body');
      return '';
    }
    if (args[1] === 'edit') writes.push('edit labels');
    return labelIssue === undefined ? '' : labelIssue(args);
  });
  return writes;
};

describe('clearCriteriaOrWarn', () => {
  afterEach(() => {
    vi.mocked(gh).mockReset();
  });

  it('clears every box of the acceptance criteria', async () => {
    const written = ghServingBody(tickedStoryBody);

    await clearCriteriaOrWarn(issue.number);

    expect(written).toEqual([storyBody]);
  });

  it('warns with the clear-criteria rerun command when gh fails', async () => {
    vi.mocked(gh).mockRejectedValue(new Error('HTTP 401: Bad credentials'));

    await clearCriteriaOrWarn(issue.number);

    expect(printed(log)).toContain(
      'WARN acceptance criteria not cleared — HTTP 401: Bad credentials; rerun: npx tsx .yaawn/skills/yaawn-verify/scripts/verify.ts clear-criteria 80',
    );
  });
});

const pullRequestOn = (): boolean => true;
const pullRequestOff = (): boolean => false;

// finish reads the commands and the summary from the folder it runs in.
const runInPassingVerification = (): void => {
  let cwd: string;
  let dir: string;

  beforeEach(() => {
    cwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), 'yaawn-finish-'));
    process.chdir(dir);
    mkdirSync(plansDir, { recursive: true });
    writeFileSync(suitesPath, '# Verification commands\n\n- `true`\n');
    writeFileSync(summaryPath(issue.number), '# Verification\n\nResult: passed\n');
  });

  afterEach(() => {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  });
};

const agentSession: LeftoverSession = {
  pid: 4242,
  agent: 'claude',
  cwd: worktreePath,
  worktree: worktreePath,
};

describe('finish', () => {
  runInPassingVerification();

  // gh answers only the issue body read, with a body that has no criteria.
  beforeEach(() => {
    vi.mocked(gh).mockImplementation(async (args: string[]) => {
      if (isBodyRead(args)) return '\n';
      throw new Error('gh is not available in tests');
    });
  });

  afterEach(() => {
    vi.mocked(gh).mockReset();
  });

  it('offers the removal after the pull request is opened', async () => {
    await finish(issue.number, okSwitch(), probeWith(), pullRequestOn);

    expect(printed(log)).toContain(
      `worktree removal: removable — ${worktreePath} (local branch ${branch})`,
    );
  });

  it('classifies with the session folder read before moving into the worktree', async () => {
    const order: string[] = [];
    const worktreeSwitch: WorktreeSwitch = {
      check: vi.fn(() => ({
        status: 'ok' as const,
        path: worktreePath,
        message: '',
      })),
      open: vi.fn(),
      chdir: vi.fn(() => order.push('chdir')),
    };
    const toplevel = vi.fn(() => {
      order.push('toplevel');
      return mainCopy;
    });
    const probe = probeWith({ toplevel });

    await finish(issue.number, worktreeSwitch, probe, pullRequestOn);

    expect(order).toEqual(['toplevel', 'chdir']);
  });

  it('names the untracked files that keep the worktree', async () => {
    const facts: RemovalFacts = {
      ...cleanFacts,
      state: {
        untracked: ['notes.txt'],
        uncommitted: [],
        hasUpstream: true,
        unpushed: 0,
      },
    };

    await finish(
      issue.number,
      okSwitch(),
      probeWith({ facts: vi.fn(() => facts) }),
      pullRequestOn,
    );

    expect(printed(log)).toContain(
      `worktree removal: stays — worktree ${worktreePath} stays — untracked files would be lost: notes.txt`,
    );
  });

  it('tells a session inside the worktree to run from the main copy', async () => {
    await finish(
      issue.number,
      okSwitch(),
      probeWith({ toplevel: vi.fn(() => worktreePath) }),
      pullRequestOn,
    );

    expect(printed(log)).toContain(
      `run from the main copy ${mainCopy} to be offered its removal`,
    );
  });

  it('keeps the main copy when the issue has no worktree of its own', async () => {
    const facts: RemovalFacts = {
      ...cleanFacts,
      check: { status: 'warn', path: mainCopy, message: 'no worktree' },
      state: null,
    };

    await finish(
      issue.number,
      okSwitch(),
      probeWith({ facts: vi.fn(() => facts) }),
      pullRequestOn,
    );

    expect(printed(log)).toContain(
      `worktree removal: stays — #80 has no worktree of its own — the main copy ${mainCopy} stays`,
    );
  });

  it('keeps the worktree when git cannot inspect it', async () => {
    const facts = vi.fn((): RemovalFacts => {
      throw new Error('git exploded');
    });

    await finish(issue.number, okSwitch(), probeWith({ facts }), pullRequestOn);

    expect(printed(log)).toContain(
      "worktree removal: stays — could not inspect #80's worktree: git exploded",
    );
  });

  it("ticks every box of the story's acceptance criteria in the issue", async () => {
    const written = ghServingBody(storyBody);

    await finish(issue.number, okSwitch(), probeWith(), pullRequestOn);

    expect(written).toEqual([tickedStoryBody]);
  });

  it('ticks the boxes when pull request creation is not enabled', async () => {
    const written = ghServingBody(storyBody);

    await finish(issue.number, okSwitch(), probeWith(), pullRequestOff);

    expect(written).toEqual([tickedStoryBody]);
  });

  it('ticks the boxes when no verification commands are configured', async () => {
    rmSync(suitesPath);
    rmSync(summaryPath(issue.number));
    const written = ghServingBody(storyBody);

    await finish(issue.number, okSwitch(), probeWith(), pullRequestOn);

    expect(written).toEqual([tickedStoryBody]);
  });

  it('makes no issue edit when a second finish finds every box ticked', async () => {
    const written = ghServingBody(tickedStoryBody);

    await finish(issue.number, okSwitch(), probeWith(), pullRequestOn);

    expect(written).toEqual([]);
  });

  it('reads no issue body when the summary guard fails', async () => {
    writeFileSync(summaryPath(issue.number), '# Verification\n\nResult: failed\n');

    await finish(issue.number, okSwitch(), probeWith(), pullRequestOn);

    expect(bodyReads()).toEqual([]);
  });

  it('reads no issue body when the branch guard fails', async () => {
    vi.mocked(currentBranch).mockReturnValueOnce('main');

    await finish(issue.number, okSwitch(), probeWith(), pullRequestOn);

    expect(bodyReads()).toEqual([]);
  });

  describe('when the ticks cannot be saved', () => {
    beforeEach(() => {
      vi.mocked(gh).mockImplementation(async (args: string[]) => {
        if (isBodyRead(args)) throw new Error('HTTP 401: Bad credentials');
        throw new Error('gh is not available in tests');
      });
      vi.mocked(removeGroupLabels).mockClear();
    });

    it('still finishes', async () => {
      expect(
        await finish(issue.number, okSwitch(), probeWith(), pullRequestOn),
      ).toBe(true);
    });

    it('still opens the pull request', async () => {
      await finish(issue.number, okSwitch(), probeWith(), pullRequestOn);

      expect(printed(log)).toContain(
        'pull request opened: https://github.com/owner/repo/pull/81',
      );
    });

    it('still removes the workflow labels', async () => {
      await finish(issue.number, okSwitch(), probeWith(), pullRequestOn);

      expect(removeGroupLabels).toHaveBeenCalledWith(issue.number);
    });

    it('warns with the finish rerun command', async () => {
      await finish(issue.number, okSwitch(), probeWith(), pullRequestOn);

      expect(printed(log)).toContain(
        'WARN acceptance criteria not ticked — HTTP 401: Bad credentials; rerun: npx tsx .yaawn/skills/yaawn-verify/scripts/verify.ts finish 80',
      );
    });

    it('withholds the worktree removal offer', async () => {
      await finish(issue.number, okSwitch(), probeWith(), pullRequestOn);

      expect(printed(log)).not.toContain('worktree removal: removable');
    });

    it('says the worktree stays until the rerun sets the ticks', async () => {
      await finish(issue.number, okSwitch(), probeWith(), pullRequestOn);

      expect(printed(log)).toContain(
        "worktree removal: stays — acceptance criteria not ticked — #80's worktree stays until the finish rerun sets the ticks",
      );
    });
  });

  it('prints nothing about removal when the branch blocks the pull request', async () => {
    vi.mocked(currentBranch).mockReturnValueOnce('main');

    await finish(issue.number, okSwitch(), probeWith(), pullRequestOn);

    expect(printed(log)).toContain('FAIL on the default branch main');
    expect(printed(log)).not.toContain('worktree removal:');
  });

  it('prints nothing about removal when the pull request cannot be opened', async () => {
    vi.mocked(createPullRequest).mockRejectedValueOnce(
      new Error('gh pr create failed'),
    );

    await expect(
      finish(issue.number, okSwitch(), probeWith(), pullRequestOn),
    ).rejects.toThrow('gh pr create failed');
    expect(printed(log)).not.toContain('worktree removal:');
  });
});

describe('finish: main merge before the pull request', () => {
  runInPassingVerification();

  beforeEach(() => {
    vi.mocked(createPullRequest).mockClear();
    vi.mocked(updateFromMain).mockClear();
  });

  const merged: Extract<MainUpdate, { kind: 'merged' }> = {
    kind: 'merged',
    main: 'origin/main',
    push: { pushed: true, failure: null },
  };
  const conflict: MainUpdate = {
    kind: 'conflict',
    main: 'origin/main',
    files: ['skills/yaawn-implement/SKILL.md', 'yaawn-glossary.md'],
    merge: { kind: 'aborted' },
  };

  const finishBehindMain = async (
    update: MainUpdate,
    opensPullRequest: () => boolean = pullRequestOn,
  ): Promise<boolean> => {
    vi.mocked(updateFromMain).mockReturnValueOnce(update);
    return finish(issue.number, okSwitch(), probeWith(), opensPullRequest);
  };

  it("brings main into the issue's worktree before the pull request opens", async () => {
    expect(await finish(issue.number, okSwitch(), probeWith(), pullRequestOn)).toBe(true);

    expect(updateFromMain).toHaveBeenCalledWith(
      { worktree: process.cwd(), issue: issue.number },
      'abort',
    );
    expect(createPullRequest).toHaveBeenCalled();
  });

  it('aborts a conflict with main for a fresh verification to resolve, and opens no pull request', async () => {
    expect(await finishBehindMain(conflict)).toBe(false);

    expect(printed(log)).toContain(
      'FAIL merging origin/main conflicts in skills/yaawn-implement/SKILL.md, yaawn-glossary.md; the merge was aborted — run /yaawn-verify 80 again: its pre-flight merges origin/main again and resolves the conflicts',
    );
    expect(createPullRequest).not.toHaveBeenCalled();
    expect(printed(log)).not.toContain('worktree removal:');
  });

  it('opens no pull request after a clean merge and asks for a fresh verification', async () => {
    expect(await finishBehindMain(merged)).toBe(false);

    expect(printed(log)).toContain(
      "FAIL merged origin/main into the issue's branch and pushed it — the verification ran on the code before the merge; run /yaawn-verify 80 again",
    );
    expect(createPullRequest).not.toHaveBeenCalled();
  });

  it.each([
    ['a clean merge', merged],
    ['a conflict', conflict],
  ])('refuses the next finish until the verification ran again, after %s', async (_, update) => {
    await finishBehindMain(update);

    expect(await finish(issue.number, okSwitch(), probeWith(), pullRequestOn)).toBe(false);
    expect(printed(log)).toContain('FAIL no passing verification for #80');
    expect(createPullRequest).not.toHaveBeenCalled();
  });

  it('names why a clean merge was not pushed', async () => {
    await finishBehindMain({
      ...merged,
      push: { pushed: false, failure: 'auto-push skipped (rejected)' },
    });

    expect(printed(log)).toContain(
      "FAIL merged origin/main into the issue's branch but did not push it: auto-push skipped (rejected) — the verification ran on the code before the merge; run /yaawn-verify 80 again",
    );
  });

  it('opens no pull request when main cannot be checked', async () => {
    expect(
      await finishBehindMain({ kind: 'not-checked', reason: 'fetch failed: unreachable' }),
    ).toBe(false);

    expect(printed(log)).toContain(
      'FAIL main not checked: fetch failed: unreachable — fix the cause, then run finish again',
    );
    expect(createPullRequest).not.toHaveBeenCalled();
  });

  it('opens no pull request when main cannot be merged', async () => {
    expect(
      await finishBehindMain({
        kind: 'not-merged',
        main: 'origin/main',
        reason: 'uncommitted changes in the worktree',
        inProgress: false,
      }),
    ).toBe(false);

    expect(printed(log)).toContain(
      'FAIL origin/main not merged: uncommitted changes in the worktree — fix the cause, then run finish again',
    );
    expect(createPullRequest).not.toHaveBeenCalled();
  });

  it('merges main even when pull request creation is not enabled', async () => {
    expect(await finishBehindMain(merged, pullRequestOff)).toBe(false);

    expect(printed(log)).not.toContain(pullRequestNotEnabledNotice);
  });

  it('never merges main into the default branch', async () => {
    vi.mocked(currentBranch).mockReturnValueOnce('main');

    await finish(issue.number, okSwitch(), probeWith(), pullRequestOn);

    expect(updateFromMain).not.toHaveBeenCalled();
  });
});

describe('resolve-main and abort-main', () => {
  beforeEach(() => {
    vi.mocked(resolveMainConflict).mockClear();
    vi.mocked(abortMainConflict).mockClear();
  });

  it("commits the resolved merge in the issue's worktree and sends pre-flight again", async () => {
    vi.mocked(resolveMainConflict).mockReturnValueOnce({
      kind: 'resolved',
      main: 'origin/main',
      files: ['app.txt'],
      push: { pushed: true, failure: null },
    });

    expect(await resolveMain(issue.number, okSwitch())).toBe(true);
    expect(resolveMainConflict).toHaveBeenCalledWith({
      worktree: process.cwd(),
      issue: issue.number,
    });
    expect(printed(log)).toContain(
      'main: resolved the conflicts with origin/main in app.txt, committed the merge and pushed it — run pre-flight again',
    );
  });

  it.each<[string, ReturnType<typeof resolveMainConflict>, string]>([
    [
      'conflict markers remain',
      { kind: 'markers-remain', files: ['app.txt'] },
      'FAIL conflict markers remain in app.txt — the merge still waits',
    ],
    [
      'another file changed',
      { kind: 'other-files-changed', files: ['notes.md'] },
      'FAIL the resolution changed other files: notes.md — change only the conflicted files; the merge still waits',
    ],
    [
      'no merge waits',
      { kind: 'none' },
      'FAIL no merge with main waits for its conflicts to be resolved — run pre-flight again',
    ],
  ])('refuses the resolution when %s', async (_, resolution, failure) => {
    vi.mocked(resolveMainConflict).mockReturnValueOnce(resolution);

    expect(await resolveMain(issue.number, okSwitch())).toBe(false);
    expect(printed(log)).toContain(failure);
  });

  it("does nothing outside the issue's worktree", async () => {
    expect(await resolveMain(issue.number)).toBe(false);
    expect(await abortMain(issue.number)).toBe(false);

    expect(resolveMainConflict).not.toHaveBeenCalled();
    expect(abortMainConflict).not.toHaveBeenCalled();
  });

  it('aborts the kept merge', async () => {
    vi.mocked(abortMainConflict).mockReturnValueOnce({ kind: 'aborted' });

    expect(await abortMain(issue.number, okSwitch())).toBe(true);
    expect(printed(log)).toContain(
      'main: the merge was aborted — the worktree is back as it was',
    );
  });

  it('aborts nothing when no merge was kept', async () => {
    expect(await abortMain(issue.number, okSwitch())).toBe(false);
    expect(printed(log)).toContain('FAIL no merge with main to abort');
  });
});

describe('finish: pull request setting', () => {
  let mainCopyDir: string;
  let worktreeDir: string;

  runInPassingVerification();

  beforeEach(() => {
    mainCopyDir = mkdtempSync(path.join(tmpdir(), 'yaawn-finish-settings-'));
    worktreeDir = mkdtempSync(path.join(tmpdir(), 'yaawn-finish-worktree-'));
    vi.mocked(currentToplevel).mockReturnValue(worktreeDir);
    vi.mocked(gh).mockResolvedValue(
      '{"number":81,"createdAt":"2026-11-17T09:00:00Z"}\n',
    );
    vi.mocked(createPullRequest).mockClear();
    vi.mocked(openPullRequestUrl).mockClear();
    vi.mocked(removeGroupLabels).mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.mocked(currentToplevel).mockReset();
    vi.mocked(gh).mockReset();
    rmSync(mainCopyDir, { recursive: true, force: true });
    rmSync(worktreeDir, { recursive: true, force: true });
  });

  const outcomeLog = (): string =>
    path.join(worktreeDir, '.yaawn', 'metrics', 'runs', 'yaawn-80.jsonl');

  const outcomeLines = (): unknown[] =>
    readFileSync(outcomeLog(), 'utf-8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));

  const settingFromMainCopy = (): boolean =>
    readPullRequestSetting(mainCopyDir);

  const writeSettings = (content: string): void => {
    mkdirSync(path.join(mainCopyDir, '.yaawn'), { recursive: true });
    writeFileSync(
      path.join(mainCopyDir, '.yaawn', 'yaawn-settings.json'),
      content,
    );
  };

  const expectFinishedWithoutPullRequest = (): void => {
    expect(createPullRequest).not.toHaveBeenCalled();
    expect(openPullRequestUrl).not.toHaveBeenCalled();
    expect(printed(log)).toContain(pullRequestNotEnabledNotice);
    expect(printed(log)).toContain('state label: #80 → none');
    expect(removeGroupLabels).toHaveBeenCalledWith(issue.number);
    expect(printed(log)).toContain(
      `worktree removal: removable — ${worktreePath} (local branch ${branch})`,
    );
  };

  it('opens the pull request when the setting is on', async () => {
    expect(await finish(issue.number, okSwitch(), probeWith(), pullRequestOn)).toBe(
      true,
    );

    expect(createPullRequest).toHaveBeenCalledWith(
      issue.number,
      branch,
      'main',
    );
    expect(printed(log)).toContain(
      'pull request opened: https://github.com/owner/repo/pull/81',
    );
    expect(printed(log)).not.toContain(pullRequestNotEnabledNotice);
  });

  it('reports the already-open pull request instead of creating a duplicate', async () => {
    vi.mocked(openPullRequestUrl).mockResolvedValueOnce(
      'https://github.com/owner/repo/pull/90',
    );

    await finish(issue.number, okSwitch(), probeWith(), pullRequestOn);

    expect(createPullRequest).not.toHaveBeenCalled();
    expect(printed(log)).toContain(
      'pull request already open: https://github.com/owner/repo/pull/90',
    );
  });

  describe('an already-open pull request without assignee', () => {
    const openUrl = 'https://github.com/owner/repo/pull/90';

    const ghAnswering = (edit: () => Promise<string>): void => {
      vi.mocked(gh).mockImplementation(async (args: string[]) => {
        if (args.includes('assignees')) return '0\n';
        if (args[1] === 'edit') return edit();
        return '{"number":90,"createdAt":"2026-11-17T09:00:00Z"}\n';
      });
    };

    beforeEach(() => {
      vi.mocked(openPullRequestUrl).mockResolvedValueOnce(openUrl);
    });

    it('is assigned to the developer', async () => {
      ghAnswering(async () => '');

      await finish(issue.number, okSwitch(), probeWith(), pullRequestOn);

      expect(gh).toHaveBeenCalledWith(['pr', 'edit', openUrl, '--add-assignee', '@me']);
    });

    it('still finishes and warns when the assignment fails', async () => {
      ghAnswering(async () => {
        throw new Error('HTTP 502: 502 Bad Gateway');
      });

      expect(await finish(issue.number, okSwitch(), probeWith(), pullRequestOn)).toBe(
        true,
      );

      expect(printed(log)).toContain(
        'WARN could not assign the pull request to you: HTTP 502: 502 Bad Gateway',
      );
    });
  });

  it('never checks the assignee of a pull request it just opened', async () => {
    await finish(issue.number, okSwitch(), probeWith(), pullRequestOn);

    expect(vi.mocked(gh).mock.calls.flat(2)).not.toContain('assignees');
  });

  it('removes the labels and offers the removal after opening the pull request', async () => {
    await finish(issue.number, okSwitch(), probeWith(), pullRequestOn);

    expect(printed(log)).toContain('state label: #80 → none');
    expect(removeGroupLabels).toHaveBeenCalledWith(issue.number);
    expect(printed(log)).toContain(
      `worktree removal: removable — ${worktreePath} (local branch ${branch})`,
    );
  });

  it("records the pull request outcome in the issue's log after opening the pull request", async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-17T10:00:00.000Z'));

    expect(await finish(issue.number, okSwitch(), probeWith(), pullRequestOn)).toBe(
      true,
    );

    expect(outcomeLines()).toEqual([
      {
        type: 'outcome',
        timestamp: '2026-11-17T10:00:00.000Z',
        issue: 80,
        kind: 'pr',
        number: 81,
        branch,
        state: 'open',
        openedAt: '2026-11-17T09:00:00Z',
        verifyResult: 'passed',
      },
    ]);
  });

  it('does not record the pull request outcome again when finish runs a second time', async () => {
    await finish(issue.number, okSwitch(), probeWith(), pullRequestOn);
    const recorded = readFileSync(outcomeLog(), 'utf-8');
    log.mockClear();
    vi.mocked(openPullRequestUrl).mockResolvedValueOnce(
      'https://github.com/owner/repo/pull/81',
    );

    expect(await finish(issue.number, okSwitch(), probeWith(), pullRequestOn)).toBe(
      true,
    );

    expect(readFileSync(outcomeLog(), 'utf-8')).toBe(recorded);
    expect(printed(log)).toContain(
      `worktree removal: removable — ${worktreePath} (local branch ${branch})`,
    );
  });

  it('still finishes and warns when the pull request outcome cannot be recorded', async () => {
    vi.mocked(gh).mockImplementation(async (args: string[]) => {
      if (args[0] === 'pr') throw new Error('gh failed');
      return '{"number":81,"createdAt":"2026-11-17T09:00:00Z"}\n';
    });

    expect(await finish(issue.number, okSwitch(), probeWith(), pullRequestOn)).toBe(
      true,
    );

    expect(existsSync(outcomeLog())).toBe(false);
    expect(printed(log)).toContain('state label: #80 → none');
    expect(removeGroupLabels).toHaveBeenCalledWith(issue.number);
    expect(printed(log)).toContain(
      'WARN could not record the pull request outcome for #80: gh failed',
    );
  });

  it('removes every state label of the verified issue', async () => {
    const labels = fakeIssue(vi.mocked(gh), [
      'Yaawn: Story',
      'Yaawn: To Be Verified',
      'Yaawn: Value: Efficiency',
    ]);

    await finish(issue.number, okSwitch(), probeWith(), pullRequestOff);

    expect(labels).toEqual(['Yaawn: Story', 'Yaawn: Value: Efficiency']);
  });

  it('still finishes and warns with the rerun command when the state label cannot be removed', async () => {
    vi.mocked(gh).mockRejectedValue(new Error('HTTP 502: 502 Bad Gateway'));

    expect(await finish(issue.number, okSwitch(), probeWith(), pullRequestOff)).toBe(true);
    expect(printed(log)).toContain(
      'WARN state label not moved — HTTP 502: 502 Bad Gateway; rerun: npx tsx .yaawn/skills/yaawn-implement/scripts/state-label.ts 80 verify',
    );
  });

  it('skips the pull request and prints the notice when the setting is off', async () => {
    expect(await finish(issue.number, okSwitch(), probeWith(), pullRequestOff)).toBe(
      true,
    );

    expectFinishedWithoutPullRequest();
  });

  it('prints the notice with how to enable pull request creation', async () => {
    await finish(issue.number, okSwitch(), probeWith(), pullRequestOff);

    expect(printed(log)).toContain(
      'pull request creation is not enabled — enable it by re-running `npx @yaawn/workflow`',
    );
  });

  it('opens the pull request when the main copy settings enable it', async () => {
    writeSettings(
      JSON.stringify({ agent: 'claude', verificationOpensPullRequest: true }),
    );

    await finish(issue.number, okSwitch(), probeWith(), settingFromMainCopy);

    expect(createPullRequest).toHaveBeenCalledOnce();
    expect(printed(log)).not.toContain(pullRequestNotEnabledNotice);
  });

  it('skips the pull request when the main copy settings disable it', async () => {
    writeSettings(
      JSON.stringify({ agent: 'claude', verificationOpensPullRequest: false }),
    );

    await finish(issue.number, okSwitch(), probeWith(), settingFromMainCopy);

    expectFinishedWithoutPullRequest();
  });

  it('skips the pull request when the main copy has no settings file', async () => {
    await finish(issue.number, okSwitch(), probeWith(), settingFromMainCopy);

    expectFinishedWithoutPullRequest();
  });

  it('skips the pull request when the setting is missing from the file', async () => {
    writeSettings(JSON.stringify({ agent: 'claude' }));

    await finish(issue.number, okSwitch(), probeWith(), settingFromMainCopy);

    expectFinishedWithoutPullRequest();
  });

  it('reads the setting only after the guards pass', async () => {
    vi.mocked(currentBranch).mockReturnValueOnce('main');
    const opensPullRequest = vi.fn(pullRequestOn);

    expect(
      await finish(issue.number, okSwitch(), probeWith(), opensPullRequest),
    ).toBe(false);

    expect(opensPullRequest).not.toHaveBeenCalled();
    expect(printed(log)).not.toContain(pullRequestNotEnabledNotice);
  });
});

// A real main copy with a linked issue worktree on branch yaawn/80-<slug> and a
// bare remote: finish reads the branch, its pushed state and the main copy
// from git. Only gh and the worktree's resolution by name stay faked.
describe('finish: outcome commit and push', () => {
  const pullRequestUrl = 'https://github.com/owner/repo/pull/81';
  const outcomeLog = '.yaawn/metrics/runs/yaawn-80.jsonl';
  const outcomePushed = `pull request outcome recorded, committed and pushed: ${outcomeLog}`;
  let cwd: string;
  let root: string;
  let main: string;
  let worktree: string;

  beforeEach(async () => {
    cwd = process.cwd();
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'yaawn-finish-push-')));
    main = path.join(root, 'main');
    worktree = path.join(root, 'yaawn-80');
    initGitRepo(main, {
      [suitesPath]: '# Verification commands\n\n- `true`\n',
      [summaryPath(issue.number)]: '# Verification\n\nResult: passed\n',
      'notes.md': "the human's notes\n",
    });
    gitIn(main, ['branch', '-q', '-M', 'main']);
    initRemote(main);
    gitIn(main, ['worktree', 'add', '-q', '-b', branch, worktree]);
    gitIn(worktree, ['push', '-q', '-u', 'origin', 'HEAD']);
    process.chdir(main);

    const pullRequest =
      await vi.importActual<typeof import('./pull-request.js')>('./pull-request.js');
    const worktrees = await vi.importActual<
      typeof import('../../../lib/yaawn-worktrees.js')
    >('../../../lib/yaawn-worktrees.js');
    vi.mocked(currentBranch).mockImplementation(pullRequest.currentBranch);
    vi.mocked(readPushedState).mockImplementation(pullRequest.readPushedState);
    vi.mocked(currentToplevel).mockImplementation(worktrees.currentToplevel);
    vi.mocked(uncommittedChanges).mockImplementation(worktrees.uncommittedChanges);
    vi.mocked(gh).mockResolvedValue(
      '{"number":81,"createdAt":"2026-11-17T09:00:00Z"}\n',
    );
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.chdir(cwd);
    vi.mocked(currentBranch).mockReset();
    vi.mocked(readPushedState).mockReset();
    vi.mocked(currentToplevel).mockReset();
    vi.mocked(uncommittedChanges).mockReset();
    vi.mocked(gh).mockReset();
    rmSync(root, { recursive: true, force: true });
  });

  const switchToWorktree = (): WorktreeSwitch => ({
    check: vi.fn(() => ({ status: 'ok' as const, path: worktree, message: '' })),
    open: vi.fn(),
    chdir: (dir: string) => process.chdir(dir),
  });

  // The offer reads the worktree's real git state from the main copy.
  const probeOfWorktree = (): RemovalProbe =>
    probeWith({
      toplevel: vi.fn(() => main),
      facts: vi.fn(() => ({
        issue: issue.number,
        check: { status: 'ok' as const, path: worktree, message: '' },
        mainCopy: main,
        toplevel: main,
        branch: checkedOutBranch(worktree),
        state: readWorktreeState(worktree),
      })),
    });

  const finishInWorktree = (): Promise<boolean> =>
    finish(issue.number, switchToWorktree(), probeOfWorktree(), pullRequestOn);

  const removable = (): string =>
    `worktree removal: removable — ${worktree} (local branch ${branch})`;

  // Warnings on both channels: the one warning a failure may print.
  const warningLines = (): string[] => [
    ...printed(log).split('\n').filter((line) => line.startsWith('WARN')),
    ...vi.mocked(console.error).mock.calls.map((call) => String(call[0])),
  ];

  const status = (): string =>
    gitIn(worktree, ['status', '--porcelain', '--untracked-files=all']).trim();

  const outcomeLine = JSON.stringify({
    type: 'outcome',
    timestamp: '2026-11-17T10:00:00.000Z',
    issue: 80,
    kind: 'pr',
    number: 81,
    branch,
    state: 'open',
    openedAt: '2026-11-17T09:00:00Z',
    verifyResult: 'passed',
  });

  const writeLeftoverOutcome = (): void => {
    mkdirSync(path.join(worktree, '.yaawn', 'metrics', 'runs'), { recursive: true });
    writeFileSync(path.join(worktree, outcomeLog), `${outcomeLine}\n`);
  };

  it('offers the worktree removal in the same finish run once the outcome is committed and pushed', async () => {
    expect(await finishInWorktree()).toBe(true);

    expect(pushedHead(worktree)).toBe(head(worktree));
    expect(committedFiles(worktree)).toBe(outcomeLog);
    expect(printed(log)).toContain(outcomePushed);
    expect(printed(log)).toContain(removable());
  });

  it('warns once with the reason and keeps the removal blocked when the outcome cannot be pushed', async () => {
    rejectPushes(main);

    expect(await finishInWorktree()).toBe(true);

    expect(warningLines()).toEqual([
      `WARN pull request outcome not committed and pushed: ${outcomeLog} — auto-push skipped (remote: push rejected) — the worktree removal stays blocked until a finish run pushes it`,
    ]);
    expect(printed(log)).toContain(
      `worktree removal: stays — worktree ${worktree} stays — branch ${branch} has 1 commit not pushed yet`,
    );
  });

  it('pushes the outcome a rejected finish left behind once the next finish runs', async () => {
    rejectPushes(main);
    await finishInWorktree();
    allowPushes(main);
    log.mockClear();
    vi.mocked(console.error).mockClear();
    vi.mocked(openPullRequestUrl).mockResolvedValueOnce(pullRequestUrl);

    expect(await finishInWorktree()).toBe(true);

    expect(pushedHead(worktree)).toBe(head(worktree));
    expect(warningLines()).toEqual([]);
    expect(printed(log)).toContain(outcomePushed);
    expect(printed(log)).toContain(removable());
  });

  it('commits and pushes an outcome line an earlier finish left uncommitted', async () => {
    writeLeftoverOutcome();
    vi.mocked(openPullRequestUrl).mockResolvedValueOnce(pullRequestUrl);

    expect(await finishInWorktree()).toBe(true);

    expect(lastMessage(worktree)).toBe(
      'chore(yaawn): record pending metrics for #80\n\nrefs #80',
    );
    expect(pushedHead(worktree)).toBe(head(worktree));
    expect(status()).toBe('');
    expect(printed(log)).toContain(outcomePushed);
    expect(printed(log)).toContain(removable());
  });

  it("never pushes an unpushed commit of the human's work", async () => {
    writeFileSync(path.join(worktree, 'notes.md'), "the human's edit\n");
    gitIn(worktree, ['commit', '-q', '-am', "the human's work"]);
    const remoteBefore = pushedHead(worktree);

    expect(await finishInWorktree()).toBe(false);

    expect(pushedHead(worktree)).toBe(remoteBefore);
    expect(printed(log)).toContain(
      'FAIL 1 commit(s) not pushed — push them, then run again',
    );
  });

  it("commits only the pending metrics and still refuses the human's uncommitted change", async () => {
    writeLeftoverOutcome();
    writeFileSync(path.join(worktree, 'notes.md'), "the human's edit\n");

    expect(await finishInWorktree()).toBe(false);

    expect(committedFiles(worktree)).toBe(outcomeLog);
    expect(pushedHead(worktree)).toBe(head(worktree));
    expect(status()).toBe('M notes.md');
    expect(printed(log)).toContain(
      'FAIL uncommitted changes outside .yaawn/plans — commit and push them, then run again',
    );
  });
});

describe('removeWorktree', () => {
  it('prints the removed folder, the deleted branch, and the restore command', async () => {
    await removeWorktree(issue.number, removerWith());

    expect(printed(log)).toBe(
      [
        `removed worktree: ${worktreePath}`,
        `deleted local branch: ${branch}`,
        `restore with: git worktree add ${worktreePath} ${branch}`,
      ].join('\n'),
    );
  });

  it('succeeds when the worktree and the branch are removed', async () => {
    expect(await removeWorktree(issue.number, removerWith())).toBe(true);
  });

  it('removes the classified worktree from the main copy', async () => {
    const remover = removerWith();

    await removeWorktree(issue.number, remover);

    expect(remover.remove).toHaveBeenCalledWith(issue.number, {
      path: worktreePath,
      branch,
      mainCopy,
    });
  });

  it('quotes a worktree path the shell would split in the restore command', async () => {
    const spaced = '/home/dev/my repo/yaawn-80';
    const remove = vi.fn((): WorktreeRemoval => ({
      kind: 'removed',
      worktree: spaced,
      branch,
    }));

    await removeWorktree(issue.number, removerWith({ remove }));

    expect(printed(log)).toContain(
      `restore with: git worktree add '${spaced}' ${branch}`,
    );
  });

  it("refuses with the classifier's reason when the worktree stays", async () => {
    const remover = removerWith({ toplevel: vi.fn(() => worktreePath) });

    expect(await removeWorktree(issue.number, remover)).toBe(false);
    expect(remover.remove).not.toHaveBeenCalled();
    expect(printed(log)).toMatch(
      /^FAIL this session runs inside #80's worktree/,
    );
  });

  it('refuses while a verification run is active for the issue', async () => {
    const remover = removerWith({ isRunActive: vi.fn(async () => true) });

    expect(await removeWorktree(issue.number, remover)).toBe(false);
    expect(remover.remove).not.toHaveBeenCalled();
    expect(printed(log)).toBe(
      `FAIL a verification run is still active for #80 — the worktree ${worktreePath} stays`,
    );
  });

  it('refuses while an agent session runs in the worktree', async () => {
    const remover = removerWith({
      agentSessions: vi.fn(async () => [agentSession]),
    });

    expect(await removeWorktree(issue.number, remover)).toBe(false);
    expect(remover.remove).not.toHaveBeenCalled();
    expect(printed(log)).toBe(
      `FAIL an agent session still runs in ${worktreePath} (pid 4242 claude) — the worktree stays`,
    );
  });

  it('refuses when the agent session scan cannot run', async () => {
    const agentSessions = vi.fn(async (): Promise<LeftoverSession[]> => {
      throw new Error('ps failed');
    });
    const remover = removerWith({ agentSessions });

    expect(await removeWorktree(issue.number, remover)).toBe(false);
    expect(remover.remove).not.toHaveBeenCalled();
  });

  it("scans only the issue's worktree for agent sessions", async () => {
    const remover = removerWith();

    await removeWorktree(issue.number, remover);

    expect(remover.agentSessions).toHaveBeenCalledWith(worktreePath);
  });

  it("fails with git's reason when the worktree is kept", async () => {
    const remove = vi.fn((): WorktreeRemoval => ({
      kind: 'worktree-kept',
      worktree: worktreePath,
      branch,
      reason: 'contains modified files',
    }));

    expect(await removeWorktree(issue.number, removerWith({ remove }))).toBe(
      false,
    );
    expect(printed(log)).toBe(
      `FAIL the worktree ${worktreePath} stays — contains modified files`,
    );
  });

  it('fails when the worktree is removed but the local branch stays', async () => {
    const remove = vi.fn((): WorktreeRemoval => ({
      kind: 'branch-kept',
      worktree: worktreePath,
      branch,
      reason: `the branch '${branch}' is not fully merged`,
    }));

    expect(await removeWorktree(issue.number, removerWith({ remove }))).toBe(
      false,
    );
    expect(printed(log)).toBe(
      `FAIL the worktree ${worktreePath} was removed, but the local branch ${branch} stays — the branch '${branch}' is not fully merged`,
    );
  });
});
