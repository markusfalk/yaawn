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
  type ModelStage,
} from "../config/index.js";
import { promptCancelled, sanitize } from "../display/index.js";
import type { Section } from "./section.js";
import type {
  Wizard,
  WizardFallback,
  WizardGroup,
  WizardResult,
} from "./wizard.js";

/** The section being asked and the groups of its wizard — only those with an asked step; lets a full-screen prompt show where the step stands. */
export interface PromptStep {
  readonly section: Section;
  readonly groups: readonly WizardGroup[];
  /** Lines shown above the prompt's question, such as the current items of a list; a frame too tall for the screen shortens them. The inline prompts log them instead. */
  readonly notes?: readonly string[];
  /** How to answer the prompt, such as how to finish a list; shown below the notes and never shortened. The inline prompts log them instead. */
  readonly hints?: readonly string[];
}

/** Where the prompts read from and write to; defaults to the process's stdin and stdout. runWizard adds the step being asked. */
export interface PromptContext {
  readonly input?: NodeJS.ReadableStream;
  readonly output?: NodeJS.WritableStream;
  readonly step?: PromptStep;
}

export interface SelectChoice<Value> {
  readonly value: Value;
  readonly name: string;
  /**
   * The name with colour codes added, which an implementation may show instead of name; ignored unless it adds
   * nothing but colour codes to the sanitized name, so no other escape sequence reaches the terminal.
   */
  readonly styled?: string;
}

export interface CheckboxChoice<Value> extends SelectChoice<Value> {
  readonly checked: boolean;
  /** Shown with the choice while it is focused. */
  readonly hint?: string;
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
    config: {
      message: string;
      choices: readonly CheckboxChoice<Value>[];
      /** Whether at least one choice must be checked; true when omitted. */
      required?: boolean;
    },
    context?: PromptContext,
  ): Promise<Value[]>;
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

