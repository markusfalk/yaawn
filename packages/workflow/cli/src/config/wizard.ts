import { agents, isAgent, REVIEW_PERSPECTIVE_IDS } from "./agents.js";
import { decodeMessages, type Messages } from "./messages.js";
import { SETTINGS_FILE, type SettingsDocument } from "./settings.js";
import {
  JsonLocation,
  optional,
  readArray,
  readStrictObject,
  readString,
  readStringArray,
  required,
} from "./strict-json.js";

/** Name of the wizard config file. */
export const WIZARD_FILE = "wizard.json";

export const KIND_TEXT_LIST = "text-list";
export const KIND_MULTISELECT = "multiselect";
export const KIND_SINGLE_SELECT = "single-select";
export const KIND_PROJECTS_LIST = "projects-list";
export const KIND_ROLES_LIST = "roles-list";
/** Picks every coding agent the project is linked for; its options are agents. */
export const KIND_AGENTS_MULTISELECT = "agents-multiselect";
/**
 * Asks per overnight stage its agent among the linked ones, then that
 * agent's model, then its thinking effort when the agent takes one; saved
 * as agents, models and effort in the settings file. Its options are agents;
 * it has no default, as a stage without a saved agent preselects none.
 */
export const KIND_STAGE_CHOICES = "stage-choices";
/**
 * Checks any of its options, each shown with a hint; none is required. Its
 * options are review perspectives; it has no default, as the caller
 * preselects the saved choice, else every option.
 */
export const KIND_OPTIONS_MULTISELECT = "options-multiselect";
/** Asks for a whole number from 1, preset with the saved one, else its default. */
export const KIND_NUMBER = "number";
const SECTION_KINDS = [
  KIND_TEXT_LIST,
  KIND_MULTISELECT,
  KIND_SINGLE_SELECT,
  KIND_PROJECTS_LIST,
  KIND_ROLES_LIST,
  KIND_AGENTS_MULTISELECT,
  KIND_STAGE_CHOICES,
  KIND_OPTIONS_MULTISELECT,
  KIND_NUMBER,
] as const;
const SINGLETON_KINDS = [
  KIND_MULTISELECT,
  KIND_PROJECTS_LIST,
  KIND_ROLES_LIST,
  KIND_AGENTS_MULTISELECT,
  KIND_STAGE_CHOICES,
] as const;
const CHOICE_KINDS: readonly SectionKind[] = [
  KIND_SINGLE_SELECT,
  KIND_AGENTS_MULTISELECT,
  KIND_STAGE_CHOICES,
  KIND_OPTIONS_MULTISELECT,
];
/** The choice kinds without a default, as the caller preselects them. */
const NO_DEFAULT_KINDS: readonly SectionKind[] = [
  KIND_STAGE_CHOICES,
  KIND_OPTIONS_MULTISELECT,
];
/** The kinds whose options are agents. */
const AGENT_KINDS: readonly SectionKind[] = [
  KIND_AGENTS_MULTISELECT,
  KIND_STAGE_CHOICES,
];

/** Id of the single-select section that decides whether verification opens a pull request. */
export const PULL_REQUEST_SECTION_ID = "verification-opens-pull-request";
export const CHOICE_YES = "yes";
export const CHOICE_NO = "no";
/** Id of the options-multiselect section that switches the overnight review perspectives on and off. */
export const REVIEW_PERSPECTIVES_SECTION_ID = "review-perspectives";
/** Id of the number section that sets how many review cycles the overnight review runs. */
export const REVIEW_CYCLES_SECTION_ID = "review-cycles";
const YES_NO_CHOICES: readonly string[] = [CHOICE_YES, CHOICE_NO];

export type SectionKind = (typeof SECTION_KINDS)[number];

/**
 * One choice of a single-select, agents-multiselect, stage-choices or
 * options-multiselect section. The agent sections' values are agents; the
 * pull-request section's values are yes or no; the options-multiselect
 * section's values are review perspectives. hint is only set on an
 * options-multiselect section's choices, else empty.
 */
export interface SectionOption {
  readonly value: string;
  readonly label: string;
  readonly hint?: string;
}

/**
 * One wizard step as configured in wizard.json. options are only set on
 * single-select, agents-multiselect, stage-choices and options-multiselect
 * sections; default only on the first two and on a number section, where
 * it is a whole number from 1; targetFile
 * names an outputFileNames key for a text-list section, an outputDirNames
 * key for a roles-list section, and is empty for every other section.
 */
