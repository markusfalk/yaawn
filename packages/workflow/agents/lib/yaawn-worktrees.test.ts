import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  type BareLayoutProject,
  bareLayoutProject,
  commitFile,
  gitIn,
  head,
  publishBranch,
} from './yaawn-bare-layout.fixture.js';
import { issueBranchQuery, prototypeLabel } from './yaawn-worktree-names.js';
import {
  listRemoteIssueBranches,
  openIssueBranch,
  resolveIssueWorktree,
  resolveIssueWorktreeByNumber,
} from './yaawn-worktrees.js';

// Issue #5 was renamed from "Old title" to "New title"; its branch keeps the
// old name.
const issue = 5;
const renamed = { title: 'New title', labels: [] };
const oldBranch = 'yaawn/5-old-title';

let scratch: string;
let previousCwd: string;
let layout: BareLayoutProject;

const oldFolder = (): string => path.join(layout.project, 'yaawn-5-old-title');
const checkOut = (branch: string, folder: string): void => {
  gitIn(layout.mainCopy, ['worktree', 'add', '-q', '-b', branch, folder]);
};
const createLocalBranch = (branch: string): void => {
  gitIn(layout.mainCopy, ['branch', '-q', branch]);
};
const makeRemoteUnreachable = (): void => {
  gitIn(layout.mainCopy, ['remote', 'set-url', 'origin', path.join(scratch, 'missing.git')]);
};

beforeEach(() => {
  scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'yaawn-resolver-')));
  previousCwd = process.cwd();
  layout = bareLayoutProject(scratch);
  process.chdir(layout.mainCopy);
});

afterEach(() => {
  process.chdir(previousCwd);
  rmSync(scratch, { recursive: true, force: true });
});

describe('resolveIssueWorktree', () => {
  it("finds a renamed issue's checkout under its old name", () => {
    checkOut(oldBranch, oldFolder());
    expect(resolveIssueWorktree(issue, renamed)).toEqual({
      kind: 'checkout',
      path: oldFolder(),
      branch: oldBranch,
      locked: false,
    });
  });

  it('opens a local branch without a worktree in a folder named after the branch', () => {
    createLocalBranch(oldBranch);
    expect(resolveIssueWorktree(issue, renamed)).toEqual({
      kind: 'open',
      path: oldFolder(),
      branch: oldBranch,
      remote: null,
    });
  });

  it('opens a branch that exists only on the remote', () => {
    publishBranch(layout.publisher, oldBranch);
    expect(resolveIssueWorktree(issue, renamed)).toEqual({
      kind: 'open',
      path: oldFolder(),
      branch: oldBranch,
      remote: 'origin',
    });
  });

  it('counts the same name locally and on the remote as one branch', () => {
    createLocalBranch(oldBranch);
    publishBranch(layout.publisher, oldBranch);
    expect(resolveIssueWorktree(issue, renamed)).toMatchObject({
      kind: 'open',
      branch: oldBranch,
      remote: null,
    });
  });

  it('stops on two distinct branches and names each with where it is', () => {
    checkOut(oldBranch, oldFolder());
    publishBranch(layout.publisher, 'yaawn/5-new-title');
    expect(resolveIssueWorktree(issue, renamed)).toMatchObject({
      kind: 'ambiguous',
      reason: `#5 has more than one branch — ${oldBranch} (worktree ${oldFolder()}), yaawn/5-new-title (on origin only)`,
      fix: 'keep one, then rerun',
    });
  });

  it("finds a prototype's branch under the prototype prefix and folder", () => {
    publishBranch(layout.publisher, 'prototype/yaawn-5-old-title');
    expect(
      resolveIssueWorktree(issue, { title: 'New title', labels: [prototypeLabel] }),
    ).toMatchObject({
      kind: 'open',
      path: path.join(layout.project, 'prototype', 'yaawn-5-old-title'),
      branch: 'prototype/yaawn-5-old-title',
    });
  });

  it('ignores a branch whose slug is not lowercase letters, digits, and dashes', () => {
    createLocalBranch('yaawn/5-Old_Title');
    expect(resolveIssueWorktree(issue, renamed)).toMatchObject({ kind: 'none' });
  });

  it("ignores a branch of an issue whose number starts with the issue's", () => {
    createLocalBranch('yaawn/51-other');
    expect(resolveIssueWorktree(issue, renamed)).toMatchObject({ kind: 'none' });
  });

  it('never matches a slugless yaawn/<n> unless the title derives it', () => {
    createLocalBranch('yaawn/5');
    expect(resolveIssueWorktree(issue, renamed)).toMatchObject({ kind: 'none' });
  });

  it('matches the slugless yaawn/<n> a title without a slug derives', () => {
    createLocalBranch('yaawn/5');
    expect(resolveIssueWorktree(issue, { title: '!!!', labels: [] })).toMatchObject({
      kind: 'open',
      path: path.join(layout.project, 'yaawn-5'),
      branch: 'yaawn/5',
    });
  });

  it('returns the title-derived path and branch when no branch exists', () => {
    expect(resolveIssueWorktree(issue, renamed)).toEqual({
      kind: 'none',
      path: path.join(layout.project, 'yaawn-5-new-title'),
      branch: 'yaawn/5-new-title',
    });
  });

  it('fails with the reason when the remote cannot be reached', () => {
    makeRemoteUnreachable();
    expect(resolveIssueWorktree(issue, renamed)).toMatchObject({
      kind: 'fail',
      reason: expect.stringContaining('could not list the issue branches on origin'),
    });
  });

  it('fails without pruning when the checkout folder is missing', () => {
    checkOut(oldBranch, oldFolder());
    rmSync(oldFolder(), { recursive: true, force: true });
    expect(resolveIssueWorktree(issue, renamed)).toEqual({
      kind: 'fail',
      reason: `the worktree ${oldFolder()} of ${oldBranch} is missing`,
      fix: 'restore it or run `git worktree prune`, then rerun',
    });
  });

  it("fails when the found branch's folder is taken by something else", () => {
    createLocalBranch(oldBranch);
    mkdirSync(oldFolder());
    expect(resolveIssueWorktree(issue, renamed)).toEqual({
      kind: 'fail',
      reason: `the folder ${oldFolder()} for ${oldBranch} exists but is not its worktree`,
      fix: 'move the folder away, then rerun',
    });
  });

  it('uses a pre-fetched remote listing instead of asking the remote', () => {
    makeRemoteUnreachable();
    const remoteListing = {
      kind: 'listed' as const,
      remote: 'origin',
      branches: [oldBranch, 'yaawn/7-another-issue'],
    };
    expect(resolveIssueWorktree(issue, renamed, { remoteListing })).toMatchObject({
      kind: 'open',
      branch: oldBranch,
      remote: 'origin',
    });
  });
});

