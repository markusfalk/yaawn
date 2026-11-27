import { fill, type Messages } from "../config/index.js";
import {
  type BreadcrumbGroup,
  type ContentLine,
  type Key,
  promptCancelled,
  type Screen,
} from "../display/index.js";
import {
  type CheckboxChoice,
  GroupJump,
  INVALID_INPUT_MESSAGE,
  type PromptContext,
  type Prompts,
  type PromptStep,
  type SelectChoice,
} from "./prompts.js";
import type { Section } from "./section.js";
import type { WizardGroup } from "./wizard.js";

const POINTER = "›";
/** Spaces in front of every choice; a terminal without colour marks the focused one in them. */
const CHOICE_INDENT = 2;
const CHECKED = "◼";
const UNCHECKED = "◻";
/** A select's radio buttons: filled in front of the focused choice, the one enter picks; single-width geometric shapes like the boxes. */
const RADIO_ON = "●";
const RADIO_OFF = "○";
/** In front of the typed text; the terminal cursor shows where the next key types. */
const INPUT_PREFIX = `${POINTER} `;
const LIST_INDENT = 2;
/** How many choices show at once when a prompt names no maxItems; a longer list scrolls with the cursor. */
const DEFAULT_MAX_ITEMS = 8;
const PRINTABLE = /^\P{Cc}+$/u;

/** Where the asked section stands: its group, the group's place among all groups and the section's place in its group. */
interface Position {
  readonly group: WizardGroup;
  readonly groupIndex: number;
  readonly stepIndex: number;
}

/** The parts of a frame that stay the same while one prompt is asked. */
interface Frame {
  readonly breadcrumb: readonly BreadcrumbGroup[];
  readonly head: readonly ContentLine[];
}

/** The characters typed into a text input and the caret: how many of them stand before the terminal cursor. */
interface TypedText {
  readonly characters: readonly string[];
  readonly caret: number;
}

/** What a key did: settled the prompt with a value, or left it open to redraw. */
type Outcome<Value> = { readonly value: Value } | undefined;

/** What a prompt does with a key: settle it now, later, or leave it open. */
type KeyHandler<Value> = (key: Key) => Outcome<Value> | Promise<Outcome<Value>>;

/** A prompt kind's help bars: alone outside the wizard or in a wizard of one group, inGroups in a wizard step that can switch groups. */
interface HelpTexts {
  readonly alone: string;
  readonly inGroups: string;
}

/** The keys that leave a wizard step's group, by key name, with the offset of the group they jump to. */
const GROUP_KEYS: ReadonlyMap<string, number> = new Map([
  ["left", -1],
  ["right", 1],
]);

/**
 * The wizard's prompts drawn in the full-screen shell: every prompt redraws
 * the whole frame with the breadcrumb of the groups, the group opening on the
 * first prompt of a group's first step, the step heading with its per-group
 * counter, the section's question, its notes and hints, the prompt itself
 * and the help bar for its kind. A long choice list shows a window that
 * follows the cursor and counts the choices hidden above and below it.
 * Every choice shows its plain name: SelectChoice.styled is ignored, so no
 * escape sequence from a caller reaches the screen. A focused checkbox
 * choice shows its hint on its own line below the choice. A text input
 * shows the terminal cursor where the next key types, so screen magnifiers
 * and screen readers follow the input; choice prompts hide it. Left, right,
 * home and end move that cursor, typing inserts at it, backspace removes the
 * character before it and delete the one after it. Space and enter both
 * submit the focused choice of a select.
 * In a wizard step, left and right reject the prompt with a GroupJump to the
 * group before or after the step's group, if there is one; a text input
 * takes them that way only while nothing is typed.
 * The breadcrumb's group titles start as the given groups and become the
 * asked groups of the wizard once its first prompt arrives; a prompt asked
 * outside the wizard shows them all as upcoming, and groupTitles hands them
 * to the frames drawn around the prompts.
 * The screen must be entered while a prompt runs; ctrl+c rejects with the
 * cancellation error the installer recognises.
 */
export class ScreenPrompts implements Prompts {
  private askedSection: Section | undefined;
  private titles: readonly string[];

  constructor(
    private readonly screen: Screen,
    private readonly messages: Messages,
    groups: readonly string[] = [],
  ) {
    this.titles = groups;
  }

