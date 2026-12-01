import { describe, expect, it } from 'vitest';
import {
  type WorktreeLayout,
  classifyWorktree,
} from './yaawn-worktree-check.js';

const projectRoot = '/home/dev/repo';

const mainCopy = '/home/dev/repo/main';

const ownWorktree = '/home/dev/repo/yaawn-25-move-worktree-creation-inside-project';

const otherWorktree = '/home/dev/repo/yaawn-7-other-issue';

const layout = (overrides: Partial<WorktreeLayout>): WorktreeLayout => ({
  issue: 25,
  mainCopy,
  registered: [projectRoot, mainCopy, ownWorktree, otherWorktree],
  ownWorktree,
  ...overrides,
});

describe('classifyWorktree with an own worktree', () => {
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

  it('matches the registered worktree despite a trailing slash', () => {
    expect(classifyWorktree(layout({ ownWorktree: `${ownWorktree}/` })).status).toBe('ok');
  });

  it("fails when the issue's worktree is locked", () => {
    expect(classifyWorktree(layout({ locked: [ownWorktree] })).status).toBe('fail');
  });

  it("explains that the issue's worktree is locked", () => {
    expect(classifyWorktree(layout({ locked: [ownWorktree] })).message).toContain('is locked');
  });

  it("fails when the issue's worktree is stale", () => {
    expect(classifyWorktree(layout({ stale: [ownWorktree] })).status).toBe('fail');
  });

  it("explains that the issue's worktree is stale", () => {
    expect(classifyWorktree(layout({ stale: [ownWorktree] })).message).toContain('is stale');
  });

  it('resolves no path when it fails', () => {
    expect(classifyWorktree(layout({ stale: [ownWorktree] })).path).toBeNull();
  });

  it('ignores another worktree being locked', () => {
    expect(classifyWorktree(layout({ locked: [otherWorktree] })).status).toBe('ok');
  });
});

describe('classifyWorktree without an own worktree', () => {
  const withoutOwn = (overrides: Partial<WorktreeLayout> = {}): WorktreeLayout =>
    layout({ registered: [projectRoot, mainCopy, otherWorktree], ownWorktree: null, ...overrides });

  it('warns', () => {
    expect(classifyWorktree(withoutOwn()).status).toBe('warn');
  });

  it('resolves the main copy as the path', () => {
    expect(classifyWorktree(withoutOwn()).path).toBe(mainCopy);
  });

  it('explains that the main copy is verified', () => {
    expect(classifyWorktree(withoutOwn()).message).toBe(
      '#25 has no git worktree of its own — verifying the main copy',
    );
  });

  it('falls back to the main copy when the own worktree is not registered', () => {
    expect(classifyWorktree(withoutOwn({ ownWorktree })).path).toBe(mainCopy);
  });

  it('fails when the main copy is not a registered worktree', () => {
    expect(classifyWorktree(withoutOwn({ registered: [projectRoot, otherWorktree] })).status).toBe('fail');
  });

  it('fails when the main copy is stale', () => {
    expect(classifyWorktree(withoutOwn({ stale: [mainCopy] })).status).toBe('fail');
  });

  it('names the missing main copy when failing', () => {
    expect(classifyWorktree(withoutOwn({ stale: [mainCopy] })).message).toContain(mainCopy);
  });
});
