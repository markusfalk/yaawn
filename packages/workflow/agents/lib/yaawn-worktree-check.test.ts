import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  type BareLayoutProject,
  bareLayoutProject,
  gitIn,
  publishBranch,
} from './yaawn-bare-layout.fixture.js';
import {
  type WorktreeLayout,
  checkWorktree,
  classifyWorktree,
} from './yaawn-worktree-check.js';
import { ensureWorktree } from './yaawn-worktrees.js';

const mainCopy = '/home/dev/repo/main';

const ownWorktree = '/home/dev/repo/yaawn-25-move-worktree-creation-inside-project';

const ownBranch = 'yaawn/25-move-worktree-creation-inside-project';

const layout = (overrides: Partial<WorktreeLayout>): WorktreeLayout => ({
  issue: 25,
  resolution: { kind: 'checkout', path: ownWorktree, branch: ownBranch, locked: false },
  mainCopy,
  mainCopyUsable: true,
  ...overrides,
});

describe('classifyWorktree with a checkout', () => {
  it('is ok wherever the session runs', () => {
    expect(classifyWorktree(layout({})).status).toBe('ok');
  });

  it("resolves the issue's worktree as the path", () => {
    expect(classifyWorktree(layout({})).path).toBe(ownWorktree);
  });

  it("names the issue's worktree in the message", () => {
    expect(classifyWorktree(layout({})).message).toBe(
      `verifying in the issue's worktree ${ownWorktree}`,
    );
  });

  it("fails when the issue's worktree is locked", () => {
    const locked = layout({
      resolution: { kind: 'checkout', path: ownWorktree, branch: ownBranch, locked: true },
    });
    expect(classifyWorktree(locked).message).toBe(
      `#25's worktree ${ownWorktree} is locked — unlock it with \`git worktree unlock\` first`,
    );
  });

  it('resolves no path when it fails', () => {
    const locked = layout({
      resolution: { kind: 'checkout', path: ownWorktree, branch: ownBranch, locked: true },
    });
    expect(classifyWorktree(locked).path).toBeNull();
  });
});

describe('classifyWorktree with a branch to open', () => {
  const toOpen = layout({
    resolution: { kind: 'open', path: ownWorktree, branch: ownBranch, remote: 'origin' },
  });

  it('asks the caller to open the branch at its folder', () => {
    expect(classifyWorktree(toOpen)).toMatchObject({
      status: 'open',
      path: ownWorktree,
      branch: ownBranch,
      remote: 'origin',
    });
  });

  it('names the worktree and the branch it opens', () => {
    expect(classifyWorktree(toOpen).message).toBe(
      `verifying in the issue's worktree ${ownWorktree}, opened from its branch ${ownBranch}`,
    );
  });
});

describe('classifyWorktree when the resolver stops', () => {
  const stopped = layout({
    resolution: {
      kind: 'fail',
      reason: `the worktree ${ownWorktree} of ${ownBranch} is missing`,
      fix: 'restore it or run `git worktree prune`, then rerun',
    },
  });

  it('fails', () => {
    expect(classifyWorktree(stopped).status).toBe('fail');
  });

  it("states the resolver's reason and fix", () => {
    expect(classifyWorktree(stopped).message).toBe(
      `the worktree ${ownWorktree} of ${ownBranch} is missing; restore it or run \`git worktree prune\`, then rerun`,
    );
  });
});

describe('classifyWorktree without a branch', () => {
  const withoutBranch = (overrides: Partial<WorktreeLayout> = {}): WorktreeLayout =>
    layout({ resolution: { kind: 'none' }, ...overrides });

  it('warns', () => {
    expect(classifyWorktree(withoutBranch()).status).toBe('warn');
  });

  it('resolves the main copy as the path', () => {
    expect(classifyWorktree(withoutBranch()).path).toBe(mainCopy);
  });

  it('explains that the main copy is verified', () => {
    expect(classifyWorktree(withoutBranch()).message).toBe(
      '#25 has no git worktree of its own — verifying the main copy',
    );
  });

  it('fails when the main copy is missing', () => {
    expect(classifyWorktree(withoutBranch({ mainCopyUsable: false })).status).toBe('fail');
  });

  it('names the missing main copy when failing', () => {
    expect(classifyWorktree(withoutBranch({ mainCopyUsable: false })).message).toContain(
      mainCopy,
    );
  });
});

// Issue #5 was renamed from "Old title" to "New title"; its branch keeps the
// old name.
describe('checkWorktree after a rename', () => {
  let scratch: string;
  let previousCwd: string;
  let project: BareLayoutProject;

  const oldBranch = 'yaawn/5-old-title';
  const oldFolder = (): string => path.join(project.project, 'yaawn-5-old-title');

  beforeEach(() => {
    scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'yaawn-worktree-check-')));
    previousCwd = process.cwd();
    project = bareLayoutProject(scratch);
    process.chdir(project.mainCopy);
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(scratch, { recursive: true, force: true });
  });

  it('opens the old branch that exists only on the remote under its own name', () => {
    publishBranch(project.publisher, oldBranch);
    expect(checkWorktree(5, [], 'New title')).toMatchObject({
      status: 'open',
      path: oldFolder(),
      branch: oldBranch,
      remote: 'origin',
    });
  });

  it('verifies in the opened worktree once the old branch is opened', () => {
    publishBranch(project.publisher, oldBranch);
    ensureWorktree(oldFolder(), oldBranch);
    expect(checkWorktree(5, [], 'New title')).toMatchObject({
      status: 'ok',
      path: oldFolder(),
    });
  });

  it('verifies in the old checkout', () => {
    gitIn(project.mainCopy, ['worktree', 'add', '-q', '-b', oldBranch, oldFolder()]);
    expect(checkWorktree(5, [], 'New title')).toMatchObject({
      status: 'ok',
      path: oldFolder(),
    });
  });

  it('fails on two branches and names both', () => {
    gitIn(project.mainCopy, ['worktree', 'add', '-q', '-b', oldBranch, oldFolder()]);
    publishBranch(project.publisher, 'yaawn/5-new-title');
    expect(checkWorktree(5, [], 'New title')).toEqual({
      status: 'fail',
      path: null,
      message: `#5 has more than one branch — ${oldBranch} (worktree ${oldFolder()}), yaawn/5-new-title (on origin only); keep one, then rerun`,
    });
  });

  it('finds the old branch by number alone when no title is given', () => {
    publishBranch(project.publisher, oldBranch);
    expect(checkWorktree(5)).toMatchObject({ status: 'open', branch: oldBranch });
  });
});
