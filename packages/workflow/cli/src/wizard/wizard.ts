import { type Agent, isAgent } from "../config/index.js";
import { normalize } from "./items.js";
import type { Section } from "./section.js";

/** The new content of a text-list section's output file. */
export interface FileChange {
  readonly fileName: string;
  readonly path: string;
  readonly content: string;
  readonly added: number;
}

/** What the user chose in the wizard; the caller writes it once the wizard completes. */
export interface WizardResult {
  readonly agent: Agent;
  readonly changes: readonly FileChange[];
  readonly projectNames: readonly string[];
  readonly languages: readonly string[];
}

/** The ordered wizard sections. */
export class Wizard {
  constructor(readonly sections: readonly Section[]) {}

  get length(): number {
    return this.sections.length;
  }

  /** One change per text-list section, including those without added items so callers can report them as unchanged. */
  changes(): FileChange[] {
    return this.sections
      .filter((section) => section.isTextList())
      .map((section) => ({
        fileName: section.fileName,
        path: section.file.path,
        content: section.updatedContent(),
        added: section.added.length,
      }));
  }

  /** The single-select agent section, if the wizard has one. */
  agentSection(): Section | undefined {
    return this.sections.find((section) => section.isSingleSelect());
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
    for (const section of this.sections.filter((candidate) => candidate.isProjectsList())) {
      for (const name of [...section.existing, ...section.added].map((entry) => entry.trim())) {
        const key = normalize(name);
        if (name !== "" && !seen.has(key)) {
          seen.add(key);
          names.push(name);
        }
      }
    }
    return names;
  }

  /** The plain result the caller passes on to the install. */
  result(fallback: { readonly agent: Agent; readonly languages: readonly string[] }): WizardResult {
    return {
      agent: this.selectedAgent(fallback.agent),
      changes: this.changes(),
      projectNames: this.projectNames(),
      languages: this.selectedLanguages(fallback.languages),
    };
  }
}
