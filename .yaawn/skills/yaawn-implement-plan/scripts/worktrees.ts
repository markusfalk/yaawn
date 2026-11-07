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

// Runs git with an argument array and throws on a non-zero exit; injectable
// so tests can stand in for git.
export type GitRunner = (args: string[]) => string;

export function git(args: string[]): string {
  return execFileSync("git", args, {
    encoding: "utf-8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

// Never waits for a credential prompt: an unattended lane would hang.
export function gitUnattended(args: string[]): string {
  return execFileSync("git", args, {
    encoding: "utf-8",
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
}

function exitCodeOf(error: unknown): number | null {
  if (typeof error !== "object" || error === null || !("status" in error)) {
    return null;
  }
  return typeof error.status === "number" ? error.status : null;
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

// The issue's checkout on `yaawn/<issue>` or on any
// `prototype/yaawn-<issue>-*` branch — found without the issue's labels or
// title, so a script that knows only the number still finds a prototype's.
export function anyIssueWorktreeFromPorcelain(
  porcelain: string,
  issue: number,
): string | null {
  const own = branchName(issue);
  const prototypePrefix = prototypeBranchPrefix(issue);
  const checkout = entriesFromPorcelain(porcelain).find(
    (entry) =>
      !entry.bare &&
      entry.branch !== null &&
      (entry.branch === own || entry.branch.startsWith(prototypePrefix)),
  );
  return checkout?.path ?? null;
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

// --- removal

// What would be lost if the worktree and its branch were removed.
export interface WorktreeState {
  untracked: readonly string[];
  uncommitted: readonly string[];
  hasUpstream: boolean;
  unpushed: number;
}

// `state` is null when the check resolved no worktree of the issue's own.
export interface RemovalFacts {
  issue: number;
  check: WorktreeCheck;
  mainCopy: string;
  toplevel: string;
  state: WorktreeState | null;
}

export interface RemovableWorktree {
  path: string;
  branch: string;
  mainCopy: string;
}

export type RemovalEligibility =
  | { kind: "removable"; worktree: RemovableWorktree }
  | { kind: "stays"; reason: string };

export type WorktreeRemoval =
  | { kind: "removed"; worktree: string; branch: string }
  | { kind: "worktree-kept"; worktree: string; branch: string; reason: string }
  | { kind: "branch-kept"; worktree: string; branch: string; reason: string };

const stays = (reason: string): RemovalEligibility => ({ kind: "stays", reason });

const isInside = (child: string, parent: string): boolean => {
  const relative = path.relative(normalized(parent), normalized(child));
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
};

function stateReason(
  worktree: string,
  branch: string,
  state: WorktreeState,
): string | null {
  const { untracked, uncommitted, hasUpstream, unpushed } = state;
  if (untracked.length > 0) {
    return `worktree ${worktree} stays — untracked files would be lost: ${untracked.join(", ")}`;
  }
  if (uncommitted.length > 0) {
    return `worktree ${worktree} stays — it has uncommitted changes: ${uncommitted.join(", ")}`;
  }
  if (!hasUpstream) {
    return `worktree ${worktree} stays — branch ${branch} has no upstream, so its commits exist only here`;
  }
  if (unpushed > 0) {
    return `worktree ${worktree} stays — branch ${branch} has ${commits(unpushed)} not pushed yet`;
  }
  return null;
}

// Fails closed: anything that is not the issue's own, clean, fully pushed
// worktree stays.
export function classifyRemoval(facts: RemovalFacts): RemovalEligibility {
  const { issue, check, mainCopy, toplevel, state } = facts;
  if (check.status === "fail" || check.path === null) return stays(check.message);
  if (check.status === "warn") {
    return stays(`#${issue} has no worktree of its own — the main copy ${check.path} stays`);
  }
  const branch = branchName(issue);
  if (isInside(toplevel, check.path)) {
    return stays(
      `this session runs inside #${issue}'s worktree ${check.path} — run from the main copy ${mainCopy} to be offered its removal`,
    );
  }
  if (state === null) {
    return stays(`could not inspect #${issue}'s worktree ${check.path}`);
  }
  const reason = stateReason(check.path, branch, state);
  return reason === null
    ? { kind: "removable", worktree: { path: check.path, branch, mainCopy } }
    : stays(reason);
}

const outputLines = (output: string, separator: string | RegExp = "\n"): string[] =>
  output.split(separator).filter((line) => line.trim() !== "");

function upstreamIsSet(worktree: string, run: GitRunner): boolean {
  try {
    run(["-C", worktree, "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
    return true;
  } catch {
    return false;
  }
}

// Throws when git cannot inspect the worktree. Git-ignored files are not
// listed, so they never block a removal.
export function readWorktreeState(
  worktree: string,
  run: GitRunner = git,
): WorktreeState {
  const untracked = outputLines(
    run(["-C", worktree, "ls-files", "--others", "--exclude-standard", "-z"]),
    "\0",
  );
  const uncommitted = outputLines(
    run(["-C", worktree, "status", "--porcelain", "--untracked-files=no"]),
  ).map((line) => line.slice(3));
  const hasUpstream = upstreamIsSet(worktree, run);
  const unpushed = hasUpstream
    ? Number(run(["-C", worktree, "rev-list", "--count", "@{u}..HEAD"]).trim())
    : 0;
  if (!Number.isSafeInteger(unpushed)) {
    throw new Error(`could not count the unpushed commits in ${worktree}`);
  }
  return { untracked, uncommitted, hasUpstream, unpushed };
}

export function readRemovalFacts(issue: number, run: GitRunner = git): RemovalFacts {
  assertIssueNumber(issue);
  const check = checkWorktree(issue);
  return {
    issue,
    check,
    mainCopy: mainCopyFromPorcelain(listPorcelain(), defaultBranches()),
    toplevel: currentToplevel(),
    state:
      check.status === "ok" && check.path !== null
        ? readWorktreeState(check.path, run)
        : null,
  };
}

// Never throws for a valid issue: a git failure keeps the worktree.
export function checkRemoval(issue: number, run: GitRunner = git): RemovalEligibility {
  assertIssueNumber(issue);
  try {
    return classifyRemoval(readRemovalFacts(issue, run));
  } catch (error) {
    return stays(`could not inspect #${issue}'s worktree: ${gitErrorReason(error)}`);
  }
}

// Runs from the main copy and never forces: git refuses to remove a dirty
// worktree (`remove` without `--force`) or an unmerged branch (`-d`, not `-D`).
export function removeIssueWorktree(
  issue: number,
  target: { path: string; mainCopy: string },
  run: GitRunner = git,
): WorktreeRemoval {
  assertIssueNumber(issue);
  const branch = branchName(issue);
  const { path: worktree, mainCopy } = target;
  const kept = (reason: string): WorktreeRemoval => ({
    kind: "worktree-kept",
    worktree,
    branch,
    reason,
  });
  if (!path.isAbsolute(worktree) || !path.isAbsolute(mainCopy)) {
    return kept("the worktree and the main copy must be absolute paths");
  }
  if (isInside(mainCopy, worktree)) {
    return kept(`${worktree} holds the main copy ${mainCopy}`);
  }
  try {
    run(["-C", mainCopy, "worktree", "remove", worktree]);
  } catch (error) {
    return kept(gitErrorReason(error));
  }
  try {
    run(["-C", mainCopy, "branch", "-d", branch]);
  } catch (error) {
    return { kind: "branch-kept", worktree, branch, reason: gitErrorReason(error) };
  }
  return { kind: "removed", worktree, branch };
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

// --- lane start point

// How a lane's branch is created when its worktree does not exist yet.
export type StartPoint =
  | { kind: "reuse" }
  | { kind: "track"; remote: string; upstream: string }
  | { kind: "head" }
  | { kind: "fail"; reason: string };

// `lookup` is the `git ls-remote --exit-code` result; null when no remote
// was asked.
export interface StartPointFacts {
  branch: string;
  localBranchExists: boolean;
  remote: string | null;
  lookup: { exitCode: number; reason: string } | null;
}

const lsRemoteNoMatch = 2;
const showRefMissing = 1;
const configKeyMissing = 1;
const remoteNamePattern = /^[\w.][\w./-]*$/;
const branchNamePattern = /^\w[\w./-]*$/;

// Branch names reach refspecs, so only the names yaawn creates pass.
function assertBranchName(branch: string): void {
  if (!branchNamePattern.test(branch) || branch.includes("..")) {
    throw new Error(`refusing the unexpected branch name ${JSON.stringify(branch)}`);
  }
}

// Fails closed: an unreachable remote never silently starts the branch over.
export function decideStartPoint(facts: StartPointFacts): StartPoint {
  const { branch, localBranchExists, remote, lookup } = facts;
  if (localBranchExists) return { kind: "reuse" };
  if (remote === null) return { kind: "head" };
  if (lookup === null) {
    return { kind: "fail", reason: `${branch} was not looked up on ${remote}` };
  }
  if (lookup.exitCode === 0) {
    return { kind: "track", remote, upstream: `${remote}/${branch}` };
  }
  if (lookup.exitCode === lsRemoteNoMatch) return { kind: "head" };
  const detail = lookup.reason ? `: ${lookup.reason}` : "";
  return {
    kind: "fail",
    reason: `could not reach ${remote} to look up ${branch} — remote unreachable${detail}`,
  };
}

export function worktreeAddArgs(
  worktree: string,
  branch: string,
  start: Exclude<StartPoint, { kind: "fail" }>,
): string[] {
  switch (start.kind) {
    case "reuse":
      return ["worktree", "add", worktree, branch];
    case "track":
      return ["worktree", "add", "--track", "-b", branch, worktree, start.upstream];
    case "head":
      return ["worktree", "add", "-b", branch, worktree, "HEAD"];
  }
}

function localBranchExists(branch: string, run: GitRunner): boolean {
  try {
    run(["show-ref", "--verify", "--quiet", `refs/heads/${branch}`]);
    return true;
  } catch (error) {
    if (exitCodeOf(error) === showRefMissing) return false;
    throw error;
  }
}

function gitConfigValue(key: string, run: GitRunner): string | null {
  try {
    return run(["config", "--get", key]).trim() || null;
  } catch (error) {
    if (exitCodeOf(error) === configKeyMissing) return null;
    throw error;
  }
}

function currentBranchName(run: GitRunner): string | null {
  try {
    return run(["symbolic-ref", "--quiet", "--short", "HEAD"]).trim() || null;
  } catch {
    return null;
  }
}

// The remote of the main copy's upstream. Without one (detached HEAD, no
// upstream, or a local `.` upstream) there is nothing to look up, so the
// lane starts from HEAD as before.
export function upstreamRemote(run: GitRunner = git): string | null {
  const current = currentBranchName(run);
  if (current === null) return null;
  const remote = gitConfigValue(`branch.${current}.remote`, run);
  if (remote === null || remote === ".") return null;
  if (!remoteNamePattern.test(remote)) {
    throw new Error(`refusing the unexpected remote name ${JSON.stringify(remote)}`);
  }
  return remote;
}

function lookUpRemoteBranch(
  remote: string,
  branch: string,
  run: GitRunner,
): { exitCode: number; reason: string } {
  try {
    run(["ls-remote", "--exit-code", remote, `refs/heads/${branch}`]);
    return { exitCode: 0, reason: "" };
  } catch (error) {
    return { exitCode: exitCodeOf(error) ?? -1, reason: gitErrorReason(error) };
  }
}

export function readStartPointFacts(
  branch: string,
  run: GitRunner = gitUnattended,
): StartPointFacts {
  assertBranchName(branch);
  if (localBranchExists(branch, run)) {
    return { branch, localBranchExists: true, remote: null, lookup: null };
  }
  const remote = upstreamRemote(run);
  return {
    branch,
    localBranchExists: false,
    remote,
    lookup: remote === null ? null : lookUpRemoteBranch(remote, branch, run),
  };
}

// Never throws: a git failure becomes a failed start point.
export function resolveStartPoint(
  branch: string,
  run: GitRunner = gitUnattended,
): StartPoint {
  try {
    return decideStartPoint(readStartPointFacts(branch, run));
  } catch (error) {
    return {
      kind: "fail",
      reason: `could not decide where ${branch} starts: ${gitErrorReason(error)}`,
    };
  }
}

// Creates or updates the remote-tracking ref the lane's branch will track.
export function fetchRemoteBranch(
  remote: string,
  branch: string,
  run: GitRunner = gitUnattended,
): void {
  assertBranchName(branch);
  if (!remoteNamePattern.test(remote)) {
    throw new Error(`refusing the unexpected remote name ${JSON.stringify(remote)}`);
  }
  try {
    run([
      "fetch",
      "--quiet",
      remote,
      `+refs/heads/${branch}:refs/remotes/${remote}/${branch}`,
    ]);
  } catch (error) {
    throw new Error(`could not fetch ${branch} from ${remote}: ${gitErrorReason(error)}`);
  }
}

// --- issue worktree

// Reused when registered: an existing worktree keeps the work of an earlier
// run or planning session, and a branch pushed from another machine is
// tracked instead of started over. Throws when the remote cannot be reached,
// so the caller fails with the reason.
export function ensureWorktree(worktree: string, branch: string): void {
  if (registeredWorktrees().has(worktree) && existsSync(worktree)) return;
  const start = resolveStartPoint(branch);
  if (start.kind === "fail") throw new Error(start.reason);
  if (start.kind === "track") fetchRemoteBranch(start.remote, branch);
  git(worktreeAddArgs(worktree, branch, start));
}

// Planning files and metrics never block a fast-forward: they are the only
// changes a worktree has before its lane implements anything.
const planningPathspecs = [
  ".",
  ":(exclude).yaawn/plans",
  ":(exclude).yaawn/metrics",
];

function isAncestor(commit: string, of: string, run: GitRunner): boolean {
  try {
    run(["merge-base", "--is-ancestor", commit, of]);
    return true;
  } catch (error) {
    if (exitCodeOf(error) === 1) return false;
    throw error;
  }
}

// The issue's worktree is created when planning starts, so by the launch its
// branch may lag the main copy. It is fast-forwarded to the main copy's HEAD
// (the command's working directory) only when that is safe: no commits of
// its own and no changes besides planning files and metrics. Otherwise it
// stays on its base. Returns why it stayed behind, or null.
export function fastForwardWorktree(
  worktree: string,
  run: GitRunner = git,
): string | null {
  const target = run(["rev-parse", "HEAD"]).trim();
  const head = run(["-C", worktree, "rev-parse", "HEAD"]).trim();
  if (head === target || isAncestor(target, head, run)) return null;
  if (!isAncestor(head, target, run)) {
    return "its branch has commits of its own — it stays on its base; merge the main copy into it by hand if it needs newer commits";
  }
  const changes = run([
    "-C",
    worktree,
    "status",
    "--porcelain",
    "--",
    ...planningPathspecs,
  ]).trim();
  if (changes) {
    return "it has uncommitted changes — it stays on its base";
  }
  run(["-C", worktree, "merge", "--ff-only", "--quiet", target]);
  return null;
}
