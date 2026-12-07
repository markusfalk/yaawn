import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  changedFiles,
  type DiffFile,
  isSafePath,
  packDiffChunks,
  reviewBase,
  snapshotFingerprint,
  snapshotsMatch,
  treeSnapshot,
  UnlistableFilesError,
} from './review-diff.js';

const file = (filePath: string, size: number): DiffFile => ({
  path: filePath,
  size,
});

describe('packDiffChunks', () => {
  it('returns no chunks for an empty diff', () => {
    expect(packDiffChunks([])).toEqual([]);
  });

  it('packs files greedily in path order up to the limit', () => {
    expect(
      packDiffChunks([file('c.ts', 30), file('a.ts', 40), file('b.ts', 50)], 100),
    ).toEqual([[file('a.ts', 40), file('b.ts', 50)], [file('c.ts', 30)]]);
  });

  it('fills a chunk up to exactly the limit', () => {
    expect(packDiffChunks([file('a.ts', 50), file('b.ts', 50)], 100)).toEqual([
      [file('a.ts', 50), file('b.ts', 50)],
    ]);
  });

  it('gives a file larger than the limit a chunk of its own', () => {
    expect(
      packDiffChunks(
        [file('a.ts', 30), file('b.ts', 250), file('c.ts', 20)],
        100,
      ),
    ).toEqual([[file('a.ts', 30)], [file('b.ts', 250)], [file('c.ts', 20)]]);
  });

  it('keeps a single oversized file as one chunk', () => {
    expect(packDiffChunks([file('big.ts', 500_000)])).toEqual([
      [file('big.ts', 500_000)],
    ]);
  });

  it('uses a limit of about 100 KB by default', () => {
    expect(
      packDiffChunks([file('a.ts', 60 * 1024), file('b.ts', 60 * 1024)]),
    ).toHaveLength(2);
    expect(
      packDiffChunks([file('a.ts', 50 * 1024), file('b.ts', 50 * 1024)]),
    ).toHaveLength(1);
  });

  it('packs the same files the same way regardless of input order', () => {
    const files = [
      file('src/b.ts', 70),
      file('docs/a.md', 20),
      file('src/a.ts', 40),
      file('README.md', 10),
    ];

    expect(packDiffChunks([...files].reverse(), 100)).toEqual(
      packDiffChunks(files, 100),
    );
  });

  it('leaves the input untouched', () => {
    const files = [file('b.ts', 10), file('a.ts', 10)];

    packDiffChunks(files, 100);

    expect(files).toEqual([file('b.ts', 10), file('a.ts', 10)]);
  });
});

const thrownBy = (action: () => unknown): unknown => {
  try {
    action();
  } catch (error) {
    return error;
  }
  throw new Error('expected the action to throw');
};

describe('isSafePath', () => {
  it.each([
    'app/(shell)/page.tsx',
    'app/[locale]/page.tsx',
    'app/[[...slug]]/page.tsx',
    'app/(.)photo/page.tsx',
  ])('accepts the Next.js route path %j', (filePath) => {
    expect(isSafePath(filePath)).toBe(true);
  });

  it.each([
    ['a space', 'src/my file.ts'],
    ['a dollar sign', 'src/$x.ts'],
    ['a backtick', 'src/a`b.ts'],
    ['a newline', 'src/a\nb.ts'],
    ['an angle-bracket placeholder', 'src/<x>.ts'],
    ['a leading dash', '-rf.ts'],
    ['a ".." segment', 'src/../secret.ts'],
  ])('rejects a path with %s', (_reason, filePath) => {
    expect(isSafePath(filePath)).toBe(false);
  });
});

const git = (...args: string[]): void => {
  execFileSync('git', args, { stdio: 'ignore' });
};

const write = (filePath: string, content: string): void => {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, content);
};

const commitAll = (): void => {
  git('add', '.');
  git(
    '-c', 'user.name=yaawn',
    '-c', 'user.email=yaawn@example.invalid',
    '-c', 'commit.gpgsign=false',
    'commit', '-q', '-m', 'init',
  );
};

const useTemporaryRepository = (
  directoryPrefix: string,
  extraFiles: Record<string, string> = {},
): void => {
  let dir: string;
  let previousCwd: string;

  beforeEach(() => {
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), directoryPrefix));
    process.chdir(dir);
    git('init', '-q');
    write('src/app.ts', 'export const app = 1;\n');
    write('.yaawn/metrics/runs/yaawn-9.jsonl', '{}\n');
    for (const [filePath, content] of Object.entries(extraFiles)) {
      write(filePath, content);
    }
    commitAll();
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });
};

