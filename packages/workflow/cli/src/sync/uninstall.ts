import type { Dirent } from "node:fs";
import { readdir, realpath, rm, rmdir, stat, unlink } from "node:fs/promises";
import path from "node:path";
import {
  type Config,
  contain,
  installedRenames,
  isSeedOnly,
  PROJECT_DIR,
  type SyncTarget,
} from "../config/index.js";
import {
  containEntry,
  lstatIfExists,
  pathExists,
  readSortedDir,
  toDisplayPath,
} from "./fs-utils.js";

/** The project-relative directory holding the user's plans; uninstall never removes it. */
export const PLANS_DIR = ".yaawn/plans";

/** One shipped, prefixed entry present in the project. */
export interface UninstallEntry {
  readonly path: string;
  /** The project-relative, slash-separated path shown to the user. */
  readonly display: string;
  readonly parentRelative: string;
  /** Marks a renamed file: a directory of that name is not ours. */
  readonly fileOnly: boolean;
}

/** The entries to remove from one sync target. */
export interface UninstallTarget {
  readonly target: SyncTarget;
  readonly targetDir: string;
  readonly entries: readonly UninstallEntry[];
}

/**
 * The file part of the uninstall, computed without writing anything. The
 * agent links are planned and removed by the link module, before this
 * plan is applied, so none is left dangling.
 */
export interface UninstallPlan {
  readonly projectRoot: string;
  /** The project's agent settings file, if present. */
  readonly settings: readonly UninstallEntry[];
  readonly targets: readonly UninstallTarget[];
  readonly keptPlans: boolean;
}

/** What applyUninstall removed, as project-relative, slash-separated paths. */
export interface UninstallResult {
  readonly removed: readonly string[];
  readonly pruned: readonly string[];
  readonly keptPlans: boolean;
}

/** A failed removal; result lists everything removed before the failure. There is no rollback. */
export class UninstallError extends Error {
  override readonly name = "UninstallError";

  constructor(
    readonly display: string,
    readonly result: UninstallResult,
    cause: unknown,
  ) {
    super(
      `remove ${display}: ${cause instanceof Error ? cause.message : String(cause)}`,
      { cause },
    );
  }
}

interface MutableUninstallTarget {
  readonly target: SyncTarget;
  readonly targetDir: string;
  readonly entries: UninstallEntry[];
}

interface EntryRef {
  readonly target: number;
  readonly index: number;
  readonly viaSymlink: boolean;
}

/** Every planned file entry in removal order: the settings file first, then the target entries. */
export function uninstallEntries(plan: UninstallPlan): UninstallEntry[] {
  return [
    ...plan.settings,
    ...plan.targets.flatMap((target) => target.entries),
  ];
}

/** Reports whether no shipped file exists in the project. */
export function isUninstallPlanEmpty(plan: UninstallPlan): boolean {
  return uninstallEntries(plan).length === 0;
}

/**
 * Reports whether yaawn files are present. A planning error counts as not
 * installed, so the install runs unchanged and reports the problem itself.
 */
export async function isYaawnInstalled(
  config: Config,
  packageRoot: string,
  projectRoot: string,
): Promise<boolean> {
  try {
    return !isUninstallPlanEmpty(
      await planUninstall(config, packageRoot, projectRoot),
    );
  } catch {
    return false;
  }
}

/**
 * Lists the outermost prefixed entry of every path the package ships, per
 * sync target, keeping only entries that exist in the project. Seed-only
 * files hold the team's answers and are never listed. Language-tagged
 * files count regardless of the selection. It only reads the file system
 * and fails when any destination escapes the project root.
 */
export async function planUninstall(
  config: Config,
  packageRoot: string,
  projectRoot: string,
): Promise<UninstallPlan> {
  const absoluteProject = path.resolve(projectRoot);
  const planner = new UninstallPlanner(
    config,
    packageRoot,
    absoluteProject,
    await realpath(absoluteProject),
  );
  for (const [index, target] of config.tasks.syncTargets.entries()) {
    await planner.planTarget(index, target);
  }
  return {
    projectRoot: absoluteProject,
    settings: await planSettings(config, absoluteProject),
    targets: planner.targets,
    keptPlans: await pathExists(contain(absoluteProject, PLANS_DIR)),
  };
}

/** Lists the agent settings file when it exists as a file or link; a directory of that name is not ours and stays. */
async function planSettings(
  config: Config,
  projectRoot: string,
): Promise<UninstallEntry[]> {
  const name = config.settings.settingsFileName;
  const destination = path.join(contain(projectRoot, PROJECT_DIR), name);
  const info = await lstatIfExists(destination);
  if (info === undefined || info.isDirectory()) {
    return [];
  }
  return [
    {
      path: destination,
      display: path.posix.join(PROJECT_DIR, name),
      parentRelative: PROJECT_DIR,
      fileOnly: true,
    },
  ];
}

class UninstallPlanner {
  readonly targets: MutableUninstallTarget[] = [];
  private readonly seen = new Map<string, EntryRef>();

  constructor(
    private readonly config: Config,
    private readonly packageRoot: string,
    private readonly projectRoot: string,
    private readonly realProject: string,
  ) {}

  async planTarget(index: number, target: SyncTarget): Promise<void> {
    this.targets.push({
      target,
      targetDir: contain(this.projectRoot, target.target),
      entries: [],
    });
    const sourceDir = contain(this.packageRoot, target.source);
    if (!(await isDirectory(sourceDir))) {
      return;
    }
    await this.walkPrefixed(index, target, sourceDir, "");
    for (const name of installedRenames(target)) {
      await this.addEntry(index, path.posix.join(target.target, name), true);
    }
  }

