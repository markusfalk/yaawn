import { readFileSync, readdirSync } from 'node:fs';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { installedPayloadPaths, isInstalledPayloadPath } from './yaawn-paths.js';

interface SyncTarget {
  source: string;
  target: string;
  seedOnly: string[];
  removeFirst: string[];
  renames?: Record<string, string>;
}

// The installer's own record of what it writes: each target copies its whole
// source folder, renames top-level files, and leaves seed-only files alone
// once they exist.
const packageRoot = new URL('../../', import.meta.url);
const installTasks = JSON.parse(
  readFileSync(new URL('config/install-tasks.json', packageRoot), 'utf-8'),
) as { syncTargets: SyncTarget[] };

// Every file below a source folder, relative to it. A node_modules folder a
// test run may leave behind never ships, so it is skipped.
const sourceFiles = (source: string): string[] => {
  const sourceDir = fileURLToPath(new URL(source, packageRoot));
  return readdirSync(sourceDir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(sourceDir, `${entry.parentPath}/${entry.name}`))
    .filter((path) => !path.split('/').includes('node_modules'));
};

const installedName = ({ renames = {} }: SyncTarget, relative: string): string =>
  relative.includes('/') ? relative : (renames[relative] ?? relative);

const overwrittenPaths = installTasks.syncTargets.flatMap((target) => [
  ...target.removeFirst.map((glob) => `${target.target}/${glob}`),
  ...sourceFiles(target.source)
    .filter((relative) => !target.seedOnly.includes(relative))
    .map((relative) => `${target.target}/${installedName(target, relative)}`),
]);

const seedOnlyPaths = installTasks.syncTargets.flatMap(({ target, seedOnly }) =>
  seedOnly.map((relative) => `${target}/${relative}`),
);

const installTargetRoots = installTasks.syncTargets.map(({ target }) => `${target}/`);

describe('installedPayloadPaths', () => {
  it('covers every path an install overwrites', () => {
    expect(overwrittenPaths.filter((path) => !isInstalledPayloadPath(path))).toEqual([]);
  });

  it('leaves the seed-only files to the team', () => {
    expect(seedOnlyPaths.filter(isInstalledPayloadPath)).toEqual([]);
  });

  it('names no install-target path that no install writes', () => {
    const installEntries = installedPayloadPaths.filter((pathspec) =>
      installTargetRoots.some((root) => pathspec.startsWith(root)),
    );
    expect(installEntries.filter((pathspec) => !overwrittenPaths.includes(pathspec))).toEqual([]);
  });
});

describe('isInstalledPayloadPath', () => {
  it.each([
    '.yaawn/skills/yaawn-implement/SKILL.md',
    '.yaawn/lib/yaawn-paths.ts',
    '.yaawn/instructions/yaawn-declarative.instructions.md',
    '.yaawn/yaawn-adr.md',
    '.yaawn/.gitignore',
    '.github/ISSUE_TEMPLATE/yaawn-story.md',
    '.claude/rules/yaawn',
    '.claude/rules/yaawn/yaawn-personas.instructions.md',
    '.claude/skills/yaawn-implement',
    '.claude/output-styles/yaawn-concise.md',
    '.vibe/skills',
    '.vibe/skills/yaawn-implement/SKILL.md',
    '.agents/skills/yaawn-implement',
  ])('accepts the installed path %s', (path) => {
    expect(isInstalledPayloadPath(path)).toBe(true);
  });

  it.each([
    '.yaawn/plans/yaawn-207-progress.md',
    '.yaawn/metrics/runs/yaawn-207.jsonl',
    '.yaawn/adr/0001-two-copies.md',
    '.yaawn/roles/developer.md',
    '.yaawn/yaawn-settings.json',
    '.yaawn/yaawn-definition-of-done.md',
    '.yaawn/yaawn-verification-commands.md',
    '.yaawn/yaawn-project-glossary.md',
    '.yaawn/instructions/team-style.instructions.md',
    '.claude/rules/yaawnish',
    '.vibe/skills-extra/notes.md',
    '.github/ISSUE_TEMPLATE/bug.md',
    'AGENTS.md',
    'src/yaawn-adr.md',
  ])('rejects the team-owned path %s', (path) => {
    expect(isInstalledPayloadPath(path)).toBe(false);
  });
});
