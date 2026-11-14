import {
  type Agent,
  type EffortDefaults,
  type EffortSetting,
  isEffortAgent,
  KIND_AGENTS_MULTISELECT,
  KIND_EFFORT_LIST,
  KIND_MODELS_LIST,
  KIND_MULTISELECT,
  KIND_PROJECTS_LIST,
  KIND_ROLES_LIST,
  KIND_SINGLE_SELECT,
  KIND_TEXT_LIST,
  MODEL_STAGES,
  type ModelDefaults,
  type ModelsSetting,
  type ModelStage,
  type SectionKind,
  type Section as SectionSpec,
  type StageEffort,
} from "../config/index.js";
import {
  appendItems,
  ChecklistFormat,
  type ListFormat,
  normalize,
} from "./items.js";
import { type Role, roleFileName } from "./roles.js";

// eslint-disable-next-line no-control-regex -- matches the C0/C1 control characters an item must not contain
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f-\u009f]/;

/** Thrown when an item is blank. */
export class EmptyItemError extends Error {
  constructor() {
    super("empty item");
    this.name = "EmptyItemError";
  }
}

/** Thrown when an item is already listed in the file or was already added in this session. */
export class DuplicateItemError extends Error {
  constructor(readonly item: string) {
    super(`duplicate item: ${item}`);
    this.name = "DuplicateItemError";
  }
}

/** Thrown when an item contains control characters, which could drive the terminal or break the file. */
export class ControlCharacterError extends Error {
  constructor() {
    super("item contains control characters");
    this.name = "ControlCharacterError";
  }
}

/** The outcome of checking a typed item: accepted (trimmed) or why it is rejected. */
export type ItemCheck =
  | { readonly status: "accepted"; readonly item: string }
  | { readonly status: "empty" }
  | { readonly status: "duplicate"; readonly item: string }
  | { readonly status: "control-character" };

/** Thrown when a role name has no letter or digit left for its file name, or only a reserved device name. */
export class UnusableRoleNameError extends Error {
  constructor(readonly name: string) {
    super(`unusable role name: ${name}`);
    this.name = "UnusableRoleNameError";
  }
}

/** The outcome of checking a typed role name: accepted (trimmed, with its file name) or why it is rejected. */
export type RoleNameCheck =
  | {
      readonly status: "accepted";
      readonly name: string;
      readonly fileName: string;
    }
  | { readonly status: "empty" }
  | { readonly status: "duplicate"; readonly fileName: string }
  | { readonly status: "unusable" }
  | { readonly status: "control-character" };

/** The outcome of checking a role's goals; empty text is accepted. */
export type RoleTextCheck =
  | { readonly status: "accepted"; readonly text: string }
  | { readonly status: "control-character" };

/** The outcome of checking a role's description: accepted (trimmed) or why it is rejected; a description may not be empty. */
export type RoleDescriptionCheck =
  | { readonly status: "accepted"; readonly text: string }
  | { readonly status: "empty" }
  | { readonly status: "control-character" };

/** One choice of a multiselect, agents-multiselect or single-select section. */
export interface Option {
  readonly value: string;
  readonly label: string;
  selected: boolean;
}

/** Where a text-list section's items come from and are written to. */
export interface SectionFile {
  readonly fileName: string;
  readonly path: string;
  readonly content: string;
  readonly format: ListFormat;
}

const NO_FILE: SectionFile = {
  fileName: "",
  path: "",
  content: "",
  format: new ChecklistFormat(),
};

/** The directory a roles-list section writes one file per role into. */
export interface SectionDir {
  /** The directory name inside .yaawn. */
  readonly name: string;
  /** Absolute, contained path of the directory. */
  readonly path: string;
  /** The contained absolute path of fileName inside the directory; throws PathEscapeError for anything but one plain segment. */
  filePath(fileName: string): string;
}

const NO_DIR: SectionDir = {
  name: "",
  path: "",
  filePath: () => {
    throw new Error("section has no output directory");
  },
};

