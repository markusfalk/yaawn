import { type GitRunner, git } from './yaawn-git.js';

// The domains a pull request touches, for the scope of its conventional-commit
// title: the first path segment of each changed file, with generic container
// folders skipped for the segment below them. Works in any repo without config.

const containerSegments: ReadonlySet<string> = new Set(['packages', 'src', 'apps']);

// Same style as titleSlug in yaawn-worktree-names.ts, without its length cap.
export function domainSlug(segment: string): string {
  return segment
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// A root-level file names no domain. A file whose folders are all containers
// (say `src/index.ts`) names its innermost container.
export function domainOf(file: string): string | null {
  const folders = file.split('/').filter(Boolean).slice(0, -1);
  const domain = folders.find((folder) => !containerSegments.has(folder)) ?? folders.at(-1);
  return domain === undefined ? null : domainSlug(domain) || null;
}

const byCodePoint = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// Deduplicated and sorted alphabetically.
export function changedDomains(files: readonly string[]): string[] {
  const domains = files.map(domainOf).filter((domain): domain is string => domain !== null);
  return [...new Set(domains)].sort(byCodePoint);
}

// Refused before git sees the name: a leading dash git would read as an
// option, and `@{`, which would make `${base}@{upstream}` a different lookup
// and which `check-ref-format --branch` expands (`@{-1}`) instead of refusing.
const isOptionOrShorthand = (base: string): boolean =>
  base === '' || base.startsWith('-') || base.includes('@{');

// Git's own branch-name rules decide the rest, so `release+stable` and
// `größe` pass while `main..HEAD` does not.
const isGitBranchName = (base: string, runGit: GitRunner): boolean => {
  try {
    runGit(['check-ref-format', '--branch', base]);
    return true;
  } catch {
    return false;
  }
};

const assertSafeBranch = (base: string, runGit: GitRunner): void => {
  if (isOptionOrShorthand(base) || !isGitBranchName(base, runGit)) {
    throw new Error(`unusable base branch ${JSON.stringify(base)}`);
  }
};

// The base branch's upstream when it has one: a local base branch can lag
// behind the remote one the pull request targets.
function diffBase(base: string, runGit: GitRunner): string {
  try {
    return runGit(['rev-parse', '--verify', '--quiet', `${base}@{upstream}`]).trim();
  } catch {
    return base;
  }
}

// The files the pull request changes: the diff from where the branch split
// off the base branch to HEAD. Throws when git fails. Without rename
// detection, a moved file lists both its old and its new path, so the domain
// it leaves counts too.
export function changedFilesSince(base: string, runGit: GitRunner = git): string[] {
  assertSafeBranch(base, runGit);
  return runGit([
    'diff',
    '--name-only',
    '--no-renames',
    '-z',
    `${diffBase(base, runGit)}...HEAD`,
  ])
    .split('\0')
    .filter(Boolean);
}
