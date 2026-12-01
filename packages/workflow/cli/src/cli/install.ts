import {
  type Agent,
  CHOICE_NO,
  CHOICE_YES,
  fill,
  isAgent,
  PULL_REQUEST_SECTION_ID,
  REVIEW_CYCLES_SECTION_ID,
  REVIEW_PERSPECTIVE_IDS,
  REVIEW_PERSPECTIVES_SECTION_ID,
  type ReviewPerspectivesSetting,
} from '../config/index.js';
import { ReportCollector } from '../display/index.js';
import {
  countLinkFailures,
  failureReason,
  linkAgents,
  linkedAgents,
} from '../link/index.js';
import {
  applyInstall,
  detectLanguages,
  installedLanguageTags,
  InstallError,
  type InstallPlan,
  planInstall,
} from '../sync/index.js';
import {
  buildWizard,
  readRoleDirs,
  readSeededFiles,
  runWizard,
  type SkippedSection,
  type Wizard,
  type WizardFallback,
  type WizardResult,
} from '../wizard/index.js';
import { describeError, isPromptCancellation } from './errors.js';
import { EXIT_ERROR, EXIT_OK, type ExitCode } from './exit-codes.js';
import { InstallReport } from './install-report.js';
import type { Session, WizardPrompts } from './session.js';

/** Everything detected before the wizard runs; reading it writes nothing. */
interface Preparation {
  readonly wizard: Wizard;
  readonly warnings: readonly string[];
  readonly fallback: WizardFallback;
}

/** Raised once everything else is done when at least one agent link failed. */
class LinksFailedError extends Error {
  override readonly name = 'LinksFailedError';
}

/**
 * Runs one install: intro, wizard, then — only once the wizard has
 * completed — the sync, the agent links and the saved choices behind
 * a spinner, and finally the summary. A cancelled wizard leaves the
 * project untouched. installed tells whether yaawn was already installed
 * in the project, as the mode menu found it; it shows the review
 * perspectives update note.
 */
export class Installer {
  constructor(
    private readonly session: Session,
    private readonly wizardPrompts: WizardPrompts,
    private readonly requestedAgent: Agent | undefined,
    private readonly installed: boolean,
  ) {}

  /** Tears the owl down on any thrown error — without a face on Ctrl+C, shocked otherwise — and rethrows it. */
  async run(): Promise<ExitCode> {
    const { ui } = this.session;
    try {
      return await this.install();
    } catch (error) {
      await ui.dispose(isPromptCancellation(error) ? undefined : 'shocked');
      throw error;
    }
  }

  private async install(): Promise<ExitCode> {
    const { config, packageRoot, projectRoot, ui } = this.session;
    ui.intro(this.session.version);
    const preparation = await this.prepare();
    const choice = await runWizard(preparation.wizard, {
      messages: config.wizard.messages,
      fallback: preparation.fallback,
      ...this.wizardPrompts,
    });
    const plan = await planInstall(config, packageRoot, projectRoot, choice);
    const collector = new ReportCollector();
    const failure = await ui.installing(() =>
      this.apply(
        plan,
        choice,
        new InstallReport(config.wizard.messages, collector),
      ),
    );
    await ui.installSummary({
      warnings: preparation.warnings,
      lines: collector.lines,
      outroValues: config.outroValues(),
      ...(failure === undefined ? {} : { failure }),
    });
    return failure === undefined ? EXIT_OK : EXIT_ERROR;
  }

  private async prepare(): Promise<Preparation> {
    const { config, packageRoot, projectRoot } = this.session;
    const languages = await detectLanguages(config, packageRoot, projectRoot);
    const previousPullRequest =
      config.previousVerificationOpensPullRequest(projectRoot);
    const previousAgents = config.previousAgents(projectRoot);
    const savedStageAgents = Object.values(previousAgents ?? {}).filter(
      isAgent,
    );
    const linked = await this.linkedAgents(savedStageAgents);
    const previousPerspectives = config.previousReviewPerspectives(projectRoot);
    const previousCycles = config.previousReviewCycles(projectRoot);
    const { wizard, skipped } = buildWizard(config, {
      seededFiles: readSeededFiles(config, packageRoot, projectRoot),
      roleDirs: readRoleDirs(config, projectRoot),
      languages: languages.options.map((language) => ({
        value: language.tag,
        label: language.label,
        selected: language.installed,
      })),
      requestedAgent: this.requestedAgent,
      linkedAgents: linked,
      previousAgents,
      models: {
        defaults: config.modelDefaults(packageRoot),
        previous: config.previousModels(projectRoot),
      },
      effort: {
        defaults: config.effortDefaults(packageRoot),
        previous: config.previousEffort(projectRoot),
      },
      previousChoices: {
        [PULL_REQUEST_SECTION_ID]: yesNoChoice(previousPullRequest),
        [REVIEW_PERSPECTIVES_SECTION_ID]:
          switchedOnPerspectives(previousPerspectives),
        [REVIEW_CYCLES_SECTION_ID]: previousCycles?.toString(),
      },
      notes: this.notes(previousPerspectives),
    });
    return {
      wizard,
      warnings: skipped.map((section) => this.skippedWarning(section)),
      fallback: {
        repoAgents: this.requestedAgent === undefined ? linked : [this.requestedAgent],
        verificationOpensPullRequest:
          previousPullRequest ?? config.verificationOpensPullRequestDefault(),
        languages: installedLanguageTags(languages),
      },
    };
  }