/** What a models-list section shows: the default models, the saved ones and the overnight agent whose defaults apply. */
export interface SectionModels {
  readonly defaults: ModelDefaults;
  readonly previous?: ModelsSetting | undefined;
  readonly agent: Agent;
}

/** What an effort-list section shows: the default efforts, the saved ones and the overnight agent whose defaults apply. */
export interface SectionEffort {
  readonly defaults: EffortDefaults;
  readonly previous?: EffortSetting | undefined;
  readonly agent: Agent;
}

/** The value of key in record, ignoring inherited keys, so a model named like an Object member stays plain data. */
function ownEntry(
  record: Readonly<Record<string, string>> | undefined,
  key: string,
): string | undefined {
  return record !== undefined && Object.hasOwn(record, key)
    ? record[key]
    : undefined;
}

/** The non-empty value of stage in values, ignoring inherited keys. */
function ownStageValue(
  values: Partial<Record<ModelStage, string>>,
  stage: ModelStage,
): string | undefined {
  return nonEmpty(Object.hasOwn(values, stage) ? values[stage] : undefined);
}

function nonEmpty(value: string | undefined): string | undefined {
  return value === "" ? undefined : value;
}

/** One wizard step with its current state. */
export class Section {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly kind: SectionKind;
  readonly placeholder: string;
  readonly existing: readonly string[];
  readonly added: string[] = [];
  readonly options: Option[];
  readonly file: SectionFile;
  readonly dir: SectionDir;
  readonly roles: Role[] = [];
  private readonly modelDefaults: ModelDefaults | undefined;
  private readonly previousModels: ModelsSetting;
  private readonly typedModels: ModelsSetting = {};
  private readonly effortDefaults: EffortDefaults | undefined;
  private readonly previousEffort: EffortSetting;
  private readonly typedEfforts: Partial<Record<ModelStage, string>> = {};
  private readonly typedModelEfforts: Partial<Record<ModelStage, string>> =
    {};
  private resolvedModels: ModelsSetting = {};
  private overnightAgent: Agent | undefined;

  constructor(
    spec: SectionSpec,
    state: {
      readonly existing?: readonly string[];
      readonly options?: readonly Option[];
      readonly file?: SectionFile;
      readonly dir?: SectionDir;
      readonly models?: SectionModels;
      readonly effort?: SectionEffort;
    } = {},
  ) {
    this.id = spec.id;
    this.title = spec.title;
    this.description = spec.description;
    this.kind = spec.kind;
    this.placeholder = spec.placeholder;
    this.existing = [...(state.existing ?? [])];
    this.options = (state.options ?? []).map((option) => ({ ...option }));
    this.file = state.file ?? NO_FILE;
    this.dir = state.dir ?? NO_DIR;
    this.modelDefaults = state.models?.defaults;
    this.previousModels = state.models?.previous ?? {};
    this.effortDefaults = state.effort?.defaults;
    this.previousEffort = state.effort?.previous ?? {};
    this.overnightAgent = state.models?.agent ?? state.effort?.agent;
  }

  /** The output file a text-list section appends to. */
  get fileName(): string {
    return this.file.fileName;
  }

  isTextList(): boolean {
    return this.kind === KIND_TEXT_LIST;
  }

  isMultiselect(): boolean {
    return this.kind === KIND_MULTISELECT;
  }

  isSingleSelect(): boolean {
    return this.kind === KIND_SINGLE_SELECT;
  }

  /** Whether the section picks the coding agents the project is linked for. */
  isAgentsMultiselect(): boolean {
    return this.kind === KIND_AGENTS_MULTISELECT;
  }

  /** Whether the section collects GitHub project names, which stay in memory instead of a file. */
  isProjectsList(): boolean {
    return this.kind === KIND_PROJECTS_LIST;
  }

  /** Whether the section collects user roles, each written to its own file. */
  isRolesList(): boolean {
    return this.kind === KIND_ROLES_LIST;
  }

