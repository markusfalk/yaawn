import { existsSync } from 'node:fs';
import path from 'node:path';
import {
  type GitRunner,
  execFileAsync,
  git,
  gitErrorReason,
  gitLsRemoteUnattended,
  gitUnattended,
} from './yaawn-git.js';
import { plansDir } from './yaawn-paths.js';
import {
  type IssueCheckout,
  fallbackDefaultBranches,
  isBareLayout,
  issueCheckoutsFromPorcelain,
  mainCopyFromPorcelain,
  projectRootFromPorcelain,
  worktreePathFor,
  worktreePathForBranch,
  worktreesFromPorcelain,
} from './yaawn-porcelain.js';
import {
  type StartPoint,
  fetchRemoteBranch,
  localBranchExists,
  resolveStartPoint,
  upstreamRemote,
  worktreeAddArgs,
} from './yaawn-start-point.js';
import {
  type IssueBranchQuery,
  type IssueIdentity,
  assertBranchName,
  branchName,
  issueBranchQuery,
  issueRefPatterns,
  matchesIssueBranch,
} from './yaawn-worktree-names.js';

const inFolder = (folder?: string): string[] =>
  folder === undefined ? [] : ['-C', folder];

// Shared by yaawn-implement (creates one git worktree per issue),
// yaawn-verify (resolves the issue's worktree to verify in) and
// yaawn-document (finds the worktree holding the plan).
//
// Layout: the project root holds a bare `.git` repository, the main working
// copy is a normal checkout at `<project>/main`, and every issue worktree is
// a sibling of it at `<project>/yaawn-<issue>-<slug>`. A prototype issue
// (labelled `Yaawn: Prototype`) gets its worktree at
// `<project>/prototype/yaawn-<issue>-<slug>` on branch
// `prototype/yaawn-<issue>-<slug>`, which is never merged.

// Reads the worktree list in `folder` when given, else in the current folder.
export const listPorcelain = (folder?: string): string =>
  git([...inFolder(folder), 'worktree', 'list', '--porcelain']);
export const currentToplevel = (): string =>
  git(['rev-parse', '--show-toplevel']).trim();

// Uncommitted changes outside .yaawn/plans/: in an issue worktree, the
// planning and run files there are the run's own, not the human's. Lists them in `folder` when given, else in the current folder.
export async function uncommittedChanges(folder?: string): Promise<string> {
  const { stdout } = await execFileAsync(
    'git',
    [...inFolder(folder), 'status', '--short', '--', '.', `:!${plansDir}`],
    { encoding: 'utf-8' },
  );
  return stdout;
}

// Every uncommitted change in the main copy, .yaawn/plans/ included: a plan
// file there is the human's own work, so it blocks the main copy's update
// like any other change. Untracked files are always listed, whatever
// status.showUntrackedFiles says, so the check never reports a dirty main
// copy as clean.
export async function mainCopyUncommittedChanges(folder: string): Promise<string> {
  const { stdout } = await execFileAsync(
    'git',
    ['-C', folder, 'status', '--short', '--untracked-files=all'],
    { encoding: 'utf-8' },
  );
  return stdout;
}

// The bare repository's HEAD names the default branch it was cloned with.
function bareHeadBranch(folder?: string): string | null {
  try {
    const commonDir = git([
      ...inFolder(folder),
      'rev-parse',
      '--path-format=absolute',
      '--git-common-dir',
    ]).trim();
    const head = git([
      '--git-dir',
      commonDir,
      'symbolic-ref',
      '--quiet',
      '--short',
      'HEAD',
    ]).trim();
    return head || null;
  } catch {
    return null;
  }
}

export function defaultBranches(folder?: string): string[] {
  const head = bareHeadBranch(folder);
  return [...new Set([...(head ? [head] : []), ...fallbackDefaultBranches])];
}

// The main working copy, wherever the session runs.
export const mainCopy = (): string =>
  mainCopyFromPorcelain(listPorcelain(), defaultBranches());

