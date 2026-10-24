import path from "node:path";

import { fill, type Messages } from "../config/index.js";
import type { Reporter } from "../display/index.js";
import { failureReason, KIND_IMPORTS, LINK_CREATED, LINK_EXISTED, LINK_SKIPPED, type LinkResult } from "../link/index.js";
import type { FileChangeResult, ProjectsResult, SyncResult } from "../sync/index.js";

/** Turns the install results into progress lines on reporter; every text comes from the config messages. */
export class InstallReport {
  constructor(
    private readonly messages: Messages,
    private readonly reporter: Reporter,
  ) {}

  /** Reports every synced target; with failure, the last target is reported as the one that failed. */
  sync(result: SyncResult, failure?: string): void {
    result.targets.forEach((target, index) => {
      const values = {
        source: target.source,
        target: target.target,
        path: target.source,
        count: String(target.removed),
      };
      if (failure !== undefined && index === result.targets.length - 1) {
        this.reporter.warn(fill(this.messages.syncFailed, { ...values, error: failure }));
      } else if (target.sourceMissing) {
        this.reporter.warn(fill(this.messages.syncSourceMissing, values));
      } else {
        this.reporter.info(fill(target.removed > 0 ? this.messages.syncedReplaced : this.messages.synced, values));
      }
      target.seedKept.forEach((kept) => this.reporter.info(fill(this.messages.fileKept, { file: path.posix.basename(kept) })));
    });
  }

  languages(result: SyncResult): void {
    if (!result.hasLanguageFiles) {
      return;
    }
    if (result.languages.length === 0) {
      this.reporter.info(this.messages.languagesNone);
      return;
    }
    const labels = result.languages.map((language) => language.label).join(", ");
    this.reporter.info(fill(this.messages.languagesInstalled, { languages: labels }));
  }

  projects(result: ProjectsResult): void {
    result.updated.forEach((updated) => this.reporter.info(fill(this.messages.projectsUpdated, { path: updated })));
    result.skipped.forEach((skipped) => this.reporter.warn(fill(this.messages.projectsSkipped, { path: skipped })));
  }

  changes(results: readonly FileChangeResult[]): void {
    for (const change of results) {
      const values = { file: change.fileName, count: String(change.added) };
      this.reporter.info(fill(change.added > 0 ? this.messages.itemsAdded : this.messages.itemsUnchanged, values));
    }
  }

  /** Reports every link; a failed symlink line carries the ln -s command to run by hand. */
  links(results: readonly LinkResult[]): void {
    results.forEach((result) => this.link(result));
  }

  private link(result: LinkResult): void {
    const templates = this.linkTemplates(result);
    const values = { path: result.path, target: result.target };
    switch (result.status) {
      case LINK_CREATED:
        this.reporter.info(fill(templates.created, values));
        return;
      case LINK_EXISTED:
        this.reporter.info(fill(templates.existed, values));
        return;
      case LINK_SKIPPED:
        this.reporter.warn(fill(templates.skipped, values));
        return;
      default:
        this.reporter.warn(
          fill(templates.failed, { ...values, error: failureReason(result.error), command: result.manualCommand ?? "" }),
        );
    }
  }

  private linkTemplates(result: LinkResult): { created: string; existed: string; skipped: string; failed: string } {
    const messages = this.messages;
    if (result.kind === KIND_IMPORTS) {
      return {
        created: messages.importsCreated,
        existed: messages.importsExisted,
        skipped: messages.importsSkipped,
        failed: messages.importsFailed,
      };
    }
    return {
      created: messages.linkCreated,
      existed: messages.linkExisted,
      skipped: messages.linkSkipped,
      failed: messages.linkFailed,
    };
  }
}
