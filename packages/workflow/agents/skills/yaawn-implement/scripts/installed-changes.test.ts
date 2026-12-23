import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  InstalledPayloadWatch,
  conflictInstalledChanges,
  installedChanges,
} from './installed-changes.js';
import { gitIn, initGitRepo } from './temp-git.fixture.js';

const installedSkill = '.yaawn/skills/yaawn-a/SKILL.md';
const skillLink = '.claude/skills/yaawn-a';

const seedFiles: Record<string, string> = {
  [installedSkill]: '# skill\n',
  '.yaawn/yaawn-definition-of-done.md': '# done\n',
  'src/app.ts': 'export const a = 1;\n',
};

describe('installedChanges', () => {
  it('keeps only the changed paths on the installed payload list, each naming its stage', () => {
    expect(
      installedChanges([installedSkill, 'src/app.ts', 'AGENTS.md'], 'fix'),
    ).toEqual([{ kind: 'changed', file: installedSkill, stage: 'fix' }]);
  });
});

describe('installed yaawn file detection against a temp git repo', () => {
  let repo: string;
  let previousCwd: string;

  beforeEach(() => {
    previousCwd = process.cwd();
    repo = mkdtempSync(path.join(tmpdir(), 'yaawn-installed-changes-'));
    initGitRepo(repo, seedFiles);
    mkdirSync(path.join(repo, '.claude/skills'), { recursive: true });
    symlinkSync('../../.yaawn/skills/yaawn-a', path.join(repo, skillLink));
    gitIn(repo, ['add', '-A']);
    gitIn(repo, ['commit', '-q', '-m', 'link']);
    process.chdir(repo);
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(repo, { recursive: true, force: true });
  });

  // Runs <edit> as an unguarded session between the two snapshots.
  const watched = (edit: () => void) => {
    const watch = InstalledPayloadWatch.start('implement');
    edit();
    return watch.finish();
  };

  it('flags an installed yaawn file an unguarded session changed, naming its stage', () => {
    const checks = watched(() => writeFileSync(installedSkill, '# edited\n'));

    expect(checks).toEqual([
      { kind: 'changed', file: installedSkill, stage: 'implement' },
    ]);
  });

  it('flags a link the session replaced with a file', () => {
    const checks = watched(() => {
      unlinkSync(skillLink);
      writeFileSync(skillLink, 'replaced\n');
    });

    expect(checks).toEqual([
      { kind: 'changed', file: skillLink, stage: 'implement' },
    ]);
  });

  it("flags nothing when the session changed only the team's own files", () => {
    const checks = watched(() => {
      writeFileSync('src/app.ts', 'export const a = 2;\n');
      writeFileSync('.yaawn/yaawn-definition-of-done.md', '# done, edited\n');
    });

    expect(checks).toEqual([]);
  });

  it('reverts nothing it flags', () => {
    watched(() => writeFileSync(installedSkill, '# edited\n'));

    expect(readFileSync(installedSkill, 'utf-8')).toBe('# edited\n');
  });

  describe("with the project's own real .vibe/skills directory", () => {
    const ownSkill = '.vibe/skills/team-skill/SKILL.md';

    beforeEach(() => {
      mkdirSync(path.dirname(ownSkill), { recursive: true });
      writeFileSync(ownSkill, '# team skill\n');
    });

    it('flags nothing when the session changed a file inside it', () => {
      const checks = watched(() => writeFileSync(ownSkill, '# edited\n'));

      expect(checks).toEqual([]);
    });
  });

  it('flags a .vibe/skills link the session replaced with a real directory', () => {
    mkdirSync('.vibe');
    symlinkSync('../.yaawn/skills', '.vibe/skills');

    const checks = watched(() => {
      unlinkSync('.vibe/skills');
      mkdirSync('.vibe/skills/yaawn-a', { recursive: true });
      writeFileSync('.vibe/skills/yaawn-a/SKILL.md', '# replaced\n');
    });

    expect(checks).toEqual([
      { kind: 'changed', file: '.vibe/skills', stage: 'implement' },
    ]);
  });

  describe('with files the project ignores', () => {
    const ignoredSkill = '.yaawn/skills/yaawn-ignored/SKILL.md';
    const ignoredLink = '.claude/skills/yaawn-ignored';
    const ignoredNotes = 'notes/todo.md';

    beforeEach(() => {
      writeFileSync(
        '.gitignore',
        ['.yaawn/skills/yaawn-ignored/', ignoredLink, 'notes/', ''].join('\n'),
      );
      mkdirSync(path.dirname(ignoredSkill), { recursive: true });
      writeFileSync(ignoredSkill, '# ignored skill\n');
      symlinkSync('../../.yaawn/skills/yaawn-ignored', ignoredLink);
      mkdirSync('notes');
      writeFileSync(ignoredNotes, '- one\n');
    });

    it('flags an ignored installed yaawn file the session changed, naming its stage', () => {
      const checks = watched(() => writeFileSync(ignoredSkill, '# edited\n'));

      expect(checks).toEqual([
        { kind: 'changed', file: ignoredSkill, stage: 'implement' },
      ]);
    });

    it('flags an ignored installed link the session replaced with a file', () => {
      const checks = watched(() => {
        unlinkSync(ignoredLink);
        writeFileSync(ignoredLink, 'replaced\n');
      });

      expect(checks).toEqual([
        { kind: 'changed', file: ignoredLink, stage: 'implement' },
      ]);
    });

    it('flags nothing when the session changed an ignored file off the installed payload list', () => {
      const checks = watched(() => writeFileSync(ignoredNotes, '- two\n'));

      expect(checks).toEqual([]);
    });

    it('writes no ignored installed file into the object database', () => {
      writeFileSync(ignoredSkill, 'token=not-for-the-repository\n');
      const blob = gitIn(repo, ['hash-object', ignoredSkill]).trim();

      watched(() => writeFileSync(ignoredSkill, '# edited\n'));

      expect(() => gitIn(repo, ['cat-file', '-e', blob])).toThrow();
    });

    it('flags an ignored installed yaawn file a conflict session changed', () => {
      const watch = InstalledPayloadWatch.start('implement conflict');
      writeFileSync(ignoredSkill, '# edited\n');

      expect(watch.finishConflict('HEAD')).toEqual([
        { kind: 'changed', file: ignoredSkill, stage: 'implement conflict' },
      ]);
    });
  });

  it('flags a conflict change only where it does not keep the given revision', () => {
    // The skill is back at HEAD's version; the other file is not.
    writeFileSync('.yaawn/skills/yaawn-a/other.md', '# conflicted\n');

    const checks = conflictInstalledChanges(
      [installedSkill, '.yaawn/skills/yaawn-a/other.md', 'src/app.ts'],
      'implement conflict',
      'HEAD',
    );

    expect(checks).toEqual([
      {
        kind: 'changed',
        file: '.yaawn/skills/yaawn-a/other.md',
        stage: 'implement conflict',
      },
    ]);
  });

  it('flags no conflict change for a link that keeps the given revision', () => {
    const checks = conflictInstalledChanges(
      [skillLink],
      'implement conflict',
      'HEAD',
    );

    expect(checks).toEqual([]);
  });
});

describe('installed yaawn file detection outside a git repo', () => {
  let dir: string;
  let previousCwd: string;

  beforeEach(() => {
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), 'yaawn-no-repo-'));
    process.chdir(dir);
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  it('records one note for the session when the snapshot fails, and throws nothing', () => {
    const watch = InstalledPayloadWatch.start('fix');

    expect(watch.finish()).toEqual([
      { kind: 'unchecked', stage: 'fix', reason: expect.any(String) },
    ]);
  });
});
