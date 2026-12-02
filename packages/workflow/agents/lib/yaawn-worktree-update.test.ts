import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  type BareLayoutProject,
  bareLayoutProject,
  commitFile,
  gitIn,
  head,
  publishCommit,
  status,
} from './yaawn-bare-layout.fixture.js';
import { gitUnattended } from './yaawn-git.js';
import type { MainMergeLane } from './yaawn-main-merge.js';
import {
  ChangesNotPutBack,
  type ConflictResolver,
  updateWorktreeFromMain,
} from './yaawn-worktree-update.js';

const issue = 170;
const branch = 'yaawn/170-update-from-main';
const design = { step: 'design' };

let scratch: string;
let layout: BareLayoutProject;
let worktree: string;
let lane: MainMergeLane;

beforeEach(() => {
  scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'yaawn-worktree-update-')));
  layout = bareLayoutProject(scratch);
  worktree = path.join(layout.project, 'yaawn-170-update-from-main');
  gitIn(layout.mainCopy, ['worktree', 'add', '-q', '-b', branch, worktree, 'main']);
  lane = { worktree, issue, mainCopyOf: () => layout.mainCopy, wait: () => {} };
});

afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
});

const contains = (commit: string): boolean => {
  try {
    gitIn(worktree, ['merge-base', '--is-ancestor', commit, 'HEAD']);
    return true;
  } catch {
    return false;
  }
};

const subjects = (): string[] =>
  gitIn(worktree, ['log', '--format=%s']).trim().split('\n');

const parentCount = (): number =>
  gitIn(worktree, ['log', '-1', '--format=%P']).trim().split(' ').length;

const trackedMain = (): string =>
  gitIn(worktree, ['rev-parse', 'refs/remotes/origin/main']).trim();

const draft = (): void => writeFileSync(path.join(worktree, 'draft.md'), 'draft\n');

const changeWork = (): void => {
  writeFileSync(path.join(worktree, 'README.md'), 'changed\n');
  draft();
};

const startMerge = (): void => {
  const mergeHead = gitIn(worktree, ['rev-parse', '--git-path', 'MERGE_HEAD']).trim();
  writeFileSync(path.resolve(worktree, mergeHead), `${head(worktree)}\n`);
};

describe('updateWorktreeFromMain', { timeout: 30_000 }, () => {
  it('leaves an up-to-date worktree and its uncommitted changes untouched', async () => {
    draft();
    const before = head(worktree);

    const update = await updateWorktreeFromMain(lane, design);

    expect([update, head(worktree), status(worktree)]).toEqual([
      { kind: 'up-to-date' },
      before,
      '?? draft.md\n',
    ]);
  });

  it('fast-forwards a branch without own commits to the remote main', async () => {
    publishCommit(layout.publisher, 'news.md');
    const latestMain = head(layout.publisher);

    const update = await updateWorktreeFromMain(lane, design);

    expect([update, head(worktree), parentCount()]).toEqual([
      { kind: 'updated' },
      latestMain,
      1,
    ]);
  });

  it("commits uncommitted and untracked changes with the step's before-merge message", async () => {
    changeWork();
    publishCommit(layout.publisher, 'news.md');

    await updateWorktreeFromMain(lane, design);

    expect(subjects()).toContain(
      'chore(yaawn): design work before merging main for #170',
    );
  });

  it('merges the remote main on top of the committed changes', async () => {
    changeWork();
    publishCommit(layout.publisher, 'news.md');
    const latestMain = head(layout.publisher);

    const update = await updateWorktreeFromMain(lane, design);

    expect([update, contains(latestMain), status(worktree)]).toEqual([
      { kind: 'updated' },
      true,
      '',
    ]);
  });

  it('merges the remote main into a branch with own commits with a merge commit', async () => {
    commitFile(worktree, 'own.md', 'own work\n');
    publishCommit(layout.publisher, 'news.md');

    await updateWorktreeFromMain(lane, design);

    expect(parentCount()).toBe(2);
  });

  it('reports an unreachable remote and leaves the worktree unchanged', async () => {
    draft();
    publishCommit(layout.publisher, 'news.md');
    gitIn(layout.mainCopy, ['remote', 'set-url', 'origin', path.join(scratch, 'missing.git')]);
    const before = head(worktree);

    const update = await updateWorktreeFromMain(lane, design);

    expect([update.kind, head(worktree), status(worktree)]).toEqual([
      'unreachable',
      before,
      '?? draft.md\n',
    ]);
  });

  it('refuses a worktree with a merge in progress before fetching', async () => {
    startMerge();
    publishCommit(layout.publisher, 'news.md');
    const before = trackedMain();

    const update = await updateWorktreeFromMain(lane, design);

    expect([update, trackedMain()]).toEqual([
      { kind: 'failed', why: 'a merge is in progress' },
      before,
    ]);
  });

  it('refuses an issue number that is not digits only', async () => {
    const update = await updateWorktreeFromMain({ ...lane, issue: 170.5 }, design);

    expect(update).toEqual({ kind: 'failed', why: 'invalid issue' });
  });

  it('refuses a step name that cannot go into a commit message', async () => {
    const update = await updateWorktreeFromMain(lane, { step: 'design\nrm' });

    expect(update).toEqual({ kind: 'failed', why: 'invalid step' });
  });
});

