import type { Config } from '../config/index.js';
import { applySync, SyncApplyError, type SyncResult } from './apply.js';
import { type FileChangeInput, type FileChangeResult, type PlannedFileChange, planFileChanges, writeFileChanges } from './changes.js';
import { planSync, type SyncPlan } from './plan.js';
import { captureProjects, mergeProjects, type ProjectsCapture, type ProjectsResult } from './projects.js';

/** What the user chose; the wizard's WizardResult satisfies it structurally. */
export interface InstallInput {
  readonly languages: readonly string[];
  readonly changes: readonly FileChangeInput[];
  readonly projectNames: readonly string[];
}

/** The full install, computed without writing anything. */
export interface InstallPlan {
  readonly packageRoot: string;
  readonly projectRoot: string;
  readonly sync: SyncPlan;
  readonly capture: ProjectsCapture;
  readonly changes: readonly PlannedFileChange[];
  readonly projectNames: readonly string[];
}

/** What applyInstall did, as plain data for the summary. */
export interface InstallResult {
  readonly sync: SyncResult;
  readonly projects: ProjectsResult;
  readonly changes: readonly FileChangeResult[];
}

export type InstallStage = 'sync' | 'projects' | 'changes';

/** A failed install step; result holds what was done before the failure. */
export class InstallError extends Error {
  override readonly name = 'InstallError';

  constructor(
    readonly stage: InstallStage,
    readonly result: InstallResult,
    cause: unknown,
  ) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
  }
}

const NO_PROJECTS: ProjectsResult = { updated: [], skipped: [] };

/**
 * Captures the issue templates' project names, plans the sync and
 * validates the wizard's file changes. It only reads, so any error here
 * leaves the project untouched.
 */
export async function planInstall(
  config: Config,
  packageRoot: string,
  projectRoot: string,
  input: InstallInput,
): Promise<InstallPlan> {
  return {
    packageRoot,
    projectRoot,
    capture: await captureProjects(config, projectRoot),
    sync: await planSync(config, packageRoot, projectRoot, input.languages),
    changes: planFileChanges(projectRoot, input.changes),
    projectNames: [...input.projectNames],
  };
}

/**
 * Syncs the payload, restores the issue templates' project names merged
 * with the entered ones and writes the wizard changes, in that order.
 * Stops at the first failure with an InstallError. Saving the agent and
 * linking are left to the caller.
 */
export async function applyInstall(config: Config, plan: InstallPlan): Promise<InstallResult> {
  const sync = await runStage('sync', () => applySync(plan.sync), (error) => syncSoFar(plan, error));
  const projects = await runStage(
    'projects',
    () => mergeProjects(config, plan.projectRoot, plan.capture, plan.projectNames),
    () => ({ sync, projects: NO_PROJECTS, changes: [] }),
  );
  const changes = await runStage(
    'changes',
    () => writeFileChanges(plan.projectRoot, plan.changes),
    () => ({ sync, projects, changes: [] }),
  );
  return { sync, projects, changes };
}

async function runStage<T>(
  stage: InstallStage,
  action: () => Promise<T>,
  resultSoFar: (error: unknown) => InstallResult,
): Promise<T> {
  try {
    return await action();
  } catch (error) {
    throw new InstallError(stage, resultSoFar(error), error);
  }
}

function syncSoFar(plan: InstallPlan, error: unknown): InstallResult {
  const sync: SyncResult =
    error instanceof SyncApplyError
      ? error.result
      : { targets: [], languages: plan.sync.languages, hasLanguageFiles: plan.sync.hasLanguageFiles };
  return { sync, projects: NO_PROJECTS, changes: [] };
}
