import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  findDrift,
  payloadDir,
  payloadEntries,
  reportDrift,
  selfDir,
  syncPayload,
} from './sync-self.mjs';

// The real .yaawn/ copy is not compared here: a yaawn run in this repo leaves
// it behind the payload until /yaawn-verify ends (see AGENTS.md), so its
// verification must pass meanwhile. `npm run check:sync` compares it.

// Git and GitHub must treat every synced copy as generated: no diff of its
// content for a reviewer to read, collapsed in pull requests.
describe("the repository's .gitattributes", () => {
  const lines = fs
    .readFileSync(path.join(path.dirname(selfDir), '.gitattributes'), 'utf8')
    .split('\n');

  it.each(payloadEntries(payloadDir))(
    'hides the .yaawn/ copy of %s',
    (entry) => {
      const copy = fs.statSync(path.join(payloadDir, entry)).isDirectory()
        ? `.yaawn/${entry}/**`
        : `.yaawn/${entry}`;

      expect(lines).toContain(`${copy} -diff linguist-generated=true`);
    },
  );
});

describe('syncPayload', () => {
  let root = '';
  let source = '';
  let target = '';

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'yaawn-sync-self-'));
    source = path.join(root, 'agents');
    target = path.join(root, '.yaawn');
    fs.mkdirSync(path.join(source, 'skills', 'yaawn-a'), { recursive: true });
    fs.writeFileSync(
      path.join(source, 'skills', 'yaawn-a', 'SKILL.md'),
      'new\n',
    );
    fs.writeFileSync(path.join(source, 'yaawn-glossary.md'), 'glossary\n');
    fs.mkdirSync(path.join(target, 'skills', 'yaawn-gone'), {
      recursive: true,
    });
    fs.mkdirSync(path.join(target, 'skills', 'yaawn-a'), { recursive: true });
    fs.writeFileSync(
      path.join(target, 'skills', 'yaawn-a', 'SKILL.md'),
      'old\n',
    );
    fs.writeFileSync(
      path.join(target, 'skills', 'yaawn-gone', 'SKILL.md'),
      'gone\n',
    );
    fs.mkdirSync(path.join(target, 'plans'), { recursive: true });
    fs.writeFileSync(path.join(target, 'plans', 'yaawn-1-plan.md'), 'plan\n');
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('names every differing, missing and extra payload file', () => {
    expect(findDrift(source, target)).toEqual([
      'differs: skills/yaawn-a/SKILL.md',
      'extra: skills/yaawn-gone/SKILL.md',
      'missing: yaawn-glossary.md',
    ]);
  });

  it('makes the copy identical and leaves the team state alone', () => {
    syncPayload(source, target);

    expect(findDrift(source, target)).toEqual([]);
    expect(
      fs.readFileSync(path.join(target, 'plans', 'yaawn-1-plan.md'), 'utf8'),
    ).toBe('plan\n');
  });

  describe('test and fixture files, which the package does not ship', () => {
    beforeEach(() => {
      fs.writeFileSync(
        path.join(source, 'skills', 'yaawn-a', 'run.test.ts'),
        'test\n',
      );
      fs.writeFileSync(
        path.join(source, 'skills', 'yaawn-a', 'git.fixture.ts'),
        'fixture\n',
      );
    });

    it('stay out of the copy', () => {
      syncPayload(source, target);

      expect(fs.readdirSync(path.join(target, 'skills', 'yaawn-a'))).toEqual([
        'SKILL.md',
      ]);
    });

    it('are not missing from a synced copy', () => {
      syncPayload(source, target);

      expect(findDrift(source, target)).toEqual([]);
    });

    it('count as extra when left in the copy', () => {
      syncPayload(source, target);
      fs.writeFileSync(
        path.join(target, 'skills', 'yaawn-a', 'run.test.ts'),
        'test\n',
      );

      expect(findDrift(source, target)).toEqual([
        'extra: skills/yaawn-a/run.test.ts',
      ]);
    });
  });

  describe('a node_modules/ cache in the payload, which npm never packs', () => {
    beforeEach(() => {
      fs.mkdirSync(path.join(source, 'node_modules', '.vite'), {
        recursive: true,
      });
      fs.writeFileSync(
        path.join(source, 'node_modules', '.vite', 'results.json'),
        '{}\n',
      );
    });

    it('is no payload entry', () => {
      expect(payloadEntries(source)).toEqual(['skills', 'yaawn-glossary.md']);
    });

    it('stays out of the copy', () => {
      syncPayload(source, target);

      expect(fs.existsSync(path.join(target, 'node_modules'))).toBe(false);
      expect(findDrift(source, target)).toEqual([]);
    });
  });

  it('refuses a payload entry that would overwrite team state', () => {
    fs.mkdirSync(path.join(source, 'plans'));

    expect(() => syncPayload(source, target)).toThrow(/plans/);
  });

  describe('reportDrift', () => {
    beforeEach(() => {
      vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
      vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    });

    afterEach(() => {
      process.exitCode = undefined;
      vi.restoreAllMocks();
    });

    it('names every drifting file and the fix when the copy differs', () => {
      reportDrift(source, target);

      expect(process.stderr.write).toHaveBeenCalledWith(
        '.yaawn/ differs from packages/workflow/agents/ — run `npm run sync:self`:\n' +
          '  differs: skills/yaawn-a/SKILL.md\n' +
          '  extra: skills/yaawn-gone/SKILL.md\n' +
          '  missing: yaawn-glossary.md\n',
      );
    });

    it('fails when the copy differs', () => {
      reportDrift(source, target);

      expect(process.exitCode).toBe(1);
    });

    it('passes when the copy matches', () => {
      syncPayload(source, target);

      reportDrift(source, target);

      expect(process.exitCode).toBeUndefined();
    });
  });
});