describe('changedFiles', () => {
  useTemporaryRepository('yaawn-review-diff-');

  it('skips a changed metrics run log but still collects a changed source file', () => {
    write('.yaawn/metrics/runs/yaawn-9.jsonl', '{}\n{}\n');

    expect(changedFiles()).toEqual([]);

    write('src/app.ts', 'export const app = 2;\n');

    expect(changedFiles().map((file) => file.path)).toEqual(['src/app.ts']);
  });

  it('skips every nested metrics path, tracked or untracked', () => {
    write('.yaawn/metrics/runs/yaawn-9.jsonl', '{}\n{}\n');
    write('.yaawn/metrics/runs/yaawn-10.jsonl', '{}\n');
    write('.yaawn/metrics/README.md', '# Metrics\n');

    expect(changedFiles()).toEqual([]);
  });

  it('still skips the plans directory', () => {
    write('.yaawn/plans/yaawn-9-progress.md', '- [ ] Step 1\n');

    expect(changedFiles()).toEqual([]);
  });

  it('skips a tracked change to the installed yaawn payload', () => {
    write('.yaawn/skills/yaawn-a/SKILL.md', 'old\n');
    commitAll();
    write('.yaawn/skills/yaawn-a/SKILL.md', 'new\n');

    expect(changedFiles()).toEqual([]);
  });

  it('skips untracked files in every part of the installed yaawn payload', () => {
    write('.yaawn/skills/yaawn-a/scripts/run.ts', 'export {};\n');
    write('.yaawn/lib/yaawn-paths.ts', 'export {};\n');
    write('.yaawn/instructions/yaawn-x.instructions.md', 'x\n');
    write('.yaawn/output-styles/yaawn-terse.md', 'x\n');
    write('.yaawn/personas/yaawn-developer.md', 'x\n');
    write('.yaawn/yaawn-worktrees.md', 'x\n');

    expect(changedFiles()).toEqual([]);
  });

  it("still collects the team's own files next to the installed payload", () => {
    write('.yaawn/yaawn-definition-of-done.md', '- tests pass\n');
    write('.yaawn/adr/package/yaawn-0001-copies.adr.md', '# ADR\n');
    write('.yaawn/roles/yaawn-team.role.md', '# Role\n');

    expect(changedFiles().map((file) => file.path).sort()).toEqual([
      '.yaawn/adr/package/yaawn-0001-copies.adr.md',
      '.yaawn/roles/yaawn-team.role.md',
      '.yaawn/yaawn-definition-of-done.md',
    ]);
  });

  it('lists files in Next.js route folders with parentheses and brackets', () => {
    write('app/(shell)/page.tsx', 'export default 1;\n');
    commitAll();
    const base = execFileSync('git', ['rev-parse', 'HEAD'], {
      encoding: 'utf-8',
    }).trim();
    write('app/(shell)/page.tsx', 'export default 2;\n');
    commitAll();
    write('app/[locale]/page.tsx', 'export default 3;\n');

    expect(changedFiles(base)).toEqual([
      { path: 'app/(shell)/page.tsx', size: 200 },
      { path: 'app/[locale]/page.tsx', size: 18 },
    ]);
  });

  it('names an untracked file outside the reviewable set in the error', () => {
    write('my file.ts', 'export {};\n');

    expect(thrownBy(() => changedFiles())).toMatchObject({
      files: ['my file.ts'],
    });
  });

  it('throws an UnlistableFilesError for a file outside the reviewable set', () => {
    write('my file.ts', 'export {};\n');

    expect(() => changedFiles()).toThrow(UnlistableFilesError);
  });

  it('still collects other .yaawn files and source files', () => {
    write('.yaawn/yaawn-settings.json', '{}\n');
    write('.yaawn/metrics-notes.md', 'not a metrics run log\n');
    write('src/app.ts', 'export const app = 2;\n');

    expect(changedFiles().map((file) => file.path).sort()).toEqual([
      '.yaawn/metrics-notes.md',
      '.yaawn/yaawn-settings.json',
      'src/app.ts',
    ]);
  });
});

