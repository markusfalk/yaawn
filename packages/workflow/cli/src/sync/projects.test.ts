import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { type Config, loadConfig } from '../config/index.js';
import {
  captureProjects,
  findProjectsLine,
  mergeProjects,
  parseFlowList,
  type ProjectsResult,
} from './projects.js';

const packageConfigRoot = fileURLToPath(new URL('../../..', import.meta.url));
const templateDir = '.github/ISSUE_TEMPLATE';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), 'yaawn-projects-')),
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

const template = (projectsLine: string): string =>
  `---\nname: Yaawn Story\n${projectsLine}\ntitle: ""\n---\n\n## Goal\n`;

interface Project {
  readonly config: Config;
  readonly root: string;
  file(name: string): string;
  read(name: string): Promise<string>;
  /** Captures, then merges the entered names, as one install run does. */
  install(entered: readonly string[]): Promise<ProjectsResult>;
}

/** Uses the shipped install-tasks.json, so the templates sit where a real install puts them. */
async function newProject(
  templates: Readonly<Record<string, string>>,
): Promise<Project> {
  const config = loadConfig(packageConfigRoot);
  const root = await makeTempDir();
  const file = (name: string): string =>
    path.join(root, ...templateDir.split('/'), name);
  await fs.mkdir(path.dirname(file('any')), { recursive: true });
  for (const [name, content] of Object.entries(templates)) {
    await fs.writeFile(file(name), content);
  }
  return {
    config,
    root,
    file,
    read: (name) => fs.readFile(file(name), 'utf8'),
    install: async (entered) =>
      mergeProjects(config, root, await captureProjects(config, root), entered),
  };
}

describe('parseFlowList', () => {
  it.each([
    ['an empty list', '[]', []],
    ['one double-quoted name', '["Team Board"]', ['Team Board']],
    ['double-quoted, single-quoted and plain names', '["A", \'B\', C]', ['A', 'B', 'C']],
    ['spaces around names and commas', '[ "A" ,  "B" ]', ['A', 'B']],
    ['an escaped quote and an escaped backslash', String.raw`["say \"hi\"", "back\\slash"]`, ['say "hi"', 'back\\slash']],
    ['a two-digit hex escape', String.raw`["Team \x41"]`, ['Team A']],
    ['a four-digit unicode escape', String.raw`["Team \u0042"]`, ['Team B']],
    ['a name with a non-ASCII character', '["Büro"]', ['Büro']],
    ['a doubled quote in a single-quoted name', "['it''s']", ["it's"]],
  ])('reads %s', (_, value, names) => {
    expect(parseFlowList(value)).toEqual(names);
  });

  it.each([
    ['an empty value', ''],
    ['names without brackets', 'A, B'],
    ['an unclosed bracket', '["A"'],
    ['a trailing comma', '["A",]'],
    ['a missing comma', '["A" "B"]'],
    ['an unclosed quote', '["A]'],
    ['a comment marker in a plain name', '[A#B]'],
    ['a nested mapping', '[{a: 1}]'],
    ['an unknown escape', String.raw`["bad \q escape"]`],
    ['a lone surrogate escape', String.raw`["\ud800"]`],
  ])('rejects %s', (_, value) => {
    expect(parseFlowList(value)).toBeUndefined();
  });
});

describe('findProjectsLine', () => {
  it('reads the names of the projects line in the frontmatter', () => {
    expect(findProjectsLine(template('projects: ["A", "B"]'))?.names).toEqual(['A', 'B']);
  });

  it('finds nothing in a file without frontmatter', () => {
    expect(findProjectsLine('## Goal\nprojects: ["A"]\n')).toBeUndefined();
  });

  it('finds nothing below the frontmatter', () => {
    expect(findProjectsLine('---\nname: Yaawn Story\n---\nprojects: ["A"]\n')).toBeUndefined();
  });

  it('finds nothing for a block-style list', () => {
    expect(findProjectsLine('---\nprojects:\n  - A\n---\n')).toBeUndefined();
  });

  it('finds nothing for a list followed by a comment', () => {
    expect(findProjectsLine('---\nprojects: ["A"] # team\n---\n')).toBeUndefined();
  });

  it("reports a Windows line ending as the line's ending", () => {
    expect(findProjectsLine('---\r\nprojects: ["A"]\r\n---\r\n')?.ending).toBe('\r\n');
  });
});

