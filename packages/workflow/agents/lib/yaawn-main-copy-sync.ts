import { gitAsync, redactedGitError } from "./yaawn-git.js";
import { uncommittedChanges } from "./yaawn-worktrees.js";

// Fetches the main copy and fast-forwards it to its upstream when safe.

export interface AheadBehind {
  ahead: number;
  behind: number;
}

// How the main copy's HEAD relates to its upstream branch.
export type MainCopyState =
  | { kind: "up-to-date" }
  | { kind: "ahead"; ahead: number }
  | { kind: "behind"; behind: number }
  | { kind: "diverged"; ahead: number; behind: number };

export type MainCopyCheck =
  | { ok: true; state: MainCopyState }
  | { ok: false; reason: string };

export type MainCopySync =
  | { ok: true; state: MainCopyState; updated: boolean }
  | { ok: false; reason: string };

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
  if (ahead > 0 && behind > 0) return { kind: "diverged", ahead, behind };
  if (behind > 0) return { kind: "behind", behind };
  if (ahead > 0) return { kind: "ahead", ahead };
  return { kind: "up-to-date" };
}

export const commits = (count: number): string =>
  count === 1 ? "1 commit" : `${count} commits`;

export function describeMainCopyState(state: MainCopyState): string {
  switch (state.kind) {
    case "up-to-date":
      return "main copy is up to date";
    case "ahead":
      return `main copy is ${commits(state.ahead)} ahead — lanes start from it`;
    case "behind":
      return `main copy is ${commits(state.behind)} behind — the launch will bring it up to date`;
    case "diverged":
      return `main copy has diverged (${state.ahead} ahead, ${state.behind} behind) — reconcile it by hand before launching`;
  }
}

export async function hasUpstream(): Promise<boolean> {
  try {
    await gitAsync(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
    return true;
  } catch {
    return false;
  }
}

async function mainCopyAheadBehind(): Promise<AheadBehind | null> {
  try {
    return parseAheadBehind(
      await gitAsync(["rev-list", "--left-right", "--count", "HEAD...@{u}"]),
    );
  } catch {
    return null;
  }
}

// Fetches the main copy's upstream and compares; it never changes the main copy.
export async function fetchMainCopy(): Promise<MainCopyCheck> {
  if (!(await hasUpstream())) {
    return {
      ok: false,
      reason:
        "main copy's branch has no upstream — set one with `git branch --set-upstream-to`",
    };
  }
  try {
    await gitAsync(["fetch", "--quiet"]);
  } catch (error) {
    return {
      ok: false,
      reason: `could not fetch the main copy's upstream — remote unreachable${redactedGitError(error)}`,
    };
  }
  const counts = await mainCopyAheadBehind();
  return counts === null
    ? { ok: false, reason: "could not compare the main copy with its upstream" }
    : { ok: true, state: classifyMainCopyState(counts) };
}

export function blockedUpdateReason(behind: number): string {
  return `main copy is ${commits(behind)} behind and uncommitted changes block the update — commit or stash them first`;
}

async function uncommittedChangesFailure(behind: number): Promise<string | null> {
  try {
    return (await uncommittedChanges()).trim()
      ? blockedUpdateReason(behind)
      : null;
  } catch {
    return "could not list uncommitted changes in the main copy";
  }
}

async function fastForwardMainCopy(): Promise<string | null> {
  try {
    await gitAsync(["merge", "--ff-only", "--quiet", "@{u}"]);
    return null;
  } catch (error) {
    return `could not fast-forward the main copy${redactedGitError(error)}`;
  }
}

// Fails closed: the main copy is only fast-forwarded when it is behind and
// clean; any unknown state stops the launch before a worktree exists.
export async function syncMainCopy(): Promise<MainCopySync> {
  const check = await fetchMainCopy();
  if (!check.ok) return check;
  const { state } = check;
  if (state.kind === "diverged") {
    return { ok: false, reason: describeMainCopyState(state) };
  }
  if (state.kind !== "behind") return { ok: true, state, updated: false };
  const failure =
    (await uncommittedChangesFailure(state.behind)) ??
    (await fastForwardMainCopy());
  return failure === null
    ? { ok: true, state, updated: true }
    : { ok: false, reason: failure };
}