  /** Whether the section asks one model name per overnight stage. */
  isModelsList(): boolean {
    return this.kind === KIND_MODELS_LIST;
  }

  /** Whether the section asks one thinking effort per overnight stage, plus one per stage whose model differs from the overnight agent's default. */
  isEffortList(): boolean {
    return this.kind === KIND_EFFORT_LIST;
  }

  /** Shows the defaults of agent from now on. */
  useAgent(agent: Agent): void {
    this.overnightAgent = agent;
  }

  /** The overnight agent whose defaults are shown, if known. */
  agent(): Agent | undefined {
    return this.overnightAgent;
  }

  /** The overnight agent's default model of stage, or "" without default models. */
  defaultModel(stage: ModelStage): string {
    if (this.modelDefaults === undefined || this.overnightAgent === undefined) {
      return "";
    }
    return this.modelDefaults[this.overnightAgent][stage];
  }

  /** The model shown as current for stage: typed in this run, else saved, else the default. */
  currentModel(stage: ModelStage): string {
    return (
      ownStageValue(this.typedModels, stage) ??
      ownStageValue(this.previousModels, stage) ??
      this.defaultModel(stage)
    );
  }

  /** Takes a typed model name for stage unchecked, trimmed; an empty answer keeps the current model. */
  setModel(stage: ModelStage, model: string): void {
    const trimmed = model.trim();
    if (trimmed !== "") {
      this.typedModels[stage] = trimmed;
    }
  }

  /** The current model of every stage that differs from the overnight agent's default. */
  chosenModels(): ModelsSetting {
    const chosen: ModelsSetting = {};
    for (const stage of MODEL_STAGES) {
      const model = this.currentModel(stage);
      if (model !== this.defaultModel(stage)) {
        chosen[stage] = model;
      }
    }
    return chosen;
  }

  /** Asks the effort of the given model per stage from now on; a stage without one, or whose model is the overnight agent's default, asks only its stage effort. */
  useModels(models: ModelsSetting): void {
    this.resolvedModels = { ...models };
  }

  /** The model the overnight agent uses in stage, or "" when it is not known. */
  resolvedModel(stage: ModelStage): string {
    return ownStageValue(this.resolvedModels, stage) ?? "";
  }

  /** The resolved model of stage when it differs from the overnight agent's default model, else "" — only such a custom model's effort is asked besides the stage's. */
  customModel(stage: ModelStage): string {
    const model = this.resolvedModel(stage);
    return model !== "" && model !== this.defaultModel(stage) ? model : "";
  }

  /** The overnight agent's default effort of stage, or "" without default efforts or for an agent that takes none. */
  defaultEffort(stage: ModelStage): string {
    if (
      this.effortDefaults === undefined ||
      !isEffortAgent(this.overnightAgent)
    ) {
      return "";
    }
    return this.effortDefaults[this.overnightAgent][stage];
  }

  /** The effort shown as current for stage: typed in this run, else saved, else the default. */
  currentEffort(stage: ModelStage): string {
    return (
      ownStageValue(this.typedEfforts, stage) ??
      nonEmpty(this.savedStageEffort(stage)?.default) ??
      this.defaultEffort(stage)
    );
  }

  /** The effort shown as current for the resolved model of stage: typed in this run, else saved for that model, else the stage's current effort. */
  currentModelEffort(stage: ModelStage): string {
    return (
      ownStageValue(this.typedModelEfforts, stage) ??
      nonEmpty(
        ownEntry(
          this.savedStageEffort(stage)?.models,
          this.resolvedModel(stage),
        ),
      ) ??
      this.currentEffort(stage)
    );
  }

  /** Takes a typed effort for stage unchecked, trimmed; an empty answer keeps the current effort. */
  setEffort(stage: ModelStage, effort: string): void {
    const trimmed = effort.trim();
    if (trimmed !== "") {
      this.typedEfforts[stage] = trimmed;
    }
  }

