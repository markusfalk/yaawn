import fs from "node:fs";

import {
  type AgentsSetting,
  type Config,
  KIND_AGENTS_MULTISELECT,
  KIND_MULTISELECT,
  KIND_NUMBER,
  KIND_OPTIONS_MULTISELECT,
  KIND_PROJECTS_LIST,
  KIND_ROLES_LIST,
  KIND_SINGLE_SELECT,
  KIND_STAGE_CHOICES,
  KIND_TEXT_LIST,
  MODEL_STAGES,
  type Section as SectionSpec,
  type SectionGroup,
  wholeNumberFromOne,
} from "../config/index.js";
import { formatFor, parseItems } from "./items.js";
import { ROLE_FILE_SUFFIX } from "./roles.js";
import {
  type Option,
  Section,
  type SectionDir,
  type SectionEffort,
  type SectionModels,
} from "./section.js";
import { Wizard, type WizardGroup } from "./wizard.js";

/** A text-list section's output file; content is undefined when it exists neither in the project nor in the package. */
export interface SeededFile {
  readonly fileName: string;
  readonly path: string;
  readonly content: string | undefined;
}

/** A roles-list section's output directory with the role files already in it. */
export interface RoleDir extends SectionDir {
  /** The lowercased names of the "*.role.md" files already in the directory. */
  readonly existing: readonly string[];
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
  /** The roles-list output directories, keyed by the section's targetFile; see readRoleDirs. A roles-list section without one is skipped. */
  readonly roleDirs?: ReadonlyMap<string, RoleDir> | undefined;
  /** The language options, with the detected or installed ones selected. */
  readonly languages: readonly Option[];
  /** The agent given with --agent; it wins over every other preselection and is the only agent checked. */
  readonly requestedAgent?: string | undefined;
  /** The agents whose yaawn links exist in the project; committed, so they survive a teammate's re-run. */
  readonly linkedAgents?: readonly string[] | undefined;
  /** The agent saved per overnight stage in the project's settings file; prefills the stage-choices section. */
  readonly previousAgents?: AgentsSetting | undefined;
  /** The default and saved models of the stage-choices section; it asks no model without them. */
  readonly models?: SectionModels | undefined;
  /** The default and saved thinking efforts of the stage-choices section; it asks no effort without them. */
  readonly effort?: SectionEffort | undefined;
  /**
   * The saved choice of each other single-select section (its value), of
   * each options-multiselect section (the values switched on; none when all
   * are off) and of each number section (the number in digits), keyed by
   * section id.
   */
  readonly previousChoices?:
    | Readonly<Record<string, string | readonly string[] | undefined>>
    | undefined;
  /** The note shown right above an options-multiselect or number section's question, keyed by section id. */
  readonly notes?: Readonly<Record<string, string>> | undefined;
}

export interface BuildOutput {
  readonly wizard: Wizard;
  readonly skipped: readonly SkippedSection[];
}

/**
 * Creates the wizard from the configured sections in wizard.json order.
 * The multiselect section is left out when there are no options; a
 * text-list section is left out when its file is missing. The
 * agents-multiselect section checks only the requested agent, else the
 * linked agents, else the saved stage agents, else its configured
 * default. A single-select section preselects its previous choice, else
 * its default. The projects-list section is bound to no file; the
 * roles-list section is bound to its directory. The stage-choices section
 * gets the saved stage agents, models and efforts and the default models
 * and efforts of every agent, as each stage resolves them against its
 * own agent. An options-multiselect section checks its saved values, else
 * every option; a number section presets its saved number, else its
 * default; both carry the note given for them. Each configured group keeps
 * only its asked sections, and a group without any is left out.
 */
