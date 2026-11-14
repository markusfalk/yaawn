import {
  type Agent,
  AGENT_SECTION_ID,
  CHOICE_NO,
  CHOICE_YES,
  type EffortSetting,
  isAgent,
  isEffortAgent,
  MODEL_STAGES,
  type ModelsSetting,
  PULL_REQUEST_SECTION_ID,
} from "../config/index.js";
import { normalize } from "./items.js";
import { renderRole, roleFileName } from "./roles.js";
import type { Section } from "./section.js";

/** The new content of a text-list section's output file, or of one role file of a roles-list section. */
export interface FileChange {
  readonly fileName: string;
  readonly path: string;
  readonly content: string;
  readonly added: number;
  /** Set for a role file: it is created and never overwrites an existing file. */
  readonly createOnly?: boolean;
}

/** What the user chose in the wizard; the caller writes it once the wizard completes. */
export interface WizardResult {
  /** The coding agent that runs the overnight sessions; always one of repoAgents. */
  readonly agent: Agent;
  /** The coding agents the project is linked for. */
  readonly repoAgents: readonly Agent[];
  readonly verificationOpensPullRequest: boolean;
  readonly changes: readonly FileChange[];
  readonly projectNames: readonly string[];
  readonly languages: readonly string[];
  /** The models per stage that differ from the defaults; undefined without a models-list section. */
  readonly models?: ModelsSetting;
  /** The thinking efforts per stage and model that differ from the defaults; undefined without an effort-list section or when the overnight agent takes no effort. */
  readonly effort?: EffortSetting;
}

/** What the result uses when the wizard has no section for a choice. */
export interface WizardFallback {
  readonly agent: Agent;
  readonly repoAgents: readonly Agent[];
  readonly verificationOpensPullRequest: boolean;
  readonly languages: readonly string[];
}

/** The ordered wizard sections. */
export class Wizard {
  constructor(readonly sections: readonly Section[]) {}

  get length(): number {
    return this.sections.length;
  }

  /**
   * One change per text-list section, including those without added items
   * so callers can report them as unchanged, then one new file per role
   * entered in a roles-list section; no roles means no role changes.
   */
  changes(): FileChange[] {
    return [...this.textListChanges(), ...this.roleChanges()];
  }

  private textListChanges(): FileChange[] {
    return this.sections
      .filter((section) => section.isTextList())
      .map((section) => ({
        fileName: section.fileName,
        path: section.file.path,
        content: section.updatedContent(),
        added: section.added.length,
      }));
  }

  /** fileName is "<dir>/<slug>.role.md" relative to .yaawn; path goes through the directory's contained filePath. */
  private roleChanges(): FileChange[] {
    return this.sections
      .filter((section) => section.isRolesList())
      .flatMap((section) =>
        section.roles.map((role) => {
          const fileName = roleFileName(role.name);
          return {
            fileName: `${section.dir.name}/${fileName}`,
            path: section.dir.filePath(fileName),
            content: renderRole(role),
            added: 1,
            createOnly: true,
          };
        }),
      );
  }

  /** The single-select section with id, if the wizard has one. */
  singleSelect(id: string): Section | undefined {
    return this.sections.find(
      (section) => section.isSingleSelect() && section.id === id,
    );
  }

  /** The single-select agent section, if the wizard has one. */
  agentSection(): Section | undefined {
    return this.singleSelect(AGENT_SECTION_ID);
  }

  /** Selects agent in the agent section; values that are not one of its options leave the selection unchanged. */
  selectAgent(agent: string): void {
    this.agentSection()?.setSelected([agent]);
  }

  /** The agent chosen in the agent section, or fallback when the wizard has none or nothing valid is selected. */
  selectedAgent<Fallback extends string>(fallback: Fallback): Agent | Fallback {
    const agent = this.agentSection()?.selectedValue();
    return isAgent(agent) ? agent : fallback;
  }

  /** The agents-multiselect section, if the wizard has one. */
  repoAgentsSection(): Section | undefined {
    return this.sections.find((section) => section.isAgentsMultiselect());
  }

  /** The agents checked in the agents-multiselect section, or fallback when the wizard has none or none is checked. */
  selectedRepoAgents(fallback: readonly Agent[]): Agent[] {
    const checked = (this.repoAgentsSection()?.selectedValues() ?? []).filter(
      isAgent,
    );
    return checked.length > 0 ? checked : [...fallback];
  }

