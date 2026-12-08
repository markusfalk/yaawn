import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type BareLayoutProject,
  bareLayoutProject,
  commitFile,
  gitIn,
  head,
  publishBranch,
  publishCommit,
  status,
} from '../../../lib/yaawn-bare-layout.fixture.js';
import {
  ChangesNotPutBack,
  type ConflictResolver,
} from '../../../lib/yaawn-worktree-update.js';
import type { ActiveRun } from './active-runs.js';
import {
  type ConflictSettler,
  type IssueFacts,
  ensureIssueWorktree,
  runIssueWorktree,
} from './issue-worktree.js';

const issue = 170;
const factsOf = async (): Promise<IssueFacts> => ({
  title: 'Update the worktree',
  labels: [],
});

const noActiveRuns = async (): Promise<ActiveRun[]> => [];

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
let layout: BareLayoutProject;

beforeEach(() => {
  scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'yaawn-issue-worktree-')));
  previousCwd = process.cwd();
  layout = bareLayoutProject(scratch);
  process.chdir(layout.mainCopy);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  process.chdir(previousCwd);
  rmSync(scratch, { recursive: true, force: true });
});

const contains = (repo: string, commit: string): boolean => {
  try {
    gitIn(repo, ['merge-base', '--is-ancestor', commit, 'HEAD']);
    return true;
  } catch {
    return false;
  }
};

const printed = (): string[] =>
  vi.mocked(console.log).mock.calls.map((call) => String(call[0]));

const errors = (): string[] =>
  vi.mocked(console.error).mock.calls.map((call) => String(call[0]));

const notePath = (worktree: string): string =>
  path.join(
    gitIn(worktree, ['rev-parse', '--absolute-git-dir']).trim(),
    'yaawn-main-update.json',
  );

const parentCount = (worktree: string): number =>
  gitIn(worktree, ['log', '-1', '--format=%P']).trim().split(' ').length;

// The issue branch and the remote main both change README.md.
const clashWithMain = (worktree: string): void => {
  commitFile(worktree, 'README.md', 'own\n');
  commitFile(layout.publisher, 'README.md', 'main\n');
  gitIn(layout.publisher, ['push', '-q', 'origin', 'main']);
};

const settling =
  (worktree: string, report: string): ConflictResolver =>
  async (_files, reportPath) => {
    writeFileSync(path.join(worktree, 'README.md'), 'own\nmain\n');
    writeFileSync(reportPath, report);
  };

// A session that changed an ignored file it could not put back.
const leavingChanges: ConflictResolver = async () => {
  throw new ChangesNotPutBack('ignored files not put back: .env');
};

const makeRemoteUnreachable = (): void => {
  gitIn(layout.mainCopy, ['remote', 'set-url', 'origin', path.join(scratch, 'missing.git')]);
};

// A real merge of a local commit stopped on a clash in README.md.
const leaveMergeInProgress = (worktree: string): void => {
  commitFile(worktree, 'README.md', 'side\n');
  const side = head(worktree);
  gitIn(worktree, ['reset', '-q', '--hard', 'HEAD~1']);
  commitFile(worktree, 'README.md', 'own\n');
  try {
    gitIn(worktree, ['merge', '--no-edit', side]);
  } catch {
    // The clash stops the merge; MERGE_HEAD stays.
  }
};

const mergeInProgress = (worktree: string): boolean => {
  try {
    gitIn(worktree, ['rev-parse', '-q', '--verify', 'MERGE_HEAD']);
    return true;
  } catch {
    return false;
  }
};

const runBehind = 'the run brings main in again before verification';

const unreachableLookup =
  /^FAIL could not list the issue branches on origin — remote unreachable: \S.*; check the network connection and the remote, then rerun$/;

const usage =
  'usage: issue-worktree.ts <issue> [--update --step <design|document|implement> [--unattended]]';

const subjects = (worktree: string): string[] =>
  gitIn(worktree, ['log', '--format=%s']).trim().split('\n');

