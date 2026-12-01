import {
  type Agent,
  type AgentsSetting,
  CHOICE_NO,
  CHOICE_YES,
  type EffortSetting,
  isAgent,
  type ModelsSetting,
  PULL_REQUEST_SECTION_ID,
  REVIEW_CYCLES_SECTION_ID,
  REVIEW_PERSPECTIVE_IDS,
  REVIEW_PERSPECTIVES_SECTION_ID,
  type ReviewPerspectivesSetting,
} from '../config/index.js';
import { normalize } from './items.js';
import { renderRole, roleFileName } from './roles.js';
import type { Section } from './section.js';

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
  /** The coding agents the project is linked for; every agent in agents is one of them. */
  readonly repoAgents: readonly Agent[];
  /** The agent per overnight stage chosen in the stage-choices section; undefined without one. */
  readonly agents?: AgentsSetting;
  readonly verificationOpensPullRequest: boolean;
  readonly changes: readonly FileChange[];
  readonly projectNames: readonly string[];
  readonly languages: readonly string[];
  /** The models per stage that differ from the defaults of the stage's agent; undefined without a stage-choices section asking models. */
  readonly models?: ModelsSetting;
  /** The thinking efforts per stage and model that differ from the defaults of the stage's agent; undefined without a stage-choices section asking efforts. */
  readonly effort?: EffortSetting;
  /** Whether each offered review perspective is switched on, unchecked ones false; undefined without the review perspectives section. */
  readonly reviewPerspectives?: ReviewPerspectivesSetting;
  /** How many review cycles the overnight review runs; undefined without the review cycles section. */
  readonly reviewCycles?: number;
}

/** What the result uses when the wizard has no section for a choice; there is no fallback for the stage choices, which then stay as saved. */
export interface WizardFallback {
  readonly repoAgents: readonly Agent[];
  readonly verificationOpensPullRequest: boolean;
  readonly languages: readonly string[];
}

/**
 * One group of asked sections in asking order: its title and its sharing
 * text — whether the group's answers are shared with the team or stay on
 * this machine.
 */
export interface WizardGroup {
  readonly title: string;
  readonly sharing: string;
  readonly sections: readonly Section[];
}

/** The ordered wizard sections and the groups they are asked in; a wizard without groups asks its sections ungrouped. */
export class Wizard {
  constructor(
    readonly sections: readonly Section[],
    readonly groups: readonly WizardGroup[] = [],
  ) {}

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

  /** Narrows the stage-choices section to the agents checked so far, as a stage's agent must be linked; other sections stay as they are. */
  narrow(section: Section): void {
    const checked = this.repoAgentsSection()?.selectedValues() ?? [];
    if (section.isStageChoices() && checked.length > 0) {
      section.keepOptions(checked);
    }
  }

  /** The stage-choices section, if the wizard has one. */
  stageChoicesSection(): Section | undefined {
    return this.sections.find((section) => section.isStageChoices());
  }

  /** The options-multiselect section that switches the review perspectives, if the wizard has one. */
  reviewPerspectivesSection(): Section | undefined {
    return this.sections.find(
      (section) =>
        section.isOptionsMultiselect() &&
        section.id === REVIEW_PERSPECTIVES_SECTION_ID,
    );
  }

  /** The number section that sets the review cycles, if the wizard has one. */
  reviewCyclesSection(): Section | undefined {
    return this.sections.find(
      (section) =>
        section.isNumber() && section.id === REVIEW_CYCLES_SECTION_ID,
    );
  }

  /** Whether each review perspective offered is switched on, in review order; undefined without the section. */
  chosenReviewPerspectives(): ReviewPerspectivesSetting | undefined {
    const switches = this.reviewPerspectivesSection()?.switches();
    if (switches === undefined) {
      return undefined;
    }
    return Object.fromEntries(
      REVIEW_PERSPECTIVE_IDS.filter((id) => Object.hasOwn(switches, id)).map(
        (id) => [id, switches[id]],
      ),
    ) as ReviewPerspectivesSetting;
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
        if (name !== '' && !seen.has(key)) {
          seen.add(key);
          names.push(name);
        }
      }
    }
    return names;
  }

  /** The plain result the caller passes on to the install; every stage agent is linked, even when it was not checked. */
  result(fallback: WizardFallback): WizardResult {
    const stages = this.stageChoicesSection();
    const agents = stages?.chosenAgents();
    const repoAgents = this.selectedRepoAgents(fallback.repoAgents);
    const unchecked = [
      ...new Set(Object.values(agents ?? {}).filter(isAgent)),
    ].filter((agent) => !repoAgents.includes(agent));
    const models = stages?.asksModels() ? stages.chosenModels() : undefined;
    const effort = stages?.hasEffort() ? stages.chosenEffort() : undefined;
    const reviewPerspectives = this.chosenReviewPerspectives();
    const reviewCycles = this.reviewCyclesSection()?.currentNumber();
    return {
      repoAgents: [...repoAgents, ...unchecked],
      verificationOpensPullRequest: this.selectedVerificationOpensPullRequest(
        fallback.verificationOpensPullRequest,
      ),
      changes: this.changes(),
      projectNames: this.projectNames(),
      languages: this.selectedLanguages(fallback.languages),
      ...(agents === undefined ? {} : { agents }),
      ...(models === undefined ? {} : { models }),
      ...(effort === undefined ? {} : { effort }),
      ...(reviewPerspectives === undefined ? {} : { reviewPerspectives }),
      ...(reviewCycles === undefined ? {} : { reviewCycles }),
    };
  }
}