  /** Takes a typed effort for the resolved model of stage unchecked, trimmed; an empty answer keeps the current effort. */
  setModelEffort(stage: ModelStage, effort: string): void {
    const trimmed = effort.trim();
    if (trimmed !== "") {
      this.typedModelEfforts[stage] = trimmed;
    }
  }

  /**
   * The efforts to save: per stage the current effort when it differs from
   * the overnight agent's default, and the resolved model's current effort
   * when it differs from the stage's. Saved efforts of other models are
   * kept, as they apply once a stage uses that model again.
   */
  chosenEffort(): EffortSetting {
    const chosen: EffortSetting = {};
    for (const stage of MODEL_STAGES) {
      const stageEffort = this.chosenStageEffort(stage);
      if (stageEffort !== undefined) {
        chosen[stage] = stageEffort;
      }
    }
    return chosen;
  }

  private chosenStageEffort(stage: ModelStage): StageEffort | undefined {
    const effort = this.currentEffort(stage);
    const models = this.chosenModelEfforts(stage, effort);
    const stageEffort: StageEffort = {
      ...(effort === this.defaultEffort(stage) ? {} : { default: effort }),
      ...(models === undefined ? {} : { models }),
    };
    return Object.keys(stageEffort).length === 0 ? undefined : stageEffort;
  }

  private chosenModelEfforts(
    stage: ModelStage,
    stageEffort: string,
  ): Record<string, string> | undefined {
    const models = Object.create(null) as Record<string, string>;
    for (const [model, effort] of Object.entries(
      this.savedStageEffort(stage)?.models ?? {},
    )) {
      if (model !== "" && effort !== "") {
        models[model] = effort;
      }
    }
    const model = this.resolvedModel(stage);
    if (model !== "") {
      delete models[model];
      const modelEffort = this.currentModelEffort(stage);
      if (modelEffort !== stageEffort) {
        models[model] = modelEffort;
      }
    }
    return Object.keys(models).length === 0 ? undefined : models;
  }

  private savedStageEffort(stage: ModelStage): StageEffort | undefined {
    return Object.hasOwn(this.previousEffort, stage)
      ? this.previousEffort[stage]
      : undefined;
  }

  /** Whether the section is chosen from options rather than typed. */
  hasOptions(): boolean {
    return (
      this.isMultiselect() ||
      this.isAgentsMultiselect() ||
      this.isSingleSelect()
    );
  }

  /** Checks a typed item without changing the section. */
  checkItem(item: string): ItemCheck {
    const trimmed = item.trim();
    if (trimmed === "") {
      return { status: "empty" };
    }
    if (CONTROL_CHARACTER.test(trimmed)) {
      return { status: "control-character" };
    }
    if (this.isDuplicate(trimmed)) {
      return { status: "duplicate", item: trimmed };
    }
    return { status: "accepted", item: trimmed };
  }

  /** Trims item and appends it; throws when it is empty, a duplicate or contains control characters. */
  add(item: string): void {
    const check = this.checkItem(item);
    switch (check.status) {
      case "empty":
        throw new EmptyItemError();
      case "control-character":
        throw new ControlCharacterError();
      case "duplicate":
        throw new DuplicateItemError(check.item);
      case "accepted":
        this.added.push(check.item);
    }
  }

  /** Whether item matches an existing or added item after normalization. */
  isDuplicate(item: string): boolean {
    const key = normalize(item);
    const matches = (known: string): boolean => normalize(known) === key;
    return this.existing.some(matches) || this.added.some(matches);
  }

  /**
   * Checks a typed role name without changing the section. A name is a
   * duplicate when its file name matches an existing role file or a role
   * added in this session, so no role file is ever overwritten.
   */
  checkRoleName(name: string): RoleNameCheck {
    const trimmed = name.trim();
    if (trimmed === "") {
      return { status: "empty" };
    }
    if (CONTROL_CHARACTER.test(trimmed)) {
      return { status: "control-character" };
    }
    const fileName = roleFileName(trimmed);
    if (fileName === "") {
      return { status: "unusable" };
    }
    if (this.hasRoleFile(fileName)) {
      return { status: "duplicate", fileName };
    }
    return { status: "accepted", name: trimmed, fileName };
  }