export interface Section {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly kind: SectionKind;
  readonly targetFile: string;
  readonly placeholder: string;
  readonly options: readonly SectionOption[];
  readonly default: string;
}

/**
 * One group of wizard steps as configured in wizard.json: its title, its
 * sharing text — whether the group's answers are shared with the team or
 * stay on this machine — and the ids of its sections in asking order; the
 * sections array must list them in the same order.
 */
export interface SectionGroup {
  readonly id: string;
  readonly title: string;
  readonly sharing: string;
  readonly sections: readonly string[];
}

/** The wizard groups, the sections in group order and all messages. */
export interface Wizard {
  readonly groups: readonly SectionGroup[];
  readonly sections: readonly Section[];
  readonly messages: Messages;
}

const WIZARD_KEYS = ["groups", "sections", "messages"] as const;
const GROUP_KEYS = ["id", "title", "sharing", "sections"] as const;
const GROUP_TEXTS = ["id", "title", "sharing"] as const;
const SECTION_TEXTS = ["id", "title", "description"] as const;
const SECTION_KEYS = [
  "id",
  "title",
  "description",
  "kind",
  "targetFile",
  "placeholder",
  "options",
  "default",
] as const;
const OPTION_KEYS = ["value", "label", "hint"] as const;
const WHOLE_NUMBER = /^\d+$/;

export function decodeWizard(document: unknown): Wizard {
  const at = new JsonLocation(WIZARD_FILE);
  const object = readStrictObject(document, at, WIZARD_KEYS);
  return {
    groups: required(object, "groups", at, (value, location) =>
      readArray(value, location, decodeGroup),
    ),
    sections: required(object, "sections", at, (value, location) =>
      readArray(value, location, decodeSection),
    ),
    messages: required(object, "messages", at, decodeMessages),
  };
}

function decodeGroup(value: unknown, at: JsonLocation): SectionGroup {
  const object = readStrictObject(value, at, GROUP_KEYS);
  return {
    id: required(object, "id", at, readString),
    title: required(object, "title", at, readString),
    sharing: required(object, "sharing", at, readString),
    sections: required(object, "sections", at, readStringArray),
  };
}

function decodeSection(value: unknown, at: JsonLocation): Section {
  const object = readStrictObject(value, at, SECTION_KEYS);
  return {
    id: required(object, "id", at, readString),
    title: required(object, "title", at, readString),
    description: required(object, "description", at, readString),
    kind: required(object, "kind", at, readSectionKind),
    targetFile: optional(object, "targetFile", at, readString, ""),
    placeholder: optional(object, "placeholder", at, readString, ""),
    options: optional(
      object,
      "options",
      at,
      (options, location) => readArray(options, location, decodeOption),
      [],
    ),
    default: optional(object, "default", at, readString, ""),
  };
}

function readSectionKind(value: unknown, at: JsonLocation): SectionKind {
  const kind = readString(value, at);
  if (!(SECTION_KINDS as readonly string[]).includes(kind)) {
    throw at.error(
      `must be ${SECTION_KINDS.map((name) => `"${name}"`).join(", ")}`,
    );
  }
  return kind as SectionKind;
}

function decodeOption(value: unknown, at: JsonLocation): SectionOption {
  const object = readStrictObject(value, at, OPTION_KEYS);
  return {
    value: required(object, "value", at, readString),
    label: required(object, "label", at, readString),
    hint: optional(object, "hint", at, readString, ""),
  };
}

/** The whole number from 1 that text spells in plain digits, else undefined; signs, decimals and exponents are refused. */
export function wholeNumberFromOne(text: string): number | undefined {
  const value = WHOLE_NUMBER.test(text) ? Number(text) : Number.NaN;
  return Number.isSafeInteger(value) && value >= 1 ? value : undefined;
}

/**
 * Validates the sections against the settings, then the groups against the
 * sections, so every section sits in exactly one group and the sections
 * follow the group order; messages are complete once decoded.
 */
export function validateWizard(
  wizard: Wizard,
  settings: SettingsDocument,
): void {
  const at = new JsonLocation(WIZARD_FILE).key("sections");
  if (wizard.sections.length === 0) {
    throw at.error("must be a non-empty array");
  }
  wizard.sections.forEach((section, position) =>
    validateSection(section, at.index(position), settings),
  );
  validateUniqueIds(wizard.sections, at);
  validateSingletonKinds(wizard.sections, at);
  validateGroups(wizard, new JsonLocation(WIZARD_FILE).key("groups"));
  validateEverySectionGrouped(wizard, at);
  validateGroupOrder(wizard, at);
}

