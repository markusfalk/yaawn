// Branch and worktree names derived from an issue's number, title and
// labels.

const maxSlugLength = 40;
export const prototypeDir = 'prototype';
const fallbackPrototypeSlug = 'prototype';
export const prototypeLabel = 'Yaawn: Prototype';

export function assertIssueNumber(issue: number): void {
  if (!Number.isSafeInteger(issue) || issue <= 0) {
    throw new Error(`issue must be a positive integer, got ${issue}`);
  }
}

// Only [a-z0-9-] survives, so the title can never add `..`, `/`, or
// whitespace to a path.
export function titleSlug(title: string): string {
  return title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxSlugLength)
    .replace(/-+$/, '');
}

// Exact label-name match only: a look-alike label never makes a prototype.
export const isPrototype = (labels: readonly string[]): boolean =>
  labels.includes(prototypeLabel);

// A prototype branch always carries a slug, so `prototype/yaawn-<issue>-*`
// finds it.
const prototypeSlug = (title: string): string =>
  titleSlug(title) || fallbackPrototypeSlug;

export function prototypeBranchPrefix(issue: number): string {
  assertIssueNumber(issue);
  return `${prototypeDir}/yaawn-${issue}-`;
}

// The trailing dash pins the issue number: `yaawn/3-` never matches
// `yaawn/31-*`.
export function issueBranchPrefix(issue: number): string {
  assertIssueNumber(issue);
  return `yaawn/${issue}-`;
}

// An issue branch shares its worktree folder's name — `yaawn/<n>-<slug>`
// beside `yaawn-<n>-<slug>` — because a folder name cannot carry the slash.
export function branchName(
  issue: number,
  labels: readonly string[] = [],
  title = '',
): string {
  if (isPrototype(labels)) {
    return `${prototypeBranchPrefix(issue)}${prototypeSlug(title)}`;
  }
  assertIssueNumber(issue);
  const slug = titleSlug(title);
  return slug ? `yaawn/${issue}-${slug}` : `yaawn/${issue}`;
}

const issueSlugPattern = /^[a-z0-9-]+$/;
const branchNamePattern = /^\w[\w./-]*$/;

// Branch names reach refspecs and git argv, so only the names yaawn creates
// pass.
export function assertBranchName(branch: string): void {
  if (!branchNamePattern.test(branch) || branch.includes('..')) {
    throw new Error(`refusing the unexpected branch name ${JSON.stringify(branch)}`);
  }
}

// Which branch names belong to an issue: any `<prefix><slug>` with a slug
// of [a-z0-9-], found by number so a renamed issue keeps its branch, plus
// the title-derived name itself — the only way a slugless `yaawn/<issue>`
// counts (ADR git-0001). Without a title and labels, both the issue and the
// prototype prefix are searched.
export interface IssueBranchQuery {
  prefixes: readonly string[];
  titleDerived: string | null;
}

export interface IssueIdentity {
  title: string;
  labels: readonly string[];
}

export function issueBranchQuery(
  issue: number,
  identity?: IssueIdentity,
): IssueBranchQuery {
  if (identity === undefined) {
    return {
      prefixes: [issueBranchPrefix(issue), prototypeBranchPrefix(issue)],
      titleDerived: null,
    };
  }
  const { title, labels } = identity;
  return {
    prefixes: [isPrototype(labels) ? prototypeBranchPrefix(issue) : issueBranchPrefix(issue)],
    titleDerived: branchName(issue, labels, title),
  };
}

const hasSlugAfter = (branch: string, prefix: string): boolean =>
  branch.startsWith(prefix) && issueSlugPattern.test(branch.slice(prefix.length));

export const matchesIssueBranch = (
  query: IssueBranchQuery,
  branch: string,
): boolean =>
  branch === query.titleDerived ||
  query.prefixes.some((prefix) => hasSlugAfter(branch, prefix));

const anyIssueBranchPattern =
  /^(?:yaawn\/[1-9]\d*(?:-[a-z0-9-]+)?|prototype\/yaawn-[1-9]\d*-[a-z0-9-]+)$/;

// Any issue's branch, slugless `yaawn/<n>` included, for callers that search
// every issue at once and know no number.
export const isIssueBranchName = (branch: string): boolean =>
  anyIssueBranchPattern.test(branch);

// The ref patterns that list an issue's branches with `for-each-ref` or
// `ls-remote`; the results still pass `matchesIssueBranch`, since a `*`
// there also matches `/`.
export function issueRefPatterns(query: IssueBranchQuery): string[] {
  const prefixed = query.prefixes.map((prefix) => `refs/heads/${prefix}*`);
  const { titleDerived } = query;
  return titleDerived === null ||
    query.prefixes.some((prefix) => titleDerived.startsWith(prefix))
    ? prefixed
    : [...prefixed, `refs/heads/${titleDerived}`];
}

export function worktreeName(
  issue: number,
  title: string,
  labels: readonly string[] = [],
): string {
  assertIssueNumber(issue);
  const slug = isPrototype(labels) ? prototypeSlug(title) : titleSlug(title);
  return slug ? `yaawn-${issue}-${slug}` : `yaawn-${issue}`;
}