  private async walkPrefixed(
    index: number,
    target: SyncTarget,
    sourceDir: string,
    relativeDir: string,
  ): Promise<void> {
    const dir =
      relativeDir === ""
        ? sourceDir
        : path.join(sourceDir, ...relativeDir.split("/"));
    for (const entry of (await readSortedDir(dir)) ?? []) {
      await this.visit(
        index,
        target,
        sourceDir,
        path.posix.join(relativeDir, entry.name),
        entry,
      );
    }
  }

  private async visit(
    index: number,
    target: SyncTarget,
    sourceDir: string,
    relative: string,
    entry: Dirent,
  ): Promise<void> {
    if (!entry.name.startsWith(this.config.settings.filePrefix)) {
      if (entry.isDirectory()) {
        await this.walkPrefixed(index, target, sourceDir, relative);
      }
      return;
    }
    if (relative === entry.name && isSeedOnly(target, entry.name)) {
      return;
    }
    if (entry.isDirectory() || entry.isFile()) {
      await this.addEntry(
        index,
        path.posix.join(target.target, relative),
        false,
      );
    }
  }

  /**
   * Contains the entry's parent rather than the entry itself, so a
   * symlinked entry is planned as the link, never as its target. The same
   * file reached through a symlinked parent is listed once, preferring the
   * path without symlinks.
   */
  private async addEntry(
    index: number,
    relative: string,
    fileOnly: boolean,
  ): Promise<void> {
    const parentRelative = path.posix.dirname(relative);
    const destination = containEntry(this.projectRoot, relative);
    const info = await lstatIfExists(destination);
    if (info === undefined || (fileOnly && info.isDirectory())) {
      return;
    }
    const realParent = await realpath(path.dirname(destination));
    const key = path.join(realParent, path.posix.basename(relative));
    const viaSymlink =
      realParent !== path.join(this.realProject, ...parentRelative.split("/"));
    const entry: UninstallEntry = {
      path: destination,
      display: relative,
      parentRelative,
      fileOnly,
    };
    const previous = this.seen.get(key);
    if (previous !== undefined) {
      this.preferDirectPath(key, previous, entry, viaSymlink);
      return;
    }
    const target = this.targets[index];
    if (target === undefined) {
      return;
    }
    this.seen.set(key, {
      target: index,
      index: target.entries.length,
      viaSymlink,
    });
    target.entries.push(entry);
  }

  private preferDirectPath(
    key: string,
    previous: EntryRef,
    entry: UninstallEntry,
    viaSymlink: boolean,
  ): void {
    const entries = this.targets[previous.target]?.entries;
    if (entries === undefined || !previous.viaSymlink || viaSymlink) {
      return;
    }
    entries[previous.index] = entry;
    this.seen.set(key, { ...previous, viaSymlink: false });
  }
}

async function isDirectory(target: string): Promise<boolean> {
  try {
    return (await stat(target)).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Removes the settings file and every planned target entry, pruning the
 * directories it emptied below each target root. It stops at the first
 * failure with an UninstallError listing what was removed so far.
 */
export async function applyUninstall(
  plan: UninstallPlan,
): Promise<UninstallResult> {
  const removed: string[] = [];
  const pruned: string[] = [];
  const resultSoFar = (): UninstallResult => ({
    removed,
    pruned,
    keptPlans: plan.keptPlans,
  });
  for (const entry of plan.settings) {
    await attempt(entry.display, resultSoFar, async () => {
      if (await removeEntry(plan.projectRoot, entry)) {
        removed.push(entry.display);
      }
    });
  }
  for (const target of plan.targets) {
    for (const entry of target.entries) {
      await attempt(entry.display, resultSoFar, async () => {
        if (await removeEntry(plan.projectRoot, entry)) {
          removed.push(entry.display);
        }
      });
      await attempt(entry.display, resultSoFar, () =>
        pruneEmptyDirs(
          plan.projectRoot,
          target.targetDir,
          path.dirname(entry.path),
          pruned,
        ),
      );
    }
  }
  return resultSoFar();
}

async function attempt(
  display: string,
  resultSoFar: () => UninstallResult,
  action: () => Promise<void>,
): Promise<void> {
  try {
    await action();
  } catch (error) {
    throw new UninstallError(display, resultSoFar(), error);
  }
}

/**
 * Re-checks containment right before removing and removes the entry
 * itself: a symlink is unlinked, never followed. A directory that took the
 * place of a file-only entry stays.
 */
async function removeEntry(
  projectRoot: string,
  entry: UninstallEntry,
): Promise<boolean> {
  const destination = containEntry(
    projectRoot,
    path.posix.join(entry.parentRelative, path.basename(entry.path)),
  );
  const info = await lstatIfExists(destination);
  if (info === undefined) {
    return false;
  }
  if (info.isDirectory()) {
    if (entry.fileOnly) {
      return false;
    }
    await rm(destination, { recursive: true, force: true });
    return true;
  }
  await unlink(destination);
  return true;
}

/**
 * Removes dir and its ancestors while they are empty real directories
 * strictly inside targetDir. Only directories that contained a removed
 * entry are visited, so directories empty before the run stay.
 */
async function pruneEmptyDirs(
  projectRoot: string,
  targetDir: string,
  startDir: string,
  pruned: string[],
): Promise<void> {
  let dir = startDir;
  while (isStrictlyWithin(targetDir, dir)) {
    const info = await lstatIfExists(dir);
    if (
      info === undefined ||
      !info.isDirectory() ||
      (await readdir(dir)).length > 0
    ) {
      return;
    }
    await rmdir(dir);
    pruned.push(toDisplayPath(projectRoot, dir));
    dir = path.dirname(dir);
  }
}

function isStrictlyWithin(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  if (relative === "" || path.isAbsolute(relative)) {
    return false;
  }
  return relative !== ".." && !relative.startsWith(`..${path.sep}`);
}