/**
 * Every group has a unique id, a title, a sharing text and at least one section;
 * each listed id names a section and is listed only once across all groups.
 */
function validateGroups(wizard: Wizard, at: JsonLocation): void {
  if (wizard.groups.length === 0) {
    throw at.error("must be a non-empty array");
  }
  const sectionIds = new Set(wizard.sections.map((section) => section.id));
  wizard.groups.forEach((group, position) => {
    validateRequiredTexts(group, GROUP_TEXTS, at.index(position));
    validateGroupSections(group, at.index(position), sectionIds);
  });
  validateUniqueIds(wizard.groups, at);
  validateSingleListing(wizard.groups, at);
}

/** A group lists at least one section, and every id it lists names a section. */
function validateGroupSections(
  group: SectionGroup,
  at: JsonLocation,
  sectionIds: ReadonlySet<string>,
): void {
  const sectionsAt = at.key("sections");
  if (group.sections.length === 0) {
    throw sectionsAt.error("must be a non-empty array");
  }
  const unknown = group.sections.findIndex((id) => !sectionIds.has(id));
  if (unknown !== -1) {
    throw sectionsAt.index(unknown).error("must be the id of a section");
  }
}

/** Fails on the first section id listed a second time, in the same group or another. */
function validateSingleListing(
  groups: readonly SectionGroup[],
  at: JsonLocation,
): void {
  const listed = new Set<string>();
  groups.forEach((group, position) => {
    const sectionsAt = at.index(position).key("sections");
    group.sections.forEach((id, index) => {
      if (listed.has(id)) {
        throw sectionsAt.index(index).error("must be listed in only one group");
      }
      listed.add(id);
    });
  });
}

/** Fails on the first section that no group lists, so no step can ship ungrouped. */
function validateEverySectionGrouped(wizard: Wizard, at: JsonLocation): void {
  const groupedIds = new Set(wizard.groups.flatMap((group) => group.sections));
  const position = wizard.sections.findIndex(
    (section) => !groupedIds.has(section.id),
  );
  if (position !== -1) {
    throw at.index(position).key("id").error("must be listed in one group");
  }
}

/**
 * Fails on the first section out of group order: the wizard asks the
 * sections in array order, so a group's steps must sit together in the
 * order its list gives.
 */
function validateGroupOrder(wizard: Wizard, at: JsonLocation): void {
  const groupOrder = wizard.groups.flatMap((group) => group.sections);
  const position = wizard.sections.findIndex(
    (section, index) => section.id !== groupOrder[index],
  );
  if (position !== -1) {
    throw at
      .index(position)
      .key("id")
      .error("must follow the order of the groups");
  }
}

function validateUniqueIds(
  entries: readonly { readonly id: string }[],
  at: JsonLocation,
): void {
  const seen = new Set<string>();
  entries.forEach((entry, position) => {
    if (seen.has(entry.id)) {
      throw at.index(position).key("id").error("must be unique");
    }
    seen.add(entry.id);
  });
}

function validateSingletonKinds(
  sections: readonly Section[],
  at: JsonLocation,
): void {
  for (const kind of SINGLETON_KINDS) {
    if (sections.filter((section) => section.kind === kind).length > 1) {
      throw at.error(`must contain at most one ${kind} section`);
    }
  }
}

function validateSection(
  section: Section,
  at: JsonLocation,
  settings: SettingsDocument,
): void {
  validateRequiredTexts(section, SECTION_TEXTS, at);
  if (CHOICE_KINDS.includes(section.kind)) {
    validateChoices(section, at);
    return;
  }
  validateTargetFile(section, at, settings);
  const isNumber = section.kind === KIND_NUMBER;
  if (section.options.length > 0 || (!isNumber && section.default !== "")) {
    throw at
      .key("options")
      .error(
        `are only allowed on a ${KIND_SINGLE_SELECT}, ${KIND_AGENTS_MULTISELECT}, ${KIND_STAGE_CHOICES} or ${KIND_OPTIONS_MULTISELECT} section`,
      );
  }
  if (isNumber && wholeNumberFromOne(section.default) === undefined) {
    throw at.key("default").error("must be a whole number from 1");
  }
}

