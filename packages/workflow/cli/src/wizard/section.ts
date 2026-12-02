import {
  type Agent,
  type AgentsSetting,
  type EffortDefaults,
  type EffortSetting,
  isAgent,
  isEffortAgent,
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
  type ModelDefaults,
  type ModelsSetting,
  type ModelStage,
  type SectionKind,
  type Section as SectionSpec,
  type StageEffort,
  wholeNumberFromOne,
} from '../config/index.js';
import {
  appendItems,
  ChecklistFormat,
  type ListFormat,
  normalize,
} from './items.js';
import { type Role, roleFileName } from './roles.js';

// eslint-disable-next-line no-control-regex -- matches the C0/C1 control characters an item must not contain
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f-\u009f]/;

/** Thrown when an item is blank. */
export class EmptyItemError extends Error {
  constructor() {
    super('empty item');
    this.name = 'EmptyItemError';
  }
}

/** Thrown when an item is already listed in the file or was already added in this session. */
export class DuplicateItemError extends Error {
  constructor(readonly item: string) {
    super(`duplicate item: ${item}`);
    this.name = 'DuplicateItemError';
  }
}

/** Thrown when an item contains control characters, which could drive the terminal or break the file. */
export class ControlCharacterError extends Error {
  constructor() {
    super('item contains control characters');
    this.name = 'ControlCharacterError';
  }
}

/** Thrown when a typed number is not a whole number from 1. */
export class InvalidNumberError extends Error {
  constructor() {
    super('not a whole number from 1');
    this.name = 'InvalidNumberError';
  }
}

/** The outcome of checking a typed number: accepted, empty (keeps the current one) or invalid. */
export type NumberCheck =
  | { readonly status: 'accepted'; readonly value: number }
  | { readonly status: 'empty' }
  | { readonly status: 'invalid' };

/** The outcome of checking a typed item: accepted (trimmed) or why it is rejected. */
export type ItemCheck =
  | { readonly status: 'accepted'; readonly item: string }
  | { readonly status: 'empty' }
  | { readonly status: 'duplicate'; readonly item: string }
  | { readonly status: 'control-character' };

/** Thrown when a role name has no letter or digit left for its file name, or only a reserved device name. */
export class UnusableRoleNameError extends Error {
  constructor(readonly name: string) {
    super(`unusable role name: ${name}`);
    this.name = 'UnusableRoleNameError';
  }
}

/** The outcome of checking a typed role name: accepted (trimmed, with its file name) or why it is rejected. */
export type RoleNameCheck =
  | {
      readonly status: 'accepted';
      readonly name: string;
      readonly fileName: string;
    }
  | { readonly status: 'empty' }
  | { readonly status: 'duplicate'; readonly fileName: string }
  | { readonly status: 'unusable' }
  | { readonly status: 'control-character' };

/** The outcome of checking a role's goals; empty text is accepted. */
export type RoleTextCheck =
  | { readonly status: 'accepted'; readonly text: string }
  | { readonly status: 'control-character' };

/** The outcome of checking a role's description: accepted (trimmed) or why it is rejected; a description may not be empty. */
export type RoleDescriptionCheck =
  | { readonly status: 'accepted'; readonly text: string }
  | { readonly status: 'empty' }
  | { readonly status: 'control-character' };

/** One choice of a multiselect, agents-multiselect, stage-choices, options-multiselect or single-select section; hint is only shown for an options-multiselect section. */
export interface Option {
  readonly value: string;
  readonly label: string;
  readonly hint?: string;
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
  fileName: '',
  path: '',
  content: '',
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
  name: '',
  path: '',
  filePath: () => {
    throw new Error('section has no output directory');
  },
};

/** The models a stage-choices section shows: every agent's default models and the saved ones. */
export interface SectionModels {
  readonly defaults: ModelDefaults;
  readonly previous?: ModelsSetting | undefined;
}

