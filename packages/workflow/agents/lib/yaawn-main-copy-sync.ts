import {
  gitAsync,
  gitErrorReason,
  gitFetchUnattended,
  redactedGitError,
} from './yaawn-git.js';
import { withMainCopyLock } from './yaawn-main-copy-lock.js';
import {
  designatedMainCopyFromPorcelain,
  isBareLayout,
} from './yaawn-porcelain.js';
import {
  bareLayoutRequired,
  defaultBranches,
  listPorcelain,
  mainCopyUncommittedChanges,
  samePath,
} from './yaawn-worktrees.js';

// Fetches the main copy and fast-forwards it to its upstream when safe.
// Every git command runs in the main copy (`-C`), whatever folder the
// session runs in, so an issue worktree's branch is never touched. The main
// copy is found by its place in the layout, never by which worktree holds
// the default branch.

const gitIn = (folder: string, args: string[]): Promise<string> =>
  gitAsync(['-C', folder, ...args]);

export interface AheadBehind {
  ahead: number;
  behind: number;
}

// How the main copy's HEAD relates to its upstream branch.
export type MainCopyState =
  | { kind: 'up-to-date' }
  | { kind: 'ahead'; ahead: number }
  | { kind: 'behind'; behind: number }
  | { kind: 'diverged'; ahead: number; behind: number };

export type MainCopyCheck =
  | { ok: true; state: MainCopyState }
  | { ok: false; reason: string };

export type MainCopySync =
  | { ok: true; state: MainCopyState; updated: boolean }
  | { ok: false; reason: string };

type MainCopyLocation =
  | { ok: true; mainCopyPath: string }
  | { ok: false; reason: string };

export const unreadableLayoutReason = 'could not read the git worktree layout';

export const missingMainCopyReason =
  'no main copy at <project>/main — check out the default branch there as described in .yaawn/yaawn-worktrees.md';

const aheadBehindPattern = /^(\d+)\s+(\d+)$/;

// Parses `git rev-list --left-right --count HEAD...@{u}`: "<ahead>\t<behind>".
export function parseAheadBehind(output: string): AheadBehind | null {
  const match = aheadBehindPattern.exec(output.trim());
  if (match === null) return null;
  return { ahead: Number(match[1]), behind: Number(match[2]) };
}

export function classifyMainCopyState({
  ahead,
  behind,
}: AheadBehind): MainCopyState {
  if (ahead > 0 && behind > 0) return { kind: 'diverged', ahead, behind };
  if (behind > 0) return { kind: 'behind', behind };
  if (ahead > 0) return { kind: 'ahead', ahead };
  return { kind: 'up-to-date' };
}

export const commits = (count: number): string =>
  count === 1 ? '1 commit' : `${count} commits`;

export function describeMainCopyState(state: MainCopyState): string {
  switch (state.kind) {
    case 'up-to-date':
      return 'main copy is up to date';
    case 'ahead':
      return `main copy is ${commits(state.ahead)} ahead — lanes start from it`;
    case 'behind':
      return `main copy is ${commits(state.behind)} behind — the launch will bring it up to date`;
    case 'diverged':
      return `main copy has diverged (${state.ahead} ahead, ${state.behind} behind) — reconcile it by hand first`;
  }
}

