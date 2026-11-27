import path from "node:path";
import {
  type Agent,
  type AgentsSetting,
  createSettingsDir,
  DEFAULT_AGENT,
  type EffortSetting,
  isAgent,
  MODEL_STAGES,
  type ModelsSetting,
  PROJECT_DIR,
  readAgentsSetting,
  readEffortSetting,
  readModelsSetting,
  readReviewCyclesSetting,
  readReviewPerspectivesSetting,
  readVerificationOpensPullRequestSetting,
  type ReviewPerspectivesSetting,
  writeAgentsSetting,
  writeEffortSetting,
  writeModelsSetting,
  writeReviewCyclesSetting,
  writeReviewPerspectivesSetting,
  writeVerificationOpensPullRequestSetting,
} from "./agents.js";
import {
  decodeEffortDefaults,
  EFFORT_DEFAULTS_FILE,
  type EffortDefaults,
} from "./effort-defaults.js";
import { PathEscapeError, UnknownAgentError } from "./errors.js";
import {
  decodeModelDefaults,
  MODEL_DEFAULTS_FILE,
  type ModelDefaults,
} from "./model-defaults.js";
import { isFileName } from "./names.js";
import { contain } from "./paths.js";
import {
  decodeSettings,
  type Settings,
  SETTINGS_FILE,
  type SettingsDocument,
  settingsError,
  validateSettings,
} from "./settings.js";
import {
  decodeReviewPerspectives,
  REVIEW_PERSPECTIVES_FILE,
  type ReviewPerspective,
} from "./review-perspectives.js";
import { readJsonDocument, sortedKeys } from "./strict-json.js";
import {
  decodeInstallTasks,
  INSTALL_TASKS_FILE,
  type InstallTasks,
  isSeedOnly,
  type SyncTarget,
  validateInstallTasks,
} from "./tasks.js";
import {
  agentsMultiselectSection,
  CHOICE_YES,
  decodeWizard,
  PULL_REQUEST_SECTION_ID,
  singleSelectSection,
  validateWizard,
  type Wizard,
  WIZARD_FILE,
} from "./wizard.js";

/** The config directory inside the package root. */
export const CONFIG_DIR = "config";
/** The folder of the agent payload's shared data files inside the package root. */
const AGENT_LIB_DIR = "agents/lib";

/** A file the wizard appends to: seeded by a sync target and owned by the user afterwards. */
export class OutputFile {
  constructor(
    readonly key: string,
    readonly name: string,
    readonly target: SyncTarget,
  ) {}

  /** The seed copy of the file inside the package. */
  sourcePath(packageRoot: string): string {
    return contain(packageRoot, this.target.source, this.name);
  }

  /** The file inside the project. */
  destinationPath(projectRoot: string): string {
    return contain(projectRoot, this.target.target, this.name);
  }

  /** The project-relative, slash-separated path. */
  displayPath(): string {
    return path.posix.join(this.target.target, this.name);
  }
}

/**
 * A directory in PROJECT_DIR the wizard writes one file per item into.
 * It is never seeded or synced, so the project owns every file in it.
 */
export class OutputDir {
  constructor(
    readonly key: string,
    readonly name: string,
  ) {}

  /** The directory inside the project; throws PathEscapeError when it would escape. */
  destinationPath(projectRoot: string): string {
    return contain(projectRoot, PROJECT_DIR, this.name);
  }

  /** A file directly inside the directory; fileName must be a single plain path segment. */
  filePath(projectRoot: string, fileName: string): string {
    if (!isFileName(fileName)) {
      throw new PathEscapeError(fileName, this.displayPath());
    }
    return contain(projectRoot, PROJECT_DIR, this.name, fileName);
  }

  /** The project-relative, slash-separated path. */
  displayPath(): string {
    return path.posix.join(PROJECT_DIR, this.name);
  }
}

/** The three validated config files. */
export class Config {
  constructor(
    readonly settings: Settings,
    readonly wizard: Wizard,
    readonly tasks: InstallTasks,
  ) {}

  /** Looks up the output file registered under key. */
  outputFile(key: string): OutputFile | undefined {
    if (!Object.hasOwn(this.settings.outputFileNames, key)) {
      return undefined;
    }
    const name = this.settings.outputFileNames[key] ?? "";
    const target = this.tasks.syncTargets.find((candidate) =>
      isSeedOnly(candidate, name),
    );
    return target === undefined ? undefined : new OutputFile(key, name, target);
  }

  /** Looks up the output directory registered under key. */
  outputDir(key: string): OutputDir | undefined {
    if (!Object.hasOwn(this.settings.outputDirNames, key)) {
      return undefined;
    }
    return new OutputDir(key, this.settings.outputDirNames[key] ?? "");
  }

