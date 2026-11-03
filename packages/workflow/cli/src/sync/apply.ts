import { chmod, copyFile, mkdir, rm, unlink } from "node:fs/promises";
import path from "node:path";
import { contain } from "../config/index.js";
import { containEntry, DIR_MODE, lstatIfExists } from "./fs-utils.js";
import type { Language } from "./languages.js";
import type { PlannedCopy, SyncPlan, TargetPlan } from "./plan.js";

/** What applySync did for one sync target; paths are project-relative and slash-separated. */
export interface TargetResult {
  readonly source: string;
  readonly target: string;
  readonly sourceMissing: boolean;
  readonly removed: number;
  readonly copied: number;
  readonly seedKept: readonly string[];
}

/** The applied sync. */
export interface SyncResult {
  readonly targets: readonly TargetResult[];
  readonly languages: readonly Language[];
  readonly hasLanguageFiles: boolean;
}

/** A sync target that failed; result lists every target applied so far, the failed one last. */
export class SyncApplyError extends Error {
  override readonly name = "SyncApplyError";

  constructor(
    readonly target: string,
    readonly result: SyncResult,
    cause: unknown,
  ) {
    super(
      `sync ${target}: ${cause instanceof Error ? cause.message : String(cause)}`,
      { cause },
    );
  }
}

interface TargetCounter {
  removed: number;
  copied: number;
}

/**
 * Executes the plan target by target and stops at the first failure.
 * Every destination is contained again right before it is written, so a
 * symlink planted after planning cannot redirect a write or delete.
 */
export async function applySync(plan: SyncPlan): Promise<SyncResult> {
  const targets: TargetResult[] = [];
  const resultSoFar = (): SyncResult => ({
    targets,
    languages: plan.languages,
    hasLanguageFiles: plan.hasLanguageFiles,
  });
  for (const target of plan.targets) {
    const counter: TargetCounter = { removed: 0, copied: 0 };
    try {
      await applyTarget(plan.projectRoot, target, counter);
    } catch (error) {
      targets.push(targetResult(target, counter));
      throw new SyncApplyError(target.target.target, resultSoFar(), error);
    }
    targets.push(targetResult(target, counter));
  }
  return resultSoFar();
}

function targetResult(plan: TargetPlan, counter: TargetCounter): TargetResult {
  return {
    source: plan.target.source,
    target: plan.target.target,
    sourceMissing: plan.sourceMissing,
    removed: counter.removed,
    copied: counter.copied,
    seedKept: plan.seedKept,
  };
}

async function applyTarget(
  projectRoot: string,
  plan: TargetPlan,
  counter: TargetCounter,
): Promise<void> {
  if (plan.sourceMissing) {
    return;
  }
  for (const removal of plan.removals) {
    await rm(containEntry(projectRoot, removal), {
      recursive: true,
      force: true,
    });
    counter.removed++;
  }
  await mkdir(contain(projectRoot, plan.target.target), {
    recursive: true,
    mode: DIR_MODE,
  });
  for (const dir of plan.dirs) {
    await mkdir(contain(projectRoot, dir), { recursive: true, mode: DIR_MODE });
  }
  for (const file of plan.copies) {
    await copyPlannedFile(projectRoot, file);
    counter.copied++;
  }
}

/** Replaces a symlink at the destination instead of writing through it. */
async function copyPlannedFile(
  projectRoot: string,
  file: PlannedCopy,
): Promise<void> {
  const destination = containEntry(projectRoot, file.destination);
  await mkdir(path.dirname(destination), { recursive: true, mode: DIR_MODE });
  const existing = await lstatIfExists(destination);
  if (existing?.isSymbolicLink() === true) {
    await unlink(destination);
  }
  await copyFile(file.source, destination);
  await chmod(destination, file.mode);
}