/** Fails on the first of the named texts that is empty. */
function validateRequiredTexts<Name extends string>(
  object: Readonly<Record<NoInfer<Name>, string>>,
  names: readonly Name[],
  at: JsonLocation,
): void {
  const missing = names.find((name) => object[name] === "");
  if (missing !== undefined) {
    throw at.key(missing).error("is required");
  }
}

function validateTargetFile(
  section: Section,
  at: JsonLocation,
  settings: SettingsDocument,
): void {
  if (section.kind === KIND_TEXT_LIST) {
    if (!Object.hasOwn(settings.outputFileNames, section.targetFile)) {
      throw at
        .key("targetFile")
        .error(`must name a key of outputFileNames in ${SETTINGS_FILE}`);
    }
    return;
  }
  if (section.kind === KIND_ROLES_LIST) {
    if (!Object.hasOwn(settings.outputDirNames, section.targetFile)) {
      throw at
        .key("targetFile")
        .error(`must name a key of outputDirNames in ${SETTINGS_FILE}`);
    }
    return;
  }
  if (section.targetFile !== "") {
    throw at
      .key("targetFile")
      .error(`must be empty for a ${section.kind} section`);
  }
}

/**
 * Requires a non-empty, unique set of allowed values and a default that is
 * one of them; a stage-choices or options-multiselect section must have no
 * default instead. The agent sections allow only agents, the pull-request
 * section only yes and no, and the options-multiselect section only review
 * perspectives; only the options-multiselect section's choices take a hint.
 */
function validateChoices(section: Section, at: JsonLocation): void {
  if (section.targetFile !== "") {
    throw at
      .key("targetFile")
      .error(`must be empty for a ${section.kind} section`);
  }
  if (section.options.length === 0) {
    throw at.key("options").error("must be a non-empty array");
  }
  const seen = new Set<string>();
  section.options.forEach((option, position) => {
    const optionAt = at.key("options").index(position);
    validateOptionValue(section, option.value, optionAt.key("value"));
    if (seen.has(option.value)) {
      throw optionAt.key("value").error("must be unique");
    }
    seen.add(option.value);
    if (option.label === "") {
      throw optionAt.key("label").error("is required");
    }
    if ((option.hint ?? "") !== "" && section.kind !== KIND_OPTIONS_MULTISELECT) {
      throw optionAt
        .key("hint")
        .error(`is only allowed on an ${KIND_OPTIONS_MULTISELECT} section`);
    }
  });
  if (NO_DEFAULT_KINDS.includes(section.kind)) {
    if (section.default !== "") {
      throw at
        .key("default")
        .error(`must be empty for a ${section.kind} section`);
    }
    return;
  }
  if (!seen.has(section.default)) {
    throw at.key("default").error("must be the value of one of the options");
  }
}

function validateOptionValue(
  section: Section,
  value: string,
  at: JsonLocation,
): void {
  if (AGENT_KINDS.includes(section.kind)) {
    if (!isAgent(value)) {
      throw at.error(`must be one of ${quoted(agents())}`);
    }
    return;
  }
  if (section.kind === KIND_OPTIONS_MULTISELECT) {
    if (!(REVIEW_PERSPECTIVE_IDS as readonly string[]).includes(value)) {
      throw at.error(`must be one of ${quoted(REVIEW_PERSPECTIVE_IDS)}`);
    }
    return;
  }
  if (section.id === PULL_REQUEST_SECTION_ID) {
    if (!YES_NO_CHOICES.includes(value)) {
      throw at.error(`must be one of ${quoted(YES_NO_CHOICES)}`);
    }
    return;
  }
  if (value === "") {
    throw at.error("is required");
  }
}

function quoted(values: readonly string[]): string {
  return values.map((name) => `"${name}"`).join(", ");
}

/** Returns the single-select section with id, if configured. */
export function singleSelectSection(
  wizard: Wizard,
  id: string,
): Section | undefined {
  return wizard.sections.find(
    (section) => section.kind === KIND_SINGLE_SELECT && section.id === id,
  );
}

/** Returns the agents-multiselect section, if configured. */
export function agentsMultiselectSection(wizard: Wizard): Section | undefined {
  return wizard.sections.find(
    (section) => section.kind === KIND_AGENTS_MULTISELECT,
  );
}
