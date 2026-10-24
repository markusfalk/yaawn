import type { Dirent } from "node:fs";
import { lstat, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { type Config, contain, installedName, isSeedOnly, removeDir, type SyncTarget } from "../config/index.js";
import { EXEC_MODE, FILE_MODE, pathExists, readSortedDir } from "./fs-utils.js";
import { detectLanguages, expandLanguages, type Language, languageTag, type Languages } from "./languages.js";

/** Copies one package file to the project-relative, slash-separated destination. */
export interface PlannedCopy {
  readonly source: string;
  readonly destination: string;
  readonly mode: number;
}

/**
 * The operations of one sync target in apply order: removals, directories,
 * copies. All destinations are project-relative and slash-separated.
 * seedKept lists seed-only files that already exist and stay untouched.
 */
export interface TargetPlan {
  readonly target: SyncTarget;
  readonly sourceMissing: boolean;
  readonly removals: readonly string[];
  readonly dirs: readonly string[];
  readonly copies: readonly PlannedCopy[];
  readonly seedKept: readonly string[];
}

/** The full sync, computed without writing anything. */
export interface SyncPlan {
  readonly projectRoot: string;
  readonly targets: readonly TargetPlan[];
  readonly languages: readonly Language[];
  readonly hasLanguageFiles: boolean;
}

interface MutableTargetPlan {
  target: SyncTarget;
  sourceMissing: boolean;
  removals: string[];
  dirs: string[];
  copies: PlannedCopy[];
  seedKept: string[];
}

/**
 * Computes the sync of every target for the selected language tags. It
 * only reads the file system and validates every destination, so a
 * failing plan writes nothing. Untagged files always install, and so do
 * the files of every tag a selected tag implies.
 */
export async function planSync(
  config: Config,
  packageRoot: string,
  projectRoot: string,
  selectedLanguages: readonly string[],
): Promise<SyncPlan> {
  const planner = new SyncPlanner(config, packageRoot, projectRoot, selectedLanguages);
  const languages = await detectLanguages(config, packageRoot, projectRoot);
  const targets: TargetPlan[] = [];
  for (const target of config.tasks.syncTargets) {
    targets.push(await planner.planTarget(target));
  }
  return {
    projectRoot,
    targets,
    languages: selectedOptions(languages, selectedLanguages),
    hasLanguageFiles: languages.files.length > 0,
  };
}

function selectedOptions(languages: Languages, selected: readonly string[]): Language[] {
  return languages.options.filter((option) => selected.includes(option.tag));
}

class SyncPlanner {
  private readonly selected: readonly string[];
  private readonly userOwned: readonly string[];

  constructor(
    private readonly config: Config,
    private readonly packageRoot: string,
    private readonly projectRoot: string,
    selectedLanguages: readonly string[],
  ) {
    this.selected = expandLanguages(selectedLanguages, config.settings.languageImplications);
    this.userOwned = config.userOwnedFiles();
  }

  async planTarget(target: SyncTarget): Promise<TargetPlan> {
    const plan: MutableTargetPlan = { target, sourceMissing: false, removals: [], dirs: [], copies: [], seedKept: [] };
    const sourceDir = contain(this.packageRoot, target.source);
    contain(this.projectRoot, target.target);
    if (!(await isDirectory(sourceDir))) {
      plan.sourceMissing = true;
      return plan;
    }
    plan.removals = await this.planRemovals(target);
    await this.planCopies(plan, sourceDir, "");
    return plan;
  }

  /** Lists the prefixed entries matched by removeFirst, never seed-only or user-owned files. */
  private async planRemovals(target: SyncTarget): Promise<string[]> {
    const removals: string[] = [];
    const seen = new Set<string>();
    for (const pattern of target.removeFirst) {
      const dirRelative = path.posix.join(target.target, removeDir(pattern));
      const dir = contain(this.projectRoot, dirRelative);
      const entries = await readDirOrSkip(dir);
      if (entries.length === 0) {
        continue;
      }
      const realDir = await realpath(dir);
      for (const entry of entries) {
        const key = path.join(realDir, entry.name);
        if (seen.has(key) || !this.isRemovable(target, entry.name)) {
          continue;
        }
        seen.add(key);
        removals.push(path.posix.join(dirRelative, entry.name));
      }
    }
    return removals;
  }

  private isRemovable(target: SyncTarget, name: string): boolean {
    return name.startsWith(this.config.settings.filePrefix) && !isSeedOnly(target, name) && !this.userOwned.includes(name);
  }

  /** Walks the source without following symlinks; only regular files and directories are synced. */
  private async planCopies(plan: MutableTargetPlan, sourceDir: string, relativeDir: string): Promise<void> {
    for (const entry of (await readSortedDir(path.join(sourceDir, ...splitRelative(relativeDir)))) ?? []) {
      const relative = path.posix.join(relativeDir, entry.name);
      if (entry.isDirectory()) {
        plan.dirs.push(this.destination(plan.target, relative));
        await this.planCopies(plan, sourceDir, relative);
      } else if (entry.isFile() && !this.isExcludedLanguageFile(plan.target, relative)) {
        await this.planFile(plan, path.join(sourceDir, ...relative.split("/")), relative, entry);
      }
    }
  }

  private async planFile(plan: MutableTargetPlan, source: string, relative: string, entry: Dirent): Promise<void> {
    const installed = path.posix.dirname(relative) === "." ? installedName(plan.target, relative) : relative;
    const destination = this.destination(plan.target, installed);
    if (isSeedOnly(plan.target, entry.name) && (await pathExists(contain(this.projectRoot, destination)))) {
      plan.seedKept.push(destination);
      return;
    }
    const info = await lstat(source);
    plan.copies.push({ source, destination, mode: modeFor(info.mode) });
  }

  /** The project-relative destination, validated against the project root. */
  private destination(target: SyncTarget, relative: string): string {
    const destination = path.posix.join(target.target, relative);
    contain(this.projectRoot, destination);
    return destination;
  }

  /**
   * Reports whether relative is a tagged file directly inside the target's
   * languageInstructions directory whose language is not selected.
   */
  private isExcludedLanguageFile(target: SyncTarget, relative: string): boolean {
    if (target.languageInstructions === undefined) {
      return false;
    }
    if (path.posix.dirname(relative) !== path.posix.normalize(target.languageInstructions)) {
      return false;
    }
    const tag = languageTag(this.config, path.posix.basename(relative));
    return tag !== undefined && !this.selected.includes(tag);
  }
}

function splitRelative(relative: string): string[] {
  return relative === "" ? [] : relative.split("/");
}

async function isDirectory(target: string): Promise<boolean> {
  try {
    return (await stat(target)).isDirectory();
  } catch {
    return false;
  }
}

/** Mirrors the Go sync: a removeFirst directory that cannot be read is skipped. */
async function readDirOrSkip(dir: string): Promise<Dirent[]> {
  try {
    return (await readSortedDir(dir)) ?? [];
  } catch {
    return [];
  }
}

function modeFor(sourceMode: number): number {
  return (sourceMode & 0o111) !== 0 ? EXEC_MODE : FILE_MODE;
}
