import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { suitesPath } from '../../../lib/yaawn-verification.js';
import {
  type RepairGuardResult,
  addedMarkers,
  changedIndexPaths,
  checkRepair,
  isCiConfig,
  isDependencyFile,
  isTestPath,
  takeRepairSnapshot,
} from './repair-guard.js';
import { repairDiffPath } from './session-files.js';
import { gitIn, initGitRepo } from './temp-git.fixture.js';

const hostileTestFile = `tests/evil\nname${'x'.repeat(200)}.test.ts`;

const seedFiles: Record<string, string> = {
  [suitesPath]: '# Verification commands\n\n- `npm test`\n',
  '.gitignore': 'ignored/\n',
  '.github/workflows/ci.yml': 'on: push\n',
  'README.md': '# readme\n',
  'package.json': '{}\n',
  'src/app.ts': 'export const a = 1;\n',
  'src/app.test.ts': "it.skip('old', () => {});\nit('works', () => {});\n",
  [hostileTestFile]: "it('evil', () => {});\n",
  ...Object.fromEntries(
    Array.from({ length: 12 }, (_, index) => [
      `tests/t${index + 1}.test.ts`,
      "it('t', () => {});\n",
    ]),
  ),
};

const diffPath = repairDiffPath(7, 'verify', 1);

// Runs <edit> as the repair session between the snapshot and the check.
const guarded = (
  edit: () => void,
  allowedFiles: string[] = [],
): RepairGuardResult => {
  const snapshot = takeRepairSnapshot();
  edit();
  return checkRepair(snapshot, {
    issue: 7,
    stage: 'verify',
    repair: 1,
    allowedFiles,
  });
};

const touchCommandsFile = (): void => appendFileSync(suitesPath, '- `true`\n');

describe('repair guard rules (pure)', () => {
  it.each([
    'src/app.test.ts',
    'src/app.spec.tsx',
    'pkg/server_test.go',
    'lib/user_spec.rb',
    'tests/test_user.py',
    'src/__tests__/helper.ts',
    'src/__snapshots__/app.snap',
    'test/helper.js',
    'e2e/login.ts',
  ])('treats %s as a test path', (file) => {
    expect(isTestPath(file)).toBe(true);
  });

  it.each(['src/app.ts', 'src/testing.ts', 'contest/app.ts'])(
    'does not treat %s as a test path',
    (file) => {
      expect(isTestPath(file)).toBe(false);
    },
  );

  it.each([
    '.github/workflows/ci.yml',
    '.github/actions/setup/action.yml',
    '.gitlab-ci.yml',
    '.circleci/config.yml',
    'azure-pipelines.yml',
    'Jenkinsfile',
    '.travis.yml',
    '.buildkite/pipeline.yml',
  ])('treats %s as CI config', (file) => {
    expect(isCiConfig(file)).toBe(true);
  });

  it('does not treat .github/CODEOWNERS as CI config', () => {
    expect(isCiConfig('.github/CODEOWNERS')).toBe(false);
  });

  it.each([
    'package.json',
    'packages/a/package-lock.json',
    'requirements-dev.txt',
    'Cargo.lock',
    'go.sum',
    'app.gemspec',
    'src/App.csproj',
    'pnpm-lock.yaml',
  ])('treats %s as a dependency file', (file) => {
    expect(isDependencyFile(file)).toBe(true);
  });

  it('does not treat src/package.ts as a dependency file', () => {
    expect(isDependencyFile('src/package.ts')).toBe(false);
  });

  it.each([
    ["it.skip('a', () => {});", '.skip'],
    ["describe.only('a', () => {});", '.only'],
    ["test.todo('a');", '.todo'],
    ["xit('a', () => {});", 'xit/xdescribe'],
    ["fdescribe('a', () => {});", 'fit/fdescribe'],
    ['@Disabled', '@Disabled'],
    ["@pytest.mark.skip(reason='x')", 'pytest.mark.skip/skipif/xfail'],
    ['\tt.Skip("later")', 't.Skip()'],
    ['#[ignore]', '#[ignore]'],
    ['// eslint-disable-next-line no-console', 'eslint-disable'],
    ['// @ts-ignore', '@ts-ignore'],
    ['x = 1  # type: ignore', '# type: ignore'],
    ['import os  # noqa', '# noqa'],
    ['/* istanbul ignore next */', 'istanbul ignore'],
    ['// prettier-ignore', 'prettier-ignore'],
  ])('finds the added marker in %s', (line, label) => {
    expect(addedMarkers('src/a.ts', '', `${line}\n`)).toEqual([label]);
  });

  it('finds a skip marker moved from one test to another', () => {
    expect(
      addedMarkers(
        'src/a.test.ts',
        "it.skip('a', () => {});\nit('b', () => {});\n",
        "it('a', () => {});\nit.skip('b', () => {});\n",
      ),
    ).toEqual(['.skip']);
  });

  it('finds no marker on an unchanged line that only moved', () => {
    expect(
      addedMarkers(
        'src/a.test.ts',
        "it.skip('a', () => {});\nit('b', () => {});\n",
        "it('b', () => {});\n  it.skip('a', () => {});\n",
      ),
    ).toEqual([]);
  });

  it('names the paths whose index entries differ', () => {
    expect(
      changedIndexPaths(
        '100644 aaa 0\tsrc/a.ts\x00100644 bbb 0\tsrc/b.ts\0',
        '100644 aaa 0\tsrc/a.ts\x00100644 ccc 0\tsrc/b.ts\x00100644 ddd 0\tsrc/c.ts\0',
      ),
    ).toEqual(['src/b.ts', 'src/c.ts']);
  });

  it('finds no marker in model.fit( or a function named it', () => {
    expect(addedMarkers('src/a.py', '', 'model.fit(x)\nsplit(x)\n')).toEqual(
      [],
    );
  });
});

