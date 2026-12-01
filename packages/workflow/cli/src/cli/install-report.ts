import path from 'node:path';

import { fill, type Messages } from '../config/index.js';
import type { Reporter } from '../display/index.js';
import {
  failureReason,
  LINK_CREATED,
  LINK_EXISTED,
  LINK_KEPT,
  LINK_REFERENCED,
  LINK_REMOVED,
  LINK_SKIPPED,
  LINK_SUPERSEDED,
  type LinkResult,
  type OwnFileResult,
} from '../link/index.js';
import type {
  FileChangeResult,
  ProjectsResult,
  SyncResult,
  TargetResult,
} from '../sync/index.js';

/** Turns the install results into progress lines on reporter; every text comes from the config messages. */
export class InstallReport {
  constructor(
    private readonly messages: Messages,
    private readonly reporter: Reporter,
  ) {}

  /**
   * Reports one line per project directory, as several package folders can
   * sync into the same one; with failure, the directory of the last target
   * is reported as the one that failed.
   */
  sync(result: SyncResult, failure?: string): void {
    const failed =
      failure === undefined ? undefined : result.targets.at(-1)?.target;
    for (const [target, results] of byTarget(result.targets)) {
      const removed = results.reduce(
        (total, entry) => total + entry.removed,
        0,
      );
      const values = { target, count: String(removed) };
      if (target === failed) {
        this.reporter.warn(
          fill(this.messages.syncFailed, { ...values, error: failure ?? '' }),
        );
      } else {
        if (results.some((entry) => entry.sourceMissing)) {
          this.reporter.warn(fill(this.messages.syncSourceMissing, values));
        }
        if (results.some((entry) => !entry.sourceMissing)) {
          this.reporter.info(
            fill(
              removed > 0 ? this.messages.syncedReplaced : this.messages.synced,
              values,
            ),
          );
        }
      }
      results
        .flatMap((entry) => entry.seedKept)
        .forEach((kept) =>
          this.reporter.info(
            fill(this.messages.fileKept, { file: path.posix.basename(kept) }),
          ),
        );
    }
  }

  languages(result: SyncResult): void {
    if (!result.hasLanguageFiles) {
      return;
    }
    if (result.languages.length === 0) {
      this.reporter.info(this.messages.languagesNone);
      return;
    }
    const labels = result.languages
      .map((language) => language.label)
      .join(', ');
    this.reporter.info(
      fill(this.messages.languagesInstalled, { languages: labels }),
    );
  }

  projects(result: ProjectsResult): void {
    result.updated.forEach((updated) =>
      this.reporter.info(
        fill(this.messages.projectsUpdated, { path: updated }),
      ),
    );
    result.skipped.forEach((skipped) =>
      this.reporter.warn(
        fill(this.messages.projectsSkipped, { path: skipped }),
      ),
    );
  }

  changes(results: readonly FileChangeResult[]): void {
    for (const change of results) {
      const values = { file: change.fileName, count: String(change.added) };
      this.reporter.info(
        fill(
          change.added > 0
            ? this.messages.itemsAdded
            : this.messages.itemsUnchanged,
          values,
        ),
      );
    }
  }

  /** Reports every link; a skipped or failed symlink line carries the command to run by hand, a kept file the line to add, a superseded file the line to replace. */
  links(results: readonly LinkResult[]): void {
    results.forEach((result) => this.link(result));
  }

  private link(result: LinkResult): void {
    const values = linkValues(result);
    switch (result.status) {
      case LINK_CREATED:
        this.reporter.info(fill(this.messages.linkCreated, values));
        return;
      case LINK_EXISTED:
        this.reporter.info(fill(this.messages.linkExisted, values));
        return;
      case LINK_REMOVED:
        this.reporter.info(fill(this.messages.linkRemoved, values));
        return;
      case LINK_SKIPPED:
        this.reporter.warn(fill(this.messages.linkSkipped, values));
        return;
      case LINK_REFERENCED:
        this.reporter.info(
          fill(this.messages.linkReferenced, ownFileValues(result)),
        );
        return;
      case LINK_KEPT:
        this.reporter.warn(fill(this.messages.linkKept, ownFileValues(result)));
        return;
      case LINK_SUPERSEDED:
        this.reporter.warn(
          fill(this.messages.linkSuperseded, ownFileValues(result)),
        );
        return;
      default:
        this.reporter.warn(
          fill(this.messages.linkFailed, {
            ...values,
            error: failureReason(result.error),
          }),
        );
    }
  }
}

/** The placeholder values every link line fills in. */
function linkValues(result: LinkResult): Record<string, string> {
  return {
    path: result.path,
    target: result.target,
    command: result.manualCommand ?? '',
  };
}

/**
 * The placeholder values of a line about the project's own file at the
 * path of a file link: the agents it is meant for, and for a superseded
 * file the .yaawn file it still names.
 */
function ownFileValues(result: OwnFileResult): Record<string, string> {
  return {
    ...linkValues(result),
    readers: result.readers,
    ...(result.status === LINK_SUPERSEDED ? { outdated: result.outdated } : {}),
  };
}

/** The target results grouped by project directory, in the order the directories first appear. */
function byTarget(
  results: readonly TargetResult[],
): Map<string, TargetResult[]> {
  const groups = new Map<string, TargetResult[]>();
  for (const result of results) {
    groups.set(result.target, [...(groups.get(result.target) ?? []), result]);
  }
  return groups;
}