  /** The titles of the groups the breadcrumb shows, in order: the given groups until a wizard prompt arrives, then the wizard's asked groups. */
  get groupTitles(): readonly string[] {
    return this.titles;
  }

  select<Value>(
    config: {
      message: string;
      choices: readonly SelectChoice<Value>[];
      default?: Value;
      maxItems?: number;
    },
    context?: PromptContext,
  ): Promise<Value> {
    const { choices } = config;
    let cursor = Math.max(0, choices.findIndex((choice) => choice.value === config.default));
    const body = (): ContentLine[] => [
      ...listHeadingLines(config.message),
      ...this.windowLines(choices, cursor, config.maxItems ?? DEFAULT_MAX_ITEMS, (choice, index) => [
        radioLine(choice.name, index === cursor),
      ]),
    ];
    const handle: KeyHandler<Value> = (key) => {
      cursor = moved(cursor, key, choices.length);
      const chosen = choices[cursor];
      const picked = isSubmit(key) || key.name === "space";
      return picked && chosen !== undefined ? { value: chosen.value } : undefined;
    };
    return this.interact<Value>(context, body, this.choicesHelp, withGroupJumps(context?.step, handle));
  }

  checkbox<Value>(
    config: {
      message: string;
      choices: readonly CheckboxChoice<Value>[];
      required?: boolean;
    },
    context?: PromptContext,
  ): Promise<Value[]> {
    const { choices } = config;
    const checked = choices.map((choice) => choice.checked);
    let cursor = 0;
    let warning = "";
    const body = (): ContentLine[] => [
      ...listHeadingLines(config.message),
      ...this.windowLines(choices, cursor, DEFAULT_MAX_ITEMS, (choice, index) =>
        checkboxLines(choice, checked[index] === true, index === cursor),
      ),
      ...warningLines(warning),
    ];
    const handle: KeyHandler<Value[]> = (key) => {
      cursor = moved(cursor, key, choices.length);
      if (key.name === "space") {
        checked[cursor] = checked[cursor] !== true;
      }
      if (!isSubmit(key)) {
        return undefined;
      }
      const values = choices.filter((_, index) => checked[index] === true).map((choice) => choice.value);
      const missing = (config.required ?? true) && values.length === 0;
      warning = missing ? this.messages.noneSelected : "";
      return missing ? undefined : { value: values };
    };
    return this.interact<Value[]>(context, body, this.choicesHelp, withGroupJumps(context?.step, handle));
  }

  input(
    config: {
      message: string;
      default?: string;
      validate?: (value: string) => boolean | string | Promise<boolean | string>;
    },
    context?: PromptContext,
  ): Promise<string> {
    let typed: TypedText = { characters: [], caret: 0 };
    let warning = "";
    const body = (): ContentLine[] => [
      { text: config.message, style: "heading" },
      typedLine(typed, config.default),
      ...warningLines(warning),
    ];
    /** Validates the typed text; an empty answer submits the default. */
    const submit = async (): Promise<Outcome<string>> => {
      const answer = typed.characters.join("");
      const verdict = (await config.validate?.(answer)) ?? true;
      warning = verdict === true ? "" : typeof verdict === "string" ? verdict : INVALID_INPUT_MESSAGE;
      return verdict === true ? { value: answer === "" ? (config.default ?? "") : answer } : undefined;
    };
    const handle: KeyHandler<string> = (key) => {
      if (isSubmit(key)) {
        return submit();
      }
      typed = edited(typed, key);
      return undefined;
    };
    const textHelp = { alone: this.messages.screenHelpText, inGroups: this.messages.screenHelpGroupText };
    const nothingTyped = (): boolean => typed.characters.length === 0;
    return this.interact<string>(context, body, textHelp, withGroupJumps(context?.step, handle, nothingTyped));
  }

  private get choicesHelp(): HelpTexts {
    return { alone: this.messages.screenHelpChoices, inGroups: this.messages.screenHelpGroupChoices };
  }