  /**
   * The notes above the review questions: the cycles question always warns
   * that each cycle can cost as much as the first, as the number has no upper
   * limit; the perspectives question shows the update note to an installed
   * project without a saved choice.
   */
  private notes(
    previousPerspectives: ReviewPerspectivesSetting | undefined,
  ): Record<string, string> {
    const { messages } = this.session.config.wizard;
    return {
      ...(this.installed && previousPerspectives === undefined
        ? { [REVIEW_PERSPECTIVES_SECTION_ID]: messages.reviewPerspectivesUpdateNote }
        : {}),
      [REVIEW_CYCLES_SECTION_ID]: messages.reviewCyclesNote,
    };
  }

  /**
   * The agents whose yaawn links already exist, also counting a shared link
   * as held by every saved stage agent that places it; none when they
   * cannot be read, as they only preselect.
   */
  private async linkedAgents(
    savedStageAgents: readonly Agent[],
  ): Promise<Agent[]> {
    try {
      return await linkedAgents(
        this.session.projectRoot,
        this.session.config.settings.filePrefix,
        savedStageAgents,
      );
    } catch {
      return [];
    }
  }

  /** Writes everything and returns the described failure, or undefined on success. */
  private async apply(
    plan: InstallPlan,
    choice: WizardResult,
    report: InstallReport,
  ): Promise<string | undefined> {
    try {
      await this.applyFiles(plan, report);
      await this.linkAndSave(choice, report);
      return undefined;
    } catch (error) {
      return describeError(this.session.templates, error);
    }
  }

  private async applyFiles(
    plan: InstallPlan,
    report: InstallReport,
  ): Promise<void> {
    try {
      const result = await applyInstall(this.session.config, plan);
      report.sync(result.sync);
      report.languages(result.sync);
      report.projects(result.projects);
      report.changes(result.changes);
    } catch (error) {
      if (error instanceof InstallError) {
        this.reportPartial(error, report);
      }
      throw error;
    }
  }

  private reportPartial(error: InstallError, report: InstallReport): void {
    if (error.stage === 'sync') {
      report.sync(error.result.sync, syncFailureReason(error));
      return;
    }
    report.sync(error.result.sync);
    report.languages(error.result.sync);
    report.projects(error.result.projects);
  }

  /**
   * A failed link does not stop the other links or the saved choices; it
   * fails the install only at the end. Stage agents, models, efforts,
   * review perspectives and review cycles missing from the wizard result
   * stay as saved. The review perspectives are saved with all six ids, a
   * perspective the wizard did not offer keeping its saved switch, else on.
   */
  private async linkAndSave(
    choice: WizardResult,
    report: InstallReport,
  ): Promise<void> {
    const { config, projectRoot } = this.session;
    const results = await linkAgents(
      projectRoot,
      config.settings.filePrefix,
      choice.repoAgents,
    );
    report.links(results);
    if (choice.agents !== undefined) {
      config.saveAgents(projectRoot, choice.agents);
    }
    config.saveVerificationOpensPullRequest(
      projectRoot,
      choice.verificationOpensPullRequest,
    );
    if (choice.models !== undefined) {
      config.saveModels(projectRoot, choice.models);
    }
    if (choice.effort !== undefined) {
      config.saveEffort(projectRoot, choice.effort);
    }
    if (choice.reviewPerspectives !== undefined) {
      config.saveReviewPerspectives(
        projectRoot,
        everyPerspective(
          choice.reviewPerspectives,
          config.previousReviewPerspectives(projectRoot),
        ),
      );
    }
    if (choice.reviewCycles !== undefined) {
      config.saveReviewCycles(projectRoot, choice.reviewCycles);
    }
    const failed = countLinkFailures(results);
    if (failed > 0) {
      throw new LinksFailedError(
        fill(config.wizard.messages.linksFailed, { count: String(failed) }),
      );
    }
  }

  private skippedWarning(section: SkippedSection): string {
    return fill(this.session.config.wizard.messages.sectionFileMissing, {
      file: section.fileName,
      path: section.path,
    });
  }
}

/** The pull-request section's option value for a saved choice; undefined when nothing valid was saved. */
function yesNoChoice(enabled: boolean | undefined): string | undefined {
  if (enabled === undefined) {
    return undefined;
  }
  return enabled ? CHOICE_YES : CHOICE_NO;
}

/** The perspectives a saved choice switches on, a missing id counting as on; undefined when no choice is saved. */
function switchedOnPerspectives(
  saved: ReviewPerspectivesSetting | undefined,
): string[] | undefined {
  return saved === undefined
    ? undefined
    : REVIEW_PERSPECTIVE_IDS.filter((id) => saved[id] !== false);
}

/** A switch for every review perspective: chosen in the wizard, else saved, else on. */
function everyPerspective(
  chosen: ReviewPerspectivesSetting,
  saved: ReviewPerspectivesSetting | undefined,
): ReviewPerspectivesSetting {
  return Object.fromEntries(
    REVIEW_PERSPECTIVE_IDS.map((id) => [id, chosen[id] ?? saved?.[id] ?? true]),
  ) as ReviewPerspectivesSetting;
}

/** The file system cause of a failed sync, without the absolute paths Node puts into its message. */
function syncFailureReason(error: InstallError): string {
  const syncError = error.cause;
  return syncError instanceof Error && syncError.cause !== undefined
    ? failureReason(syncError.cause)
    : error.message;
}
