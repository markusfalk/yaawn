import {
  chmodSync,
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
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type BareLayoutProject,
  bareLayoutProject,
  commitFile,
  gitIn,
} from '../../../lib/yaawn-bare-layout.fixture.js';
import type { Issue } from '../../../lib/yaawn-issues.js';
import { settingsPath } from '../../../lib/yaawn-paths.js';
import {
  type ConflictResolver,
  type WorktreeUpdate,
  updateWorktreeFromMain,
} from '../../../lib/yaawn-worktree-update.js';
import { laneConflictReason } from './main-sync.js';
import { mainUpdateConflict } from './main-update-conflict.js';
import { laneMetricsPath } from './metrics.js';
import { buildPrompt } from './prompts.js';
import { conflictSession, mainUpdateConflictSession } from './session-specs.js';

const issue = 170;
const branch = 'yaawn/170-update-from-main';
const target: Issue = {
  number: issue,
  title: 'Update from main',
  body: '',
  labels: [],
  blockedBy: [],
};
const conflictPrompt = fileURLToPath(
  new URL('../assets/conflict-prompt.md', import.meta.url),
);
const installedPayloadBlock = fileURLToPath(
  new URL('../assets/installed-payload-block.md', import.meta.url),
);

let scratch: string;
let previousCwd: string;
let layout: BareLayoutProject;
let worktree: string;

beforeEach(() => {
  scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'yaawn-main-update-conflict-')));
  previousCwd = process.cwd();
  layout = bareLayoutProject(scratch);
  worktree = path.join(layout.project, 'yaawn-170-update-from-main');
  gitIn(layout.mainCopy, ['worktree', 'add', '-q', '-b', branch, worktree, 'main']);
  mkdirSync(path.join(layout.mainCopy, '.yaawn'), { recursive: true });
  writeFileSync(
    path.join(layout.mainCopy, settingsPath),
    JSON.stringify({ agents: { implement: 'claude', fix: 'codex' } }),
  );
  vi.stubEnv('CODEX_HOME', path.join(scratch, 'codex-home'));
  process.chdir(worktree);
});

afterEach(() => {
  vi.unstubAllEnvs();
  process.chdir(previousCwd);
  rmSync(scratch, { recursive: true, force: true });
});

describe('mainUpdateConflictSession', () => {
  const spec = () => mainUpdateConflictSession(target, ['README.md'], '/git/report.txt');

  it("runs on the fix stage's agent", () => {
    expect(spec().agent).toBe('codex');
  });

  it("runs with the fix stage's model and effort", () => {
    expect(spec().kind).toBe('fix');
  });

  it('is labelled main-update-conflict', () => {
    expect(spec().label).toBe('main-update-conflict');
  });

  it('keeps its transcript and usage under the plans directory', () => {
    const { transcriptPath, usagePath } = spec();

    expect([transcriptPath, usagePath]).toEqual([
      '.yaawn/plans/yaawn-170-main-update-conflict.md',
      '.yaawn/plans/yaawn-170-main-update-conflict-usage',
    ]);
  });
});

describe('the conflict prompt', () => {
  const reportPath = '/project/.git/worktrees/yaawn-170/yaawn-main-update-report.txt';
  const mainUpdatePrompt = (files: string[]): string =>
    buildPrompt(mainUpdateConflictSession(target, files, reportPath));
  const lanePrompt = (): string =>
    buildPrompt({
      ...conflictSession(target, 'fix', 1, ['README.md'], laneConflictReason),
      promptPath: conflictPrompt,
      installedPayloadRules: installedPayloadBlock,
    });

  it('lists each clashing file as one JSON string line', () => {
    expect(mainUpdatePrompt(['README.md', 'docs/a "b".md'])).toContain(
      '```text\n"README.md"\n"docs/a \\"b\\".md"\n```',
    );
  });

  it('keeps placeholder text inside a file name literal', () => {
    expect(mainUpdatePrompt(['<conflict-report>'])).toContain(
      '```text\n"<conflict-report>"\n```',
    );
  });

  it('says the merge ran because a workflow step is starting', () => {
    expect(mainUpdatePrompt(['README.md'])).toContain(
      "A workflow step of the issue is starting, and its branch was behind the project's default branch.",
    );
  });

  it('gives the report path as one JSON string line', () => {
    expect(mainUpdatePrompt(['README.md'])).toContain(
      '```text\n"/project/.git/worktrees/yaawn-170/yaawn-main-update-report.txt"\n```',
    );
  });

  it('asks for one line per file on how it was settled', () => {
    expect(mainUpdatePrompt(['README.md'])).toContain(
      'one `<file>: <how it was settled>` line per listed file',
    );
  });

  it('gives a lane conflict session the reason #164 gives', () => {
    expect(lanePrompt()).toContain(
      "A stage of the issue failed, and its branch was behind the project's default branch. The run merged the remote default branch into the issue branch. The merge stopped with conflicts in these files",
    );
  });

  it('gives a lane conflict session no report section', () => {
    expect(lanePrompt()).not.toMatch(/<conflict-report>|<file>: <how it was settled>/);
  });
});

