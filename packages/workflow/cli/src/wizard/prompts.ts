import process from "node:process";

import { checkbox, input, select } from "@inquirer/prompts";

import { type Agent, fill, isAgent, type Messages } from "../config/index.js";
import { sanitize } from "../display/index.js";
import type { Section } from "./section.js";
import type { Wizard, WizardResult } from "./wizard.js";

/** Where the prompts read from and write to; defaults to the process's stdin and stdout. */
export interface PromptContext {
  readonly input?: NodeJS.ReadableStream;
  readonly output?: NodeJS.WritableStream;
}

export interface SelectChoice<Value> {
  readonly value: Value;
  readonly name: string;
}

export interface CheckboxChoice<Value> extends SelectChoice<Value> {
  readonly checked: boolean;
}

/** The prompt functions the wizard uses; @inquirer/prompts by default, replaceable in tests. */
export interface Prompts {
  select<Value>(
    config: { message: string; choices: readonly SelectChoice<Value>[]; default?: Value },
    context?: PromptContext,
  ): Promise<Value>;
  input(
    config: { message: string; validate?: (value: string) => boolean | string | Promise<boolean | string> },
    context?: PromptContext,
  ): Promise<string>;
  checkbox<Value>(
    config: { message: string; choices: readonly CheckboxChoice<Value>[] },
    context?: PromptContext,
  ): Promise<Value[]>;
}

export const inquirerPrompts: Prompts = { select, input, checkbox };

// No wizard.json message exists for this rejection.
const CONTROL_CHARACTER_MESSAGE = "Remove the control characters from the item.";
const ITEM_INDENT = "  ";

export interface RunOptions {
  readonly messages: Messages;
  /** Used when the wizard has no agent or language section. */
  readonly fallback: { readonly agent: Agent; readonly languages: readonly string[] };
  readonly prompts?: Prompts;
  readonly context?: PromptContext;
}

/**
 * Asks one prompt per section in wizard.json order and returns what was
 * chosen. Nothing is written; Ctrl+C rejects with inquirer's
 * ExitPromptError, which is passed on unchanged.
 */
export async function runWizard(wizard: Wizard, options: RunOptions): Promise<WizardResult> {
  const session = new PromptSession(options.messages, options.prompts ?? inquirerPrompts, options.context ?? {});
  for (const section of wizard.sections) {
    await session.ask(section);
  }
  return wizard.result(options.fallback);
}

class PromptSession {
  constructor(
    private readonly messages: Messages,
    private readonly prompts: Prompts,
    private readonly context: PromptContext,
  ) {}

  async ask(section: Section): Promise<void> {
    this.printHeading(section);
    if (section.isSingleSelect()) {
      await this.askAgent(section);
    } else if (section.isMultiselect()) {
      await this.askLanguages(section);
    } else {
      await this.askItems(section);
    }
  }

  private async askAgent(section: Section): Promise<void> {
    const choices = section.options.map((option) => ({ value: option.value, name: sanitize(option.label) }));
    const agent = await this.prompts.select(
      { message: sanitize(section.title), choices, default: section.selectedValue() },
      this.context,
    );
    if (isAgent(agent)) {
      section.setSelected([agent]);
    }
  }

  private async askLanguages(section: Section): Promise<void> {
    const choices = section.options.map((option) => ({
      value: option.value,
      name: sanitize(option.label),
      checked: option.selected,
    }));
    const selected = await this.prompts.checkbox({ message: sanitize(section.title), choices }, this.context);
    section.setSelected(selected);
  }

  /** Asks for items until an empty submit; duplicates and control characters are rejected in the prompt. */
  private async askItems(section: Section): Promise<void> {
    this.printItems(section.existing);
    const validate = (value: string): boolean | string => this.validateItem(section, value);
    for (;;) {
      const value = await this.prompts.input({ message: sanitize(section.title), validate }, this.context);
      if (section.checkItem(value).status === "empty") {
        return;
      }
      section.add(value);
    }
  }

  private validateItem(section: Section, value: string): boolean | string {
    const check = section.checkItem(value);
    switch (check.status) {
      case "duplicate":
        return fill(this.messages.duplicateItem, { item: sanitize(check.item) });
      case "control-character":
        return CONTROL_CHARACTER_MESSAGE;
      default:
        return true;
    }
  }

  private printHeading(section: Section): void {
    this.println("");
    this.println(section.title);
    this.println(section.description);
  }

  private printItems(items: readonly string[]): void {
    if (items.length === 0) {
      this.println(this.messages.noItems);
    } else {
      this.println(this.messages.currentItems);
      items.forEach((item) => this.println(ITEM_INDENT + item));
    }
    this.println(this.messages.emptySubmit);
  }

  private println(text: string): void {
    (this.context.output ?? process.stdout).write(`${sanitize(text)}\n`);
  }
}