describe('issue-worktree.ts --update', { timeout: 30_000 }, () => {
  it('merges the moved remote main into a worktree with own commits and prints only its path', async () => {
    const worktree = await ensureIssueWorktree(issue, factsOf);
    commitFile(worktree, 'own.md', 'own work\n');
    const own = head(worktree);
    publishCommit(layout.publisher, 'news.md');
    const latestMain = head(layout.publisher);

    const exitCode = await runIssueWorktree([String(issue), '--update', '--step', 'design'], {
      factsOf,
      settlerOf: idleSettler,
      activeRunsOf: noActiveRuns,
    });

    expect(exitCode).toBe(0);
    expect(contains(worktree, latestMain)).toBe(true);
    expect(contains(worktree, own)).toBe(true);
    expect(printed()).toEqual([`worktree: ${worktree}`]);
    expect(vi.mocked(console.error)).not.toHaveBeenCalled();
  });

  it('commits uncommitted work as the work of the step that runs the update', async () => {
    const worktree = await ensureIssueWorktree(issue, factsOf);
    writeFileSync(path.join(worktree, 'draft.md'), 'draft\n');
    publishCommit(layout.publisher, 'news.md');

    await runIssueWorktree([String(issue), '--update', '--step', 'document'], {
      factsOf,
      settlerOf: idleSettler,
      activeRunsOf: noActiveRuns,
    });

    expect(subjects(worktree)).toContain(
      `chore(yaawn): document work before merging main for #${issue}`,
    );
  });
});

describe('issue-worktree.ts --update (attended)', { timeout: 30_000 }, () => {
  it('settles a clash, prints only the worktree path, and keeps the note', async () => {
    const worktree = await ensureIssueWorktree(issue, factsOf);
    clashWithMain(worktree);
    const latestMain = head(layout.publisher);

    const exitCode = await runIssueWorktree([String(issue), '--update', '--step', 'design'], {
      factsOf,
      settlerOf: settlerWith(settling(worktree, 'README.md: kept both lines\n')),
      activeRunsOf: noActiveRuns,
    });

    expect([
      exitCode,
      printed(),
      contains(worktree, latestMain),
      parentCount(worktree),
      existsSync(notePath(worktree)),
    ]).toEqual([0, [`worktree: ${worktree}`], true, 2, true]);
  });

  it('fails an unsettled clash and leaves the worktree as it was', async () => {
    const worktree = await ensureIssueWorktree(issue, factsOf);
    clashWithMain(worktree);
    const before = head(worktree);

    const exitCode = await runIssueWorktree([String(issue), '--update', '--step', 'design'], {
      factsOf,
      settlerOf: idleSettler,
      activeRunsOf: noActiveRuns,
    });

    expect([exitCode, printed(), head(worktree)]).toEqual([
      1,
      [
        `worktree: ${worktree}`,
        'FAIL main not merged — clash in README.md: conflict markers left in README.md; worktree left as it was',
      ],
      before,
    ]);
  });

  it('fails a clash whose session left changes and says the worktree was not restored', async () => {
    const worktree = await ensureIssueWorktree(issue, factsOf);
    clashWithMain(worktree);

    const exitCode = await runIssueWorktree([String(issue), '--update', '--step', 'design'], {
      factsOf,
      settlerOf: settlerWith(leavingChanges),
      activeRunsOf: noActiveRuns,
    });

    expect([exitCode, printed()]).toEqual([
      1,
      [
        `worktree: ${worktree}`,
        `FAIL main not merged — clash in README.md: conflict session failed: ignored files not put back: .env; worktree NOT restored — check ${worktree} (merge or partial edits may remain)`,
      ],
    ]);
  });

  // The branch lookup asks the remote before the update, so an unreachable
  // remote stops the step before anything changes.
  it('fails an unreachable remote and leaves the worktree as it was', async () => {
    const worktree = await ensureIssueWorktree(issue, factsOf);
    publishCommit(layout.publisher, 'news.md');
    makeRemoteUnreachable();
    const before = head(worktree);

    const exitCode = await runIssueWorktree([String(issue), '--update', '--step', 'design'], {
      factsOf,
      settlerOf: idleSettler,
      activeRunsOf: noActiveRuns,
    });

    expect([exitCode, printed().length, head(worktree)]).toEqual([1, 1, before]);
    expect(printed()[0]).toMatch(unreachableLookup);
  });

  it('fails a worktree with a merge in progress, names it, and changes nothing', async () => {
    const worktree = await ensureIssueWorktree(issue, factsOf);
    leaveMergeInProgress(worktree);
    publishCommit(layout.publisher, 'news.md');
    const before = [head(worktree), status(worktree)];

    const exitCode = await runIssueWorktree([String(issue), '--update', '--step', 'design'], {
      factsOf,
      settlerOf: idleSettler,
      activeRunsOf: noActiveRuns,
    });

    expect([exitCode, printed(), [head(worktree), status(worktree)], mergeInProgress(worktree)]).toEqual([
      1,
      [
        `worktree: ${worktree}`,
        'FAIL main not merged — a merge is in progress; worktree left as it was',
      ],
      before,
      true,
    ]);
  });

  it('fails while an overnight run is active on the issue and merges nothing', async () => {
    const worktree = await ensureIssueWorktree(issue, factsOf);
    publishCommit(layout.publisher, 'news.md');
    const before = head(worktree);

    const exitCode = await runIssueWorktree([String(issue), '--update', '--step', 'design'], {
      factsOf,
      settlerOf: idleSettler,
      activeRunsOf: async () => [{ pid: 4242, tokens: ['170'] }],
    });

    expect([exitCode, printed(), head(worktree)]).toEqual([
      1,
      [`worktree: ${worktree}`, 'FAIL overnight run already active for #170'],
      before,
    ]);
  });

  it('fails closed when the active runs cannot be checked', async () => {
    const worktree = await ensureIssueWorktree(issue, factsOf);
    publishCommit(layout.publisher, 'news.md');
    const before = head(worktree);

    const exitCode = await runIssueWorktree([String(issue), '--update', '--step', 'design'], {
      factsOf,
      settlerOf: idleSettler,
      activeRunsOf: async () => {
        throw new Error('pgrep missing');
      },
    });

    expect([exitCode, printed(), head(worktree)]).toEqual([
      1,
      [`worktree: ${worktree}`, 'FAIL could not check for active overnight runs'],
      before,
    ]);
  });
});