describe('merging project names into the issue templates', () => {
  it('reports every prefixed template it rewrote, in directory order', async () => {
    const project = await newProject({
      'yaawn-story.md': template('projects: []'),
      'yaawn-bug-report.md': template('projects: []'),
    });

    expect(await project.install(['Team Board'])).toEqual({
      updated: [`${templateDir}/yaawn-bug-report.md`, `${templateDir}/yaawn-story.md`],
      skipped: [],
    });
  });

  it('writes the entered names into the projects line and nothing else', async () => {
    const project = await newProject({ 'yaawn-story.md': template('projects: []') });

    await project.install(['Team Board']);

    expect(await project.read('yaawn-story.md')).toBe(template('projects: ["Team Board"]'));
  });

  it('keeps the names a template had before the sync replaced it', async () => {
    const project = await newProject({ 'yaawn-story.md': template('projects: ["Old Board"]') });
    const capture = await captureProjects(project.config, project.root);
    await fs.writeFile(project.file('yaawn-story.md'), template('projects: []'));

    await mergeProjects(project.config, project.root, capture, ['New Board']);

    expect(await project.read('yaawn-story.md')).toBe(
      template('projects: ["Old Board", "New Board"]'),
    );
  });

  it('rewrites nothing for names that differ only in case or backticks', async () => {
    const project = await newProject({ 'yaawn-story.md': template('projects: ["Team Board"]') });

    expect(await project.install(['team board', '`Team Board`'])).toEqual({
      updated: [],
      skipped: [],
    });
  });

  it('leaves a template without the prefix alone', async () => {
    const project = await newProject({ 'custom.md': template('projects: []') });

    await project.install(['Team Board']);

    expect(await project.read('custom.md')).toBe(template('projects: []'));
  });

  it('reports a template whose projects line it cannot parse as skipped', async () => {
    const project = await newProject({ 'yaawn-story.md': template('projects:\n  - A') });

    expect(await project.install(['Team Board'])).toEqual({
      updated: [],
      skipped: [`${templateDir}/yaawn-story.md`],
    });
  });

  it('leaves a template whose projects line it cannot parse untouched', async () => {
    const project = await newProject({ 'yaawn-story.md': template('projects:\n  - A') });

    await project.install(['Team Board']);

    expect(await project.read('yaawn-story.md')).toBe(template('projects:\n  - A'));
  });

  it('never writes a template that could not be read before the sync', async () => {
    const project = await newProject({ 'yaawn-story.md': template('projects:\n  - Old Board') });
    const capture = await captureProjects(project.config, project.root);
    await fs.writeFile(project.file('yaawn-story.md'), template('projects: []'));

    await mergeProjects(project.config, project.root, capture, ['New Board']);

    expect(await project.read('yaawn-story.md')).toBe(template('projects: []'));
  });

  it('never writes through a symlinked template', async () => {
    const project = await newProject({});
    const outside = path.join(await makeTempDir(), 'outside.md');
    await fs.writeFile(outside, template('projects: []'));
    await fs.symlink(outside, project.file('yaawn-story.md'));

    await project.install(['Team Board']);

    expect(await fs.readFile(outside, 'utf8')).toBe(template('projects: []'));
  });

  it('keeps Windows line endings around the rewritten line', async () => {
    const crlf = (projectsLine: string): string =>
      template(projectsLine).replaceAll('\n', '\r\n');
    const project = await newProject({ 'yaawn-story.md': crlf('projects: []') });

    await project.install(['Team Board']);

    expect(await project.read('yaawn-story.md')).toBe(crlf('projects: ["Team Board"]'));
  });

  it('escapes a name so it stays one name when the line is read again', async () => {
    const project = await newProject({ 'yaawn-story.md': template('projects: []') });

    await project.install(['a"], "b']);

    expect(findProjectsLine(await project.read('yaawn-story.md'))?.names).toEqual(['a"], "b']);
  });

  it.skipIf(process.platform === 'win32')(
    'keeps the file mode of a rewritten template',
    async () => {
      const project = await newProject({ 'yaawn-story.md': template('projects: []') });
      await fs.chmod(project.file('yaawn-story.md'), 0o640);

      await project.install(['Team Board']);

      expect((await fs.stat(project.file('yaawn-story.md'))).mode & 0o777).toBe(0o640);
    },
  );

  it('leaves no temporary file next to the templates', async () => {
    const project = await newProject({ 'yaawn-story.md': template('projects: []') });

    await project.install(['Team Board']);

    expect(await fs.readdir(path.dirname(project.file('any')))).toEqual(['yaawn-story.md']);
  });
});
