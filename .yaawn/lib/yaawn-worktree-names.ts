// Branch and worktree names derived from an issue's number, title and
// labels.

const maxSlugLength = 40;
export const prototypeDir = "prototype";
const fallbackPrototypeSlug = "prototype";
export const prototypeLabel = "Yaawn: Prototype";

export function assertIssueNumber(issue: number): void {
  if (!Number.isSafeInteger(issue) || issue <= 0) {
    throw new Error(`issue must be a positive integer, got ${issue}`);
  }
}

// Only [a-z0-9-] survives, so the title can never add `..`, `/`, or
// whitespace to a path.
export function titleSlug(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxSlugLength)
    .replace(/-+$/, "");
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
  title = "",
): string {
  if (isPrototype(labels)) {
    return `${prototypeBranchPrefix(issue)}${prototypeSlug(title)}`;
  }
  assertIssueNumber(issue);
  const slug = titleSlug(title);
  return slug ? `yaawn/${issue}-${slug}` : `yaawn/${issue}`;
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