  /** Builds the prompt's frame, then draws it with the body and the help bar that fits the step, and reads keys until handle settles the prompt. */
  private interact<Value>(
    context: PromptContext | undefined,
    body: () => readonly ContentLine[],
    helpTexts: HelpTexts,
    handle: KeyHandler<Value>,
  ): Promise<Value> {
    const step = context?.step;
    const help = (step?.groups.length ?? 0) > 1 ? helpTexts.inGroups : helpTexts.alone;
    const previousSection = this.askedSection;
    this.askedSection = step?.section;
    const frame = this.frameOf(step, previousSection);
    this.titles = frame.breadcrumb.map((group) => group.title);
    const draw = (): void =>
      this.screen.render({ breadcrumb: frame.breadcrumb, content: [...frame.head, ...body()], help });
    return new Promise<Value>((resolve, reject) => {
      new KeyReading(draw, handle, resolve, reject).start(this.screen);
    });
  }

  /**
   * The breadcrumb and the lines above the prompt, decided when the prompt
   * starts so its redraws keep them; previousSection is the section the
   * prompt before this one asked.
   */
  private frameOf(step: PromptStep | undefined, previousSection: Section | undefined): Frame {
    if (step === undefined) {
      return {
        breadcrumb: this.titles.map((title): BreadcrumbGroup => ({ title, state: "upcoming" })),
        head: [],
      };
    }
    const position = positionOf(step);
    return {
      breadcrumb: breadcrumbOf(step.groups, position),
      head: this.stepLines(step, position, previousSection),
    };
  }

  /**
   * The group opening on the first prompt of a group's first step — a prompt
   * whose section differs from previousSection — then the step heading, the
   * section's description, its note, the prompt's notes and its hints. The description and the prompt's notes are collapsible, so a
   * frame taller than the content area shortens them and keeps the opening,
   * the heading and the hints that say how to answer.
   */
  private stepLines(
    step: PromptStep,
    position: Position | undefined,
    previousSection: Section | undefined,
  ): ContentLine[] {
    const { section } = step;
    const opening =
      position !== undefined && position.stepIndex === 0 && section !== previousSection
        ? this.openingLines(position, step.groups.length)
        : [];
    const note: ContentLine[] = section.note === "" ? [] : [{ text: section.note, style: "warning" }];
    return [
      ...opening,
      { text: this.stepHeading(step, position), style: "title" },
      { text: section.description, collapsible: true },
      ...note,
      ...(step.notes ?? []).map(noteLine),
      ...(step.hints ?? []).map(hintLine),
      { text: "" },
    ];
  }

  private openingLines(position: Position, total: number): ContentLine[] {
    const { group } = position;
    return [
      {
        text: fill(this.messages.screenGroupOpening, {
          index: String(position.groupIndex + 1),
          total: String(total),
          group: group.title,
        }),
        style: "title",
      },
      { text: group.sharing },
      { text: "" },
    ];
  }

  private stepHeading(step: PromptStep, position: Position | undefined): string {
    if (position === undefined) {
      return step.section.title;
    }
    return fill(this.messages.screenStepHeading, {
      step: String(position.stepIndex + 1),
      total: String(position.group.sections.length),
      title: step.section.title,
    });
  }

  /**
   * The lines of at most size items around the focused one, with a muted
   * line that counts the items hidden above or below.
   */
  private windowLines<Item>(
    items: readonly Item[],
    cursor: number,
    size: number,
    linesOf: (item: Item, index: number) => ContentLine[],
  ): ContentLine[] {
    const start = Math.min(Math.max(0, cursor - Math.floor(size / 2)), Math.max(0, items.length - size));
    const end = Math.min(start + size, items.length);
    return [
      ...this.hiddenLines(start),
      ...items.slice(start, end).flatMap((item, offset) => linesOf(item, start + offset)),
      ...this.hiddenLines(items.length - end),
    ];
  }

  /** A muted line that says how many choices are hidden; no line while none is hidden. */
  private hiddenLines(hidden: number): ContentLine[] {
    const text = fill(this.messages.screenMoreChoices, { count: String(hidden) });
    return hidden > 0 ? [{ text, style: "muted" }] : [];
  }
}

/**
 * One prompt's key reading: draws, then hands every key to handle and
 * redraws until it settles; ctrl+c rejects as a cancellation, also while an
 * asynchronous handler runs, a throwing handler rejects with its error, and
 * a resize below the minimum size rejects with the size error. Other keys
 * arriving while an asynchronous handler runs are ignored. Reading stops on
 * every outcome, and nothing is drawn once the prompt is done.
 */