  /** The output file and directory names; the sync never deletes them even when a removeFirst pattern matches. */
  userOwnedFiles(): string[] {
    return [
      ...namesOf(this.settings.outputFileNames),
      ...namesOf(this.settings.outputDirNames),
    ];
  }

  /** Fills the outro placeholders: every output file and directory name under its key. */
  outroValues(): Readonly<Record<string, string>> {
    return {
      ...this.settings.outputFileNames,
      ...this.settings.outputDirNames,
    };
  }

  /** The settings file inside projectRoot; throws PathEscapeError when it would escape. */
  agentSettingsPath(projectRoot: string): string {
    return contain(projectRoot, PROJECT_DIR, this.settings.settingsFileName);
  }

  /** The agent saved per overnight stage in the project's settings file; undefined whenever it cannot be read safely. */
  previousAgents(projectRoot: string): AgentsSetting | undefined {
    try {
      return readAgentsSetting(this.agentSettingsPath(projectRoot));
    } catch {
      return undefined;
    }
  }

  /**
   * Writes the agent per overnight stage to the project's settings file,
   * replacing the saved ones and keeping the other choices; throws
   * UnknownAgentError before anything is written when a stage names an
   * agent outside the allow-list. Creates .yaawn/ when missing. The path
   * is contained before and after the directory is created, so a symlink
   * planted on the way cannot redirect the write.
   */
  saveAgents(projectRoot: string, stageAgents: AgentsSetting): void {
    for (const stage of MODEL_STAGES) {
      const agent: unknown = Object.hasOwn(stageAgents, stage)
        ? stageAgents[stage]
        : undefined;
      if (agent !== undefined && !isAgent(agent)) {
        throw new UnknownAgentError(String(agent));
      }
    }
    createSettingsDir(this.agentSettingsPath(projectRoot));
    writeAgentsSetting(this.agentSettingsPath(projectRoot), stageAgents);
  }

  /** Whether the project's settings file enables pull requests after verification; undefined whenever it cannot be read safely. */
  previousVerificationOpensPullRequest(
    projectRoot: string,
  ): boolean | undefined {
    try {
      return readVerificationOpensPullRequestSetting(
        this.agentSettingsPath(projectRoot),
      );
    } catch {
      return undefined;
    }
  }

  /**
   * Writes whether verification opens a pull request to the project's
   * settings file, keeping the other choices. Contained like saveAgents.
   */
  saveVerificationOpensPullRequest(
    projectRoot: string,
    enabled: boolean,
  ): void {
    createSettingsDir(this.agentSettingsPath(projectRoot));
    writeVerificationOpensPullRequestSetting(
      this.agentSettingsPath(projectRoot),
      enabled,
    );
  }

  /** The models saved per stage in the project's settings file; undefined whenever they cannot be read safely. */
  previousModels(projectRoot: string): ModelsSetting | undefined {
    try {
      return readModelsSetting(this.agentSettingsPath(projectRoot));
    } catch {
      return undefined;
    }
  }

  /**
   * Writes the models per stage to the project's settings file, replacing
   * the saved ones and keeping the other choices. Contained like saveAgents.
   */
  saveModels(projectRoot: string, models: ModelsSetting): void {
    createSettingsDir(this.agentSettingsPath(projectRoot));
    writeModelsSetting(this.agentSettingsPath(projectRoot), models);
  }

  /** The default models shipped in the package's agent payload; throws when they cannot be read or are incomplete. */
  modelDefaults(packageRoot: string): ModelDefaults {
    return decodeModelDefaults(
      readJsonDocument(
        contain(packageRoot, AGENT_LIB_DIR, MODEL_DEFAULTS_FILE),
        MODEL_DEFAULTS_FILE,
      ),
    );
  }

  /** The review perspectives shipped in the package's agent payload, in review order; throws when they cannot be read or are invalid. */
  reviewPerspectives(packageRoot: string): readonly ReviewPerspective[] {
    return decodeReviewPerspectives(
      readJsonDocument(
        contain(packageRoot, AGENT_LIB_DIR, REVIEW_PERSPECTIVES_FILE),
        REVIEW_PERSPECTIVES_FILE,
      ),
    );
  }

  /** The thinking effort saved per stage in the project's settings file; undefined whenever it cannot be read safely. */
  previousEffort(projectRoot: string): EffortSetting | undefined {
    try {
      return readEffortSetting(this.agentSettingsPath(projectRoot));
    } catch {
      return undefined;
    }
  }