/** The thinking efforts a stage-choices section shows: every agent's default efforts and the saved ones. */
export interface SectionEffort {
  readonly defaults: EffortDefaults;
  readonly previous?: EffortSetting | undefined;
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
  return value === '' ? undefined : value;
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
  /** Every option the section was built with, so narrowing again can bring back an option dropped before. */
  private readonly offered: readonly Option[];
  readonly file: SectionFile;
  readonly dir: SectionDir;
  readonly roles: Role[] = [];
  /** Shown right above the section's question; empty for none. */
  readonly note: string;
  private number: number;
  private readonly modelDefaults: ModelDefaults | undefined;
  private readonly previousModels: ModelsSetting;
  private readonly typedModels: ModelsSetting = {};
  private readonly effortDefaults: EffortDefaults | undefined;
  private readonly previousEffort: EffortSetting;
  private readonly typedEfforts: Partial<Record<ModelStage, string>> = {};
  private readonly previousAgents: AgentsSetting;
  private readonly typedAgents: AgentsSetting = {};

  constructor(
    spec: SectionSpec,
    state: {
      readonly existing?: readonly string[];
      readonly options?: readonly Option[];
      readonly file?: SectionFile;
      readonly dir?: SectionDir;
      readonly models?: SectionModels;
      readonly effort?: SectionEffort;
      readonly previousAgents?: AgentsSetting;
      /** The number a number section shows as current until another one is typed. */
      readonly preset?: number;
      readonly note?: string;
    } = {},
  ) {
    this.id = spec.id;
    this.title = spec.title;
    this.description = spec.description;
    this.kind = spec.kind;
    this.placeholder = spec.placeholder;
    this.existing = [...(state.existing ?? [])];
    this.options = (state.options ?? []).map((option) => ({ ...option }));
    this.offered = [...this.options];
    this.file = state.file ?? NO_FILE;
    this.dir = state.dir ?? NO_DIR;
    this.modelDefaults = state.models?.defaults;
    this.previousModels = state.models?.previous ?? {};
    this.effortDefaults = state.effort?.defaults;
    this.previousEffort = state.effort?.previous ?? {};
    this.previousAgents = state.previousAgents ?? {};
    this.number = state.preset ?? 1;
    this.note = state.note ?? '';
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

  /** Whether the section asks per overnight stage its agent, then that agent's model and thinking effort. */
  isStageChoices(): boolean {
    return this.kind === KIND_STAGE_CHOICES;
  }

  /** Whether the section checks any of its options, none required, each shown with its hint. */
  isOptionsMultiselect(): boolean {
    return this.kind === KIND_OPTIONS_MULTISELECT;
  }

  /** Whether the section asks for a whole number from 1. */
  isNumber(): boolean {
    return this.kind === KIND_NUMBER;
  }

  /** Every option's value with whether it is selected, so an unselected option is saved as switched off. */
  switches(): Record<string, boolean> {
    return Object.fromEntries(
      this.options.map((option) => [option.value, option.selected]),
    );
  }

  /** The number shown as current: typed in this run, else the preset. */
  currentNumber(): number {
    return this.number;
  }

  /** Checks a typed number without changing the section: plain digits spelling a whole number from 1, trimmed. */
  checkNumber(text: string): NumberCheck {
    const trimmed = text.trim();
    if (trimmed === '') {
      return { status: 'empty' };
    }
    const value = wholeNumberFromOne(trimmed);
    return value === undefined
      ? { status: 'invalid' }
      : { status: 'accepted', value };
  }

  /** Takes a typed whole number from 1; an empty answer keeps the current one, anything else throws InvalidNumberError. */
  setNumber(text: string): void {
    const check = this.checkNumber(text);
    if (check.status === 'invalid') {
      throw new InvalidNumberError();
    }
    if (check.status === 'accepted') {
      this.number = check.value;
    }
  }

  /** The saved agent of stage when it is one of the options left, else undefined, so a stage preselects no unlinked agent. */
  preselectedAgent(stage: ModelStage): Agent | undefined {
    const agent = Object.hasOwn(this.previousAgents, stage)
      ? this.previousAgents[stage]
      : undefined;
    return this.isAgentOption(agent) ? agent : undefined;
  }

  /** The agent of stage: chosen in this run while it is still one of the options, else the preselected one, else undefined. */
  stageAgent(stage: ModelStage): Agent | undefined {
    const typed = Object.hasOwn(this.typedAgents, stage)
      ? this.typedAgents[stage]
      : undefined;
    return this.isAgentOption(typed) ? typed : this.preselectedAgent(stage);
  }

  /** Takes agent for stage when it is one of the options; any other value leaves the stage's agent unchanged. */
  setStageAgent(stage: ModelStage, agent: string): void {
    if (this.isAgentOption(agent)) {
      this.typedAgents[stage] = agent;
    }
  }

  /** The agent of every stage that has one. */
  chosenAgents(): AgentsSetting {
    const chosen: AgentsSetting = {};
    for (const stage of MODEL_STAGES) {
      const agent = this.stageAgent(stage);
      if (agent !== undefined) {
        chosen[stage] = agent;
      }
    }
    return chosen;
  }

  private isAgentOption(value: string | undefined): value is Agent {
    return isAgent(value) && this.hasOption(value);
  }

  /** Whether the section asks the model of each stage: only with default models. */
  asksModels(): boolean {
    return this.modelDefaults !== undefined;
  }

  /** Whether the section asks the thinking effort of stage: only with default efforts and when the stage's agent takes one. */
  asksEffort(stage: ModelStage): boolean {
    return (
      this.effortDefaults !== undefined && isEffortAgent(this.stageAgent(stage))
    );
  }

  /** Whether the section has default efforts, so its efforts are part of the result. */
  hasEffort(): boolean {
    return this.effortDefaults !== undefined;
  }

  /** The default model of stage's agent, or "" without default models or agent. */
  defaultModel(stage: ModelStage): string {
    const agent = this.stageAgent(stage);
    if (this.modelDefaults === undefined || agent === undefined) {
      return '';
    }
    return this.modelDefaults[agent][stage];
  }

  /** The model shown as current for stage: typed in this run, else saved for the stage's agent, else the default. */
  currentModel(stage: ModelStage): string {
    return (
      ownStageValue(this.typedModels, stage) ??
      this.savedModel(stage) ??
      this.defaultModel(stage)
    );
  }

  private savedModel(stage: ModelStage): string | undefined {
    return this.keepsSavedAgent(stage)
      ? ownStageValue(this.previousModels, stage)
      : undefined;
  }

  private keepsSavedAgent(stage: ModelStage): boolean {
    const savedAgent = Object.hasOwn(this.previousAgents, stage)
      ? this.previousAgents[stage]
      : undefined;
    return savedAgent !== undefined && savedAgent === this.stageAgent(stage);
  }

  /** Takes a typed model name for stage unchecked, trimmed; an empty answer keeps the current model. */
  setModel(stage: ModelStage, model: string): void {
    const trimmed = model.trim();
    if (trimmed !== '') {
      this.typedModels[stage] = trimmed;
    }
  }

  /** The current model of every stage that differs from the default of that stage's agent. */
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

  /** The default effort of stage's agent, or "" without default efforts or for an agent that takes none. */
  defaultEffort(stage: ModelStage): string {
    const agent = this.stageAgent(stage);
    if (this.effortDefaults === undefined || !isEffortAgent(agent)) {
      return '';
    }
    return this.effortDefaults[agent][stage];
  }

  /**
   * The effort shown as current for stage: typed in this run, else the one
   * a session of the stage runs with — saved for the stage's current model,
   * else saved for the stage and its current agent — else the default.
   */
  currentEffort(stage: ModelStage): string {
    return (
      ownStageValue(this.typedEfforts, stage) ??
      nonEmpty(
        ownEntry(
          this.savedStageEffort(stage)?.models,
          this.currentModel(stage),
        ),
      ) ??
      this.savedEffort(stage) ??
      this.defaultEffort(stage)
    );
  }

  private savedEffort(stage: ModelStage): string | undefined {
    return this.keepsSavedAgent(stage)
      ? nonEmpty(this.savedStageEffort(stage)?.default)
      : undefined;
  }

  /** Takes a typed effort for stage unchecked, trimmed; an empty answer keeps the current effort. */
  setEffort(stage: ModelStage, effort: string): void {
    const trimmed = effort.trim();
    if (trimmed !== '') {
      this.typedEfforts[stage] = trimmed;
    }
  }

  /**
   * The efforts to save: per stage the current effort when it differs from
   * the default of the stage's agent. A saved effort of the stage's current
   * model is dropped, as the stage's effort now stands for it; saved
   * efforts of other models are kept, as they apply once a stage uses that
   * model again.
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
    const models = this.otherModelEfforts(stage);
    const stageEffort: StageEffort = {
      ...(effort === this.defaultEffort(stage) ? {} : { default: effort }),
      ...(models === undefined ? {} : { models }),
    };
    return Object.keys(stageEffort).length === 0 ? undefined : stageEffort;
  }

  /** The saved efforts of the models other than the stage's current one. */
  private otherModelEfforts(
    stage: ModelStage,
  ): Record<string, string> | undefined {
    const models = Object.create(null) as Record<string, string>;
    for (const [model, effort] of Object.entries(
      this.savedStageEffort(stage)?.models ?? {},
    )) {
      if (model !== '' && effort !== '') {
        models[model] = effort;
      }
    }
    delete models[this.currentModel(stage)];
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
      this.isStageChoices() ||
      this.isOptionsMultiselect() ||
      this.isSingleSelect()
    );
  }