/** The warning for a validator that rejects without a text of its own. */
export const INVALID_INPUT_MESSAGE = "Invalid input";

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
    return typeof verdict === "string" ? verdict : INVALID_INPUT_MESSAGE;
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
      throw promptCancelled();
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
      throw promptCancelled();
    }
    return result;
  },

  async checkbox<Value>(
    config: {
      message: string;
      choices: readonly CheckboxChoice<Value>[];
      required?: boolean;
    },
    context?: PromptContext,
  ): Promise<Value[]> {
    const result = await multiselect({
      message: sanitize(config.message),
      options: config.choices.map((choice) => ({
        value: choice.value,
        label: sanitize(choice.name),
        ...(choice.hint === undefined ? {} : { hint: sanitize(choice.hint) }),
      })) as Option<Value>[],
      required: config.required ?? true,
      initialValues: config.choices
        .filter((choice) => choice.checked)
        .map((choice) => choice.value),
      ...streams(context),
    });
    if (isCancel(result)) {
      throw promptCancelled();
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
  /** Used when the wizard has no agents, pull-request or language section. */
  readonly fallback: WizardFallback;
  readonly prompts?: Prompts;
  readonly context?: PromptContext;
}

/**
 * Thrown by a prompt to leave the asked group for target, the group before
 * or after it; runWizard then goes on with the target's first section.
 */
export class GroupJump extends Error {
  constructor(readonly target: WizardGroup) {
    super(`Jump to the group ${target.title}`);
    this.name = "GroupJump";
  }
}

/**
 * Answers every prompt unchanged, as enter would with no other key pressed:
 * a select its default, else its first choice; a checkbox its checked
 * choices; a text input its default, else the empty text.
 */
export const keptAnswers: Prompts = {
  async select<Value>(config: {
    choices: readonly SelectChoice<Value>[];
    default?: Value;
  }): Promise<Value> {
    const kept =
      config.choices.find((choice) => choice.value === config.default) ??
      config.choices[0];
    if (kept === undefined) {
      throw new Error("A select without choices has no answer to keep.");
    }
    return kept.value;
  },

  async checkbox<Value>(config: {
    choices: readonly CheckboxChoice<Value>[];
  }): Promise<Value[]> {
    return config.choices
      .filter((choice) => choice.checked)
      .map((choice) => choice.value);
  },

  async input(config: { default?: string }): Promise<string> {
    return config.default ?? "";
  },
};

/**
 * Asks one prompt per section in wizard.json order and returns what was
 * chosen; the stage-choices section offers only the agents checked
 * before it. Every prompt's context names the section being asked and the
 * wizard's groups. A GroupJump goes on with the first section of its target
 * group: a jump back asks that group's sections again with their answers
 * kept, a jump ahead keeps the answers of the sections it passes, as if each
 * was submitted unchanged. Nothing is written; Ctrl+C rejects with an
 * ExitPromptError, which is passed on unchanged.
 */
export async function runWizard(
  wizard: Wizard,
  options: RunOptions,
): Promise<WizardResult> {
  const asker = new SectionAsker(wizard, options);
  let index = 0;
  while (index < wizard.length) {
    index = await asker.askAt(index);
  }
  return wizard.result(options.fallback);
}

/** Asks the wizard's sections one at a time, with the prompts the run was given or with keptAnswers. */
class SectionAsker {
  private readonly prompts: Prompts;
  private readonly context: PromptContext;

  constructor(
    private readonly wizard: Wizard,
    private readonly options: RunOptions,
  ) {
    this.prompts = options.prompts ?? clackPrompts;
    this.context = options.context ?? {};
  }

  /** Asks the section at index and returns the index of the section to ask next. */
  async askAt(index: number): Promise<number> {
    try {
      await this.ask(index, this.prompts);
      return index + 1;
    } catch (error) {
      if (!(error instanceof GroupJump)) {
        throw error;
      }
      return this.jump(index, error.target);
    }
  }

  /**
   * Keeps the answers from index up to target's first section when it lies
   * ahead, and returns that section's index; a target with no section of
   * the wizard asks the section at index again.
   */
  private async jump(index: number, target: WizardGroup): Promise<number> {
    const first = this.wizard.sections.findIndex((section) =>
      target.sections.includes(section),
    );
    const targetIndex = first < 0 ? index : first;
    for (let passed = index; passed < targetIndex; passed += 1) {
      await this.ask(passed, keptAnswers);
    }
    return targetIndex;
  }

  private async ask(index: number, prompts: Prompts): Promise<void> {
    const section = this.wizard.sections[index];
    if (section === undefined) {
      return;
    }
    this.wizard.narrow(section);
    const session = new PromptSession(this.options.messages, prompts, {
      ...this.context,
      step: { section, groups: this.wizard.groups },
    });
    await session.ask(section, index + 1, this.wizard.length);
  }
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
    this.printNote(section);
    if (section.isSingleSelect()) {
      await this.askSingleSelect(section);
    } else if (section.isMultiselect() || section.isAgentsMultiselect()) {
      await this.askCheckbox(section);
    } else if (section.isOptionsMultiselect()) {
      await this.askOptions(section);
    } else if (section.isNumber()) {
      await this.askNumber(section);
    } else if (section.isRolesList()) {
      await this.askRoles(section);
    } else if (section.isStageChoices()) {
      await this.askStageChoices(section);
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

  /** Asks which options to check, each shown with its hint; checking none is a valid answer. */
  private async askOptions(section: Section): Promise<void> {
    const choices = section.options.map((option) => ({
      value: option.value,
      name: sanitize(option.label),
      hint: sanitize(option.hint ?? ""),
      checked: option.selected,
    }));
    const selected = await this.prompts.checkbox(
      { message: sanitize(section.title), choices, required: false },
      this.context,
    );
    section.setSelected(selected);
  }

  /** Asks for a whole number from 1 showing the current one; an empty answer keeps it, anything else is refused in the prompt. */
  private async askNumber(section: Section): Promise<void> {
    const typed = await this.prompts.input(
      {
        message: sanitize(section.title),
        default: String(section.currentNumber()),
        validate: (value) =>
          section.checkNumber(value).status === "invalid"
            ? this.messages.numberInvalid
            : true,
      },
      this.context,
    );
    section.setNumber(typed);
  }

  /** Asks for items until an empty submit; duplicates and control characters are rejected in the prompt. */
  private async askItems(section: Section): Promise<void> {
    const hints = [sanitize(this.messages.emptySubmit)];
    this.printLines([...this.itemLines(section), ...hints]);
    const validate = (value: string): boolean | string =>
      this.validateItem(section, value);
    for (;;) {
      const value = await this.prompts.input(
        { message: sanitize(section.title), validate },
        this.withStepLines({ notes: this.itemLines(section), hints }),
      );
      if (section.checkItem(value).status === "empty") {
        return;
      }
      section.add(value);
    }
  }

  /**
   * Asks per stage in MODEL_STAGES order its agent, then the model of that
   * agent, then — when the agent takes one — the stage's thinking effort.
   * Every stage asks its agent, even with a sole agent option. Models are asked only with default models, efforts only with
   * default efforts. The agent prompts show the keep hints as notes; the model and effort prompts each keep their own
   * keep hint on screen.
   */
  private async askStageChoices(section: Section): Promise<void> {
    const keepHints = this.stageHints(section);
    this.printLines(keepHints);
    const agentContext = this.withStepLines({ notes: keepHints });
    const modelContext = this.withStepLines({
      hints: [sanitize(this.messages.modelsKeepHint)],
    });
    const effortContext = this.withStepLines({
      hints: [sanitize(this.messages.effortKeepHint)],
    });
    for (const stage of MODEL_STAGES) {
      await this.askStageAgent(section, stage, agentContext);
      if (section.asksModels()) {
        await this.askModel(section, stage, modelContext);
      }
      if (section.asksEffort(stage)) {
        await this.askStageEffort(section, stage, effortContext);
      }
    }
  }

  /** The keep hints for models and efforts, each only when the section asks it; logged before the stage questions and shown as their notes. */
  private stageHints(section: Section): string[] {
    const models = section.asksModels() ? [this.messages.modelsKeepHint] : [];
    const effort = section.hasEffort() ? [this.messages.effortKeepHint] : [];
    return [...models, ...effort].map((hint) => sanitize(hint));
  }

  /** Asks the agent of one stage among the options, preselecting the one chosen in this run, else the saved one, when it is offered; a value that is not an option leaves the stage unchanged. */
  private async askStageAgent(
    section: Section,
    stage: ModelStage,
    context: PromptContext,
  ): Promise<void> {
    const preselected = section.stageAgent(stage);
    const agent = await this.prompts.select(
      {
        message: sanitize(fill(this.messages.stageAgentPrompt, { stage })),
        choices: section.options.map((option) => ({
          value: option.value,
          name: sanitize(option.label),
        })),
        ...(preselected === undefined ? {} : { default: preselected }),
      },
      context,
    );
    section.setStageAgent(stage, agent);
  }

  /** Asks the model of one stage showing the current one; an empty answer keeps it, any other name is taken unchecked. */
  private async askModel(
    section: Section,
    stage: ModelStage,
    context: PromptContext,
  ): Promise<void> {
    const model = await this.prompts.input(
      {
        message: sanitize(fill(this.messages.modelPrompt, { stage })),
        default: section.currentModel(stage),
      },
      context,
    );
    section.setModel(stage, model);
  }

  /**
   * Asks one stage's effort showing the current one; an empty answer keeps
   * it and any other level is taken unchecked, as valid levels differ per
   * agent and model.
   */
  private async askStageEffort(
    section: Section,
    stage: ModelStage,
    context: PromptContext,
  ): Promise<void> {
    const effort = await this.prompts.input(
      {
        message: sanitize(fill(this.messages.effortPrompt, { stage })),
        default: section.currentEffort(stage),
      },
      context,
    );
    section.setEffort(stage, effort);
  }

  /**
   * Asks name, then description, then goals per role until an empty name;
   * unusable or duplicate names, an empty description and control
   * characters are rejected in the prompt; empty goals are accepted.
   */
  private async askRoles(section: Section): Promise<void> {
    const hints = [sanitize(this.messages.roleEmptySubmit)];
    this.printLines([...this.itemLines(section), ...hints]);
    const validateName = (value: string): boolean | string =>
      this.validateRoleName(section, value);
    const validateDescription = (value: string): boolean | string =>
      this.validateRoleDescription(section, value);
    const validateGoals = (value: string): boolean | string =>
      this.validateRoleGoals(section, value);
    for (;;) {
      const name = await this.prompts.input(
        { message: sanitize(this.messages.roleName), validate: validateName },
        this.withStepLines({ notes: this.itemLines(section), hints }),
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

  /** Prints the section's note, if any, right above its question. */
  private printNote(section: Section): void {
    if (section.note !== "") {
      log.warn(sanitize(section.note), { output: this.output });
    }
  }

  /** The section's current items under their heading, or the no-items text; logged before the first prompt and shown as each prompt's notes. */
  private itemLines(section: Section): string[] {
    const items = section.currentItems();
    return items.length === 0
      ? [sanitize(this.messages.noItems)]
      : [
          sanitize(this.messages.currentItems),
          ...items.map((item) => ITEM_INDENT + sanitize(item)),
        ];
  }

  private printLines(lines: readonly string[]): void {
    lines.forEach((line) => log.message(line, { output: this.output }));
  }

  /** The session's context with notes, then hints, shown above the prompt's question; a missing kind shows none. */
  private withStepLines({
    notes = [],
    hints = [],
  }: {
    readonly notes?: readonly string[];
    readonly hints?: readonly string[];
  }): PromptContext {
    const { step } = this.context;
    return step === undefined
      ? this.context
      : { ...this.context, step: { ...step, notes, hints } };
  }
}