  /**
   * Writes the thinking effort per stage to the project's settings file,
   * replacing the saved one and keeping the other choices. Contained like
   * saveAgents.
   */
  saveEffort(projectRoot: string, effort: EffortSetting): void {
    createSettingsDir(this.agentSettingsPath(projectRoot));
    writeEffortSetting(this.agentSettingsPath(projectRoot), effort);
  }

  /** Whether each review perspective is switched on in the project's settings file; undefined whenever it cannot be read safely or no valid choice is saved. */
  previousReviewPerspectives(
    projectRoot: string,
  ): ReviewPerspectivesSetting | undefined {
    try {
      return readReviewPerspectivesSetting(
        this.agentSettingsPath(projectRoot),
      );
    } catch {
      return undefined;
    }
  }

  /**
   * Writes whether each review perspective is switched on to the project's
   * settings file, replacing the saved switches and keeping the other
   * choices. Contained like saveAgents.
   */
  saveReviewPerspectives(
    projectRoot: string,
    perspectives: ReviewPerspectivesSetting,
  ): void {
    createSettingsDir(this.agentSettingsPath(projectRoot));
    writeReviewPerspectivesSetting(
      this.agentSettingsPath(projectRoot),
      perspectives,
    );
  }

  /** The number of review cycles saved in the project's settings file; undefined whenever it cannot be read safely or is not a whole number from 1. */
  previousReviewCycles(projectRoot: string): number | undefined {
    try {
      return readReviewCyclesSetting(this.agentSettingsPath(projectRoot));
    } catch {
      return undefined;
    }
  }

  /**
   * Writes the number of review cycles to the project's settings file,
   * keeping the other choices; throws a TypeError before anything is
   * written when it is not a whole number from 1. Contained like
   * saveAgents.
   */
  saveReviewCycles(projectRoot: string, cycles: number): void {
    createSettingsDir(this.agentSettingsPath(projectRoot));
    writeReviewCyclesSetting(this.agentSettingsPath(projectRoot), cycles);
  }

  /** The default thinking efforts shipped in the package's agent payload; throws when they cannot be read or are incomplete. */
  effortDefaults(packageRoot: string): EffortDefaults {
    return decodeEffortDefaults(
      readJsonDocument(
        contain(packageRoot, AGENT_LIB_DIR, EFFORT_DEFAULTS_FILE),
        EFFORT_DEFAULTS_FILE,
      ),
    );
  }

  /** The default of the agents-multiselect section, or DEFAULT_AGENT without one. */
  agentDefault(): Agent {
    const fallback = agentsMultiselectSection(this.wizard)?.default;
    return isAgent(fallback) ? fallback : DEFAULT_AGENT;
  }

  /** Whether the pull-request section defaults to yes; true without the section, as new setups default to yes. */
  verificationOpensPullRequestDefault(): boolean {
    const section = singleSelectSection(this.wizard, PULL_REQUEST_SECTION_ID);
    return section === undefined || section.default === CHOICE_YES;
  }
}

function namesOf(names: Readonly<Record<string, string>>): string[] {
  return sortedKeys(names).map((key) => names[key] ?? key);
}

/** Reads and validates settings.json, wizard.json and install-tasks.json from the config directory of packageRoot. */
export function loadConfig(packageRoot: string): Config {
  const dir = contain(packageRoot, CONFIG_DIR);
  const settings = decodeSettings(
    readJsonDocument(contain(dir, SETTINGS_FILE), SETTINGS_FILE),
  );
  const wizard = decodeWizard(
    readJsonDocument(contain(dir, WIZARD_FILE), WIZARD_FILE),
  );
  const tasks = decodeInstallTasks(
    readJsonDocument(contain(dir, INSTALL_TASKS_FILE), INSTALL_TASKS_FILE),
  );
  return createConfig(settings, wizard, tasks);
}

/** Validates the three config parts, including the references between them. */
export function createConfig(
  settingsDocument: SettingsDocument,
  wizard: Wizard,
  tasks: InstallTasks,
): Config {
  const settings = validateSettings(settingsDocument);
  validateWizard(wizard, settings);
  validateInstallTasks(tasks, settings.filePrefix);
  const config = new Config(settings, wizard, tasks);
  validateOutputFiles(config);
  return config;
}

/** Requires every output file to be seed-only in a sync target, so it has a known location and is never deleted. */
function validateOutputFiles(config: Config): void {
  const unseeded = sortedKeys(config.settings.outputFileNames).find(
    (key) => config.outputFile(key) === undefined,
  );
  if (unseeded !== undefined) {
    throw settingsError(
      `outputFileNames.${unseeded}`,
      `must be listed in a syncTargets seedOnly array of ${INSTALL_TASKS_FILE}`,
    );
  }
}
