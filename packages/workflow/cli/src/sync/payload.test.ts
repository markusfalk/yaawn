import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { installedPayloadPaths } from '../../../agents/lib/yaawn-paths.js';

/*
 * Release checks on the payload as it lands in .yaawn/ of a project:
 * Claude Code scopes an instruction by paths:, Vibe and Codex by applyTo:, so
 * both must name the same globs; and every path the payload names must
 * resolve inside .yaawn/, whichever agent folder an agent reads it from.
 */

const packageRoot = fileURLToPath(new URL('../../..', import.meta.url));
const agentsRoot = path.join(packageRoot, 'agents');
const ALWAYS_ON = ['**', '**/*'];
/**
 * The only .agents/ paths the payload may name: the project's own
 * instructions, and the links yaawn's linker places there, which the list of
 * installed paths names as pathspecs.
 */
const NAMEABLE_AGENTS_PATHS: readonly string[] = [
  '.agents/instructions/*.instructions.md',
  ...installedPayloadPaths.filter((pathspec) =>
    pathspec.startsWith('.agents/'),
  ),
];
/** Where a project-relative path the payload links to lives in the package. */
const PACKAGE_DIRS: Readonly<Record<string, string>> = {
  '.yaawn': 'agents',
  '.github': 'github',
};

function filesBelow(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .map((relative) => path.join(dir, relative))
    .filter((file) => statSync(file).isFile());
}

function frontmatter(file: string): string {
  const match = /^---\n([\s\S]*?)\n---/.exec(readFileSync(file, 'utf8'));
  return match?.[1] ?? '';
}

function applyTo(file: string): string | undefined {
  return /^applyTo:\s*['"](.*)['"]\s*$/m.exec(frontmatter(file))?.[1];
}

function paths(file: string): string[] | undefined {
  const block = /^paths:\s*\n((?:[ \t]+-.*\n?)+)/m.exec(frontmatter(file))?.[1];
  return block
    ?.split('\n')
    .map((line) => /^\s+-\s*['"]?(.*?)['"]?\s*$/.exec(line)?.[1])
    .filter((glob): glob is string => glob !== undefined && glob !== '');
}

/** Splits a comma-separated applyTo into its globs, keeping commas inside braces. */
function globs(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of value) {
    depth += char === '{' ? 1 : char === '}' ? -1 : 0;
    if (char === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  return [...parts, current.trim()];
}

const instructionFiles = filesBelow(
  path.join(agentsRoot, 'instructions'),
).filter((file) => file.endsWith('.instructions.md'));

describe('instruction frontmatter', () => {
  it('has instruction files', () => {
    expect(instructionFiles.length).toBeGreaterThan(0);
  });

  it.each(instructionFiles.map((file) => [path.basename(file), file]))(
    '%s carries paths: matching applyTo:',
    (_name, file) => {
      const scope = applyTo(file);
      expect(scope).toBeDefined();
      if (ALWAYS_ON.includes(scope ?? '')) {
        expect(paths(file)).toBeUndefined();
      } else {
        expect(paths(file)).toEqual(globs(scope ?? ''));
      }
    },
  );
});

const textFiles = filesBelow(agentsRoot).filter(
  (file) => /\.(md|ts)$/.test(file) && !file.endsWith('.test.ts'),
);

describe('payload paths', () => {
  it.each(textFiles.map((file) => [path.relative(agentsRoot, file), file]))(
    "%s names no .agents/ path but the project's instructions and yaawn's links",
    (_name, file) => {
      const named =
        readFileSync(file, 'utf8').match(/\.agents\/[^\s`'")\]]*/g) ?? [];
      expect(
        named.filter((reference) => !NAMEABLE_AGENTS_PATHS.includes(reference)),
      ).toEqual([]);
    },
  );

  it.each(
    textFiles
      .filter((file) => file.endsWith('.md'))
      .map((file) => [path.relative(agentsRoot, file), file]),
  )(
    '%s links only to files that exist once installed to .yaawn/',
    (name, file) => {
      const installedDir = path.posix.dirname(
        `.yaawn/${name.split(path.sep).join('/')}`,
      );
      const prose = readFileSync(file, 'utf8')
        .replace(/```[\s\S]*?```/g, '')
        .replace(/`[^`\n]*`/g, '');
      const links = [...prose.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)].map(
        (match) => match[1] ?? '',
      );
      for (const link of links.filter((target) => !/^[a-z]+:/i.test(target))) {
        const projectPath = path.posix.normalize(
          path.posix.join(installedDir, link),
        );
        const [top = '', ...rest] = projectPath.split('/');
        const packageDir = PACKAGE_DIRS[top];
        expect(packageDir, `${link} leaves .yaawn/ and .github/`).toBeDefined();
        expect(
          () => statSync(path.join(packageRoot, packageDir ?? '', ...rest)),
          link,
        ).not.toThrow();
      }
    },
  );
});
