import process from "node:process";
import { type Readable, type Writable } from "node:stream";

import {
  isCancel,
  log,
  multiselect,
  type Option,
  select,
  text,
} from "@clack/prompts";

import {
  fill,
  type Messages,
  MODEL_STAGES,
  type ModelsSetting,
  type ModelStage,
} from "../config/index.js";
import { sanitize } from "../display/index.js";
import type { Section } from "./section.js";
import type { Wizard, WizardFallback, WizardResult } from "./wizard.js";

/** Where the prompts read from and write to; defaults to the process's stdin and stdout. */
export interface PromptContext {
  readonly input?: NodeJS.ReadableStream;
  readonly output?: NodeJS.WritableStream;
}

export interface SelectChoice<Value> {
  readonly value: Value;
  readonly name: string;
  /**
   * The name with colour codes added, shown instead of name; ignored unless it adds nothing but colour codes to
   * the sanitized name, so no other escape sequence reaches the terminal.
   */
  readonly styled?: string;
}

export interface CheckboxChoice<Value> extends SelectChoice<Value> {
  readonly checked: boolean;
}

/** The prompt functions the wizard uses; @clack/prompts by default, replaceable in tests. */
export interface Prompts {
  select<Value>(
    config: {
      message: string;
      choices: readonly SelectChoice<Value>[];
      default?: Value;
      /** How many options show at once; a longer list scrolls. */
      maxItems?: number;
    },
    context?: PromptContext,
  ): Promise<Value>;
  input(
    config: {
      message: string;
      /** Shown in the empty field and returned when the answer is empty. */
      default?: string;
      validate?: (
        value: string,
      ) => boolean | string | Promise<boolean | string>;
    },
    context?: PromptContext,
  ): Promise<string>;
  checkbox<Value>(
    config: { message: string; choices: readonly CheckboxChoice<Value>[] },
    context?: PromptContext,
  ): Promise<Value[]>;
}

/** Throws the same error the guard recognises as a Ctrl+C cancellation. */
function cancelled(): Error {
  return Object.assign(new Error("cancelled"), { name: "ExitPromptError" });
}

function toClackOptions<Value>(
  choices: readonly SelectChoice<Value>[],
): Option<Value>[] {
  return choices.map((choice) => ({
    value: choice.value,
    label: labelOf(choice),
  })) as Option<Value>[];
}

