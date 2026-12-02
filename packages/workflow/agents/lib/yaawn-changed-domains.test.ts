import { describe, expect, it } from 'vitest';
import { changedDomains, changedFilesSince, domainOf, domainSlug } from './yaawn-changed-domains.js';

describe('domainSlug', () => {
  it('lowercases the segment', () => {
    expect(domainSlug('Workflow')).toBe('workflow');
  });

  it('turns each run of characters other than a-z and 0-9 into a single dash', () => {
    expect(domainSlug('web__App  v2')).toBe('web-app-v2');
  });

  it('trims leading and trailing dashes', () => {
    expect(domainSlug('_internal-')).toBe('internal');
  });

  it('strips diacritics', () => {
    expect(domainSlug('Café')).toBe('cafe');
  });
});

describe('domainOf', () => {
  it('names the first folder of a file', () => {
    expect(domainOf('docs/guide/setup.md')).toBe('docs');
  });

  it('skips the container folders for the folder below them', () => {
    expect(domainOf('packages/workflow/agents/lib/yaawn-gh.ts')).toBe('workflow');
  });

  it('skips nested container folders', () => {
    expect(domainOf('apps/src/billing/index.ts')).toBe('billing');
  });

  it('names the innermost container when every folder is a container', () => {
    expect(domainOf('src/index.ts')).toBe('src');
  });

  it('names no domain for a root-level file', () => {
    expect(domainOf('README.md')).toBeNull();
  });

  it('names no domain for a folder whose name slugifies to nothing', () => {
    expect(domainOf('___/notes.md')).toBeNull();
  });
});

describe('changedDomains', () => {
  it('lists every domain once, sorted alphabetically', () => {
    expect(
      changedDomains([
        'packages/workflow/a.ts',
        'docs/b.md',
        'packages/workflow/c.ts',
        'apps/Web App/d.ts',
      ]),
    ).toEqual(['docs', 'web-app', 'workflow']);
  });

  it('lists no domain when only root-level files changed', () => {
    expect(changedDomains(['README.md', 'package.json'])).toEqual([]);
  });

  it('lists no domain for an empty diff', () => {
    expect(changedDomains([])).toEqual([]);
  });
});

describe('changedFilesSince', () => {
  const upstreamCommit = 'f00dbabe';

  // Names `git check-ref-format --branch` refuses, as git itself does.
  const namesGitRefuses: ReadonlySet<string> = new Set([
    'main..HEAD',
    'main;rm -rf',
    'feature/x.lock',
  ]);

  const runGitWith = (upstream: boolean, diff: string) => {
    const calls: string[][] = [];
    const runGit = (args: string[]): string => {
      calls.push(args);
      if (args[0] === 'check-ref-format') {
        const name = args.at(-1) ?? '';
        if (namesGitRefuses.has(name)) throw new Error(`fatal: '${name}' is not a valid branch name`);
        return `${name}\n`;
      }
      if (args[0] === 'rev-parse') {
        if (!upstream) throw new Error('fatal: no upstream configured');
        return `${upstreamCommit}\n`;
      }
      return diff;
    };
    return { calls, runGit };
  };

  it('lists the files of the NUL-separated diff', () => {
    const { runGit } = runGitWith(true, 'docs/a b.md\0packages/workflow/c.ts\0');

    expect(changedFilesSince('main', runGit)).toEqual(['docs/a b.md', 'packages/workflow/c.ts']);
  });

  it("diffs from the base branch's upstream when it has one", () => {
    const { calls, runGit } = runGitWith(true, '');

    changedFilesSince('main', runGit);

    expect(calls.at(-1)).toEqual([
      'diff',
      '--name-only',
      '--no-renames',
      '-z',
      `${upstreamCommit}...HEAD`,
    ]);
  });

  it('diffs from the base branch itself when it has no upstream', () => {
    const { calls, runGit } = runGitWith(false, '');

    changedFilesSince('main', runGit);

    expect(calls.at(-1)).toEqual([
      'diff',
      '--name-only',
      '--no-renames',
      '-z',
      'main...HEAD',
    ]);
  });

  it('turns off rename detection so a moved file lists its old path too', () => {
    const { calls, runGit } = runGitWith(true, '');

    changedFilesSince('main', runGit);

    expect(calls.at(-1)).toContain('--no-renames');
  });

  it('names the domains on both sides of a file moved across domains', () => {
    const { runGit } = runGitWith(true, 'docs/guide.md\0packages/workflow/guide.md\0');

    expect(changedDomains(changedFilesSince('main', runGit))).toEqual(['docs', 'workflow']);
  });

  it('accepts a base branch with a plus sign', () => {
    const { calls, runGit } = runGitWith(false, '');

    changedFilesSince('release+stable', runGit);

    expect(calls.at(-1)?.at(-1)).toBe('release+stable...HEAD');
  });

  it('accepts a base branch with non-ASCII characters', () => {
    const { calls, runGit } = runGitWith(false, '');

    changedFilesSince('entwicklung/größe', runGit);

    expect(calls.at(-1)?.at(-1)).toBe('entwicklung/größe...HEAD');
  });

  it('refuses a base branch with a reflog selector', () => {
    const { runGit } = runGitWith(true, '');

    expect(() => changedFilesSince('main@{1}', runGit)).toThrow('unusable base branch');
  });

  it('refuses a base branch with a range', () => {
    const { runGit } = runGitWith(true, '');

    expect(() => changedFilesSince('main..HEAD', runGit)).toThrow('unusable base branch');
  });

  it('refuses an empty base branch', () => {
    const { runGit } = runGitWith(true, '');

    expect(() => changedFilesSince('', runGit)).toThrow('unusable base branch');
  });

  it('refuses a base branch that git would read as an option', () => {
    const { runGit } = runGitWith(true, '');

    expect(() => changedFilesSince('--output=/tmp/x', runGit)).toThrow('unusable base branch');
  });

  it('refuses a base branch with characters outside a branch name', () => {
    const { runGit } = runGitWith(true, '');

    expect(() => changedFilesSince('main;rm -rf', runGit)).toThrow('unusable base branch');
  });

  it('checks the base branch with git check-ref-format --branch', () => {
    const { calls, runGit } = runGitWith(true, '');

    changedFilesSince('main', runGit);

    expect(calls[0]).toEqual(['check-ref-format', '--branch', 'main']);
  });

  it('refuses a base branch that git check-ref-format refuses', () => {
    const { runGit } = runGitWith(true, '');

    expect(() => changedFilesSince('feature/x.lock', runGit)).toThrow(
      'unusable base branch "feature/x.lock"',
    );
  });

  it.each(['', '--output=/tmp/x', 'main@{1}', '@{-1}'])(
    'refuses the base branch %j without asking git',
    (base) => {
      const { calls, runGit } = runGitWith(true, '');

      try {
        changedFilesSince(base, runGit);
      } catch {
        // refused, as the tests above expect
      }

      expect(calls).toEqual([]);
    },
  );

  it('throws when git fails', () => {
    const runGit = (args: string[]): string => {
      if (args[0] === 'check-ref-format') return 'main\n';
      throw new Error('fatal: not a git repository');
    };

    expect(() => changedFilesSince('main', runGit)).toThrow('not a git repository');
  });
});