// The fix stage's agent is codex: a script of that name first on PATH.
const fakeAgent = (script: string): void => {
  const bin = path.join(scratch, 'bin');
  mkdirSync(bin, { recursive: true });
  const codex = path.join(bin, 'codex');
  writeFileSync(codex, `#!/bin/sh\n${script}\n`);
  chmodSync(codex, 0o755);
  vi.stubEnv('PATH', `${bin}${path.delimiter}${process.env.PATH ?? ''}`);
};

// A fake session that settles README.md and reports how.
const settles = [
  "printf 'own\\nmain\\n' > README.md",
  'printf \'README.md: kept both lines\\n\' > "$(git rev-parse --absolute-git-dir)/yaawn-main-update-report.txt"',
].join('\n');

describe('mainUpdateConflict with a fake agent', { timeout: 30_000 }, () => {
  const readme = (): string => path.join(worktree, 'README.md');
  const other = (): string => path.join(worktree, 'other.md');

  // The branch and the remote main both change README.md.
  const clashWithMain = (): void => {
    commitFile(worktree, 'README.md', 'own\n');
    commitFile(layout.publisher, 'README.md', 'main\n');
    gitIn(layout.publisher, ['push', '-q', 'origin', 'main']);
  };

  const update = (resolve?: ConflictResolver): Promise<WorktreeUpdate> => {
    const conflict = mainUpdateConflict(worktree, target);
    return updateWorktreeFromMain(
      { worktree, issue },
      { step: 'design', ...conflict, ...(resolve ? { resolve } : {}) },
    );
  };

  it("settles the clash with the session's edit and report", async () => {
    clashWithMain();
    fakeAgent(settles);

    expect(await update()).toEqual({
      kind: 'settled',
      lines: [{ file: 'README.md', how: 'kept both lines' }],
    });
  });

  it('leaves the lane metrics file as it was', async () => {
    clashWithMain();
    fakeAgent(settles);

    await update();

    expect(existsSync(path.join(worktree, laneMetricsPath(issue)))).toBe(false);
  });

  it('restores the working directory it started in', async () => {
    clashWithMain();
    fakeAgent(settles);
    process.chdir(layout.mainCopy);

    await update();

    expect(process.cwd()).toBe(realpathSync(layout.mainCopy));
  });

  it("undoes the session's edit of a file outside the clashing files", async () => {
    commitFile(worktree, 'other.md', 'other\n');
    clashWithMain();
    fakeAgent(`${settles}\nprintf 'stray\\n' > other.md`);
    const real = mainUpdateConflict(worktree, target).resolve;
    let otherAfterSession = '';

    await update(async (files, reportPath) => {
      try {
        await real(files, reportPath);
      } finally {
        otherAfterSession = readFileSync(other(), 'utf-8');
      }
    });

    expect(otherAfterSession).toBe('other\n');
  });

  it('fails a session that edited a file outside the clashing files', async () => {
    commitFile(worktree, 'other.md', 'other\n');
    clashWithMain();
    fakeAgent(`${settles}\nprintf 'stray\\n' > other.md`);

    expect(await update()).toEqual({
      kind: 'unsettled',
      files: ['README.md'],
      why: 'conflict session failed: the conflict session changed other files: other.md',
      main: 'origin/main',
    });
  });

  it('fails a session that exits with an error', async () => {
    clashWithMain();
    fakeAgent('exit 1');

    expect(await update()).toEqual({
      kind: 'unsettled',
      files: ['README.md'],
      why: 'conflict session failed: the conflict session exited with code 1',
      main: 'origin/main',
    });
  });

  it('leaves the clashing file as the merge left it when the session fails', async () => {
    clashWithMain();
    fakeAgent("printf 'half\\n' > README.md\nexit 1");
    const real = mainUpdateConflict(worktree, target).resolve;
    let readmeAfterSession = '';

    await update(async (files, reportPath) => {
      try {
        await real(files, reportPath);
      } finally {
        readmeAfterSession = readFileSync(readme(), 'utf-8');
      }
    });

    expect(readmeAfterSession).toMatch(/^<{7} /m);
  });

  it('starts no conflict session once the update is stopping', async () => {
    clashWithMain();
    const started = path.join(scratch, 'started');
    fakeAgent(`touch '${started}'`);
    const stop = new AbortController();
    stop.abort();

    await updateWorktreeFromMain(
      { worktree, issue },
      { step: 'design', ...mainUpdateConflict(worktree, target, stop.signal) },
    );

    expect(existsSync(started)).toBe(false);
  });

  it('fails the clash of an update that was stopped before its session', async () => {
    clashWithMain();
    fakeAgent(settles);
    const stop = new AbortController();
    stop.abort();

    expect(
      await updateWorktreeFromMain(
        { worktree, issue },
        { step: 'design', ...mainUpdateConflict(worktree, target, stop.signal) },
      ),
    ).toEqual({
      kind: 'unsettled',
      files: ['README.md'],
      why: 'conflict session failed: the run was stopped',
      main: 'origin/main',
    });
  });

  // A session that edits README.md, then runs until it is stopped; the
  // update is stopped once the session started.
  const stoppedDuringSession = async (): Promise<WorktreeUpdate> => {
    const started = path.join(scratch, 'started');
    fakeAgent(`printf 'half\\n' > README.md\ntouch '${started}'\nsleep 30`);
    const stop = new AbortController();
    const updating = updateWorktreeFromMain(
      { worktree, issue },
      { step: 'design', ...mainUpdateConflict(worktree, target, stop.signal) },
    );
    while (!existsSync(started)) await new Promise((resolve) => setTimeout(resolve, 20));
    stop.abort();
    return updating;
  };

  it('fails the clash of an update stopped while its session runs', async () => {
    clashWithMain();

    expect(await stoppedDuringSession()).toEqual({
      kind: 'unsettled',
      files: ['README.md'],
      why: 'conflict session failed: the run was stopped',
      main: 'origin/main',
    });
  });

  it('leaves the worktree as it was when the update is stopped while its session runs', async () => {
    clashWithMain();

    await stoppedDuringSession();

    expect(readFileSync(readme(), 'utf-8')).toBe('own\n');
  });

  it('runs the conflict session only once when it hits an outage', async () => {
    clashWithMain();
    const runs = path.join(scratch, 'runs');
    fakeAgent(`echo run >> '${runs}'\necho 'ERROR: service unavailable' >&2\nexit 1`);

    await update();

    expect(readFileSync(runs, 'utf-8')).toBe('run\n');
  });

  it('fails a session that hit an outage', async () => {
    clashWithMain();
    fakeAgent("echo 'ERROR: service unavailable' >&2\nexit 1");

    expect(await update()).toEqual({
      kind: 'unsettled',
      files: ['README.md'],
      why: 'conflict session failed: the conflict session exited with code 1',
      main: 'origin/main',
    });
  });
});