  /** Checks a role's goals; empty text is accepted. */
  checkRoleText(text: string): RoleTextCheck {
    const trimmed = text.trim();
    return CONTROL_CHARACTER.test(trimmed)
      ? { status: "control-character" }
      : { status: "accepted", text: trimmed };
  }

  /** Checks a role's description; empty text is rejected because every role file carries a description paragraph. */
  checkRoleDescription(text: string): RoleDescriptionCheck {
    const trimmed = text.trim();
    if (trimmed === "") {
      return { status: "empty" };
    }
    return CONTROL_CHARACTER.test(trimmed)
      ? { status: "control-character" }
      : { status: "accepted", text: trimmed };
  }

  /** Trims and appends role; throws when its name is empty, unusable or a duplicate, its description is empty, or any field has control characters. */
  addRole(role: Role): void {
    const name = this.acceptedRoleName(role.name);
    this.roles.push({
      name,
      description: this.acceptedRoleDescription(role.description),
      goals: this.acceptedRoleText(role.goals),
    });
  }

  private acceptedRoleName(name: string): string {
    const check = this.checkRoleName(name);
    switch (check.status) {
      case "empty":
        throw new EmptyItemError();
      case "control-character":
        throw new ControlCharacterError();
      case "unusable":
        throw new UnusableRoleNameError(name.trim());
      case "duplicate":
        throw new DuplicateItemError(check.fileName);
      case "accepted":
        return check.name;
    }
  }

  private acceptedRoleDescription(text: string): string {
    const check = this.checkRoleDescription(text);
    switch (check.status) {
      case "empty":
        throw new EmptyItemError();
      case "control-character":
        throw new ControlCharacterError();
      case "accepted":
        return check.text;
    }
  }

  private acceptedRoleText(text: string): string {
    const check = this.checkRoleText(text);
    if (check.status === "control-character") {
      throw new ControlCharacterError();
    }
    return check.text;
  }

  private hasRoleFile(fileName: string): boolean {
    const known = [
      ...this.existing,
      ...this.roles.map((role) => roleFileName(role.name)),
    ];
    return known.some((existing) => existing.toLowerCase() === fileName);
  }

  /**
   * Selects exactly the options whose value is in values. A single-select
   * section selects the first value that is one of its options and keeps
   * its selection when none is.
   */
  setSelected(values: readonly (string | undefined)[]): void {
    if (this.isSingleSelect()) {
      this.selectFirstOption(values);
      return;
    }
    for (const option of this.options) {
      option.selected = values.includes(option.value);
    }
  }

  private selectFirstOption(values: readonly (string | undefined)[]): void {
    const value = values.find((candidate) => this.hasOption(candidate));
    if (value === undefined) {
      return;
    }
    for (const option of this.options) {
      option.selected = option.value === value;
    }
  }

  private hasOption(value: string | undefined): boolean {
    return this.options.some((option) => option.value === value);
  }

  /**
   * Drops the options whose value is not in values, unless that would drop
   * them all. A single-select section whose selection was dropped selects
   * the first option left.
   */
  keepOptions(values: readonly string[]): void {
    const kept = this.options.filter((option) => values.includes(option.value));
    if (kept.length === 0) {
      return;
    }
    this.options.splice(0, this.options.length, ...kept);
    if (this.isSingleSelect() && !kept.some((option) => option.selected)) {
      this.selectFirstOption([kept[0]?.value]);
    }
  }

  /** The first selected option's value, or "". */
  selectedValue(): string {
    return this.options.find((option) => option.selected)?.value ?? "";
  }

  /** The values of the selected options in order. */
  selectedValues(): string[] {
    return this.options
      .filter((option) => option.selected)
      .map((option) => option.value);
  }

  /** The file content with the added items appended. */
  updatedContent(): string {
    return appendItems(this.file.content, this.added, this.file.format);
  }
}
