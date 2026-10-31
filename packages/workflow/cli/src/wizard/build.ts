import fs from "node:fs";

import {
  type Config,
  KIND_MULTISELECT,
  KIND_PROJECTS_LIST,
  KIND_SINGLE_SELECT,
  KIND_TEXT_LIST,
  AGENT_SECTION_ID,
  type Section as SectionSpec,
} from "../config/index.js";
import { formatFor, parseItems } from "./items.js";
import { type Option, Section } from "./section.js";
import { Wizard } from "./wizard.js";

/** A text-list section's output file; content is undefined when it exists neither in the project nor in the package. */
export interface SeededFile {
  readonly fileName: string;
  readonly path: string;
  readonly content: string | undefined;
}

/** A text-list section left out because its output file exists neither in the project nor in the package. */
export interface SkippedSection {
  readonly id: string;
  readonly fileName: string;
  readonly path: string;
}

/** What the caller knows before the wizard starts. */
export interface BuildInput {
  /** The text-list output files, keyed by the section's targetFile; see readSeededFiles. */
  readonly seededFiles: ReadonlyMap<string, SeededFile>;
  /** The language options, with the detected or installed ones selected. */
  readonly languages: readonly Option[];
  /** The agent saved in the project's settings file. */
  readonly previousAgent?: string | undefined;
  /** The agent given with --agent; it wins over the previous choice. */
  readonly requestedAgent?: string | undefined;
  /** The saved value of each other single-select section, keyed by section id. */
  readonly previousChoices?: Readonly<Record<string, string | undefined>> | undefined;
}

export interface BuildOutput {
  readonly wizard: Wizard;
  readonly skipped: readonly SkippedSection[];
}

/**
 * Creates the wizard from the configured sections in wizard.json order.
 * The multiselect section is left out when there are no options; a
 * text-list section is left out when its file is missing. The agent
 * section preselects the requested agent, else the previous choice, else
 * its configured default; every other single-select section preselects
 * its previous choice, else its default. The projects-list section is
 * bound to no file.
 */
export function buildWizard(config: Config, input: BuildInput): BuildOutput {
  const sections: Section[] = [];
  const skipped: SkippedSection[] = [];
  for (const spec of config.wizard.sections) {
    switch (spec.kind) {
      case KIND_SINGLE_SELECT:
        sections.push(newSingleSelect(spec, previousSelections(spec, input)));
        break;
      case KIND_PROJECTS_LIST:
        sections.push(new Section(spec));
        break;
      case KIND_MULTISELECT:
        if (input.languages.length > 0) {
          sections.push(new Section(spec, { options: input.languages }));
        }
        break;
      case KIND_TEXT_LIST: {
        const file = seededFileFor(config, spec, input.seededFiles);
        if (file.content === undefined) {
          skipped.push({ id: spec.id, fileName: file.fileName, path: file.path });
        } else {
          sections.push(newTextList(spec, file.fileName, file.path, file.content));
        }
        break;
      }
    }
  }
  return { wizard: new Wizard(sections), skipped };
}

/** The values to try before the default, in priority order. */
function previousSelections(spec: SectionSpec, input: BuildInput): (string | undefined)[] {
  if (spec.id === AGENT_SECTION_ID) {
    return [input.requestedAgent, input.previousAgent];
  }
  const choices = input.previousChoices ?? {};
  return [Object.hasOwn(choices, spec.id) ? choices[spec.id] : undefined];
}

function newSingleSelect(spec: SectionSpec, previous: readonly (string | undefined)[]): Section {
  const options = spec.options.map((option) => ({ value: option.value, label: option.label, selected: false }));
  const section = new Section(spec, { options });
  section.setSelected([...previous, spec.default]);
  return section;
}

function newTextList(spec: SectionSpec, fileName: string, path: string, content: string): Section {
  const format = formatFor(spec.targetFile);
  return new Section(spec, {
    existing: parseItems(content, format),
    file: { fileName, path, content, format },
  });
}

function seededFileFor(config: Config, spec: SectionSpec, seededFiles: ReadonlyMap<string, SeededFile>): SeededFile {
  const missing = { fileName: config.outputFile(spec.targetFile)?.name ?? spec.targetFile, path: "", content: undefined };
  return seededFiles.get(spec.targetFile) ?? missing;
}

/**
 * Reads the output file of every text-list section from the project,
 * falling back to the package's seed copy before the first sync. Paths
 * are contained in their roots; read errors other than a missing file
 * are thrown so the install fails closed.
 */
export function readSeededFiles(config: Config, packageRoot: string, projectRoot: string): Map<string, SeededFile> {
  const files = new Map<string, SeededFile>();
  for (const spec of config.wizard.sections.filter((section) => section.kind === KIND_TEXT_LIST)) {
    const output = config.outputFile(spec.targetFile);
    if (output === undefined) {
      continue;
    }
    const destination = output.destinationPath(projectRoot);
    const content = readOptional(destination) ?? readOptional(output.sourcePath(packageRoot));
    files.set(spec.targetFile, { fileName: output.name, path: destination, content });
  }
  return files;
}

function readOptional(filePath: string): string | undefined {
  try {
    return fs.readFileSync(filePath, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return undefined;
    }
    throw error;
  }
}