describe('resolveIssueWorktreeByNumber', () => {
  it('finds a prototype checkout without knowing the labels', () => {
    const folder = path.join(layout.project, 'prototype', 'yaawn-5-old-title');
    checkOut('prototype/yaawn-5-old-title', folder);
    expect(resolveIssueWorktreeByNumber(issue)).toMatchObject({
      kind: 'checkout',
      path: folder,
    });
  });

  it('counts a hit under each prefix as two branches', () => {
    createLocalBranch(oldBranch);
    publishBranch(layout.publisher, 'prototype/yaawn-5-old-title');
    expect(resolveIssueWorktreeByNumber(issue)).toMatchObject({
      kind: 'ambiguous',
      reason: `#5 has more than one branch — ${oldBranch} (local branch, no worktree), prototype/yaawn-5-old-title (on origin only)`,
    });
  });

  it('never matches a slugless yaawn/<n>', () => {
    createLocalBranch('yaawn/5');
    expect(resolveIssueWorktreeByNumber(issue)).toEqual({ kind: 'none' });
  });
});

describe('listRemoteIssueBranches', () => {
  it("lists every queried issue's branches with one listing", () => {
    publishBranch(layout.publisher, oldBranch);
    publishBranch(layout.publisher, 'yaawn/7-another-issue');
    publishBranch(layout.publisher, 'yaawn/8-not-queried');
    expect(
      listRemoteIssueBranches([issueBranchQuery(5, renamed), issueBranchQuery(7, renamed)]),
    ).toEqual({
      kind: 'listed',
      remote: 'origin',
      branches: [oldBranch, 'yaawn/7-another-issue'],
    });
  });
});

describe('openIssueBranch', () => {
  const foundOnOrigin = () => ({ path: oldFolder(), branch: oldBranch, remote: 'origin' });

  // The branch holds a commit the main copy's HEAD lacks, and the session
  // runs in a worktree whose branch has no upstream.
  const publishWorkFromLauncherWithoutUpstream = (): void => {
    commitFile(layout.publisher, 'work.md', 'work\n');
    publishBranch(layout.publisher, oldBranch);
    const launcher = path.join(layout.project, 'launcher');
    checkOut('launcher', launcher);
    process.chdir(launcher);
  };

  const deleteOnRemote = (branch: string): void => {
    gitIn(layout.publisher, ['push', '-q', 'origin', '--delete', branch]);
  };

  it("tracks a remote-only branch on the remote it was found on, not the session folder's upstream", () => {
    publishWorkFromLauncherWithoutUpstream();
    openIssueBranch(foundOnOrigin());
    expect(gitIn(oldFolder(), ['rev-parse', '--abbrev-ref', '@{upstream}']).trim()).toBe(
      `origin/${oldBranch}`,
    );
  });

  it("starts a remote-only branch at the remote's commit, not at HEAD", () => {
    publishWorkFromLauncherWithoutUpstream();
    openIssueBranch(foundOnOrigin());
    expect(head(oldFolder())).toBe(head(layout.publisher));
  });

  it('throws instead of starting from HEAD when the found remote branch is gone', () => {
    publishBranch(layout.publisher, oldBranch);
    deleteOnRemote(oldBranch);
    expect(() => openIssueBranch(foundOnOrigin())).toThrow(
      `could not fetch ${oldBranch} from origin`,
    );
  });

  it('creates no worktree when the found remote branch is gone', () => {
    publishBranch(layout.publisher, oldBranch);
    deleteOnRemote(oldBranch);
    try {
      openIssueBranch(foundOnOrigin());
    } catch {
      // The throw itself is covered above.
    }
    expect(existsSync(oldFolder())).toBe(false);
  });

  it('throws instead of starting from HEAD when the found local branch is gone', () => {
    expect(() => openIssueBranch({ path: oldFolder(), branch: oldBranch, remote: null })).toThrow(
      `the local branch ${oldBranch} is gone`,
    );
  });

  it('checks out a found local branch under its own name', () => {
    createLocalBranch(oldBranch);
    openIssueBranch({ path: oldFolder(), branch: oldBranch, remote: null });
    expect(gitIn(oldFolder(), ['branch', '--show-current']).trim()).toBe(oldBranch);
  });
});