describe('mainUpdateConflict with an ignored plans directory', { timeout: 30_000 }, () => {
  const progress = '.yaawn/plans/yaawn-170-progress.md';
  const stray = '.yaawn/plans/stray.md';

  // The plans directory is git-ignored and holds an untracked progress log;
  // the branch and the remote main both change README.md.
  const clashWithIgnoredPlans = (): void => {
    commitFile(worktree, '.gitignore', '.yaawn/plans/\n');
    mkdirSync(path.join(worktree, '.yaawn/plans'), { recursive: true });
    writeFileSync(path.join(worktree, progress), 'log\n');
    commitFile(worktree, 'README.md', 'own\n');
    commitFile(layout.publisher, 'README.md', 'main\n');
    gitIn(layout.publisher, ['push', '-q', 'origin', 'main']);
  };

  const update = (): Promise<WorktreeUpdate> =>
    updateWorktreeFromMain(
      { worktree, issue },
      { step: 'design', ...mainUpdateConflict(worktree, target) },
    );

  it('settles the clash when the session leaves the ignored files alone', async () => {
    clashWithIgnoredPlans();
    fakeAgent(settles);

    expect((await update()).kind).toBe('settled');
  });

  it('puts back an ignored plans file the session edited', async () => {
    clashWithIgnoredPlans();
    fakeAgent(`${settles}\nprintf 'edited\\n' >> ${progress}`);

    await update();

    expect(readFileSync(path.join(worktree, progress), 'utf-8')).toBe('log\n');
  });

  it('fails a session that edited an ignored plans file', async () => {
    clashWithIgnoredPlans();
    fakeAgent(`${settles}\nprintf 'edited\\n' >> ${progress}`);

    expect(await update()).toEqual({
      kind: 'unsettled',
      files: ['README.md'],
      why: `conflict session failed: the conflict session changed other files: ${progress}`,
      main: 'origin/main',
    });
  });

  it('puts back an ignored plans file the session removed', async () => {
    clashWithIgnoredPlans();
    fakeAgent(`${settles}\nrm ${progress}`);

    await update();

    expect(readFileSync(path.join(worktree, progress), 'utf-8')).toBe('log\n');
  });

  it('removes an ignored plans file the session added', async () => {
    clashWithIgnoredPlans();
    fakeAgent(`${settles}\nprintf 'stray\\n' > ${stray}`);

    await update();

    expect(existsSync(path.join(worktree, stray))).toBe(false);
  });
});