export function buildWizard(config: Config, input: BuildInput): BuildOutput {
  const sections: Section[] = [];
  const skipped: SkippedSection[] = [];
  for (const spec of config.wizard.sections) {
    switch (spec.kind) {
      case KIND_SINGLE_SELECT:
        sections.push(newSingleSelect(spec, previousSelections(spec, input)));
        break;
      case KIND_AGENTS_MULTISELECT:
        sections.push(newAgentsMultiselect(spec, input));
        break;
      case KIND_PROJECTS_LIST:
        sections.push(new Section(spec));
        break;
      case KIND_STAGE_CHOICES:
        sections.push(newStageChoices(spec, input));
        break;
      case KIND_OPTIONS_MULTISELECT:
        sections.push(newOptionsMultiselect(spec, input));
        break;
      case KIND_NUMBER:
        sections.push(newNumber(spec, input));
        break;
      case KIND_MULTISELECT:
        if (input.languages.length > 0) {
          sections.push(new Section(spec, { options: input.languages }));
        }
        break;
      case KIND_ROLES_LIST: {
        const dir = input.roleDirs?.get(spec.targetFile);
        if (dir === undefined) {
          skipped.push({
            id: spec.id,
            fileName:
              config.outputDir(spec.targetFile)?.name ?? spec.targetFile,
            path: "",
          });
        } else {
          sections.push(new Section(spec, { existing: dir.existing, dir }));
        }
        break;
      }
      case KIND_TEXT_LIST: {
        const file = seededFileFor(config, spec, input.seededFiles);
        if (file.content === undefined) {
          skipped.push({
            id: spec.id,
            fileName: file.fileName,
            path: file.path,
          });
        } else {
          sections.push(
            newTextList(spec, file.fileName, file.path, file.content),
          );
        }
        break;
      }
    }
  }
  return {
    wizard: new Wizard(sections, askedGroups(config.wizard.groups, sections)),
    skipped,
  };
}

/** The configured groups resolved against the asked sections; a skipped section leaves its group, an empty group drops out. */
function askedGroups(
  groups: readonly SectionGroup[],
  sections: readonly Section[],
): WizardGroup[] {
  return groups
    .map((group) => ({
      title: group.title,
      sharing: group.sharing,
      sections: sections.filter((section) => group.sections.includes(section.id)),
    }))
    .filter((group) => group.sections.length > 0);
}

/** The saved choice of the section, ignoring inherited keys. */
function previousChoice(
  spec: SectionSpec,
  input: BuildInput,
): string | readonly string[] | undefined {
  const choices = input.previousChoices ?? {};
  return Object.hasOwn(choices, spec.id) ? choices[spec.id] : undefined;
}

/** The saved value to try before the default. */
function previousSelections(
  spec: SectionSpec,
  input: BuildInput,
): (string | undefined)[] {
  const previous = previousChoice(spec, input);
  return [typeof previous === "string" ? previous : undefined];
}

/** The note given for the section, if any. */
function noteOf(spec: SectionSpec, input: BuildInput): { note?: string } {
  const notes = input.notes ?? {};
  const note = Object.hasOwn(notes, spec.id) ? notes[spec.id] : undefined;
  return note === undefined ? {} : { note };
}

function newOptionsMultiselect(spec: SectionSpec, input: BuildInput): Section {
  const previous = previousChoice(spec, input);
  const section = new Section(spec, {
    options: optionsOf(spec),
    ...noteOf(spec, input),
  });
  section.setSelected(
    previous === undefined || typeof previous === "string"
      ? spec.options.map((option) => option.value)
      : previous,
  );
  return section;
}

function newNumber(spec: SectionSpec, input: BuildInput): Section {
  const previous = previousChoice(spec, input);
  const preset =
    wholeNumberFromOne(typeof previous === "string" ? previous : "") ??
    wholeNumberFromOne(spec.default);
  return new Section(spec, {
    ...(preset === undefined ? {} : { preset }),
    ...noteOf(spec, input),
  });
}

function newSingleSelect(
  spec: SectionSpec,
  previous: readonly (string | undefined)[],
): Section {
  const section = new Section(spec, { options: optionsOf(spec) });
  section.setSelected([...previous, spec.default]);
  return section;
}

function newStageChoices(spec: SectionSpec, input: BuildInput): Section {
  return new Section(spec, {
    options: optionsOf(spec),
    ...(input.models === undefined ? {} : { models: input.models }),
    ...(input.effort === undefined ? {} : { effort: input.effort }),
    ...(input.previousAgents === undefined
      ? {}
      : { previousAgents: input.previousAgents }),
  });
}