class KeyReading<Value> {
  private pending = false;
  private done = false;
  private stop: () => void = () => undefined;

  constructor(
    private readonly draw: () => void,
    private readonly handle: KeyHandler<Value>,
    private readonly resolve: (value: Value) => void,
    private readonly reject: (error: unknown) => void,
  ) {}

  /** Draws the first frame and starts reading keys; a terminal already too small throws the size error. */
  start(screen: Screen): void {
    this.draw();
    this.stop = screen.readKeys(
      (key) => this.read(key),
      (error) => this.fail(error),
    );
  }

  private read(key: Key): void {
    if (isCancel(key)) {
      this.fail(promptCancelled());
      return;
    }
    if (this.pending || this.done) {
      return;
    }
    try {
      const outcome = this.handle(key);
      if (outcome instanceof Promise) {
        this.pending = true;
        void outcome.then((settled) => this.settle(settled)).catch((error: unknown) => this.fail(error));
        return;
      }
      this.settle(outcome);
    } catch (error) {
      this.fail(error);
    }
  }

  private settle(outcome: Outcome<Value>): void {
    this.pending = false;
    if (outcome !== undefined) {
      this.finish(() => this.resolve(outcome.value));
    } else if (!this.done) {
      this.draw();
    }
  }

  private fail(error: unknown): void {
    this.finish(() => this.reject(error));
  }

  /** Stops reading and completes the prompt once; later outcomes are ignored. */
  private finish(complete: () => void): void {
    if (this.done) {
      return;
    }
    this.done = true;
    this.stop();
    complete();
  }
}

/**
 * The handler with left and right first leaving a wizard step's group for
 * the group before or after it, while idle; without such a group, outside
 * the wizard or while not idle, the keys go to handle.
 */
function withGroupJumps<Value>(
  step: PromptStep | undefined,
  handle: KeyHandler<Value>,
  idle: () => boolean = () => true,
): KeyHandler<Value> {
  return (key) => {
    const target = idle() ? jumpTarget(step, key) : undefined;
    if (target !== undefined) {
      throw new GroupJump(target);
    }
    return handle(key);
  };
}

/** The group key's group next to the step's group; undefined for another key, a step in no group or no group there. */
function jumpTarget(step: PromptStep | undefined, key: Key): WizardGroup | undefined {
  const offset = GROUP_KEYS.get(key.name ?? "");
  const position = step === undefined ? undefined : positionOf(step);
  if (offset === undefined || position === undefined) {
    return undefined;
  }
  return step?.groups[position.groupIndex + offset];
}

function positionOf(step: PromptStep): Position | undefined {
  const groupIndex = step.groups.findIndex((group) => group.sections.includes(step.section));
  const group = step.groups[groupIndex];
  if (group === undefined) {
    return undefined;
  }
  return { group, groupIndex, stepIndex: group.sections.indexOf(step.section) };
}

/** Every group with its state relative to the asked one; all upcoming when the section is in no group. */
function breadcrumbOf(groups: readonly WizardGroup[], position: Position | undefined): BreadcrumbGroup[] {
  const current = position?.groupIndex ?? -1;
  return groups.map((group, index): BreadcrumbGroup => ({
    title: group.title,
    state: index < current ? "done" : index === current ? "current" : "upcoming",
  }));
}

/** A muted, collapsible note; its leading spaces become the line's indent, so a listed item stays indented when it wraps. */
function noteLine(note: string): ContentLine {
  const text = note.trimStart();
  return { text, style: "muted", indent: note.length - text.length, collapsible: true };
}

/** A muted hint on how to answer; never collapsible, so it stays on screen while the notes above it are shortened. */
function hintLine(hint: string): ContentLine {
  return { text: hint, style: "muted" };
}

/** The question above a choice list and a blank line that sets the list apart; nothing for an empty question. */
function listHeadingLines(message: string): ContentLine[] {
  return message === "" ? [] : [{ text: message, style: "heading" }, { text: "" }];
}