const readme = (): string => path.join(worktree, 'README.md');

const commitBody = (): string => gitIn(worktree, ['log', '-1', '--format=%B']);

const gitDirOfWorktree = (): string =>
  gitIn(worktree, ['rev-parse', '--absolute-git-dir']).trim();

const noteOf = (): unknown =>
  JSON.parse(readFileSync(path.join(gitDirOfWorktree(), 'yaawn-main-update.json'), 'utf-8'));

// The branch and the remote main both change README.md.
const clashWithMain = (): void => {
  commitFile(worktree, 'README.md', 'own\n');
  commitFile(layout.publisher, 'README.md', 'main\n');
  gitIn(layout.publisher, ['push', '-q', 'origin', 'main']);
};

const settling =
  (report: string): ConflictResolver =>
  async (_files, reportPath) => {
    writeFileSync(readme(), 'own\nmain\n');
    writeFileSync(reportPath, report);
  };

const withResolver = (resolve: ConflictResolver) => ({ ...design, resolve });

describe('updateWorktreeFromMain with a clash', { timeout: 30_000 }, () => {
  it('settles the clash and commits the merge with one note per file', async () => {
    clashWithMain();
    const latestMain = head(layout.publisher);

    const update = await updateWorktreeFromMain(
      lane,
      withResolver(settling('README.md: kept both lines\n')),
    );

    expect([update, contains(latestMain), parentCount(), status(worktree)]).toEqual([
      { kind: 'settled', lines: [{ file: 'README.md', how: 'kept both lines' }] },
      true,
      2,
      '',
    ]);
    expect(commitBody()).toContain('\n\nREADME.md: kept both lines\n');
  });

  it("writes the settled files into a note in the worktree's git dir", async () => {
    clashWithMain();

    await updateWorktreeFromMain(lane, withResolver(settling('README.md: kept both lines\n')));

    expect(noteOf()).toEqual({ lines: [{ file: 'README.md', how: 'kept both lines' }] });
  });

  it('hands the resolver only the clashing files', async () => {
    clashWithMain();
    let handed: string[] = [];

    await updateWorktreeFromMain(
      lane,
      withResolver(async (files, reportPath) => {
        handed = files;
        await settling('')(files, reportPath);
      }),
    );

    expect(handed).toEqual(['README.md']);
  });

  it('notes a settled file without a report line as settled, no note', async () => {
    clashWithMain();

    const update = await updateWorktreeFromMain(lane, withResolver(settling('')));

    expect(update).toEqual({
      kind: 'settled',
      lines: [{ file: 'README.md', how: 'settled, no note' }],
    });
  });

  it('keeps report lines of clashing files only, without control characters', async () => {
    clashWithMain();

    const update = await updateWorktreeFromMain(
      lane,
      withResolver(settling('other.md: not a clash\nREADME.md: kept\u001b[31m both\r\n')),
    );

    expect(update).toEqual({
      kind: 'settled',
      lines: [{ file: 'README.md', how: 'kept [31m both' }],
    });
  });

  it('caps a long report line', async () => {
    clashWithMain();

    const update = await updateWorktreeFromMain(
      lane,
      withResolver(settling(`README.md: ${'x'.repeat(1000)}\n`)),
    );

    expect(update.kind === 'settled' && update.lines[0].how.length).toBe(200);
  });

  it('undoes the update when the resolver leaves conflict markers', async () => {
    draft();
    clashWithMain();
    const before = head(worktree);

    const update = await updateWorktreeFromMain(
      lane,
      withResolver(async (_files, reportPath) => writeFileSync(reportPath, 'README.md: done\n')),
    );

    expect([update, head(worktree), status(worktree), readFileSync(readme(), 'utf-8')]).toEqual([
      { kind: 'unsettled', files: ['README.md'], why: 'conflict markers left in README.md', main: 'origin/main' },
      before,
      '?? draft.md\n',
      'own\n',
    ]);
  });

  it('restores a staged version that differs from the working file when the clash stays unsettled', async () => {
    clashWithMain();
    const notes = path.join(worktree, 'notes.md');
    writeFileSync(notes, 'staged\n');
    gitIn(worktree, ['add', 'notes.md']);
    writeFileSync(notes, 'working\n');

    await updateWorktreeFromMain(
      lane,
      withResolver(async (_files, reportPath) => writeFileSync(reportPath, 'README.md: done\n')),
    );

    expect([
      status(worktree),
      gitIn(worktree, ['show', ':notes.md']),
      readFileSync(notes, 'utf-8'),
    ]).toEqual(['AM notes.md\n', 'staged\n', 'working\n']);
  });

  it('undoes the update when the resolver edits another file', async () => {
    draft();
    clashWithMain();
    const before = head(worktree);

    const update = await updateWorktreeFromMain(
      lane,
      withResolver(async (files, reportPath) => {
        await settling('')(files, reportPath);
        writeFileSync(path.join(worktree, 'draft.md'), 'rewritten\n');
        writeFileSync(path.join(worktree, 'stray.md'), 'stray\n');
      }),
    );

    expect([
      update,
      head(worktree),
      status(worktree),
      readFileSync(path.join(worktree, 'draft.md'), 'utf-8'),
    ]).toEqual([
      { kind: 'unsettled', files: ['README.md'], why: 'other files changed: draft.md, stray.md', main: 'origin/main' },
      before,
      '?? draft.md\n',
      'draft\n',
    ]);
  });

  it('undoes the update when the resolver fails', async () => {
    clashWithMain();
    const before = head(worktree);

    const update = await updateWorktreeFromMain(
      lane,
      withResolver(async () => {
        throw new Error('session\ngave up');
      }),
    );

    expect([update, head(worktree), status(worktree)]).toEqual([
      { kind: 'unsettled', files: ['README.md'], why: 'conflict session failed: session gave up', main: 'origin/main' },
      before,
      '',
    ]);
  });

  it("undoes the update when the note for the step's end cannot be written", async () => {
    clashWithMain();
    const before = head(worktree);
    mkdirSync(path.join(gitDirOfWorktree(), 'yaawn-main-update.json', 'blocker'), {
      recursive: true,
    });

    const update = await updateWorktreeFromMain(
      lane,
      withResolver(settling('README.md: kept both lines\n')),
    );

    expect([update, head(worktree), status(worktree)]).toEqual([
      {
        kind: 'unsettled',
        files: ['README.md'],
        why: "settled, but the settled files could not be noted for the step's end",
        main: 'origin/main',
      },
      before,
      '',
    ]);
  });

  it('keeps a settled clash when the report cannot be removed', async () => {
    clashWithMain();
    const latestMain = head(layout.publisher);

    const update = await updateWorktreeFromMain(
      lane,
      withResolver(async (files, reportPath) => {
        await settling('')(files, reportPath);
        rmSync(reportPath);
        mkdirSync(path.join(reportPath, 'blocker'), { recursive: true });
      }),
    );

    expect([update, contains(latestMain)]).toEqual([
      { kind: 'settled', lines: [{ file: 'README.md', how: 'settled, no note' }] },
      true,
    ]);
  });

  it('marks the worktree as not restored when the resolver left changes it could not put back', async () => {
    clashWithMain();

    const update = await updateWorktreeFromMain(
      lane,
      withResolver(async () => {
        throw new ChangesNotPutBack('ignored files not put back: .env');
      }),
    );

    expect(update).toEqual({
      kind: 'unsettled',
      files: ['README.md'],
      why: 'conflict session failed: ignored files not put back: .env',
      main: 'origin/main',
      restored: false,
    });
  });

  it('marks the worktree as not restored when the saved index cannot be read back', async () => {
    clashWithMain();
    const failingReadTree = (args: string[]): string => {
      if (args.includes('read-tree')) throw new Error('read-tree failed');
      return gitUnattended(args);
    };

    const update = await updateWorktreeFromMain({ ...lane, run: failingReadTree }, design);

    expect(update).toEqual({
      kind: 'unsettled',
      files: ['README.md'],
      why: 'no conflict session',
      main: 'origin/main',
      restored: false,
    });
  });

  it('leaves a clash unsettled without a resolver', async () => {
    clashWithMain();
    const before = head(worktree);

    const update = await updateWorktreeFromMain(lane, design);

    expect([update, head(worktree), status(worktree)]).toEqual([
      { kind: 'unsettled', files: ['README.md'], why: 'no conflict session', main: 'origin/main' },
      before,
      '',
    ]);
  });
});
