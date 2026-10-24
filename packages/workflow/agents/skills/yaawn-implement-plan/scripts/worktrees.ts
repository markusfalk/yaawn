import { execFile, execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { uncommittedChangesAsync } from "./targets.js";

// Shared by yaawn-implement-plan (creates one git worktree per issue) and
// yaawn-verify-executed-plan (resolves the issue's worktree to verify in).
//
// Layout: the project root holds a bare `.git` repository, the main working
// copy is a normal checkout at `<project>/main`, and every issue worktree is
// a sibling of it at `<project>/yaawn-<issue>-<slug>`. A prototype issue
// (labelled `Yaawn: Prototype`) gets its worktree at
// `<project>/prototype/yaawn-<issue>-<slug>` on branch
// `prototype/yaawn-<issue>-<slug>`, which is never merged.

export type WorktreeCheckStatus = "ok" | "warn" | "fail";

// `path` is the worktree to verify in; null only when the check fails.
export interface WorktreeCheck {
  status: WorktreeCheckStatus;
  path: string | null;
  message: string;
}

export interface WorktreeLayout {
  issue: number;
  mainCopy: string;
  registered: Iterable<string>;
  // Resolved by branch (yaawn/<issue>, or prototype/yaawn-<issue>-*), not by
  // the title-derived path.
  ownWorktree?: string | null;
  locked?: Iterable<string>;
  // Registered, but git marks them prunable or their directory is gone.
  stale?: Iterable<string>;
}

export interface WorktreeEntry {
  path: string;
  branch: string | null;
  bare: boolean;
  locked: boolean;
  prunable: boolean;
}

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

const worktreePrefix = "worktree ";
const branchPrefix = "branch refs/heads/";
const maxSlugLength = 40;
const fallbackMainCopyName = "main";
const fallbackDefaultBranches = ["main", "master"];
const prototypeDir = "prototype";
const fallbackPrototypeSlug = "prototype";

export const prototypeLabel = "Yaawn: Prototype";

const aheadBehindPattern = /^(\d+)\s+(\d+)$/;
const execFileAsync = promisify(execFile);

export function git(args: string[]): string {
  return execFileSync("git", args, {
    encoding: "utf-8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

// --- names

function assertIssueNumber(issue: number): void {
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

export function branchName(
  issue: number,
  labels: readonly string[] = [],
  title = "",
): string {
  return isPrototype(labels)
    ? `${prototypeBranchPrefix(issue)}${prototypeSlug(title)}`
    : `yaawn/${issue}`;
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

// --- porcelain

function entryFromBlock(lines: string[]): WorktreeEntry | null {
  const pathLine = lines.find((line) => line.startsWith(worktreePrefix));
  if (pathLine === undefined) return null;
  const branchLine = lines.find((line) => line.startsWith(branchPrefix));
  return {
    path: pathLine.slice(worktreePrefix.length),
    branch:
      branchLine === undefined ? null : branchLine.slice(branchPrefix.length),
    bare: lines.includes("bare"),
    locked: lines.some((line) => line === "locked" || line.startsWith("locked ")),
    prunable: lines.some((line) => line === "prunable" || line.startsWith("prunable ")),
  };
}

export function entriesFromPorcelain(porcelain: string): WorktreeEntry[] {
  return porcelain
    .split(/\n\s*\n/)
    .map((block) => entryFromBlock(block.split("\n")))
    .filter((entry): entry is WorktreeEntry => entry !== null);
}

export function worktreesFromPorcelain(porcelain: string): string[] {
  return entriesFromPorcelain(porcelain).map((entry) => entry.path);
}

// git lists the bare repository first, whichever worktree it runs in.
export function isBareLayout(porcelain: string): boolean {
  return entriesFromPorcelain(porcelain)[0]?.bare === true;
}

// git names the bare repository after the project root; a `.git` suffix is
// stripped defensively.
export function projectRootFromPorcelain(porcelain: string): string {
  const [first] = worktreesFromPorcelain(porcelain);
  if (!first) throw new Error("git worktree list returned no worktree");
  return path.basename(first) === ".git" ? path.dirname(first) : first;
}

// The main working copy is the registered worktree on the default branch.
export function mainCopyFromPorcelain(
  porcelain: string,
  defaultBranches: string[] = fallbackDefaultBranches,
): string {
  const checkouts = entriesFromPorcelain(porcelain).filter(
    (entry) => !entry.bare,
  );
  const onDefault = defaultBranches
    .map((branch) => checkouts.find((entry) => entry.branch === branch))
    .find((entry) => entry !== undefined);
  return (
    onDefault?.path ??
    path.join(projectRootFromPorcelain(porcelain), fallbackMainCopyName)
  );
}

export function branchWorktreeFromPorcelain(
  porcelain: string,
  branch: string,
): string | null {
  const checkout = entriesFromPorcelain(porcelain).find(
    (entry) => !entry.bare && entry.branch === branch,
  );
  return checkout?.path ?? null;
}

// A prototype's checkout on any `prototype/yaawn-<issue>-*` branch counts, so
// a relaunch resumes it even after the issue was renamed.
export function issueWorktreeFromPorcelain(
  porcelain: string,
  issue: number,
  labels: readonly string[] = [],
  title = "",
): string | null {
  const exact = branchWorktreeFromPorcelain(
    porcelain,
    branchName(issue, labels, title),
  );
  if (exact !== null || !isPrototype(labels)) return exact;
  const prefix = prototypeBranchPrefix(issue);
  const checkout = entriesFromPorcelain(porcelain).find(
    (entry) => !entry.bare && entry.branch?.startsWith(prefix) === true,
  );
  return checkout?.path ?? null;
}

// Both the worktree path and its actual branch, so a relaunch after a
// rename keeps reporting the branch that is really checked out.
export function issueWorktreeAndBranchFromPorcelain(
  porcelain: string,
  issue: number,
  labels: readonly string[] = [],
  title = "",
): { path: string; branch: string } | null {
  const entry = entriesFromPorcelain(porcelain).find((candidate) => {
    if (candidate.bare || candidate.branch === null) return false;
    if (candidate.branch === branchName(issue, labels, title)) return true;
    return (
      isPrototype(labels) &&
      candidate.branch.startsWith(prototypeBranchPrefix(issue))
    );
  });
  if (entry === undefined || entry.branch === null) return null;
  return { path: entry.path, branch: entry.branch };
}

export function worktreePathFor(
  projectRoot: string,
  issue: number,
  title: string,
  labels: readonly string[] = [],
): string {
  const name = worktreeName(issue, title, labels);
  return isPrototype(labels)
    ? path.join(projectRoot, prototypeDir, name)
    : path.join(projectRoot, name);
}

// --- git

export const listPorcelain = (): string => git(["worktree", "list", "--porcelain"]);

export const currentToplevel = (): string =>
  git(["rev-parse", "--show-toplevel"]).trim();

// The bare repository's HEAD names the default branch it was cloned with.
function bareHeadBranch(): string | null {
  try {
    const commonDir = git([
      "rev-parse",
      "--path-format=absolute",
      "--git-common-dir",
    ]).trim();
    const head = git([
      "--git-dir",
      commonDir,
      "symbolic-ref",
      "--quiet",
      "--short",
      "HEAD",
    ]).trim();
    return head || null;
  } catch {
    return null;
  }
}

export function defaultBranches(): string[] {
  const head = bareHeadBranch();
  return [...new Set([...(head ? [head] : []), ...fallbackDefaultBranches])];
}

export function usesBareLayout(): boolean {
  return isBareLayout(listPorcelain());
}

export function worktreePath(
  issue: number,
  title: string,
  labels: readonly string[] = [],
): string {
  return worktreePathFor(
    projectRootFromPorcelain(listPorcelain()),
    issue,
    title,
    labels,
  );
}

// The branch's existing checkout wins over the title-derived path, so a
// relaunch resumes the earlier worktree even after the issue was renamed.
export function laneWorktreePath(
  issue: number,
  title: string,
  labels: readonly string[] = [],
): string {
  const porcelain = listPorcelain();
  return (
    issueWorktreeFromPorcelain(porcelain, issue, labels, title) ??
    worktreePathFor(projectRootFromPorcelain(porcelain), issue, title, labels)
  );
}

// Resolves both the worktree path and branch for a lane: the existing
// checkout's actual branch when the worktree is reused, otherwise the
// title-derived values for a fresh worktree.
export function laneWorktreeAndBranch(
  issue: number,
  title: string,
  labels: readonly string[] = [],
): { path: string; branch: string } {
  const porcelain = listPorcelain();
  const existing = issueWorktreeAndBranchFromPorcelain(
    porcelain,
    issue,
    labels,
    title,
  );
  if (existing !== null) return existing;
  return {
    path: worktreePathFor(
      projectRootFromPorcelain(porcelain),
      issue,
      title,
      labels,
    ),
    branch: branchName(issue, labels, title),
  };
}

export function registeredWorktrees(): Set<string> {
  return new Set(worktreesFromPorcelain(listPorcelain()));
}

const normalized = (worktree: string): string => path.resolve(worktree);

const samePath = (left: string, right: string): boolean =>
  normalized(left) === normalized(right);

export function runsInOwnWorktree(
  issue: number,
  title: string,
  labels: readonly string[] = [],
): boolean {
  return samePath(worktreePath(issue, title, labels), currentToplevel());
}

// --- classification

const includesPath = (paths: Iterable<string> = [], target: string): boolean =>
  [...paths].some((candidate) => samePath(candidate, target));

const failedCheck = (message: string): WorktreeCheck => ({
  status: "fail",
  path: null,
  message,
});

function checkOwnWorktree(layout: WorktreeLayout, own: string): WorktreeCheck {
  const { issue, locked, stale } = layout;
  if (includesPath(stale, own)) {
    return failedCheck(
      `#${issue}'s worktree ${own} is stale — its directory is missing; restore it or run \`git worktree prune\``,
    );
  }
  if (includesPath(locked, own)) {
    return failedCheck(
      `#${issue}'s worktree ${own} is locked — unlock it with \`git worktree unlock\` first`,
    );
  }
  return { status: "ok", path: own, message: `verifying in the issue's worktree ${own}` };
}

function checkMainCopy(layout: WorktreeLayout): WorktreeCheck {
  const { issue, mainCopy, registered, stale } = layout;
  if (!includesPath(registered, mainCopy) || includesPath(stale, mainCopy)) {
    return failedCheck(
      `#${issue} has no git worktree of its own, and the main copy ${mainCopy} is missing`,
    );
  }
  return {
    status: "warn",
    path: mainCopy,
    message: `#${issue} has no git worktree of its own — verifying the main copy`,
  };
}

// Resolves where to verify, wherever the session runs.
export function classifyWorktree(layout: WorktreeLayout): WorktreeCheck {
  const { registered, ownWorktree } = layout;
  return ownWorktree != null && includesPath(registered, ownWorktree)
    ? checkOwnWorktree(layout, ownWorktree)
    : checkMainCopy(layout);
}

function staleWorktrees(entries: WorktreeEntry[]): string[] {
  return entries
    .filter((entry) => entry.prunable || !existsSync(entry.path))
    .map((entry) => entry.path);
}

function layoutFromGit(
  issue: number,
  labels: readonly string[],
  title: string,
): WorktreeLayout {
  const porcelain = listPorcelain();
  const entries = entriesFromPorcelain(porcelain);
  return {
    issue,
    mainCopy: mainCopyFromPorcelain(porcelain, defaultBranches()),
    registered: entries.map((entry) => entry.path),
    ownWorktree: issueWorktreeFromPorcelain(porcelain, issue, labels, title),
    locked: entries.filter((entry) => entry.locked).map((entry) => entry.path),
    stale: staleWorktrees(entries),
  };
}

// Never throws: a git failure becomes a failed check.
export function checkWorktree(
  issue: number,
  labels: readonly string[] = [],
  title = "",
): WorktreeCheck {
  try {
    return classifyWorktree(layoutFromGit(issue, labels, title));
  } catch (error) {
    return failedCheck(`could not resolve the worktree: ${gitErrorReason(error)}`);
  }
}

// --- main copy sync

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

const commits = (count: number): string =>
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

// git's stderr may echo a remote URL with credentials in it.
function redactedGitError(error: unknown): string {
  const stderr =
    typeof error === "object" && error !== null && "stderr" in error
      ? String(error.stderr)
      : "";
  const line = stderr
    .split("\n")
    .map((text) => text.trim())
    .find(Boolean);
  return line ? `: ${line.replace(/\/\/[^/\s@]+@/g, "//***@")}` : "";
}

function gitErrorReason(error: unknown): string {
  const stderr = redactedGitError(error);
  if (stderr) return stderr.slice(": ".length);
  const message = error instanceof Error ? error.message : String(error);
  return message.split("\n")[0];
}

// Never waits for a credential prompt: an unattended launch would hang.
async function gitAsync(args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, {
    encoding: "utf-8",
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  return stdout;
}

async function hasUpstream(): Promise<boolean> {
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
    return (await uncommittedChangesAsync()).trim()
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