/** The choice, underlined while focused, so moving the focus changes no character of the list. */
function choiceLine(name: string, focused: boolean): ContentLine {
  return { text: name, indent: CHOICE_INDENT, style: focused ? "selected" : "plain" };
}

/** The choice of a select with its radio button, filled while focused. */
function radioLine(name: string, focused: boolean): ContentLine {
  return choiceLine(`${focused ? RADIO_ON : RADIO_OFF} ${name}`, focused);
}

/** The choice with its box, and its hint below it while it is focused. */
function checkboxLines<Value>(choice: CheckboxChoice<Value>, checked: boolean, focused: boolean): ContentLine[] {
  const line = choiceLine(`${checked ? CHECKED : UNCHECKED} ${choice.name}`, focused);
  const hint = choice.hint ?? "";
  return focused && hint !== "" ? [line, { text: hint, style: "muted", indent: CHOICE_INDENT + LIST_INDENT }] : [line];
}

/**
 * The typed text with the terminal cursor at its caret, or the default to
 * keep, dim, with the cursor on its first character while nothing is typed.
 */
function typedLine(typed: TypedText, fallback: string | undefined): ContentLine {
  if (typed.characters.length === 0 && fallback !== undefined && fallback !== "") {
    return { text: `${INPUT_PREFIX}${fallback}`, style: "muted", caret: INPUT_PREFIX.length };
  }
  const beforeCaret = typed.characters.slice(0, typed.caret).join("");
  return { text: `${INPUT_PREFIX}${typed.characters.join("")}`, caret: INPUT_PREFIX.length + beforeCaret.length };
}

function warningLines(warning: string): ContentLine[] {
  return warning === "" ? [] : [{ text: warning, style: "warning" }];
}

/** The cursor after up or down, wrapping around the list; other keys leave it. */
function moved(cursor: number, key: Key, count: number): number {
  if (count === 0) {
    return cursor;
  }
  if (key.name === "up") {
    return (cursor - 1 + count) % count;
  }
  return key.name === "down" ? (cursor + 1) % count : cursor;
}

/** The keys that edit the typed text or move its caret, by key name. */
const EDITING_KEYS: ReadonlyMap<string, (typed: TypedText) => TypedText> = new Map([
  ["backspace", (typed: TypedText) => withoutCharacterAt(typed, typed.caret - 1)],
  ["delete", (typed: TypedText) => withoutCharacterAt(typed, typed.caret)],
  ["left", (typed: TypedText) => withCaretAt(typed, typed.caret - 1)],
  ["right", (typed: TypedText) => withCaretAt(typed, typed.caret + 1)],
  ["home", (typed: TypedText) => withCaretAt(typed, 0)],
  ["end", (typed: TypedText) => withCaretAt(typed, typed.characters.length)],
]);

/**
 * The typed text after an editing key or a printable key, which inserts its
 * text at the caret; other control keys and escape sequences type nothing.
 */
function edited(typed: TypedText, key: Key): TypedText {
  const edit = EDITING_KEYS.get(key.name ?? "");
  if (edit !== undefined) {
    return edit(typed);
  }
  const text = key.sequence ?? "";
  return key.ctrl !== true && key.meta !== true && PRINTABLE.test(text) ? withInserted(typed, text) : typed;
}

function withInserted({ characters, caret }: TypedText, text: string): TypedText {
  const inserted = Array.from(text);
  return {
    characters: [...characters.slice(0, caret), ...inserted, ...characters.slice(caret)],
    caret: caret + inserted.length,
  };
}

/** The typed text without the character at index, the caret kept before it; unchanged when index is outside the text. */
function withoutCharacterAt(typed: TypedText, index: number): TypedText {
  const { characters, caret } = typed;
  if (index < 0 || index >= characters.length) {
    return typed;
  }
  return {
    characters: [...characters.slice(0, index), ...characters.slice(index + 1)],
    caret: Math.min(caret, index),
  };
}

/** The typed text with its caret moved to index, kept within the text. */
function withCaretAt(typed: TypedText, index: number): TypedText {
  return { ...typed, caret: Math.min(Math.max(0, index), typed.characters.length) };
}

function isSubmit(key: Key): boolean {
  return key.name === "return" || key.name === "enter";
}

function isCancel(key: Key): boolean {
  return key.ctrl === true && key.name === "c";
}