describe('mainUpdateConflict with ignored files outside the plans directory', { timeout: 30_000 }, () => {
  const secret = '.env';
  const big = 'big.bin';
  const added = 'build/out.txt';
  // Over the per-file copy cap: watched, never copied.
  const bigSize = 9 * 1024 * 1024;

  // The worktree holds an ignored .env, an ignored file too big to copy,
  // and an ignored build directory; the branch and the remote main both
  // change README.md.
  const clashWithIgnoredFiles = (): void => {
    commitFile(worktree, '.gitignore', `${secret}\n${big}\nbuild/\n`);
    writeFileSync(path.join(worktree, secret), 'TOKEN=local\n');
    writeFileSync(path.join(worktree, big), Buffer.alloc(bigSize));
    commitFile(worktree, 'README.md', 'own\n');
    commitFile(layout.publisher, 'README.md', 'main\n');
    gitIn(layout.publisher, ['push', '-q', 'origin', 'main']);
  };

  const update = (): Promise<WorktreeUpdate> =>
    updateWorktreeFromMain(
      { worktree, issue },
      { step: 'design', ...mainUpdateConflict(worktree, target) },
    );

  it('settles the clash when the session leaves the ignored files alone', async () => {
    clashWithIgnoredFiles();
    fakeAgent(settles);

    expect((await update()).kind).toBe('settled');
  });

  it('puts back an ignored file the session edited', async () => {
    clashWithIgnoredFiles();
    fakeAgent(`${settles}\nprintf 'TOKEN=stolen\\n' > ${secret}`);

    await update();

    expect(readFileSync(path.join(worktree, secret), 'utf-8')).toBe('TOKEN=local\n');
  });

  it('fails a session that edited an ignored file', async () => {
    clashWithIgnoredFiles();
    fakeAgent(`${settles}\nprintf 'TOKEN=stolen\\n' > ${secret}`);

    expect(await update()).toEqual({
      kind: 'unsettled',
      files: ['README.md'],
      why: `conflict session failed: the conflict session changed other files: ${secret}`,
      main: 'origin/main',
    });
  });

  it('puts back an ignored file the session removed', async () => {
    clashWithIgnoredFiles();
    fakeAgent(`${settles}\nrm ${secret}`);

    await update();

    expect(readFileSync(path.join(worktree, secret), 'utf-8')).toBe('TOKEN=local\n');
  });

  it('removes an ignored file the session added', async () => {
    clashWithIgnoredFiles();
    fakeAgent(`${settles}\nmkdir -p build\nprintf 'out\\n' > ${added}`);

    await update();

    expect(existsSync(path.join(worktree, added))).toBe(false);
  });

  it('names an ignored file too big to copy as not put back when the session edited it', async () => {
    clashWithIgnoredFiles();
    fakeAgent(`${settles}\nprintf 'x' >> ${big}`);

    expect(await update()).toEqual({
      kind: 'unsettled',
      files: ['README.md'],
      why: `conflict session failed: ignored files the conflict session changed were not put back: ${big}`,
      main: 'origin/main',
      restored: false,
    });
  });
});