describe('issue-worktree.ts --update --unattended', { timeout: 30_000 }, () => {
  it('prints one line per settled file and removes the note', async () => {
    const worktree = await ensureIssueWorktree(issue, factsOf);
    clashWithMain(worktree);
    const latestMain = head(layout.publisher);

    const exitCode = await runIssueWorktree([String(issue), '--update', '--step', 'implement', '--unattended'], {
      factsOf,
      settlerOf: settlerWith(settling(worktree, 'README.md: kept both lines\n')),
      activeRunsOf: noActiveRuns,
    });

    expect([
      exitCode,
      printed(),
      contains(worktree, latestMain),
      existsSync(notePath(worktree)),
    ]).toEqual([
      0,
      [`worktree: ${worktree}`, 'main: README.md — kept both lines'],
      true,
      false,
    ]);
  });

  // The lane-start update reports the FAIL line as `main: still behind`,
  // and the lane starts on its old base.
  it('fails an unreachable remote before the update and leaves the worktree as it was', async () => {
    const worktree = await ensureIssueWorktree(issue, factsOf);
    publishCommit(layout.publisher, 'news.md');
    makeRemoteUnreachable();
    const before = head(worktree);

    const exitCode = await runIssueWorktree([String(issue), '--update', '--step', 'implement', '--unattended'], {
      factsOf,
      settlerOf: idleSettler,
      activeRunsOf: noActiveRuns,
    });

    expect([exitCode, printed().length, head(worktree)]).toEqual([1, 1, before]);
    expect(printed()[0]).toMatch(unreachableLookup);
  });

  it('exits 2 on an unsettled clash and leaves the worktree as it was', async () => {
    const worktree = await ensureIssueWorktree(issue, factsOf);
    clashWithMain(worktree);
    const before = head(worktree);

    const exitCode = await runIssueWorktree([String(issue), '--update', '--step', 'implement', '--unattended'], {
      factsOf,
      settlerOf: idleSettler,
      activeRunsOf: noActiveRuns,
    });

    expect([exitCode, printed(), head(worktree), readFileSync(path.join(worktree, 'README.md'), 'utf-8')]).toEqual([
      2,
      [
        `worktree: ${worktree}`,
        `main: still behind origin/main — clash in README.md: conflict markers left in README.md; ${runBehind}`,
      ],
      before,
      'own\n',
    ]);
  });

  it('exits 2 on a clash whose session left changes and says the worktree was not restored', async () => {
    const worktree = await ensureIssueWorktree(issue, factsOf);
    clashWithMain(worktree);

    const exitCode = await runIssueWorktree([String(issue), '--update', '--step', 'implement', '--unattended'], {
      factsOf,
      settlerOf: settlerWith(leavingChanges),
      activeRunsOf: noActiveRuns,
    });

    expect([exitCode, printed()]).toEqual([
      2,
      [
        `worktree: ${worktree}`,
        `main: still behind origin/main — worktree NOT restored — check the issue's worktree (merge or partial edits may remain); clash in README.md: conflict session failed: ignored files not put back: .env; ${runBehind}`,
      ],
    ]);
  });

  it('aborts a merge an earlier run left in progress, then merges main', async () => {
    const worktree = await ensureIssueWorktree(issue, factsOf);
    leaveMergeInProgress(worktree);
    publishCommit(layout.publisher, 'news.md');
    const latestMain = head(layout.publisher);

    const exitCode = await runIssueWorktree([String(issue), '--update', '--step', 'implement', '--unattended'], {
      factsOf,
      settlerOf: idleSettler,
      activeRunsOf: noActiveRuns,
    });

    expect([exitCode, printed(), mergeInProgress(worktree), contains(worktree, latestMain)]).toEqual([
      0,
      [`worktree: ${worktree}`],
      false,
      true,
    ]);
  });

  it('does not check for active overnight runs, since the launcher is one', async () => {
    await ensureIssueWorktree(issue, factsOf);
    const activeRunsOf = vi.fn(async (): Promise<ActiveRun[]> => [
      { pid: 4242, tokens: ['170'] },
    ]);

    const exitCode = await runIssueWorktree([String(issue), '--update', '--step', 'implement', '--unattended'], {
      factsOf,
      settlerOf: idleSettler,
      activeRunsOf,
    });

    expect([exitCode, activeRunsOf.mock.calls.length]).toEqual([0, 0]);
  });
});