  /** Narrows the agent section to the agents checked so far, as the overnight agent must be linked; other sections stay as they are. */
  narrow(section: Section): void {
    const checked = this.repoAgentsSection()?.selectedValues() ?? [];
    if (section === this.agentSection() && checked.length > 0) {
      section.keepOptions(checked);
    }
  }

  /**
   * Shows the defaults of the overnight agent chosen so far in a
   * models-list or effort-list section, and the models resolved so far in
   * an effort-list section; other sections stay as they are.
   */
  applySelectedAgent(section: Section): void {
    const agent = this.agentSection()?.selectedValue();
    if ((section.isModelsList() || section.isEffortList()) && isAgent(agent)) {
      section.useAgent(agent);
    }
    if (section.isEffortList()) {
      section.useModels(this.resolvedModels());
    }
  }

  /** The model of every stage shown as current in the models-list section; empty without one. */
  private resolvedModels(): ModelsSetting {
    const models: ModelsSetting = {};
    const section = this.modelsSection();
    if (section !== undefined) {
      for (const stage of MODEL_STAGES) {
        models[stage] = section.currentModel(stage);
      }
    }
    return models;
  }

  /** The models-list section, if the wizard has one. */
  modelsSection(): Section | undefined {
    return this.sections.find((section) => section.isModelsList());
  }

  /** The effort-list section, if the wizard has one. */
  effortSection(): Section | undefined {
    return this.sections.find((section) => section.isEffortList());
  }

  /** Whether section is left out because it does not apply: the effort-list section while the overnight agent chosen so far takes no thinking effort. */
  isSkipped(section: Section): boolean {
    if (!section.isEffortList()) {
      return false;
    }
    const selected = this.agentSection()?.selectedValue();
    return !isEffortAgent(isAgent(selected) ? selected : section.agent());
  }

  /** The sections that are asked, given the choices made so far. */
  askedSections(): Section[] {
    return this.sections.filter((section) => !this.isSkipped(section));
  }

  /** Whether verification opens a pull request: yes is true, no is false, fallback without the section or a valid selection. */
  selectedVerificationOpensPullRequest(fallback: boolean): boolean {
    const choice = this.singleSelect(PULL_REQUEST_SECTION_ID)?.selectedValue();
    if (choice === CHOICE_YES) {
      return true;
    }
    return choice === CHOICE_NO ? false : fallback;
  }

  /** The multiselect section, if the wizard has one. */
  multiselect(): Section | undefined {
    return this.sections.find((section) => section.isMultiselect());
  }

  /** The selection of the multiselect section, or fallback when the wizard has none. */
  selectedLanguages(fallback: readonly string[]): string[] {
    const section = this.multiselect();
    return section === undefined ? [...fallback] : section.selectedValues();
  }

  /**
   * The GitHub project names entered in the projects-list section in entry
   * order: trimmed, blanks dropped and case-insensitive duplicates removed.
   * Empty without the section.
   */
  projectNames(): string[] {
    const names: string[] = [];
    const seen = new Set<string>();
    for (const section of this.sections.filter((candidate) =>
      candidate.isProjectsList(),
    )) {
      for (const name of [...section.existing, ...section.added].map((entry) =>
        entry.trim(),
      )) {
        const key = normalize(name);
        if (name !== "" && !seen.has(key)) {
          seen.add(key);
          names.push(name);
        }
      }
    }
    return names;
  }

  private chosenEffort(): EffortSetting | undefined {
    const section = this.effortSection();
    return section === undefined || this.isSkipped(section)
      ? undefined
      : section.chosenEffort();
  }

  /** The plain result the caller passes on to the install; the overnight agent is linked even when it was not checked. */
  result(fallback: WizardFallback): WizardResult {
    const agent = this.selectedAgent(fallback.agent);
    const repoAgents = this.selectedRepoAgents(fallback.repoAgents);
    const models = this.modelsSection()?.chosenModels();
    const effort = this.chosenEffort();
    return {
      agent,
      repoAgents: repoAgents.includes(agent)
        ? repoAgents
        : [...repoAgents, agent],
      verificationOpensPullRequest: this.selectedVerificationOpensPullRequest(
        fallback.verificationOpensPullRequest,
      ),
      changes: this.changes(),
      projectNames: this.projectNames(),
      languages: this.selectedLanguages(fallback.languages),
      ...(models === undefined ? {} : { models }),
      ...(effort === undefined ? {} : { effort }),
    };
  }
}