export function usesBareLayout(folder?: string): boolean {
  return isBareLayout(listPorcelain(folder));
}

// Why a project without the bare-repo layout stops: worktrees live inside
// the project only in that layout.
export const bareLayoutRequired =
  'this repository does not use the bare-repo layout (project root = bare .git, main copy in <project>/main) — set it up as described in .yaawn/yaawn-worktrees.md, or stay on the previous @yaawn/workflow version';

// --- the resolver: finds an issue's branch by number, never by title

// The issue's branches on the main copy's upstream remote; `remote` is null
// when the main copy has no upstream remote, so nothing is listed.
export type RemoteBranchListing =
  | { kind: 'listed'; remote: string | null; branches: readonly string[] }
  | { kind: 'fail'; reason: string; fix: string };

// Where one of an issue's branches was found.
export interface IssueBranchCandidate {
  branch: string;
  worktree: string | null;
  onRemoteOnly: string | null;
}

// A found branch without a worktree, to open at `path`: `remote` names the
// remote it exists on only — the main copy's upstream — and is null when
// the branch is local.
export interface FoundBranch {
  path: string;
  branch: string;
  remote: string | null;
}

// `checkout`: the branch is checked out and usable. `open`: the branch
// exists locally or on the remote only, and opens at `path`, named after it.
// `ambiguous` and `fail` change nothing; `reason` and `fix` say why and what
// to do.
export type IssueBranchLookup =
  | { kind: 'checkout'; path: string; branch: string; locked: boolean }
  | ({ kind: 'open' } & FoundBranch)
  | {
      kind: 'ambiguous';
      candidates: IssueBranchCandidate[];
      reason: string;
      fix: string;
    }
  | { kind: 'fail'; reason: string; fix: string };

// `none`: no branch exists, so the title-derived path and branch are new.
export type IssueWorktreeResolution =
  | IssueBranchLookup
  | { kind: 'none'; path: string; branch: string };

// A number-only caller knows no title, so `none` names nothing to create.
export type IssueNumberResolution = IssueBranchLookup | { kind: 'none' };

export interface ResolveOptions {
  // Pre-flight lists the remote once for every lane and passes it in.
  remoteListing?: RemoteBranchListing;
}

const headsPrefix = 'refs/heads/';

// Keeps the refs that are issue branches of a query: the ref patterns' `*`
// also matches `/`, and a remote may hold any ref name, so every name is
// checked before it reaches a path or git argv.
function issueBranchesOfRefs(
  refNames: readonly string[],
  queries: readonly IssueBranchQuery[],
): string[] {
  const branches = refNames
    .filter((refName) => refName.startsWith(headsPrefix))
    .map((refName) => refName.slice(headsPrefix.length))
    .filter((branch) => queries.some((query) => matchesIssueBranch(query, branch)));
  branches.forEach(assertBranchName);
  return [...new Set(branches)];
}

const inMainCopy =
  (mainCopyFolder: string): GitRunner =>
  (args) =>
    gitUnattended(['-C', mainCopyFolder, ...args]);

const remoteListingFailure = (reason: string): RemoteBranchListing => ({
  kind: 'fail',
  reason,
  fix: 'check the network connection and the remote, then rerun',
});

// One unattended, time-bounded `ls-remote` on the main copy's upstream
// remote for every query, so pre-flight asks the remote once per launch.
export function listRemoteIssueBranches(
  queries: readonly IssueBranchQuery[],
  mainCopyFolder: string = mainCopy(),
): RemoteBranchListing {
  let remote: string | null;
  try {
    remote = upstreamRemote(inMainCopy(mainCopyFolder));
  } catch (error) {
    return remoteListingFailure(
      `could not read the main copy's upstream remote: ${gitErrorReason(error)}`,
    );
  }
  if (remote === null) return { kind: 'listed', remote: null, branches: [] };
  const patterns = [...new Set(queries.flatMap(issueRefPatterns))];
  try {
    const refNames = gitLsRemoteUnattended(mainCopyFolder, [remote, ...patterns])
      .split('\n')
      .map((line) => line.split('\t')[1] ?? '');
    return { kind: 'listed', remote, branches: issueBranchesOfRefs(refNames, queries) };
  } catch (error) {
    return remoteListingFailure(
      `could not list the issue branches on ${remote} — remote unreachable: ${gitErrorReason(error)}`,
    );
  }
}