describe('issue-worktree.ts arguments', () => {
  it('refuses --unattended without --update', async () => {
    const exitCode = await runIssueWorktree([String(issue), '--unattended'], {
      factsOf,
      settlerOf: idleSettler,
      activeRunsOf: noActiveRuns,
    });

    expect([exitCode, errors(), printed()]).toEqual([1, [usage], []]);
  });

  it.each([
    ['--update without --step', ['--update']],
    ['--update --unattended without --step', ['--update', '--unattended']],
    ['--step without a step name', ['--update', '--step']],
    ['a step name outside the known steps', ['--update', '--step', 'pending']],
    ['a step name that is not a plain word', ['--update', '--step', 'design\nx']],
    ['a flag in place of the step name', ['--update', '--step', '--unattended']],
    ['a second --step', ['--update', '--step', 'design', '--step', 'document']],
    ['--step without --update', ['--step', 'design']],
  ])('refuses %s and touches nothing', async (_case, flags) => {
    const exitCode = await runIssueWorktree([String(issue), ...flags], {
      factsOf,
      settlerOf: idleSettler,
      activeRunsOf: noActiveRuns,
    });

    expect([exitCode, errors(), printed()]).toEqual([1, [usage], []]);
  });

  it('takes --step before --update', async () => {
    const exitCode = await runIssueWorktree(
      [String(issue), '--step', 'implement', '--unattended', '--update'],
      { factsOf, settlerOf: idleSettler, activeRunsOf: noActiveRuns },
    );

    expect([exitCode, errors()]).toEqual([0, []]);
  });
});

// The issue was worked on as `Old name`; its title now slugs to
// `update-the-worktree`.
const oldBranch = `yaawn/${issue}-old-name`;

const runPathOnly = (): Promise<number> =>
  runIssueWorktree([String(issue)], {
    factsOf,
    settlerOf: idleSettler,
    activeRunsOf: noActiveRuns,
  });

describe('issue-worktree.ts after a rename', { timeout: 30_000 }, () => {
  it("opens the old branch that exists only on the remote under the branch's own name", async () => {
    publishBranch(layout.publisher, oldBranch);

    await runPathOnly();

    expect(printed()).toEqual([`worktree: ${path.join(layout.project, `yaawn-${issue}-old-name`)}`]);
  });

  it('checks out the remote-only old branch as a branch that tracks it', async () => {
    publishBranch(layout.publisher, oldBranch);

    await runPathOnly();

    expect(gitIn(layout.mainCopy, ['rev-parse', '--abbrev-ref', `${oldBranch}@{upstream}`]).trim()).toBe(
      `origin/${oldBranch}`,
    );
  });

  it("opens the old branch that exists only locally under the branch's own name", async () => {
    gitIn(layout.mainCopy, ['branch', '-q', oldBranch]);

    await runPathOnly();

    expect(printed()).toEqual([`worktree: ${path.join(layout.project, `yaawn-${issue}-old-name`)}`]);
  });

  it('fails with every branch named when the old branch sits next to a second one', async () => {
    gitIn(layout.mainCopy, ['branch', '-q', oldBranch]);
    publishBranch(layout.publisher, `yaawn/${issue}-other-name`);

    const exitCode = await runPathOnly();

    expect([exitCode, printed()]).toEqual([
      1,
      [
        `FAIL #${issue} has more than one branch — ${oldBranch} (local branch, no worktree), yaawn/${issue}-other-name (on origin only); keep one, then rerun`,
      ],
    ]);
  });

  it('creates no worktree when the issue has two branches', async () => {
    gitIn(layout.mainCopy, ['branch', '-q', oldBranch]);
    publishBranch(layout.publisher, `yaawn/${issue}-other-name`);

    await runPathOnly();

    expect(gitIn(layout.mainCopy, ['worktree', 'list', '--porcelain'])).not.toContain(`yaawn-${issue}-`);
  });
});