// eslint-disable-next-line no-control-regex -- matches the colour codes a styled name may add
const COLOUR_CODE = /\u001b\[[\d;]*m/g;

/** The styled name when it is the sanitized name with only colour codes added, else the sanitized name. */
function labelOf<Value>(choice: SelectChoice<Value>): string {
  const name = sanitize(choice.name);
  const { styled } = choice;
  return styled !== undefined && styled.replace(COLOUR_CODE, "") === name ? styled : name;
}

/** Adapts the wizard's boolean|string validator to clack's string|undefined validator. */
function adaptValidate(
  validate:
    | ((value: string) => boolean | string | Promise<boolean | string>)
    | undefined,
): ((value: string | undefined) => Promise<string | undefined>) | undefined {
  if (validate === undefined) {
    return undefined;
  }
  return async (value: string | undefined) => {
    if (value === undefined) {
      return undefined;
    }
    const verdict = await validate(value);
    if (verdict === true) {
      return undefined;
    }
    return typeof verdict === "string" ? verdict : "Invalid input";
  };
}

function streams(context: PromptContext | undefined): {
  input?: Readable;
  output?: Writable;
} {
  return {
    input: context?.input as Readable | undefined,
    output: context?.output as Writable | undefined,
  };
}

export const clackPrompts: Prompts = {
  async select<Value>(
    config: {
      message: string;
      choices: readonly SelectChoice<Value>[];
      default?: Value;
      maxItems?: number;
    },
    context?: PromptContext,
  ): Promise<Value> {
    const result = await select({
      message: sanitize(config.message),
      options: toClackOptions(config.choices),
      initialValue: config.default,
      maxItems: config.maxItems,
      ...streams(context),
    });
    if (isCancel(result)) {
      throw cancelled();
    }
    return result;
  },

  async input(
    config: {
      message: string;
      default?: string;
      validate?: (
        value: string,
      ) => boolean | string | Promise<boolean | string>;
    },
    context?: PromptContext,
  ): Promise<string> {
    const shownDefault =
      config.default === undefined ? undefined : sanitize(config.default);
    const result = await text({
      message: sanitize(config.message),
      placeholder: shownDefault,
      defaultValue: config.default,
      validate: adaptValidate(config.validate),
      ...streams(context),
    });
    if (isCancel(result)) {
      throw cancelled();
    }
    return result;
  },

  async checkbox<Value>(
    config: { message: string; choices: readonly CheckboxChoice<Value>[] },
    context?: PromptContext,
  ): Promise<Value[]> {
    const result = await multiselect({
      message: sanitize(config.message),
      options: config.choices.map((choice) => ({
        value: choice.value,
        label: sanitize(choice.name),
      })) as Option<Value>[],
      initialValues: config.choices
        .filter((choice) => choice.checked)
        .map((choice) => choice.value),
      ...streams(context),
    });
    if (isCancel(result)) {
      throw cancelled();
    }
    return result;
  },
};

// No wizard.json message exists for this rejection.
const CONTROL_CHARACTER_MESSAGE =
  "Remove the control characters from the item.";
const ITEM_INDENT = "  ";

export interface RunOptions {
  readonly messages: Messages;
  /** Used when the wizard has no agent, pull-request or language section. */
  readonly fallback: WizardFallback;
  readonly prompts?: Prompts;
  readonly context?: PromptContext;
}

/**
 * Asks one prompt per section in wizard.json order, leaving out the
 * sections that do not apply to the choices made so far, and returns what
 * was chosen. A models-list section directly followed by an effort-list
 * section is asked interleaved instead — per stage the model, then that
 * stage's effort(s) — while both sections keep their own step. Nothing is
 * written; Ctrl+C rejects with an ExitPromptError, which is passed on
 * unchanged.
 */
export async function runWizard(
  wizard: Wizard,
  options: RunOptions,
): Promise<WizardResult> {
  const session = new PromptSession(
    options.messages,
    options.prompts ?? clackPrompts,
    options.context ?? {},
  );
  let step = 0;
  const total = wizard.askedSections().length;
  const sections = wizard.sections;
  for (let index = 0; index < sections.length; index += 1) {
    const section = sections[index];
    wizard.narrow(section);
    wizard.applySelectedAgent(section);
    if (wizard.isSkipped(section)) {
      continue;
    }
    const next = sections.at(index + 1);
    if (
      next !== undefined &&
      section.isModelsList() &&
      next.isEffortList() &&
      !wizard.isSkipped(next)
    ) {
      wizard.narrow(next);
      wizard.applySelectedAgent(next);
      step += 1;
      await session.askModelsWithEffort(section, next, step, total);
      step += 1;
      index += 1;
      continue;
    }
    step += 1;
    await session.ask(section, step, total);
  }
  return wizard.result(options.fallback);
}

class PromptSession {
  private readonly output: Writable;

  constructor(
    private readonly messages: Messages,
    private readonly prompts: Prompts,
    private readonly context: PromptContext,
  ) {
    this.output = (context.output ?? process.stdout) as Writable;
  }

  async ask(section: Section, step: number, total: number): Promise<void> {
    this.printHeading(section, step, total);
    if (section.isSingleSelect()) {
      await this.askSingleSelect(section);
    } else if (section.isMultiselect() || section.isAgentsMultiselect()) {
      await this.askCheckbox(section);
    } else if (section.isRolesList()) {
      await this.askRoles(section);
    } else if (section.isModelsList()) {
      await this.askModels(section);
    } else if (section.isEffortList()) {
      await this.askEffort(section);
    } else {
      await this.askItems(section);
    }
  }

  /** Selects the chosen value; a value that is not one of the section's options leaves the selection unchanged. A sole option is selected without asking. */
  private async askSingleSelect(section: Section): Promise<void> {
    const [only, ...others] = section.options;
    if (only !== undefined && others.length === 0) {
      section.setSelected([only.value]);
      log.message(
        sanitize(fill(this.messages.onlyOption, { option: only.label })),
        { output: this.output },
      );
      return;
    }
    const choices = section.options.map((option) => ({
      value: option.value,
      name: sanitize(option.label),
    }));
    const value = await this.prompts.select(
      {
        message: sanitize(section.title),
        choices,
        default: section.selectedValue(),
      },
      this.context,
    );
    section.setSelected([value]);
  }

  private async askCheckbox(section: Section): Promise<void> {
    const choices = section.options.map((option) => ({
      value: option.value,
      name: sanitize(option.label),
      checked: option.selected,
    }));
    const selected = await this.prompts.checkbox(
      { message: sanitize(section.title), choices },
      this.context,
    );
    section.setSelected(selected);
  }

  /** Asks for items until an empty submit; duplicates and control characters are rejected in the prompt. */
  private async askItems(section: Section): Promise<void> {
    this.printItems(section.existing, this.messages.emptySubmit);
    const validate = (value: string): boolean | string =>
      this.validateItem(section, value);
    for (;;) {
      const value = await this.prompts.input(
        { message: sanitize(section.title), validate },
        this.context,
      );
      if (section.checkItem(value).status === "empty") {
        return;
      }
      section.add(value);
    }
  }

  /**
   * Asks a models-list section and the effort-list section right after it
   * interleaved, one stage at a time: the stage's model, then that stage's
   * effort, then — when the stage's model differs from the overnight
   * agent's default — the effort for that model. Both sections keep their
   * step headings. After each model answer the effort section sees the
   * models resolved so far, so a custom model typed for the stage gets its
   * effort question within the same stage.
   */
  async askModelsWithEffort(
    modelsSection: Section,
    effortSection: Section,
    step: number,
    total: number,
  ): Promise<void> {
    this.printHeading(modelsSection, step, total);
    this.printHeading(effortSection, step + 1, total);
    log.message(sanitize(this.messages.modelsKeepHint), {
      output: this.output,
    });
    log.message(sanitize(this.messages.effortKeepHint), {
      output: this.output,
    });
    for (const stage of MODEL_STAGES) {
      await this.askModel(modelsSection, stage);
      effortSection.useModels(this.currentModels(modelsSection));
      await this.askStageEffort(effortSection, stage);
    }
  }

  /** The model of every stage shown as current in the models-list section. */
  private currentModels(modelsSection: Section): ModelsSetting {
    const models: ModelsSetting = {};
    for (const stage of MODEL_STAGES) {
      models[stage] = modelsSection.currentModel(stage);
    }
    return models;
  }

  /** Asks one model per stage showing the current one; an empty answer keeps it, any other name is taken unchecked. */
  private async askModels(section: Section): Promise<void> {
    log.message(sanitize(this.messages.modelsKeepHint), {
      output: this.output,
    });
    for (const stage of MODEL_STAGES) {
      await this.askModel(section, stage);
    }
  }

  /** Asks the model of one stage showing the current one; an empty answer keeps it, any other name is taken unchecked. */
  private async askModel(section: Section, stage: ModelStage): Promise<void> {
    const model = await this.prompts.input(
      {
        message: sanitize(fill(this.messages.modelPrompt, { stage })),
        default: section.currentModel(stage),
      },
      this.context,
    );
    section.setModel(stage, model);
  }

  /**
   * Asks per stage its effort, then the effort of the stage's model when
   * that model differs from the overnight agent's default. A stage
   * without a resolved model or with the default one asks only its own
   * effort, so the default setup asks one question per stage.
   */
  private async askEffort(section: Section): Promise<void> {
    log.message(sanitize(this.messages.effortKeepHint), {
      output: this.output,
    });
    for (const stage of MODEL_STAGES) {
      await this.askStageEffort(section, stage);
    }
  }

  /**
   * Asks one stage's effort, then the effort of the stage's resolved model
   * when that model differs from the overnight agent's default, each
   * showing the current one; an empty answer keeps it and any other level
   * is taken unchecked, as valid levels differ per agent and model.
   */
  private async askStageEffort(
    section: Section,
    stage: ModelStage,
  ): Promise<void> {
    const effort = await this.prompts.input(
      {
        message: sanitize(fill(this.messages.effortPrompt, { stage })),
        default: section.currentEffort(stage),
      },
      this.context,
    );
    section.setEffort(stage, effort);
    const model = section.customModel(stage);
    if (model === "") {
      return;
    }
    const modelEffort = await this.prompts.input(
      {
        message: sanitize(
          fill(this.messages.modelEffortPrompt, { stage, model }),
        ),
        default: section.currentModelEffort(stage),
      },
      this.context,
    );
    section.setModelEffort(stage, modelEffort);
  }

  /**
   * Asks name, then description, then goals per role until an empty name;
   * unusable or duplicate names, an empty description and control
   * characters are rejected in the prompt; empty goals are accepted.
   */
  private async askRoles(section: Section): Promise<void> {
    this.printItems(section.existing, this.messages.roleEmptySubmit);
    const validateName = (value: string): boolean | string =>
      this.validateRoleName(section, value);
    const validateDescription = (value: string): boolean | string =>
      this.validateRoleDescription(section, value);
    const validateGoals = (value: string): boolean | string =>
      this.validateRoleGoals(section, value);
    for (;;) {
      const name = await this.prompts.input(
        { message: sanitize(this.messages.roleName), validate: validateName },
        this.context,
      );
      if (section.checkRoleName(name).status === "empty") {
        return;
      }
      const description = await this.askRoleText(
        this.messages.roleDescription,
        name,
        validateDescription,
      );
      const goals = await this.askRoleText(
        this.messages.roleGoals,
        name,
        validateGoals,
      );
      section.addRole({ name, description, goals });
    }
  }

  private async askRoleText(
    template: string,
    name: string,
    validate: (value: string) => boolean | string,
  ): Promise<string> {
    const message = fill(template, { role: sanitize(name.trim()) });
    return this.prompts.input(
      { message: sanitize(message), validate },
      this.context,
    );
  }

  private validateRoleDescription(
    section: Section,
    value: string,
  ): boolean | string {
    const check = section.checkRoleDescription(value);
    switch (check.status) {
      case "empty":
        return this.messages.roleDescriptionEmpty;
      case "control-character":
        return CONTROL_CHARACTER_MESSAGE;
      default:
        return true;
    }
  }

  /** Goals stay optional: only control characters are rejected. */
  private validateRoleGoals(section: Section, value: string): boolean | string {
    return section.checkRoleText(value).status === "control-character"
      ? CONTROL_CHARACTER_MESSAGE
      : true;
  }

  private validateRoleName(section: Section, value: string): boolean | string {
    const check = section.checkRoleName(value);
    switch (check.status) {
      case "duplicate":
        return fill(this.messages.duplicateRole, {
          file: sanitize(`${section.dir.name}/${check.fileName}`),
        });
      case "unusable":
        return this.messages.roleNameUnusable;
      case "control-character":
        return CONTROL_CHARACTER_MESSAGE;
      default:
        return true;
    }
  }

  private validateItem(section: Section, value: string): boolean | string {
    const check = section.checkItem(value);
    switch (check.status) {
      case "duplicate":
        return fill(this.messages.duplicateItem, {
          item: sanitize(check.item),
        });
      case "control-character":
        return CONTROL_CHARACTER_MESSAGE;
      default:
        return true;
    }
  }

  private printHeading(section: Section, step: number, total: number): void {
    log.message("", { output: this.output });
    log.step(`${step}/${total} ${sanitize(section.title)}`, {
      output: this.output,
    });
    log.message(sanitize(section.description), { output: this.output });
  }

  private printItems(items: readonly string[], hint: string): void {
    if (items.length === 0) {
      log.message(sanitize(this.messages.noItems), { output: this.output });
    } else {
      log.message(sanitize(this.messages.currentItems), {
        output: this.output,
      });
      items.forEach((item) =>
        log.message(ITEM_INDENT + sanitize(item), { output: this.output }),
      );
    }
    log.message(sanitize(hint), { output: this.output });
  }
}