  /** Checks a typed item without changing the section. */
  checkItem(item: string): ItemCheck {
    const trimmed = item.trim();
    if (trimmed === '') {
      return { status: 'empty' };
    }
    if (CONTROL_CHARACTER.test(trimmed)) {
      return { status: 'control-character' };
    }
    if (this.isDuplicate(trimmed)) {
      return { status: 'duplicate', item: trimmed };
    }
    return { status: 'accepted', item: trimmed };
  }

  /** Trims item and appends it; throws when it is empty, a duplicate or contains control characters. */
  add(item: string): void {
    const check = this.checkItem(item);
    switch (check.status) {
      case 'empty':
        throw new EmptyItemError();
      case 'control-character':
        throw new ControlCharacterError();
      case 'duplicate':
        throw new DuplicateItemError(check.item);
      case 'accepted':
        this.added.push(check.item);
    }
  }

  /** The existing items followed by the ones added in this session; a roles-list section lists its role file names. */
  currentItems(): string[] {
    const addedRoles = this.roles.map((role) => roleFileName(role.name));
    return [...this.existing, ...this.added, ...addedRoles];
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
    if (trimmed === '') {
      return { status: 'empty' };
    }
    if (CONTROL_CHARACTER.test(trimmed)) {
      return { status: 'control-character' };
    }
    const fileName = roleFileName(trimmed);
    if (fileName === '') {
      return { status: 'unusable' };
    }
    if (this.hasRoleFile(fileName)) {
      return { status: 'duplicate', fileName };
    }
    return { status: 'accepted', name: trimmed, fileName };
  }