function optionsOf(spec: SectionSpec): Option[] {
  return spec.options.map((option) => ({
    value: option.value,
    label: option.label,
    ...(option.hint === undefined ? {} : { hint: option.hint }),
    selected: false,
  }));
}

function newAgentsMultiselect(spec: SectionSpec, input: BuildInput): Section {
  const section = new Section(spec, { options: optionsOf(spec) });
  section.setSelected(repoAgentsPreselection(input));
  if (section.selectedValues().length === 0) {
    section.setSelected([spec.default]);
  }
  return section;
}

function repoAgentsPreselection(input: BuildInput): (string | undefined)[] {
  if (input.requestedAgent !== undefined) {
    return [input.requestedAgent];
  }
  const linked = input.linkedAgents ?? [];
  return linked.length > 0 ? [...linked] : savedStageAgents(input);
}

/** The distinct agents saved for the stages, in stage order. */
function savedStageAgents(input: BuildInput): string[] {
  const saved = input.previousAgents ?? {};
  const stageAgents = MODEL_STAGES.map((stage) =>
    Object.hasOwn(saved, stage) ? saved[stage] : undefined,
  ).filter((agent) => agent !== undefined);
  return [...new Set(stageAgents)];
}

function newTextList(
  spec: SectionSpec,
  fileName: string,
  path: string,
  content: string,
): Section {
  const format = formatFor(spec.targetFile);
  return new Section(spec, {
    existing: parseItems(content, format),
    file: { fileName, path, content, format },
  });
}

function seededFileFor(
  config: Config,
  spec: SectionSpec,
  seededFiles: ReadonlyMap<string, SeededFile>,
): SeededFile {
  const missing = {
    fileName: config.outputFile(spec.targetFile)?.name ?? spec.targetFile,
    path: "",
    content: undefined,
  };
  return seededFiles.get(spec.targetFile) ?? missing;
}

/**
 * Reads the output file of every text-list section from the project,
 * falling back to the package's seed copy before the first sync. Paths
 * are contained in their roots; read errors other than a missing file
 * are thrown so the install fails closed.
 */
export function readSeededFiles(
  config: Config,
  packageRoot: string,
  projectRoot: string,
): Map<string, SeededFile> {
  const files = new Map<string, SeededFile>();
  for (const spec of config.wizard.sections.filter(
    (section) => section.kind === KIND_TEXT_LIST,
  )) {
    const output = config.outputFile(spec.targetFile);
    if (output === undefined) {
      continue;
    }
    const destination = output.destinationPath(projectRoot);
    const content =
      readOptional(destination) ?? readOptional(output.sourcePath(packageRoot));
    files.set(spec.targetFile, {
      fileName: output.name,
      path: destination,
      content,
    });
  }
  return files;
}

/**
 * Reads the output directory of every roles-list section and the role
 * files already in it. A missing directory has no roles; it is not
 * created here. Paths are contained in the project; other read errors
 * are thrown so the install fails closed.
 */
export function readRoleDirs(
  config: Config,
  projectRoot: string,
): Map<string, RoleDir> {
  const dirs = new Map<string, RoleDir>();
  for (const spec of config.wizard.sections.filter(
    (section) => section.kind === KIND_ROLES_LIST,
  )) {
    const output = config.outputDir(spec.targetFile);
    if (output === undefined) {
      continue;
    }
    const destination = output.destinationPath(projectRoot);
    dirs.set(spec.targetFile, {
      name: output.name,
      path: destination,
      existing: readRoleFileNames(destination),
      filePath: (fileName) => output.filePath(projectRoot, fileName),
    });
  }
  return dirs;
}

function readRoleFileNames(dirPath: string): string[] {
  try {
    return fs
      .readdirSync(dirPath)
      .map((name) => name.toLowerCase())
      .filter((name) => name.endsWith(ROLE_FILE_SUFFIX));
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      (error.code === "ENOENT" || error.code === "ENOTDIR")
    ) {
      return [];
    }
    throw error;
  }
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