function localIssueBranches(query: IssueBranchQuery): string[] {
  const refNames = git([
    'for-each-ref',
    '--format=%(refname)',
    ...issueRefPatterns(query),
  ]).split('\n');
  return issueBranchesOfRefs(refNames, [query]);
}

// Distinct branch names, checkouts first: the same name as a checkout, a
// local branch, and a remote branch is one candidate.
function issueBranchCandidates(
  checkouts: readonly IssueCheckout[],
  localBranches: readonly string[],
  remote: { remote: string | null; branches: readonly string[] },
): IssueBranchCandidate[] {
  const names = new Set([
    ...checkouts.map((checkout) => checkout.branch),
    ...localBranches,
    ...remote.branches,
  ]);
  return [...names].map((branch) => ({
    branch,
    worktree: checkouts.find((checkout) => checkout.branch === branch)?.path ?? null,
    onRemoteOnly: localBranches.includes(branch) ? null : remote.remote,
  }));
}

const candidatePlace = (candidate: IssueBranchCandidate): string => {
  if (candidate.worktree !== null) return `worktree ${candidate.worktree}`;
  if (candidate.onRemoteOnly !== null) return `on ${candidate.onRemoteOnly} only`;
  return 'local branch, no worktree';
};

function ambiguousLookup(
  issue: number,
  candidates: IssueBranchCandidate[],
): IssueBranchLookup {
  const named = candidates
    .map((candidate) => `${candidate.branch} (${candidatePlace(candidate)})`)
    .join(', ');
  return {
    kind: 'ambiguous',
    candidates,
    reason: `#${issue} has more than one branch — ${named}`,
    fix: 'keep one, then rerun',
  };
}

// Never prunes: a missing checkout folder may hold work to restore.
function checkoutLookup(checkout: IssueCheckout): IssueBranchLookup {
  if (checkout.prunable || !existsSync(checkout.path)) {
    return {
      kind: 'fail',
      reason: `the worktree ${checkout.path} of ${checkout.branch} is missing`,
      fix: 'restore it or run `git worktree prune`, then rerun',
    };
  }
  return { kind: 'checkout', path: checkout.path, branch: checkout.branch, locked: checkout.locked };
}

// Never overwrites: a folder already at the branch's place stops the step.
function openLookup(projectRoot: string, candidate: IssueBranchCandidate): IssueBranchLookup {
  const folder = worktreePathForBranch(projectRoot, candidate.branch);
  if (existsSync(folder)) {
    return {
      kind: 'fail',
      reason: `the folder ${folder} for ${candidate.branch} exists but is not its worktree`,
      fix: 'move the folder away, then rerun',
    };
  }
  return {
    kind: 'open',
    path: folder,
    branch: candidate.branch,
    remote: candidate.onRemoteOnly,
  };
}

// The issue's one branch, or null when it has none.
function lookUpIssueBranch(
  issue: number,
  query: IssueBranchQuery,
  porcelain: string,
  options: ResolveOptions,
): IssueBranchLookup | null {
  const listing =
    options.remoteListing ??
    listRemoteIssueBranches([query], mainCopyFromPorcelain(porcelain, defaultBranches()));
  if (listing.kind === 'fail') return listing;
  const checkouts = issueCheckoutsFromPorcelain(porcelain, query);
  const remoteBranches = listing.branches.filter((branch) => matchesIssueBranch(query, branch));
  const candidates = issueBranchCandidates(checkouts, localIssueBranches(query), {
    remote: listing.remote,
    branches: remoteBranches,
  });
  if (candidates.length === 0) return null;
  if (candidates.length > 1) return ambiguousLookup(issue, candidates);
  const [found] = candidates;
  const checkout = checkouts.find((entry) => entry.branch === found.branch);
  return checkout === undefined
    ? openLookup(projectRootFromPorcelain(porcelain), found)
    : checkoutLookup(checkout);
}