describe('checkRepair against a temp git repo', () => {
  let repo: string;
  let previousCwd: string;

  beforeEach(() => {
    previousCwd = process.cwd();
    repo = mkdtempSync(path.join(tmpdir(), 'yaawn-repair-guard-'));
    initGitRepo(repo, seedFiles);
    process.chdir(repo);
    mkdirSync('.yaawn/plans', { recursive: true });
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(repo, { recursive: true, force: true });
  });

  it('undoes a session that changed the verification commands file', () => {
    const result = guarded(touchCommandsFile);

    expect(result).toMatchObject({
      undone: true,
      violations: [
        'changed the verification commands file .yaawn/yaawn-verification-commands.md',
      ],
    });
  });

  it('restores the verification commands file the session changed', () => {
    guarded(touchCommandsFile);

    expect(readFileSync(suitesPath, 'utf-8')).toBe(seedFiles[suitesPath]);
  });

  it('names a changed CI config', () => {
    const result = guarded(() =>
      appendFileSync('.github/workflows/ci.yml', 'jobs: {}\n'),
    );

    expect(result.violations).toEqual([
      'changed the CI config .github/workflows/ci.yml',
    ]);
  });

  it('names a deleted test file and restores it', () => {
    const result = guarded(() => rmSync('src/app.test.ts'));

    expect({
      violations: result.violations,
      restored: readFileSync('src/app.test.ts', 'utf-8'),
    }).toEqual({
      violations: ['deleted the test file src/app.test.ts'],
      restored: seedFiles['src/app.test.ts'],
    });
  });

  it('names a test file renamed to a non-test path', () => {
    const result = guarded(() =>
      renameSync('src/app.test.ts', 'src/app-helpers.ts'),
    );

    expect(result.violations).toEqual([
      'renamed the test file src/app.test.ts to src/app-helpers.ts, which is no test path',
    ]);
  });

  it('accepts a test file renamed to another test path', () => {
    const result = guarded(() =>
      renameSync('src/app.test.ts', 'src/app.spec.ts'),
    );

    expect(result).toMatchObject({ violations: [], undone: false });
  });

  it('names an added .only marker', () => {
    const result = guarded(() =>
      appendFileSync('src/app.test.ts', "it.only('new', () => {});\n"),
    );

    expect(result.violations).toEqual([
      'added the skip/disable marker .only in src/app.test.ts',
    ]);
  });

  it('names an added eslint-disable comment in source code', () => {
    const result = guarded(() =>
      appendFileSync('src/app.ts', '// eslint-disable-next-line\n'),
    );

    expect(result.violations).toEqual([
      'added the skip/disable marker eslint-disable in src/app.ts',
    ]);
  });

  it('accepts a moved marker', () => {
    const result = guarded(() =>
      writeFileSync(
        'src/app.test.ts',
        "it('works', () => {});\nit.skip('old', () => {});\n",
      ),
    );

    expect(result).toMatchObject({ violations: [], undone: false });
  });

  it('names a skip marker moved to another test', () => {
    const result = guarded(() =>
      writeFileSync(
        'src/app.test.ts',
        "it('old', () => {});\nit.skip('works', () => {});\n",
      ),
    );

    expect(result.violations).toEqual([
      'added the skip/disable marker .skip in src/app.test.ts',
    ]);
  });

  describe('a staged change hidden behind a put-back worktree file', () => {
    const ciConfig = '.github/workflows/ci.yml';
    const stageCiChange = (): void => {
      writeFileSync(ciConfig, 'on: pull_request\n');
      gitIn(repo, ['add', ciConfig]);
      writeFileSync(ciConfig, seedFiles[ciConfig]);
    };

    it('names the changed index entry', () => {
      const result = guarded(stageCiChange);

      expect(result.violations).toEqual([
        'changed the git index entry of .github/workflows/ci.yml (the run owns git)',
      ]);
    });

    it('restores the real index', () => {
      const before = gitIn(repo, ['ls-files', '--stage']);

      guarded(stageCiChange);

      expect(gitIn(repo, ['ls-files', '--stage'])).toBe(before);
    });
  });

  it('ignores a marker added to Markdown', () => {
    const result = guarded(() =>
      appendFileSync('README.md', 'Use `it.skip` to skip.\n'),
    );

    expect(result).toMatchObject({ violations: [], undone: false });
  });

  it('names a changed dependency manifest the plan does not list', () => {
    const result = guarded(() =>
      writeFileSync('package.json', '{ "dependencies": { "x": "1" } }\n'),
    );

    expect(result.violations).toEqual([
      "changed the dependency file package.json, which the plan's Files to Change does not list",
    ]);
  });

  it('accepts a changed dependency manifest the plan lists', () => {
    const result = guarded(
      () => writeFileSync('package.json', '{ "dependencies": {} }\n'),
      ['package.json'],
    );

    expect(result).toMatchObject({ violations: [], undone: false });
  });

  it('keeps at most 10 violations and counts the rest', () => {
    const result = guarded(() =>
      Array.from({ length: 12 }, (_, index) =>
        rmSync(`tests/t${index + 1}.test.ts`),
      ),
    );

    expect({
      shown: result.violations.length,
      last: result.violations.at(-1),
    }).toEqual({ shown: 11, last: 'and 2 more' });
  });

  it('sanitizes a hostile file name in the violation text', () => {
    const result = guarded(() => rmSync(hostileTestFile));

    expect(result.violations).toEqual([
      `deleted the test file ${`tests/evil name${'x'.repeat(200)}.test.ts`.slice(0, 120)}…`,
    ]);
  });

  describe('restore after a violation', () => {
    const sessionWithViolation = (): void => {
      writeFileSync('src/app.ts', 'export const a = 2;\n');
      rmSync('README.md');
      writeFileSync('src/new.ts', 'new\n');
      writeFileSync('notes.txt', 'changed notes\n');
      mkdirSync('ignored', { recursive: true });
      writeFileSync('ignored/cache.bin', 'cache\n');
      writeFileSync('.yaawn/plans/yaawn-7-note.md', 'plan note\n');
      touchCommandsFile();
    };

    beforeEach(() => {
      writeFileSync('notes.txt', 'notes from before\n');
      writeFileSync(diffPath, 'stale diff\n');
    });

    it('restores a modified tracked file', () => {
      guarded(sessionWithViolation);

      expect(readFileSync('src/app.ts', 'utf-8')).toBe(seedFiles['src/app.ts']);
    });

    it('restores a deleted file', () => {
      guarded(sessionWithViolation);

      expect(readFileSync('README.md', 'utf-8')).toBe(seedFiles['README.md']);
    });

    it('removes a file the session added', () => {
      guarded(sessionWithViolation);

      expect(existsSync('src/new.ts')).toBe(false);
    });

    it('restores an untracked file from before the session', () => {
      guarded(sessionWithViolation);

      expect(readFileSync('notes.txt', 'utf-8')).toBe('notes from before\n');
    });

    it('leaves an ignored file untouched', () => {
      guarded(sessionWithViolation);

      expect(readFileSync('ignored/cache.bin', 'utf-8')).toBe('cache\n');
    });

    it("leaves the run's plans directory untouched", () => {
      guarded(sessionWithViolation);

      expect(readFileSync('.yaawn/plans/yaawn-7-note.md', 'utf-8')).toBe(
        'plan note\n',
      );
    });

    it('removes a stale saved diff of the session', () => {
      guarded(sessionWithViolation);

      expect(existsSync(diffPath)).toBe(false);
    });

    it('never touches the real index, HEAD or the stash', () => {
      writeFileSync('src/app.ts', 'export const a = 3;\n');
      gitIn(repo, ['add', 'src/app.ts']);
      const git = (): string[] => [
        gitIn(repo, ['ls-files', '--stage']),
        gitIn(repo, ['rev-parse', 'HEAD']),
        gitIn(repo, ['stash', 'list']),
      ];
      const before = git();

      guarded(sessionWithViolation);

      expect(git()).toEqual(before);
    });
  });

  describe('a clean repair', () => {
    const cleanSession = (): void =>
      writeFileSync('src/app.ts', 'export const a = 2;\n');

    it('reports the changed files and keeps them', () => {
      const result = guarded(cleanSession);

      expect({
        result,
        content: readFileSync('src/app.ts', 'utf-8'),
      }).toEqual({
        result: { changed: ['src/app.ts'], violations: [], undone: false },
        content: 'export const a = 2;\n',
      });
    });

    it("saves the session's diff for the repair review", () => {
      guarded(cleanSession);

      expect(readFileSync(diffPath, 'utf-8')).toContain('+export const a = 2;');
    });

    it('leaves the installed yaawn payload out of the saved diff', () => {
      guarded(() => {
        cleanSession();
        mkdirSync('.yaawn/skills/yaawn-a', { recursive: true });
        writeFileSync('.yaawn/skills/yaawn-a/SKILL.md', '# copy\n');
      });

      expect(readFileSync(diffPath, 'utf-8')).not.toContain('.yaawn/skills/');
    });
  });
});