export async function hasUpstream(folder: string): Promise<boolean> {
  try {
    await gitIn(folder, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']);
    return true;
  } catch {
    return false;
  }
}

async function mainCopyAheadBehind(folder: string): Promise<AheadBehind | null> {
  try {
    return parseAheadBehind(
      await gitIn(folder, ['rev-list', '--left-right', '--count', 'HEAD...@{u}']),
    );
  } catch {
    return null;
  }
}

// Fetches the main copy's upstream and compares, without the lock.
async function fetchAndCompare(mainCopyPath: string): Promise<MainCopyCheck> {
  if (!(await hasUpstream(mainCopyPath))) {
    return {
      ok: false,
      reason:
        "main copy's branch has no upstream — set one with `git branch --set-upstream-to`",
    };
  }
  try {
    gitFetchUnattended(mainCopyPath, ['--quiet']);
  } catch (error) {
    return {
      ok: false,
      reason: `could not fetch the main copy's upstream — remote unreachable: ${gitErrorReason(error)}`,
    };
  }
  const counts = await mainCopyAheadBehind(mainCopyPath);
  return counts === null
    ? { ok: false, reason: 'could not compare the main copy with its upstream' }
    : { ok: true, state: classifyMainCopyState(counts) };
}

function readPorcelain(folder?: string): string | null {
  try {
    return listPorcelain(folder);
  } catch {
    return null;
  }
}

// Reads the layout from `from` (default: the current folder) before looking
// for the main copy, so a project without the bare-repo layout gets the
// layout reason, and a missing main copy stops instead of being guessed.
function locateMainCopy(from?: string): MainCopyLocation {
  const porcelain = readPorcelain(from);
  if (porcelain === null) return { ok: false, reason: unreadableLayoutReason };
  if (!isBareLayout(porcelain)) return { ok: false, reason: bareLayoutRequired };
  const [defaultBranch] = defaultBranches(from);
  const mainCopyPath = designatedMainCopyFromPorcelain(porcelain, defaultBranch);
  return mainCopyPath === null
    ? { ok: false, reason: missingMainCopyReason }
    : { ok: true, mainCopyPath };
}

// Fetches the main copy's upstream and compares under the main copy lock;
// it never changes the main copy. `from` is the folder the main copy is
// looked up from (default: the current folder).
export async function fetchMainCopy(from?: string): Promise<MainCopyCheck> {
  const location = locateMainCopy(from);
  if (!location.ok) return location;
  const { mainCopyPath } = location;
  return withMainCopyLock(mainCopyPath, () => fetchAndCompare(mainCopyPath));
}

export function blockedUpdateReason(behind: number): string {
  return `main copy is ${commits(behind)} behind and uncommitted changes block the update — commit or stash them first`;
}

// Any change blocks the update, plan files under .yaawn/plans/ included; a
// status that cannot be read stops the sync too.
async function uncommittedChangesFailure(
  folder: string,
  behind: number,
): Promise<string | null> {
  try {
    return (await mainCopyUncommittedChanges(folder)).trim()
      ? blockedUpdateReason(behind)
      : null;
  } catch {
    return 'could not list uncommitted changes in the main copy';
  }
}

async function fastForwardMainCopy(folder: string): Promise<string | null> {
  try {
    await gitIn(folder, ['merge', '--ff-only', '--quiet', '@{u}']);
    return null;
  } catch (error) {
    return `could not fast-forward the main copy${redactedGitError(error)}`;
  }
}

// The branch HEAD points at, or null for a detached HEAD.
async function currentBranch(folder: string): Promise<string | null> {
  try {
    return (await gitIn(folder, ['symbolic-ref', '--quiet', '--short', 'HEAD'])).trim() || null;
  } catch {
    return null;
  }
}

export function offBranchReason(branch: string | null, defaultBranch: string): string {
  const current = branch ?? 'a detached HEAD';
  return `main copy is on ${current}, not ${defaultBranch} — switch back to ${defaultBranch} first`;
}

// Issue worktrees branch from the main copy's HEAD, so it must be on the
// bare repository's default branch.
async function offBranchFailure(folder: string): Promise<string | null> {
  const [defaultBranch] = defaultBranches(folder);
  const branch = await currentBranch(folder);
  return branch === defaultBranch ? null : offBranchReason(branch, defaultBranch);
}

// Fetches, compares, and fast-forwards when safe, without the lock.
async function fetchAndFastForward(mainCopyPath: string): Promise<MainCopySync> {
  const check = await fetchAndCompare(mainCopyPath);
  if (!check.ok) return check;
  const { state } = check;
  if (state.kind === 'diverged') {
    return { ok: false, reason: describeMainCopyState(state) };
  }
  if (state.kind !== 'behind') return { ok: true, state, updated: false };
  const failure =
    (await uncommittedChangesFailure(mainCopyPath, state.behind)) ??
    (await fastForwardMainCopy(mainCopyPath));
  return failure === null
    ? { ok: true, state, updated: true }
    : { ok: false, reason: failure };
}

// The main copy's location in the layout, on the default branch; any other
// state stops with its reason.
async function checkedMainCopy(from?: string): Promise<MainCopyLocation> {
  const location = locateMainCopy(from);
  if (!location.ok) return location;
  const offBranch = await offBranchFailure(location.mainCopyPath);
  return offBranch === null ? location : { ok: false, reason: offBranch };
}

// Re-checked under the lock: while this step waited, another one may have
// changed the layout or switched the main copy to another branch.
async function fetchAndFastForwardChecked(mainCopyPath: string): Promise<MainCopySync> {
  const recheck = await checkedMainCopy(mainCopyPath);
  if (!recheck.ok) return recheck;
  return samePath(recheck.mainCopyPath, mainCopyPath)
    ? fetchAndFastForward(mainCopyPath)
    : { ok: false, reason: missingMainCopyReason };
}

// Fails closed: the main copy is only fast-forwarded when the project uses
// the bare-repo layout, the main copy sits at its place in it, is on the
// default branch, behind, and clean; any other state stops the step before
// any work, main copy unchanged. Only one step updates at a time: a second
// one waits for the main copy lock. `from` is the folder the main copy is
// looked up from (default: the current folder). The checks run once before
// the lock, so a project without the layout never meets a lock error, and
// again under it.
export async function syncMainCopy(from?: string): Promise<MainCopySync> {
  const location = await checkedMainCopy(from);
  if (!location.ok) return location;
  const { mainCopyPath } = location;
  return withMainCopyLock(mainCopyPath, () => fetchAndFastForwardChecked(mainCopyPath));
}