// Fails closed: a git error never turns into a fresh branch.
function failedLookup(issue: number, error: unknown): IssueBranchLookup {
  return {
    kind: 'fail',
    reason: `could not look up the branches of #${issue}: ${gitErrorReason(error)}`,
    fix: 'fix that git error, then rerun',
  };
}

// Finds the issue's branch by number among local checkouts, local branches,
// and the remote's branches; the title only names a branch when none exists.
export function resolveIssueWorktree(
  issue: number,
  identity: IssueIdentity,
  options: ResolveOptions = {},
): IssueWorktreeResolution {
  try {
    const porcelain = listPorcelain();
    const query = issueBranchQuery(issue, identity);
    return (
      lookUpIssueBranch(issue, query, porcelain, options) ?? {
        kind: 'none',
        path: worktreePathFor(
          projectRootFromPorcelain(porcelain),
          issue,
          identity.title,
          identity.labels,
        ),
        branch: branchName(issue, identity.labels, identity.title),
      }
    );
  } catch (error) {
    return failedLookup(issue, error);
  }
}

// For callers that know only the issue number: searches both the issue and
// the prototype prefix, and a hit under each counts as two branches.
export function resolveIssueWorktreeByNumber(
  issue: number,
  options: ResolveOptions = {},
): IssueNumberResolution {
  try {
    const porcelain = listPorcelain();
    return (
      lookUpIssueBranch(issue, issueBranchQuery(issue), porcelain, options) ?? {
        kind: 'none',
      }
    );
  } catch (error) {
    return failedLookup(issue, error);
  }
}

export function registeredWorktrees(): Set<string> {
  return new Set(worktreesFromPorcelain(listPorcelain()));
}

export const normalized = (worktree: string): string => path.resolve(worktree);
export const samePath = (left: string, right: string): boolean =>
  normalized(left) === normalized(right);

// Reused when registered: an existing worktree keeps the work of an earlier
// run or planning session, and a branch pushed from another machine is
// tracked instead of started over. Throws when the remote cannot be reached,
// so the caller fails with the reason.
export function ensureWorktree(worktree: string, branch: string): void {
  if (registeredWorktrees().has(worktree) && existsSync(worktree)) return;
  const start = resolveStartPoint(branch);
  if (start.kind === 'fail') throw new Error(start.reason);
  if (start.kind === 'track') fetchRemoteBranch(start.remote, branch);
  git(worktreeAddArgs(worktree, branch, start));
}

// Where a found branch starts: the remote branch it was found on, fetched
// again, or the local branch. A branch that is gone throws.
function foundStartPoint(
  branch: string,
  remote: string | null,
): Exclude<StartPoint, { kind: 'fail' }> {
  if (remote !== null) {
    fetchRemoteBranch(remote, branch);
    return { kind: 'track', remote, upstream: `${remote}/${branch}` };
  }
  if (!localBranchExists(branch, git)) {
    throw new Error(`the local branch ${branch} is gone — restore it, then rerun`);
  }
  return { kind: 'reuse' };
}

// Opens a found branch exactly as found: a local branch is checked out, and
// a remote-only branch is fetched from the remote it was found on and
// tracked. Throws when the branch is gone or cannot be fetched — it never
// starts the branch from HEAD and never asks the current folder's upstream.
export function openIssueBranch({ path: worktree, branch, remote }: FoundBranch): void {
  if (registeredWorktrees().has(worktree) && existsSync(worktree)) return;
  assertBranchName(branch);
  git(worktreeAddArgs(worktree, branch, foundStartPoint(branch, remote)));
}