  /** Checks a role's goals; empty text is accepted. */
  checkRoleText(text: string): RoleTextCheck {
    const trimmed = text.trim();
    return CONTROL_CHARACTER.test(trimmed)
      ? { status: 'control-character' }
      : { status: 'accepted', text: trimmed };
  }

  /** Checks a role's description; empty text is rejected because every role file carries a description paragraph. */
  checkRoleDescription(text: string): RoleDescriptionCheck {
    const trimmed = text.trim();
    if (trimmed === '') {
      return { status: 'empty' };
    }
    return CONTROL_CHARACTER.test(trimmed)
      ? { status: 'control-character' }
      : { status: 'accepted', text: trimmed };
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
      case 'empty':
        throw new EmptyItemError();
      case 'control-character':
        throw new ControlCharacterError();
      case 'unusable':
        throw new UnusableRoleNameError(name.trim());
      case 'duplicate':
        throw new DuplicateItemError(check.fileName);
      case 'accepted':
        return check.name;
    }
  }

  private acceptedRoleDescription(text: string): string {
    const check = this.checkRoleDescription(text);
    switch (check.status) {
      case 'empty':
        throw new EmptyItemError();
      case 'control-character':
        throw new ControlCharacterError();
      case 'accepted':
        return check.text;
    }
  }

  private acceptedRoleText(text: string): string {
    const check = this.checkRoleText(text);
    if (check.status === 'control-character') {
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
   * Keeps of the options the section was built with those whose value is
   * in values, unless that would keep none, so a later call can bring back
   * an option an earlier one dropped. A single-select section whose
   * selection was dropped selects the first option left.
   */
  keepOptions(values: readonly string[]): void {
    const kept = this.offered.filter((option) => values.includes(option.value));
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
    return this.options.find((option) => option.selected)?.value ?? '';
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
