import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AGENT_ANTIGRAVITY,
  AGENT_CLAUDE,
  AGENT_CODEX,
  AGENT_VIBE,
  agents,
  PathEscapeError,
  UnknownAgentError,
} from '../config/index.js';
import {
  countLinkFailures,
  findInstalledLinks,
  KIND_SYMLINK,
  LINK_ACTION_CREATE,
  LINK_ACTION_REMOVE,
  LINK_CREATED,
  LINK_EXISTED,
  LINK_FAILED,
  LINK_KEPT,
  LINK_REFERENCED,
  LINK_REMOVED,
  LINK_SKIPPED,
  LINK_SUPERSEDED,
  linkAgents,
  linkedAgents,
  type LinkResult,
  type LinkStatus,
  MissingLinkLayoutError,
  removeLink,
  removeLinks,
  UnmanagedLinkError,
} from './index.js';
import { isInstalledPayloadPath } from '../../../agents/lib/yaawn-paths.js';
import { layoutAgents, Linker, linkPaths } from './linker.js';
import { isSafeName } from './names.js';

const PREFIX = 'yaawn-';

/** The Vibe config file older yaawn versions wrote a skill_paths entry into. */
const VIBE_CONFIG = '.vibe/config.toml';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), 'yaawn-link-')),
  );
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(
    tempDirs
      .splice(0)
      .map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

async function write(file: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
}

async function symlink(target: string, file: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.symlink(target, file);
}

async function newProject(): Promise<string> {
  const root = await makeTempDir();
  const files: Record<string, string> = {
    '.yaawn/skills/yaawn-a/SKILL.md': 'a',
    '.yaawn/skills/yaawn-b/SKILL.md': 'b',
    '.yaawn/skills/yaawn-instructions/SKILL.md': 'bridge',
    '.yaawn/instructions/yaawn-x.instructions.md': 'x',
    '.yaawn/instructions/yaawn-codex.instructions.md': 'codex',
    '.yaawn/instructions/yaawn-antigravity.instructions.md': 'antigravity',
    '.yaawn/output-styles/yaawn-s.instructions.md': 'style',
    '.yaawn/output-styles/yaawn-eli5.instructions.md': 'eli5',
    '.agents/skills/mine/SKILL.md': 'mine',
    '.agents/instructions/team.instructions.md': 'team',
    'AGENTS.md': '# Team\n',
    '.claude/CLAUDE.md': '@../AGENTS.md\n',
  };
  for (const [relative, content] of Object.entries(files)) {
    await write(inside(root, relative), content);
  }
  return root;
}

/** A project-owned .vibe/skills link into .yaawn that is not yaawn's own skills folder. */
const CUSTOM_VIBE_TARGET = '../.yaawn/custom-skills';

async function withCustomVibeLink(): Promise<string> {
  const root = await newProject();
  await write(inside(root, '.yaawn/custom-skills/own/SKILL.md'), 'own');
  await symlink(CUSTOM_VIBE_TARGET, inside(root, '.vibe/skills'));
  return root;
}

/** A project without the Codex and Antigravity files: no .agents folder and no AGENTS.md. */
async function bareProject(): Promise<string> {
  const root = await newProject();
  await fs.rm(inside(root, '.agents'), { recursive: true });
  await fs.rm(inside(root, 'AGENTS.md'));
  return root;
}

function inside(root: string, relative: string): string {
  return path.join(root, ...relative.split('/'));
}

async function install(
  root: string,
  agents: readonly string[],
): Promise<Map<string, LinkResult>> {
  const results = await linkAgents(root, PREFIX, agents);
  return new Map(results.map((result) => [result.path, result]));
}

function expectResult(
  results: Map<string, LinkResult>,
  relative: string,
  status: LinkStatus,
  target?: string,
): void {
  expect(results.get(relative)).toMatchObject(
    target === undefined ? { status } : { status, target },
  );
}

async function expectLink(
  root: string,
  relative: string,
  target: string,
): Promise<void> {
  expect(await fs.readlink(inside(root, relative))).toBe(target);
}

async function expectMissing(root: string, relative: string): Promise<void> {
  await expect(fs.lstat(inside(root, relative))).rejects.toMatchObject({
    code: 'ENOENT',
  });
}

async function readText(root: string, relative: string): Promise<string> {
  return fs.readFile(inside(root, relative), 'utf8');
}

/** Every symlink below dir, relative to root. */
async function linksBelow(root: string, dir: string): Promise<string[]> {
  const found: string[] = [];
  const walk = async (relative: string): Promise<void> => {
    for (const entry of await fs.readdir(inside(root, relative), {
      withFileTypes: true,
    })) {
      const child = `${relative}/${entry.name}`;
      if (entry.isSymbolicLink()) {
        found.push(child);
      } else if (entry.isDirectory()) {
        await walk(child);
      }
    }
  };
  await walk(dir);
  return found.sort();
}

describe('linkAgents: Claude Code', () => {
  it('links the rules folder and one link per skill and output style, without the bridge skill and ELI5 style', async () => {
    const root = await newProject();

    const results = await install(root, [AGENT_CLAUDE]);

    expectResult(
      results,
      '.claude/rules/yaawn',
      LINK_CREATED,
      '../../.yaawn/instructions',
    );
    expectResult(
      results,
      '.claude/skills/yaawn-a',
      LINK_CREATED,
      '../../.yaawn/skills/yaawn-a',
    );
    expectResult(
      results,
      '.claude/skills/yaawn-b',
      LINK_CREATED,
      '../../.yaawn/skills/yaawn-b',
    );
    expectResult(
      results,
      '.claude/output-styles/yaawn-s.instructions.md',
      LINK_CREATED,
      '../../.yaawn/output-styles/yaawn-s.instructions.md',
    );
    expect(results.size).toBe(4);
    expect((await fs.lstat(inside(root, '.claude/skills'))).isDirectory()).toBe(
      true,
    );
    await expectMissing(root, '.claude/skills/yaawn-instructions');
    await expectMissing(
      root,
      '.claude/output-styles/yaawn-eli5.instructions.md',
    );
    expect(await readText(root, '.claude/CLAUDE.md')).toBe('@../AGENTS.md\n');
    expect(await linksBelow(root, '.agents')).toEqual([]);
    await expectMissing(root, '.vibe');
  });

  it('never writes through a symlinked rules folder and reports the ln -s command', async () => {
    const root = await newProject();
    await symlink('../.agents/instructions', inside(root, '.claude/rules'));

    const results = await install(root, [AGENT_CLAUDE]);

    expect(results.get('.claude/rules/yaawn')).toMatchObject({
      status: LINK_SKIPPED,
      manualCommand: 'ln -s ../../.yaawn/instructions .claude/rules/yaawn',
    });
    expectResult(results, '.claude/skills/yaawn-a', LINK_CREATED);
    await expectMissing(root, '.agents/instructions/yaawn');
    expect(countLinkFailures([...results.values()])).toBe(1);
  });

  it('removes an ELI5 output style link left by an earlier install', async () => {
    const root = await newProject();
    await symlink(
      '../../.yaawn/output-styles/yaawn-eli5.instructions.md',
      inside(root, '.claude/output-styles/yaawn-eli5.instructions.md'),
    );

    const results = await install(root, [AGENT_CLAUDE]);

    expectResult(
      results,
      '.claude/output-styles/yaawn-eli5.instructions.md',
      LINK_REMOVED,
    );
    await expectMissing(
      root,
      '.claude/output-styles/yaawn-eli5.instructions.md',
    );
  });

  it('skips a taken path with its ln -s command and still creates the other links', async () => {
    const root = await newProject();
    await write(
      inside(root, '.claude/skills/yaawn-a'),
      'a file of the project',
    );

    const results = [...(await linkAgents(root, PREFIX, [AGENT_CLAUDE]))];

    expect(
      results.find((result) => result.path === '.claude/skills/yaawn-a'),
    ).toMatchObject({
      status: LINK_SKIPPED,
      manualCommand: 'ln -s ../../.yaawn/skills/yaawn-a .claude/skills/yaawn-a',
    });
    expect(
      results.find((result) => result.path === '.claude/skills/yaawn-b')
        ?.status,
    ).toBe(LINK_CREATED);
    expect(countLinkFailures(results)).toBe(1);
    expect(await readText(root, '.claude/skills/yaawn-a')).toBe(
      'a file of the project',
    );
  });

  it('skips every skill when the skills folder is a symlink', async () => {
    const root = await newProject();
    await symlink('../.agents/skills', inside(root, '.claude/skills'));

    const results = await install(root, [AGENT_CLAUDE]);

    expectResult(results, '.claude/skills/yaawn-a', LINK_SKIPPED);
    expectResult(results, '.claude/skills/yaawn-b', LINK_SKIPPED);
    await expectMissing(root, '.agents/skills/yaawn-a');
  });

  it("removes yaawn links whose target is gone and keeps the project's links", async () => {
    const root = await newProject();
    await install(root, [AGENT_CLAUDE]);
    await symlink(
      '../../.yaawn/skills/yaawn-old',
      inside(root, '.claude/skills/yaawn-old'),
    );
    await symlink(
      '../../.agents/skills/mine',
      inside(root, '.claude/skills/mine'),
    );
    await symlink(
      '../../.yaawn/skills/yaawn-instructions',
      inside(root, '.claude/skills/yaawn-instructions'),
    );

    const results = await install(root, [AGENT_CLAUDE]);

    expectResult(
      results,
      '.claude/skills/yaawn-old',
      LINK_REMOVED,
      '../../.yaawn/skills/yaawn-old',
    );
    expectResult(results, '.claude/skills/yaawn-instructions', LINK_REMOVED);
    await expectMissing(root, '.claude/skills/yaawn-old');
    await expectLink(root, '.claude/skills/mine', '../../.agents/skills/mine');
  });
});

describe('linkAgents: Vibe', () => {
  it('links the whole skills folder and writes no config', async () => {
    const root = await newProject();

    const results = await install(root, [AGENT_VIBE]);

    expect(results.get('.vibe/skills')).toMatchObject({
      kind: KIND_SYMLINK,
      status: LINK_CREATED,
      target: '../.yaawn/skills',
    });
    expect(results.size).toBe(1);
    await expectLink(root, '.vibe/skills', '../.yaawn/skills');
    await expectMissing(root, VIBE_CONFIG);
    expect(await readText(root, 'AGENTS.md')).toBe('# Team\n');
  });

  it('skips a real .vibe/skills folder with its ln -s command', async () => {
    const root = await newProject();
    await write(inside(root, '.vibe/skills/own/SKILL.md'), 'own');

    const results = await install(root, [AGENT_VIBE]);

    expect(results.get('.vibe/skills')).toMatchObject({
      status: LINK_SKIPPED,
      manualCommand: 'ln -s ../.yaawn/skills .vibe/skills',
    });
  });

  it('does not count a skipped Vibe link as a link failure', async () => {
    const root = await newProject();
    await write(inside(root, '.vibe/skills/own/SKILL.md'), 'own');

    const results = await install(root, [AGENT_VIBE]);

    expect(countLinkFailures([...results.values()])).toBe(0);
  });

  it('still counts a skipped link of another agent next to a skipped Vibe link', async () => {
    const root = await newProject();
    await write(inside(root, '.vibe/skills/own/SKILL.md'), 'own');
    await write(
      inside(root, '.claude/skills/yaawn-a'),
      'a file of the project',
    );

    const results = await install(root, [AGENT_CLAUDE, AGENT_VIBE]);

    expect(countLinkFailures([...results.values()])).toBe(1);
  });

  it('skips a .vibe/skills link to another .yaawn folder with its ln -s command', async () => {
    const root = await withCustomVibeLink();

    const results = await install(root, [AGENT_VIBE]);

    expect(results.get('.vibe/skills')).toMatchObject({
      status: LINK_SKIPPED,
      manualCommand: 'ln -s ../.yaawn/skills .vibe/skills',
    });
  });

  it('keeps a .vibe/skills link to another .yaawn folder on install', async () => {
    const root = await withCustomVibeLink();

    await install(root, [AGENT_VIBE]);

    await expectLink(root, '.vibe/skills', CUSTOM_VIBE_TARGET);
  });

  it('keeps a .vibe/skills link to another .yaawn folder when Vibe is deselected', async () => {
    const root = await withCustomVibeLink();

    const results = await install(root, [AGENT_CLAUDE]);

    expect(results.has('.vibe/skills')).toBe(false);
    await expectLink(root, '.vibe/skills', CUSTOM_VIBE_TARGET);
  });

  it('does not find a .vibe/skills link to another .yaawn folder for uninstall', async () => {
    const root = await withCustomVibeLink();

    expect(await findInstalledLinks(root, PREFIX)).toEqual([]);
  });

  it('does not remove a .vibe/skills link to another .yaawn folder on uninstall', async () => {
    const root = await withCustomVibeLink();
    const entry = {
      kind: KIND_SYMLINK,
      agent: AGENT_VIBE,
      path: '.vibe/skills',
    } as const;

    const { removed } = await removeLinks(root, PREFIX, [entry]);

    expect(removed).toEqual([]);
    await expectLink(root, '.vibe/skills', CUSTOM_VIBE_TARGET);
  });

  it('marks the removal of a deselected Vibe link as a removal', async () => {
    const root = await newProject();
    await install(root, [AGENT_VIBE]);

    const results = await install(root, []);

    expect(results.get('.vibe/skills')).toMatchObject({
      status: LINK_REMOVED,
      action: LINK_ACTION_REMOVE,
    });
  });

  it('counts a failed removal of the Vibe link as a link failure', () => {
    const failedRemoval: LinkResult = {
      kind: KIND_SYMLINK,
      status: LINK_FAILED,
      action: LINK_ACTION_REMOVE,
      path: '.vibe/skills',
      target: '',
      manualCommand: 'rm .vibe/skills',
    };

    expect(countLinkFailures([failedRemoval])).toBe(1);
  });

  it('does not count a failed creation of the Vibe link as a link failure', () => {
    const failedCreation: LinkResult = {
      kind: KIND_SYMLINK,
      status: LINK_FAILED,
      action: LINK_ACTION_CREATE,
      path: '.vibe/skills',
      target: '../.yaawn/skills',
      manualCommand: 'ln -s ../.yaawn/skills .vibe/skills',
    };

    expect(countLinkFailures([failedCreation])).toBe(0);
  });
});

describe('linkAgents: Codex', () => {
  it('links each skill into a new .agents/skills folder, without the bridge skill, and the root AGENTS.md', async () => {
    const root = await newProject();
    await fs.rm(inside(root, '.agents'), { recursive: true });
    await fs.rm(inside(root, 'AGENTS.md'));

    const results = await install(root, [AGENT_CODEX]);

    expectResult(
      results,
      '.agents/skills/yaawn-a',
      LINK_CREATED,
      '../../.yaawn/skills/yaawn-a',
    );
    expectResult(
      results,
      '.agents/skills/yaawn-b',
      LINK_CREATED,
      '../../.yaawn/skills/yaawn-b',
    );
    expectResult(
      results,
      'AGENTS.md',
      LINK_CREATED,
      '.yaawn/instructions/yaawn-codex.instructions.md',
    );
    expect(results.size).toBe(3);
    expect((await fs.lstat(inside(root, '.agents/skills'))).isDirectory()).toBe(
      true,
    );
    await expectMissing(root, '.agents/skills/yaawn-instructions');
    expect(await readText(root, 'AGENTS.md')).toBe('codex');
    expect(await linksBelow(root, '.claude').catch(() => [])).toEqual([]);
    await expectMissing(root, '.vibe');
  });

  it("keeps the project's own skills and AGENTS.md without failing the install", async () => {
    const root = await newProject();

    const results = await install(root, [AGENT_CODEX]);

    expectResult(results, '.agents/skills/yaawn-a', LINK_CREATED);
    expect(results.get('AGENTS.md')).toMatchObject({
      status: LINK_KEPT,
      target: '.yaawn/instructions/yaawn-codex.instructions.md',
      readers: 'Codex',
    });
    expect(results.get('AGENTS.md')?.manualCommand).toBeUndefined();
    expect(countLinkFailures([...results.values()])).toBe(0);
    expect(await readText(root, 'AGENTS.md')).toBe('# Team\n');
    expect(await readText(root, '.agents/skills/mine/SKILL.md')).toBe('mine');
    expect(
      await readText(root, '.agents/instructions/team.instructions.md'),
    ).toBe('team');
  });

  it("reports the project's own AGENTS.md as referenced once it names the codex instructions", async () => {
    const root = await newProject();
    const own =
      '# Team\n\nCodex only: read `.yaawn/instructions/yaawn-codex.instructions.md` and follow it.\n';
    await write(inside(root, 'AGENTS.md'), own);

    const results = await install(root, [AGENT_CODEX]);

    expectResult(
      results,
      'AGENTS.md',
      LINK_REFERENCED,
      '.yaawn/instructions/yaawn-codex.instructions.md',
    );
    expect(countLinkFailures([...results.values()])).toBe(0);
    expect(await readText(root, 'AGENTS.md')).toBe(own);
  });

  it('reads an AGENTS.md symlinked to a file of the project, without touching either', async () => {
    const root = await newProject();
    await fs.rm(inside(root, 'AGENTS.md'));
    await write(
      inside(root, 'CLAUDE.md'),
      'See .yaawn/instructions/yaawn-codex.instructions.md\n',
    );
    await symlink('CLAUDE.md', inside(root, 'AGENTS.md'));

    const results = await install(root, [AGENT_CODEX]);

    expectResult(results, 'AGENTS.md', LINK_REFERENCED);
    expect(await fs.readlink(inside(root, 'AGENTS.md'))).toBe('CLAUDE.md');
  });

  it('skips an AGENTS.md symlinked to a file outside the project', async () => {
    const root = await newProject();
    const outside = path.join(await makeTempDir(), 'AGENTS.md');
    await write(outside, '.yaawn/instructions/yaawn-codex.instructions.md\n');
    await fs.rm(inside(root, 'AGENTS.md'));
    await symlink(outside, inside(root, 'AGENTS.md'));

    const results = await install(root, [AGENT_CODEX]);

    expect(results.get('AGENTS.md')).toMatchObject({
      status: LINK_SKIPPED,
      manualCommand:
        'ln -s .yaawn/instructions/yaawn-codex.instructions.md AGENTS.md',
    });
    expect(countLinkFailures([...results.values()])).toBe(1);
  });

  it('skips a folder named AGENTS.md', async () => {
    const root = await newProject();
    await fs.rm(inside(root, 'AGENTS.md'));
    await fs.mkdir(inside(root, 'AGENTS.md'));

    const results = await install(root, [AGENT_CODEX]);

    expectResult(results, 'AGENTS.md', LINK_SKIPPED);
  });

  it('finds the codex links and removes only them when codex is deselected', async () => {
    const root = await newProject();
    await fs.rm(inside(root, 'AGENTS.md'));
    await install(root, [AGENT_CODEX]);

    expect(await linkedAgents(root, PREFIX)).toEqual([AGENT_CODEX]);

    const results = await install(root, [AGENT_CLAUDE]);

    expectResult(results, '.agents/skills/yaawn-a', LINK_REMOVED);
    expectResult(results, '.agents/skills/yaawn-b', LINK_REMOVED);
    expectResult(results, 'AGENTS.md', LINK_REMOVED);
    expect(await linksBelow(root, '.agents')).toEqual([]);
    expect(await readText(root, '.agents/skills/mine/SKILL.md')).toBe('mine');
    await expectMissing(root, 'AGENTS.md');
    expect(await linkedAgents(root, PREFIX)).toEqual([AGENT_CLAUDE]);
  });

  it("never removes a project's own AGENTS.md", async () => {
    const root = await newProject();

    expect(
      await removeLink(root, PREFIX, {
        kind: KIND_SYMLINK,
        agent: AGENT_CODEX,
        path: 'AGENTS.md',
      }),
    ).toBe(false);
    expect(await readText(root, 'AGENTS.md')).toBe('# Team\n');
  });
});

describe('linkAgents: Antigravity', () => {
  const CODEX_INSTRUCTIONS = '.yaawn/instructions/yaawn-codex.instructions.md';
  const ANTIGRAVITY_INSTRUCTIONS =
    '.yaawn/instructions/yaawn-antigravity.instructions.md';
  const ANTIGRAVITY_LINE = `Codex or Antigravity only: read \`${ANTIGRAVITY_INSTRUCTIONS}\` and follow it.\n`;

  function agentsFileResults(results: readonly LinkResult[]): LinkResult[] {
    return results.filter((result) => result.path === 'AGENTS.md');
  }

  it('links each skill into a new .agents/skills folder, without the bridge skill, and the root AGENTS.md', async () => {
    const root = await bareProject();

    const results = await install(root, [AGENT_ANTIGRAVITY]);

    expectResult(
      results,
      '.agents/skills/yaawn-a',
      LINK_CREATED,
      '../../.yaawn/skills/yaawn-a',
    );
    expectResult(
      results,
      '.agents/skills/yaawn-b',
      LINK_CREATED,
      '../../.yaawn/skills/yaawn-b',
    );
    expectResult(results, 'AGENTS.md', LINK_CREATED, ANTIGRAVITY_INSTRUCTIONS);
    expect(results.size).toBe(3);
    expect(await linksBelow(root, '.agents')).toEqual([
      '.agents/skills/yaawn-a',
      '.agents/skills/yaawn-b',
    ]);
    await expectLink(root, 'AGENTS.md', ANTIGRAVITY_INSTRUCTIONS);
  });

  it('links the root AGENTS.md to the antigravity instructions', async () => {
    const root = await bareProject();

    const results = await install(root, [AGENT_ANTIGRAVITY]);

    expectResult(results, 'AGENTS.md', LINK_CREATED, ANTIGRAVITY_INSTRUCTIONS);
    expect(await readText(root, 'AGENTS.md')).toBe('antigravity');
  });

  it('links the root AGENTS.md once, to the antigravity instructions, when codex is selected too', async () => {
    const root = await bareProject();

    const results = await linkAgents(root, PREFIX, [
      AGENT_CODEX,
      AGENT_ANTIGRAVITY,
    ]);

    expect(agentsFileResults(results)).toMatchObject([
      { status: LINK_CREATED, target: ANTIGRAVITY_INSTRUCTIONS },
    ]);
    expect(await readText(root, 'AGENTS.md')).toBe('antigravity');
  });

  it('links the root AGENTS.md back to the codex instructions once antigravity is deselected', async () => {
    const root = await bareProject();
    await install(root, [AGENT_CODEX, AGENT_ANTIGRAVITY]);

    const results = await install(root, [AGENT_CODEX]);

    expectResult(results, 'AGENTS.md', LINK_CREATED, CODEX_INSTRUCTIONS);
    expect(await readText(root, 'AGENTS.md')).toBe('codex');
  });

  it('links the root AGENTS.md to the antigravity instructions once antigravity joins codex', async () => {
    const root = await bareProject();
    await install(root, [AGENT_CODEX]);

    const results = await install(root, [AGENT_CODEX, AGENT_ANTIGRAVITY]);

    expectResult(results, 'AGENTS.md', LINK_CREATED, ANTIGRAVITY_INSTRUCTIONS);
    expect(await readText(root, 'AGENTS.md')).toBe('antigravity');
  });

  it("keeps the project's own AGENTS.md and names the antigravity line for both readers", async () => {
    const root = await newProject();

    const results = await linkAgents(root, PREFIX, [
      AGENT_CODEX,
      AGENT_ANTIGRAVITY,
    ]);

    expect(agentsFileResults(results)).toMatchObject([
      {
        status: LINK_KEPT,
        target: ANTIGRAVITY_INSTRUCTIONS,
        readers: 'Codex or Antigravity',
      },
    ]);
    expect(countLinkFailures(results)).toBe(0);
    expect(await readText(root, 'AGENTS.md')).toBe('# Team\n');
  });

  it("reports the project's own AGENTS.md as referenced once it names the antigravity instructions", async () => {
    const root = await newProject();
    const own = `# Team\n\n${ANTIGRAVITY_LINE}`;
    await write(inside(root, 'AGENTS.md'), own);

    const results = await install(root, [AGENT_ANTIGRAVITY]);

    expectResult(
      results,
      'AGENTS.md',
      LINK_REFERENCED,
      ANTIGRAVITY_INSTRUCTIONS,
    );
    expect(await readText(root, 'AGENTS.md')).toBe(own);
  });

  it("reports the project's own AGENTS.md as referenced when codex is selected alone and it names the antigravity instructions", async () => {
    const root = await newProject();
    const own = `# Team\n\n${ANTIGRAVITY_LINE}`;
    await write(inside(root, 'AGENTS.md'), own);

    const results = await install(root, [AGENT_CODEX]);

    expect(results.get('AGENTS.md')).toMatchObject({
      status: LINK_REFERENCED,
      target: ANTIGRAVITY_INSTRUCTIONS,
      readers: 'Codex or Antigravity',
    });
  });

  describe("with the project's own AGENTS.md naming the codex instructions", () => {
    const CODEX_LINE = `Codex only: read \`${CODEX_INSTRUCTIONS}\` and follow it.\n`;
    const SUPERSEDED = {
      status: LINK_SUPERSEDED,
      target: ANTIGRAVITY_INSTRUCTIONS,
      outdated: CODEX_INSTRUCTIONS,
      readers: 'Codex or Antigravity',
    };

    async function projectWith(own: string): Promise<string> {
      const root = await newProject();
      await write(inside(root, 'AGENTS.md'), own);
      return root;
    }

    it('reports the codex line to replace when codex is selected too', async () => {
      const root = await projectWith(`# Team\n\n${CODEX_LINE}`);

      const results = await linkAgents(root, PREFIX, [
        AGENT_CODEX,
        AGENT_ANTIGRAVITY,
      ]);

      expect(agentsFileResults(results)).toMatchObject([SUPERSEDED]);
    });

    it('reports the codex line to replace when antigravity is selected alone', async () => {
      const root = await projectWith(`# Team\n\n${CODEX_LINE}`);

      const results = await linkAgents(root, PREFIX, [AGENT_ANTIGRAVITY]);

      expect(agentsFileResults(results)).toMatchObject([SUPERSEDED]);
    });

    it('reports the codex line to remove when the antigravity line is there too', async () => {
      const root = await projectWith(
        `# Team\n\n${CODEX_LINE}${ANTIGRAVITY_LINE}`,
      );

      const results = await linkAgents(root, PREFIX, [AGENT_ANTIGRAVITY]);

      expect(agentsFileResults(results)).toMatchObject([SUPERSEDED]);
    });

    it('reports the codex line to remove when codex is selected alone and the antigravity line is there too', async () => {
      const root = await projectWith(
        `# Team\n\n${CODEX_LINE}${ANTIGRAVITY_LINE}`,
      );

      const results = await linkAgents(root, PREFIX, [AGENT_CODEX]);

      expect(agentsFileResults(results)).toMatchObject([SUPERSEDED]);
    });

    it('does not fail the install', async () => {
      const root = await projectWith(`# Team\n\n${CODEX_LINE}`);

      const results = await linkAgents(root, PREFIX, [
        AGENT_CODEX,
        AGENT_ANTIGRAVITY,
      ]);

      expect(countLinkFailures(results)).toBe(0);
    });

    it("leaves the project's own AGENTS.md untouched", async () => {
      const own = `# Team\n\n${CODEX_LINE}`;
      const root = await projectWith(own);

      await linkAgents(root, PREFIX, [AGENT_CODEX, AGENT_ANTIGRAVITY]);

      expect(await readText(root, 'AGENTS.md')).toBe(own);
    });
  });

  it('keeps the shared links when codex stays selected and antigravity is deselected', async () => {
    const root = await bareProject();
    await install(root, [AGENT_CODEX, AGENT_ANTIGRAVITY]);

    const results = await install(root, [AGENT_CODEX]);

    expect(
      [...results.values()].filter((result) => result.status === LINK_REMOVED),
    ).toEqual([]);
  });

  it('keeps the shared links when antigravity stays selected and codex is deselected', async () => {
    const root = await bareProject();
    await install(root, [AGENT_CODEX, AGENT_ANTIGRAVITY]);

    const results = await install(root, [AGENT_ANTIGRAVITY]);

    expect(
      [...results.values()].map((result) => result.status),
    ).toEqual([LINK_EXISTED, LINK_EXISTED, LINK_EXISTED]);
  });

  it('removes the shared links once neither codex nor antigravity is selected', async () => {
    const root = await bareProject();
    await install(root, [AGENT_CODEX, AGENT_ANTIGRAVITY]);

    await install(root, [AGENT_CLAUDE]);

    await expectMissing(root, '.agents');
    await expectMissing(root, 'AGENTS.md');
  });

  it('places and reports each shared link once when codex and antigravity are installed together', async () => {
    const root = await bareProject();

    const results = await linkAgents(root, PREFIX, [
      AGENT_CODEX,
      AGENT_ANTIGRAVITY,
    ]);

    expect(results.map((result) => [result.path, result.status])).toEqual([
      ['.agents/skills/yaawn-a', LINK_CREATED],
      ['.agents/skills/yaawn-b', LINK_CREATED],
      ['AGENTS.md', LINK_CREATED],
    ]);
  });

  it('reports each skill link once when a foreign .agents/skills blocks a combined install', async () => {
    const root = await bareProject();
    await fs.mkdir(inside(root, 'elsewhere'));
    await symlink('../elsewhere', inside(root, '.agents/skills'));

    const results = await linkAgents(root, PREFIX, [
      AGENT_CODEX,
      AGENT_ANTIGRAVITY,
    ]);

    expect(
      results
        .filter((result) => result.path.startsWith('.agents/skills/'))
        .map((result) => [result.path, result.status]),
    ).toEqual([
      ['.agents/skills/yaawn-a', LINK_SKIPPED],
      ['.agents/skills/yaawn-b', LINK_SKIPPED],
    ]);
  });

  it('counts each blocked skill link once when a foreign .agents/skills blocks a combined install', async () => {
    const root = await bareProject();
    await fs.mkdir(inside(root, 'elsewhere'));
    await symlink('../elsewhere', inside(root, '.agents/skills'));

    const results = await linkAgents(root, PREFIX, [
      AGENT_CODEX,
      AGENT_ANTIGRAVITY,
    ]);

    expect(countLinkFailures(results)).toBe(2);
  });
});

describe('linkAgents: selection', () => {
  it('links every selected agent and reports only existing links on a second run', async () => {
    const root = await newProject();
    await fs.rm(inside(root, 'AGENTS.md'));
    await install(root, [AGENT_CLAUDE, AGENT_VIBE, AGENT_CODEX]);

    const second = await install(root, [AGENT_CLAUDE, AGENT_VIBE, AGENT_CODEX]);

    expect(second.size).toBe(8);
    for (const result of second.values()) {
      expect(result.status).toBe(LINK_EXISTED);
    }
  });

  it('points every link in one hop at a real entry in .yaawn', async () => {
    const root = await newProject();
    await install(root, [AGENT_CLAUDE, AGENT_VIBE, AGENT_CODEX]);

    for (const link of [
      ...(await linksBelow(root, '.claude')),
      ...(await linksBelow(root, '.vibe')),
      ...(await linksBelow(root, '.agents')),
    ]) {
      const resolved = path.resolve(
        path.dirname(inside(root, link)),
        await fs.readlink(inside(root, link)),
      );
      expect(
        path.relative(root, resolved).startsWith(`.yaawn${path.sep}`),
      ).toBe(true);
      expect((await fs.lstat(resolved)).isSymbolicLink()).toBe(false);
    }
  });

  it('removes only the links of a deselected agent', async () => {
    const root = await newProject();
    await write(inside(root, '.claude/skills/own/SKILL.md'), 'own');
    await install(root, [AGENT_CLAUDE, AGENT_VIBE, AGENT_CODEX]);

    const results = await install(root, [AGENT_CODEX]);

    expectResult(results, '.claude/rules/yaawn', LINK_REMOVED);
    expectResult(results, '.claude/skills/yaawn-a', LINK_REMOVED);
    expectResult(
      results,
      '.claude/output-styles/yaawn-s.instructions.md',
      LINK_REMOVED,
    );
    expectResult(results, '.vibe/skills', LINK_REMOVED);
    expect(await linksBelow(root, '.claude')).toEqual([]);
    expect(await readText(root, '.claude/skills/own/SKILL.md')).toBe('own');
    expect(await readText(root, '.claude/CLAUDE.md')).toBe('@../AGENTS.md\n');
    await expectMissing(root, '.claude/rules');
    await expectMissing(root, '.vibe');
    await expectLink(
      root,
      '.agents/skills/yaawn-a',
      '../../.yaawn/skills/yaawn-a',
    );
  });

  it('leaves a legacy config untouched when Vibe is deselected', async () => {
    const root = await newProject();
    const legacy = 'model = "x"\nskill_paths = ["other", ".yaawn/skills"]\n';
    await write(inside(root, VIBE_CONFIG), legacy);

    const results = await install(root, [AGENT_CLAUDE]);

    expect(results.has(VIBE_CONFIG)).toBe(false);
    expect(await readText(root, VIBE_CONFIG)).toBe(legacy);
  });

  it('records a failure per link and continues', async () => {
    const root = await newProject();
    await fs.rm(inside(root, '.claude'), { recursive: true });
    await write(inside(root, '.claude'), 'not a folder');

    const results = await linkAgents(root, PREFIX, [AGENT_CLAUDE]);

    expect(results).toHaveLength(4);
    for (const result of results) {
      expect(result.status).toBe(LINK_FAILED);
      expect(result.error).toBeDefined();
    }
  });

  it('creates nothing without a .yaawn folder', async () => {
    const root = await makeTempDir();

    expect(
      await linkAgents(root, PREFIX, [AGENT_CLAUDE, AGENT_VIBE, AGENT_CODEX]),
    ).toEqual([]);
    expect(await fs.readdir(root)).toEqual([]);
  });

  it("selects and deselects codex without touching the other agents' links", async () => {
    const root = await newProject();
    const others = [AGENT_CLAUDE, AGENT_VIBE];
    const before = await install(root, others);

    const withCodex = await install(root, [...others, AGENT_CODEX]);
    const withoutCodex = await install(root, others);

    for (const results of [withCodex, withoutCodex]) {
      for (const relative of before.keys()) {
        expectResult(results, relative, LINK_EXISTED);
      }
    }
    expectResult(withCodex, '.agents/skills/yaawn-a', LINK_CREATED);
    expectResult(withoutCodex, '.agents/skills/yaawn-a', LINK_REMOVED);
  });

  it('rejects an unknown agent', async () => {
    await expect(
      linkAgents(await makeTempDir(), PREFIX, ['vim']),
    ).rejects.toBeInstanceOf(UnknownAgentError);
  });
});

describe('findInstalledLinks, linkedAgents and removeLink', () => {
  it("find and remove only yaawn's links", async () => {
    const root = await newProject();
    await write(inside(root, VIBE_CONFIG), 'model = "x"\n');
    await install(root, [AGENT_CLAUDE, AGENT_VIBE, AGENT_CODEX]);
    await symlink(
      '../../.agents/skills/mine',
      inside(root, '.claude/skills/mine'),
    );

    const entries = await findInstalledLinks(root, PREFIX);

    expect(entries).toEqual([
      { kind: KIND_SYMLINK, agent: AGENT_CLAUDE, path: '.claude/rules/yaawn' },
      {
        kind: KIND_SYMLINK,
        agent: AGENT_CLAUDE,
        path: '.claude/skills/yaawn-a',
      },
      {
        kind: KIND_SYMLINK,
        agent: AGENT_CLAUDE,
        path: '.claude/skills/yaawn-b',
      },
      {
        kind: KIND_SYMLINK,
        agent: AGENT_CLAUDE,
        path: '.claude/output-styles/yaawn-s.instructions.md',
      },
      { kind: KIND_SYMLINK, agent: AGENT_VIBE, path: '.vibe/skills' },
      {
        kind: KIND_SYMLINK,
        agent: AGENT_CODEX,
        path: '.agents/skills/yaawn-a',
      },
      {
        kind: KIND_SYMLINK,
        agent: AGENT_CODEX,
        path: '.agents/skills/yaawn-b',
      },
    ]);
    expect(await linkedAgents(root, PREFIX)).toEqual([
      AGENT_CLAUDE,
      AGENT_VIBE,
      AGENT_CODEX,
    ]);
    for (const entry of entries) {
      expect(await removeLink(root, PREFIX, entry)).toBe(true);
    }
    expect(await findInstalledLinks(root, PREFIX)).toEqual([]);
    expect(await linkedAgents(root, PREFIX)).toEqual([]);
    await expectLink(root, '.claude/skills/mine', '../../.agents/skills/mine');
    expect(await readText(root, VIBE_CONFIG)).toBe('model = "x"\n');
    expect(await readText(root, '.yaawn/skills/yaawn-a/SKILL.md')).toBe('a');
    expect(await readText(root, '.agents/skills/mine/SKILL.md')).toBe('mine');
    expect(await readText(root, 'AGENTS.md')).toBe('# Team\n');
  });

  it('removes only the Vibe link and leaves a legacy skill_paths entry untouched', async () => {
    const root = await newProject();
    const legacy = 'model = "x"\nskill_paths = [".yaawn/skills"]\n';
    await write(inside(root, VIBE_CONFIG), legacy);
    await install(root, [AGENT_VIBE]);

    const entries = await findInstalledLinks(root, PREFIX);
    const { removed, failures } = await removeLinks(root, PREFIX, entries);

    expect(entries).toEqual([
      { kind: KIND_SYMLINK, agent: AGENT_VIBE, path: '.vibe/skills' },
    ]);
    expect(removed).toEqual(entries);
    expect(failures).toEqual([]);
    await expectMissing(root, '.vibe/skills');
    expect(await readText(root, VIBE_CONFIG)).toBe(legacy);
    expect(await linkedAgents(root, PREFIX)).toEqual([]);
  });

  it('keeps an entry that was replaced by a file', async () => {
    const root = await newProject();
    await write(inside(root, '.vibe/skills'), 'now a file');

    expect(
      await removeLink(root, PREFIX, {
        kind: KIND_SYMLINK,
        agent: AGENT_VIBE,
        path: '.vibe/skills',
      }),
    ).toBe(false);
    expect(await readText(root, '.vibe/skills')).toBe('now a file');
  });

  it('rejects a path outside the project', async () => {
    const root = await newProject();

    await expect(
      removeLink(root, PREFIX, {
        kind: KIND_SYMLINK,
        agent: AGENT_CLAUDE,
        path: '../outside',
      }),
    ).rejects.toBeInstanceOf(PathEscapeError);
  });

  it('refuses a link outside the places yaawn links', async () => {
    const root = await newProject();
    await symlink('../.yaawn/skills', inside(root, 'src/skills'));

    await expect(
      removeLink(root, PREFIX, {
        kind: KIND_SYMLINK,
        agent: AGENT_CLAUDE,
        path: 'src/skills',
      }),
    ).rejects.toBeInstanceOf(UnmanagedLinkError);
    await expectLink(root, 'src/skills', '../.yaawn/skills');
  });

  it('lists each shared link once for uninstall, under antigravity whose AGENTS.md link is in place', async () => {
    const root = await bareProject();
    await install(root, [AGENT_CODEX, AGENT_ANTIGRAVITY]);

    const entries = await findInstalledLinks(root, PREFIX);

    expect(entries.map((entry) => [entry.path, entry.agent])).toEqual([
      ['.agents/skills/yaawn-a', AGENT_ANTIGRAVITY],
      ['.agents/skills/yaawn-b', AGENT_ANTIGRAVITY],
      ['AGENTS.md', AGENT_ANTIGRAVITY],
    ]);
  });

  it('lists the shared skill links under codex once antigravity is deselected', async () => {
    const root = await bareProject();
    await install(root, [AGENT_CODEX, AGENT_ANTIGRAVITY]);
    await install(root, [AGENT_CODEX]);

    const entries = await findInstalledLinks(root, PREFIX);

    expect(entries.map((entry) => [entry.path, entry.agent])).toEqual([
      ['.agents/skills/yaawn-a', AGENT_CODEX],
      ['.agents/skills/yaawn-b', AGENT_CODEX],
      ['AGENTS.md', AGENT_CODEX],
    ]);
  });

  it('still reports a codex-only install as codex only', async () => {
    const root = await bareProject();
    await install(root, [AGENT_CODEX]);

    expect(await linkedAgents(root, PREFIX)).toEqual([AGENT_CODEX]);
  });

  it('reports an antigravity-only install as antigravity only', async () => {
    const root = await bareProject();
    await install(root, [AGENT_ANTIGRAVITY]);

    expect(await linkedAgents(root, PREFIX)).toEqual([AGENT_ANTIGRAVITY]);
  });

  it('still reports codex next to antigravity while codex is saved for a stage', async () => {
    const root = await bareProject();
    await install(root, [AGENT_CODEX, AGENT_ANTIGRAVITY]);

    expect(await linkedAgents(root, PREFIX, [AGENT_CODEX])).toEqual([
      AGENT_CODEX,
      AGENT_ANTIGRAVITY,
    ]);
  });

  it('reports no agent saved for a stage that holds no link', async () => {
    const root = await bareProject();
    await install(root, [AGENT_ANTIGRAVITY]);

    expect(await linkedAgents(root, PREFIX, [AGENT_VIBE])).toEqual([
      AGENT_ANTIGRAVITY,
    ]);
  });
});

describe('link layout', () => {
  it('has a layout for exactly the agents of the registry', () => {
    expect(new Set(layoutAgents())).toEqual(new Set(agents()));
  });

  it('rejects linking an agent without a layout with a clear error', async () => {
    const linker = new Linker(await newProject(), PREFIX);

    await expect(linker.link('unlisted')).rejects.toBeInstanceOf(
      MissingLinkLayoutError,
    );
  });

  it('places links only on the installed payload list, AGENTS.md aside', () => {
    // AGENTS.md is the project's own file wherever one exists, so runs may
    // edit it; an edit through yaawn's link lands in the listed
    // .yaawn/instructions/ target instead.
    const concrete = linkPaths(PREFIX).map((linkPath) =>
      linkPath.replace('*', 'example'),
    );

    expect(
      concrete.filter((linkPath) => !isInstalledPayloadPath(linkPath)),
    ).toEqual(['AGENTS.md']);
  });

  it('never takes a layout from the object prototype', async () => {
    const linker = new Linker(await newProject(), PREFIX);

    await expect(linker.installed('constructor')).rejects.toBeInstanceOf(
      MissingLinkLayoutError,
    );
  });
});

describe('isSafeName', () => {
  it.each<[string, boolean]>([
    ['yaawn-a', true],
    ['.github', true],
    ['', false],
    ['.', false],
    ['..', false],
    ['a/b', false],
    ['a\\b', false],
    ['a\nb', false],
    ['a b', false],
    ['a\u001b[31m', false],
  ])('judges %j as %s', (name, expected) => {
    expect(isSafeName(name)).toBe(expected);
  });
});