describe('treeSnapshot', () => {
  useTemporaryRepository('yaawn-review-snapshot-', {
    '.yaawn/plans/yaawn-9-progress.md': '- [ ] Step 1\n',
  });

  it('ignores changes under the metrics and plans directories', () => {
    const before = treeSnapshot();

    write('.yaawn/metrics/runs/yaawn-9.jsonl', '{}\n{}\n');
    write('.yaawn/metrics/runs/yaawn-10.jsonl', '{}\n');
    write('.yaawn/plans/yaawn-9-progress.md', '- [x] Step 1\n');
    write('.yaawn/plans/yaawn-9-llm-plan.md', '# Plan\n');

    expect(snapshotsMatch(before, treeSnapshot())).toBe(true);
  });

  it('detects a changed source file', () => {
    const before = treeSnapshot();

    write('src/app.ts', 'export const app = 2;\n');

    expect(snapshotsMatch(before, treeSnapshot())).toBe(false);
  });
});

describe('snapshotFingerprint', () => {
  useTemporaryRepository('yaawn-review-fingerprint-', {
    '.yaawn/plans/yaawn-9-progress.md': '- [ ] Step 1\n',
  });

  const fingerprintNow = (): string => snapshotFingerprint(treeSnapshot());

  it('is 64 hex digits and the same for the same tree', () => {
    write('src/app.ts', 'export const app = 2;\n');
    const before = fingerprintNow();

    expect({ shape: /^[0-9a-f]{64}$/.test(before), same: fingerprintNow() === before }).toEqual({
      shape: true,
      same: true,
    });
  });

  it('changes when a reviewed file changes', () => {
    const before = fingerprintNow();

    write('src/app.ts', 'export const app = 2;\n');

    expect(fingerprintNow()).not.toBe(before);
  });

  it('ignores changes under the plans directory', () => {
    const before = fingerprintNow();

    write('.yaawn/plans/yaawn-9-progress.md', '- [x] Step 1\n- [x] Fix 1 — guard added\n');
    write('.yaawn/plans/yaawn-9-review-state.json', '{}\n');

    expect(fingerprintNow()).toBe(before);
  });
});

describe('review base', () => {
  useTemporaryRepository('yaawn-review-base-');

  const remoteMain = 'refs/remotes/origin/main';
  const identity = [
    '-c', 'user.name=yaawn',
    '-c', 'user.email=yaawn@example.invalid',
    '-c', 'commit.gpgsign=false',
  ];

  const gitOutput = (...args: string[]): string =>
    execFileSync('git', args, { encoding: 'utf-8' }).trim();

  const commit = (message: string): void => {
    git('add', '.');
    git(...identity, 'commit', '-q', '-m', message);
  };

  // main moves on after the branch split: a commit on a side branch becomes
  // the fetched remote default branch, then the work branch merges it.
  const mergeMovedOnMain = (): void => {
    const workBranch = gitOutput('rev-parse', '--abbrev-ref', 'HEAD');
    git('checkout', '-q', '-b', 'upstream-main', remoteMain);
    write('src/main-only.ts', 'export const mainOnly = 1;\n');
    commit('main moves on');
    git('update-ref', remoteMain, 'HEAD');
    git('checkout', '-q', workBranch);
    git(...identity, 'merge', '-q', '--no-ff', '-m', 'merge main', remoteMain);
  };

  it("keeps committed issue work in review after a merge of main and leaves main's changes out", () => {
    git('update-ref', remoteMain, 'HEAD');
    write('src/issue.ts', 'export const issue = 1;\n');
    commit('issue work');
    mergeMovedOnMain();
    write('src/app.ts', 'export const app = 2;\n');
    write('src/untracked.ts', 'export const untracked = 1;\n');

    const base = reviewBase(remoteMain);

    // main is merged in, so the merge base is main's tip itself.
    expect(base).toBe(gitOutput('rev-parse', remoteMain));
    expect(changedFiles(base).map((file) => file.path).sort()).toEqual([
      'src/app.ts',
      'src/issue.ts',
      'src/untracked.ts',
    ]);
  });

  it('is HEAD without a fetched default branch', () => {
    expect(reviewBase(null)).toBe('HEAD');
  });

  it('falls back to HEAD for a default branch with no common history', () => {
    const emptyTree = gitOutput('hash-object', '-t', 'tree', '/dev/null');
    const orphan = gitOutput(...identity, 'commit-tree', emptyTree, '-m', 'orphan');
    git('update-ref', remoteMain, orphan);

    expect(reviewBase(remoteMain)).toBe('HEAD');
  });

  it('falls back to HEAD for a missing default branch ref', () => {
    expect(reviewBase('refs/remotes/origin/missing')).toBe('HEAD');
  });
});
