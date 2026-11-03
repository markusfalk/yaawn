import { fill, readPackageName } from "../config/index.js";
import type { UninstallSummary } from "../display/index.js";
import {
  failureReason,
  findInstalledLinks,
  KIND_CONFIG,
  type LinkEntry,
  removeLinks,
} from "../link/index.js";
import {
  applyUninstall,
  planUninstall,
  uninstallEntries,
  UninstallError,
  type UninstallPlan,
} from "../sync/index.js";
import { describeError, detailTemplates } from "./errors.js";
import {
  EXIT_ERROR,
  EXIT_INTERRUPTED,
  EXIT_OK,
  type ExitCode,
} from "./exit-codes.js";
import type { Session } from "./session.js";

/** Everything yaawn installed in the project: the agent links and the Vibe entry, and the shipped files. */
export interface UninstallTargets {
  readonly links: readonly LinkEntry[];
  readonly files: UninstallPlan;
}

interface RemovalOutcome {
  readonly summary: UninstallSummary;
  readonly failure?: string;
}

const FAILURE_SEPARATOR = "; ";

/**
 * Runs one uninstall: list everything yaawn installed, ask with "No"
 * preselected, then remove the agent links first — trying every one —
 * and the files after them. Nothing is removed without confirmation.
 */
export class Uninstaller {
  constructor(private readonly session: Session) {}

  /** Lists the links and files to remove; it only reads the file system. */
  async plan(): Promise<UninstallTargets> {
    const { config, packageRoot, projectRoot } = this.session;
    return {
      links: await findInstalledLinks(projectRoot, config.settings.filePrefix),
      files: await planUninstall(config, packageRoot, projectRoot),
    };
  }

  /**
   * Returns the targets when yaawn is installed. A planning error counts
   * as not installed, so the install runs unchanged and reports the
   * problem itself.
   */
  async findInstalled(): Promise<UninstallTargets | undefined> {
    try {
      const targets = await this.plan();
      return this.entries(targets).length > 0 ? targets : undefined;
    } catch {
      return undefined;
    }
  }

  async run(targets: UninstallTargets): Promise<ExitCode> {
    const { packageRoot, ui } = this.session;
    const packageName = readPackageName(packageRoot);
    const entries = this.entries(targets);
    if (entries.length === 0) {
      ui.nothingToRemove(packageName);
      return EXIT_OK;
    }
    if (!(await ui.confirmUninstall(entries))) {
      ui.uninstallCancelled();
      return EXIT_INTERRUPTED;
    }
    const outcome = await ui.uninstalling(() => this.remove(targets));
    ui.uninstallSummary({ ...outcome, packageName });
    return outcome.failure === undefined ? EXIT_OK : EXIT_ERROR;
  }

  /** The entries shown before asking, in removal order. */
  private entries(targets: UninstallTargets): string[] {
    return [
      ...targets.links.map((entry) => this.linkDisplay(entry)),
      ...uninstallEntries(targets.files).map((entry) => entry.display),
    ];
  }

  private async remove(targets: UninstallTargets): Promise<RemovalOutcome> {
    const links = await removeLinks(
      this.session.projectRoot,
      this.session.config.settings.filePrefix,
      targets.links,
    );
    const linkFailures = links.failures.map(
      ({ entry, error }) =>
        `remove ${this.linkDisplay(entry)}: ${failureReason(error)}`,
    );
    const files = await this.removeFiles(targets.files);
    const failures =
      files.failure === undefined
        ? linkFailures
        : [...linkFailures, files.failure];
    const summary: UninstallSummary = {
      removed: [
        ...links.removed.map((entry) => this.linkDisplay(entry)),
        ...files.summary.removed,
      ],
      pruned: files.summary.pruned,
      keptPlans: files.summary.keptPlans,
    };
    return failures.length === 0
      ? { summary }
      : { summary, failure: failures.join(FAILURE_SEPARATOR) };
  }

  /** Stops at the first failure; the outcome lists what was removed before it. There is no rollback. */
  private async removeFiles(plan: UninstallPlan): Promise<RemovalOutcome> {
    try {
      return { summary: await applyUninstall(plan) };
    } catch (error) {
      const summary =
        error instanceof UninstallError
          ? error.result
          : { removed: [], pruned: [], keptPlans: plan.keptPlans };
      return {
        summary,
        failure: describeError(detailTemplates(this.session.templates), error),
      };
    }
  }

  private linkDisplay(entry: LinkEntry): string {
    return entry.kind === KIND_CONFIG
      ? fill(this.session.config.wizard.messages.uninstallConfigEntry, {
          path: entry.path,
        })
      : entry.path;
  }
}
