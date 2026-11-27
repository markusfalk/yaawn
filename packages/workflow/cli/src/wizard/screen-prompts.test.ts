import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import path from "node:path";
import { PassThrough, Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";
import { describe, expect, it } from "vitest";
import { type EffortDefaults, loadConfig, type ModelDefaults } from "../config/index.js";
import { Screen } from "../display/screen.js";
import {
  CTRL_C,
  DOWN,
  ENTER,
  FakeTerminal,
  nextTick,
  screenText,
  visibleLines,
} from "../display/virtual-terminal.test-harness.js";
import { type BuildInput, buildWizard, type RoleDir } from "./build.js";
import { runWizard } from "./prompts.js";
import { ScreenPrompts } from "./screen-prompts.js";
import { Wizard } from "./wizard.js";

const packageRoot = fileURLToPath(new URL("../../..", import.meta.url));
const config = loadConfig(packageRoot);
const messages = config.wizard.messages;
const fallback = { repoAgents: [], verificationOpensPullRequest: true, languages: [] } as const;
const SPACE = " ";
const UP = "\u001b[A";
const LEFT = "\u001b[D";
const HOME = "\u001b[H";
const END = "\u001b[F";
const DELETE = "\u001b[3~";
const BACKSPACE = "\u007f";
const SHOW_CURSOR = "\u001b[?25h";
const HIDE_CURSOR = "\u001b[?25l";
const PICKS = [
  { value: "first", name: "First" },
  { value: "second", name: "Second" },
] as const;

function discardingOutput(): Writable {
  return new Writable({ write: (_chunk, _encoding, done) => done() });
}

function seed(fileName: string): { fileName: string; path: string; content: string } {
  return { fileName, path: "", content: "# List\n" };
}

function roleDir(): RoleDir {
  return { name: "roles", path: "", existing: [], filePath: (fileName) => fileName };
}

const definitionOfDoneFile = seed("yaawn-definition-of-done.md");
const verificationCommandsFile = seed("yaawn-verification-commands.md");

/** A JSON file of the agent payload, read straight from the package. */
function payloadJson<Data>(fileName: string): Data {
  return JSON.parse(readFileSync(path.join(packageRoot, "agents", "lib", fileName), "utf8")) as Data;
}

/**
 * The real wizard.json wizard, built from overrides spread over the default
 * input: both text-list files present, the roles directory and one language.
 */
function wizardWith(overrides: Partial<BuildInput>): Wizard {
  return buildWizard(config, {
    seededFiles: new Map([
      ["definitionOfDone", definitionOfDoneFile],
      ["verificationCommands", verificationCommandsFile],
    ]),
    roleDirs: new Map([["userRoles", roleDir()]]),
    languages: [{ value: "ts", label: "TypeScript", selected: true }],
    ...overrides,
  }).wizard;
}

/** The section with sectionId of wizard, asked alone in the wizard's groups. */
function askedAlone(wizard: Wizard, sectionId: string): Wizard {
  const section = wizard.sections.find((candidate) => candidate.id === sectionId);
  if (section === undefined) {
    throw new Error(`the wizard asks no section ${sectionId}`);
  }
  return new Wizard([section], wizard.groups);
}

/** The real wizard.json wizard with the default input. */
function realWizard(): Wizard {
  return wizardWith({});
}

/** The real wizard.json wizard without the Verification Commands file, so that step is not asked. */
function wizardWithoutVerificationCommands(): Wizard {
  return wizardWith({ seededFiles: new Map([["definitionOfDone", definitionOfDoneFile]]) });
}

/** The Definition of Done section of the real wizard.json wizard, with content as its file, asked alone in the real groups. */
function definitionOfDoneWizard(content: string): Wizard {
  const seededFiles = new Map([
    ["definitionOfDone", { ...definitionOfDoneFile, content }],
    ["verificationCommands", verificationCommandsFile],
  ]);
  return askedAlone(wizardWith({ seededFiles }), "definition-of-done");
}

/** The User Roles section of the real wizard.json wizard with existing as its role files, asked alone in the real groups. */
function userRolesWizard(existing: readonly string[]): Wizard {
  return askedAlone(wizardWith({ roleDirs: new Map([["userRoles", { ...roleDir(), existing }]]) }), "user-roles");
}

/**
 * The Overnight Stages section of the real wizard.json wizard with the
 * bundled default models and efforts, so it shows both keep hints, asked
 * alone in the real groups, so it offers all four agents.
 */
function stageChoicesWizard(): Wizard {
  const models = { defaults: payloadJson<ModelDefaults>("yaawn-model-defaults.json") };
  const effort = { defaults: payloadJson<EffortDefaults>("yaawn-effort-defaults.json") };
  return askedAlone(wizardWith({ models, effort }), "stage-choices");
}

/** A Screen on a fresh fake 80×24 terminal, entered. */
function enteredScreen(): { screen: Screen; terminal: FakeTerminal; input: PassThrough } {
  const terminal = new FakeTerminal();
  const input = new PassThrough();
  const screen = new Screen({
    messages,
    output: terminal,
    input,
    brandColor: config.settings.brandColor,
    env: {},
    exitEmitter: new EventEmitter(),
  });
  screen.enter();
  return { screen, terminal, input };
}

/** Waits until the prompt waits for a key, then returns everything drawn, ANSI stripped and whitespace collapsed. */
async function drawnText(terminal: FakeTerminal): Promise<string> {
  await nextTick();
  return stripVTControlCharacters(terminal.text).replace(/\s+/g, " ");
}

/** A prompt or wizard running on an entered screen; its result settles to the answer or the error. */
interface OnScreen {
  screen: Screen;
  terminal: FakeTerminal;
  input: PassThrough;
  result: Promise<unknown>;
}

/** Runs wizard with ScreenPrompts on a fresh entered screen. */
function wizardOnScreen(wizard: Wizard): OnScreen {
  const parts = enteredScreen();
  const result = runWizard(wizard, {
    messages,
    fallback,
    prompts: new ScreenPrompts(parts.screen, messages),
    context: { input: parts.input, output: discardingOutput() },
  }).catch((error: unknown) => error);
  return { ...parts, result };
}

/** Cancels what runs on the screen with ctrl+c, waits until it settled, then leaves the screen. */
async function cancelAndLeave({ screen, input, result }: Omit<OnScreen, "terminal">): Promise<void> {
  input.write(CTRL_C);
  await result;
  screen.leave();
}

/** The last frame drawn once the first prompt of wizard waits for a key; ctrl+c then cancels the wizard. */
async function firstPromptFrame(wizard: Wizard): Promise<string> {
  const onScreen = wizardOnScreen(wizard);
  const frame = await lastFrame(onScreen.terminal);
  await cancelAndLeave(onScreen);
  return frame;
}

/** The frame of a text prompt asked for the section with sectionId of wizard; ctrl+c then cancels it. */
async function stepFrame(wizard: Wizard, sectionId: string): Promise<string> {
  const section = wizard.sections.find((candidate) => candidate.id === sectionId);
  if (section === undefined) {
    throw new Error(`the wizard asks no section ${sectionId}`);
  }
  const { screen, terminal, input } = enteredScreen();
  const finished = new ScreenPrompts(screen, messages)
    .input({ message: "Your answer" }, { step: { section, groups: wizard.groups } })
    .catch((error: unknown) => error);
  const frame = await drawnText(terminal);
  await cancelAndLeave({ screen, input, result: finished });
  return frame;
}

/** Runs ask with ScreenPrompts on a fresh entered screen; its result settles to the answer or the error. */
function asked<Answer>(ask: (prompts: ScreenPrompts) => Promise<Answer>): OnScreen {
  const parts = enteredScreen();
  const result = ask(new ScreenPrompts(parts.screen, messages)).catch((error: unknown) => error);
  return { ...parts, result };
}

/** Waits until the prompt waits for a key, then returns what the screen shows, whitespace collapsed. */
async function lastFrame(terminal: FakeTerminal): Promise<string> {
  await nextTick();
  return screenText(terminal.text, terminal);
}

/** The help bar the screen shows: the text of its bottom row. */
async function helpBar(terminal: FakeTerminal): Promise<string> {
  await nextTick();
  return visibleLines(terminal.text, terminal).at(-1)?.trim() ?? "";
}

/** The escape that moves the terminal cursor to row and column, both counted from 1 at the top left. */
function cursorAt(row: number, column: number): string {
  return `\u001b[${row};${column}H`;
}

/** Matches the texts in the given order, anything in between. */
function inOrder(texts: readonly string[]): RegExp {
  return new RegExp(texts.map((text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\s\\S]*"));
}

describe("ScreenPrompts", () => {
  it("renders the first frame with the Coding agents group opening", async () => {
    const frame = await firstPromptFrame(realWizard());

    expect(frame).toMatch(
      inOrder([
        "◆ Coding agents",
        "Team content",
        "Overnight run",
        "Group 1 of 3 — Coding agents",
        "Your choice of agents stays on this machine and is git-ignored. The agent links created for the chosen agents are shared with the team and meant to be committed.",
        "Steps in this group:",
        "Coding Agents",
        "Step 1 of 1 — Coding Agents",
        "What coding agents does your team use in this project?",
        "GitHub Copilot",
        "↑/↓ navigate · space select · enter submit · ctrl+c cancel",
      ]),
    );
  });

  it("opens the Team content group with its sharing text and the steps asked in it", async () => {
    const frame = await stepFrame(realWizard(), "definition-of-done");

    expect(frame).toMatch(
      inOrder([
        "Group 2 of 3 — Team content",
        "The answers in this group are shared with the team and meant to be committed.",
        "Steps in this group:",
        "Definition of Done",
        "Verification Commands",
        "User Roles",
        "GitHub Projects",
        "Languages",
        "Step 1 of 5 — Definition of Done",
      ]),
    );
  });

  it("opens the Overnight run group with its sharing text and the steps asked in it", async () => {
    const frame = await stepFrame(realWizard(), "stage-choices");

    expect(frame).toMatch(
      inOrder([
        "Group 3 of 3 — Overnight run",
        "The answers in this group stay on this machine and are git-ignored.",
        "Steps in this group:",
        "Overnight Stages",
        "Review Perspectives",
        "Review Cycles",
        "Pull Request After Verification",
        "Step 1 of 4 — Overnight Stages",
      ]),
    );
  });

  it("keeps the Overnight run group opening above the first stage prompt with the keep hints and every agent", async () => {
    const frame = await firstPromptFrame(stageChoicesWizard());

    expect(frame).toMatch(
      inOrder([
        "Group 3 of 3 — Overnight run",
        "The answers in this group stay on this machine and are git-ignored.",
        "Steps in this group:",
        "Pull Request After Verification",
        "Step 1 of 4 — Overnight Stages",
        "What agent, model and thinking effort should each overnight stage use?",
        "… text hidden — enlarge the terminal to see it",
        "implement agent",
        "GitHub Copilot",
        "OpenAI Codex",
      ]),
    );
  });

  it("keeps the Team content group opening above the first Definition of Done prompt with several current items", async () => {
    const frame = await firstPromptFrame(
      definitionOfDoneWizard("# List\n- [ ] Tests pass\n- [ ] Docs updated\n- [ ] Changelog written\n"),
    );

    expect(frame).toMatch(
      inOrder([
        "Group 2 of 3 — Team content",
        "The answers in this group are shared with the team and meant to be committed.",
        "Steps in this group:",
        "Languages",
        "Step 1 of 5 — Definition of Done",
        "… text hidden — enlarge the terminal to see it",
        "Definition of Done",
        "›",
      ]),
    );
  });

  it("keeps how to finish the roles on screen when many current roles do not fit", async () => {
    const roles = Array.from({ length: 30 }, (_, index) => `role-${index + 1}.role.md`);
    const frame = await firstPromptFrame(userRolesWizard(roles));

    expect(frame).toMatch(
      inOrder([
        "Step 3 of 5 — User Roles",
        "… text hidden — enlarge the terminal to see it",
        "press enter on an empty name to finish.",
        "Role name",
        "›",
      ]),
    );
  });

  it("keeps the effort keep hint on screen on a stage's thinking effort prompt", async () => {
    const onScreen = wizardOnScreen(stageChoicesWizard());
    const { terminal, input } = onScreen;

    await lastFrame(terminal);
    input.write(ENTER);
    await lastFrame(terminal);
    input.write(ENTER);
    const frame = await lastFrame(terminal);
    await cancelAndLeave(onScreen);

    expect(frame).toMatch(
      inOrder([
        "Step 1 of 4 — Overnight Stages",
        "Press enter to keep the shown effort, or type another level.",
        "implement thinking effort",
      ]),
    );
  });

  it("marks the groups before the current one as done in the breadcrumb", async () => {
    const frame = await stepFrame(realWizard(), "review-cycles");

    expect(frame).toMatch(inOrder(["◇ Coding agents", "◇ Team content", "◆ Overnight run"]));
  });

  it("shows a later step its place in its group without the group opening", async () => {
    const frame = await stepFrame(realWizard(), "review-cycles");

    expect(frame).toContain("Step 3 of 4 — Review Cycles");
    expect(frame).not.toContain("Steps in this group:");
  });

  it("leaves a step that is not asked out of its group's step list", async () => {
    const frame = await stepFrame(wizardWithoutVerificationCommands(), "definition-of-done");

    expect(frame).not.toContain("Verification Commands");
  });

  it("counts only the asked steps of a group", async () => {
    const frame = await stepFrame(wizardWithoutVerificationCommands(), "languages");

    expect(frame).toContain("Step 4 of 4 — Languages");
  });

  it("hands over the asked groups instead of the given ones once a wizard prompt arrives", async () => {
    const section = realWizard().sections[0];
    if (section === undefined) {
      throw new Error("the wizard asks no section");
    }
    const groups = [{ title: "Coding agents", sharing: "Shared", sections: [section] }];
    const { screen, terminal, input } = enteredScreen();
    const prompts = new ScreenPrompts(screen, messages, ["Coding agents", "Team content", "Overnight run"]);
    const finished = prompts
      .input({ message: "Your answer" }, { step: { section, groups } })
      .catch((error: unknown) => error);
    await drawnText(terminal);
    await cancelAndLeave({ screen, input, result: finished });

    expect(prompts.groupTitles).toEqual(["Coding agents"]);
  });

  it("strips terminal control sequences from group and step texts", async () => {
    const section = realWizard().sections[0];
    if (section === undefined) {
      throw new Error("the wizard asks no section");
    }
    const hostile = "\u001b]0;pwned\u0007";
    const wizard = new Wizard(
      [section],
      [{ title: `Group${hostile}`, sharing: `Sharing${hostile}`, sections: [section] }],
    );
    const { screen, terminal, input } = enteredScreen();
    const finished = new ScreenPrompts(screen, messages)
      .input({ message: "Your answer" }, { step: { section, groups: wizard.groups } })
      .catch((error: unknown) => error);
    await nextTick();
    await cancelAndLeave({ screen, input, result: finished });

    expect(terminal.text).not.toContain("\u001b]0;");
  });

  it("shows the choices help bar on a select", async () => {
    const { screen, terminal, input, result } = asked((prompts) =>
      prompts.select({ message: "Pick one", choices: PICKS }),
    );

    const help = await helpBar(terminal);
    await cancelAndLeave({ screen, input, result });

    expect(help).toBe("↑/↓ navigate · space select · enter submit · ctrl+c cancel");
  });

  it("shows the choices help bar on a checkbox", async () => {
    const { screen, terminal, input, result } = asked((prompts) =>
      prompts.checkbox({
        message: "Pick some",
        choices: PICKS.map((choice) => ({ ...choice, checked: false })),
      }),
    );

    const help = await helpBar(terminal);
    await cancelAndLeave({ screen, input, result });

    expect(help).toBe("↑/↓ navigate · space select · enter submit · ctrl+c cancel");
  });

  it("shows the text help bar on a text input", async () => {
    const { screen, terminal, input, result } = asked((prompts) =>
      prompts.input({ message: "Your answer" }),
    );

    const help = await helpBar(terminal);
    await cancelAndLeave({ screen, input, result });

    expect(help).toBe("enter submit · ctrl+c cancel");
  });

  it("shows the terminal cursor after the typed text on a text input", async () => {
    const { screen, terminal, input, result } = asked((prompts) =>
      prompts.input({ message: "Your answer" }),
    );

    input.write("abc");
    await lastFrame(terminal);
    const written = terminal.text;
    await cancelAndLeave({ screen, input, result });

    expect(written.endsWith(`${cursorAt(4, 19)}${SHOW_CURSOR}`)).toBe(true);
  });

  it("shows the terminal cursor where left moved it in the typed text", async () => {
    const { screen, terminal, input, result } = asked((prompts) =>
      prompts.input({ message: "Your answer" }),
    );

    input.write("abcd" + LEFT);
    await lastFrame(terminal);
    const written = terminal.text;
    await cancelAndLeave({ screen, input, result });

    expect(written.endsWith(`${cursorAt(4, 19)}${SHOW_CURSOR}`)).toBe(true);
  });

  it("inserts typed text at the caret moved with left", async () => {
    const { screen, input, result } = asked((prompts) =>
      prompts.input({ message: "Your answer" }),
    );

    input.write("abd" + LEFT + "c" + ENTER);
    const answer = await result;
    screen.leave();

    expect(answer).toBe("abcd");
  });

  it("removes the character before the caret on backspace", async () => {
    const { screen, input, result } = asked((prompts) =>
      prompts.input({ message: "Your answer" }),
    );

    input.write("abxc" + LEFT + BACKSPACE + ENTER);
    const answer = await result;
    screen.leave();

    expect(answer).toBe("abc");
  });

  it("removes the character after the caret on delete after home", async () => {
    const { screen, input, result } = asked((prompts) =>
      prompts.input({ message: "Your answer" }),
    );

    input.write("xabc" + HOME + DELETE + ENTER);
    const answer = await result;
    screen.leave();

    expect(answer).toBe("abc");
  });

  it("types at the end again after end", async () => {
    const { screen, input, result } = asked((prompts) =>
      prompts.input({ message: "Your answer" }),
    );

    input.write("ab" + HOME + END + "c" + ENTER);
    const answer = await result;
    screen.leave();

    expect(answer).toBe("abc");
  });

  it("shows the terminal cursor on the default's first character while nothing is typed", async () => {
    const { screen, terminal, input, result } = asked((prompts) =>
      prompts.input({ message: "Your answer", default: "Keep me" }),
    );

    await lastFrame(terminal);
    const written = terminal.text;
    await cancelAndLeave({ screen, input, result });

    expect(written.endsWith(`${cursorAt(4, 16)}${SHOW_CURSOR}`)).toBe(true);
  });

  it("hides the terminal cursor on a select", async () => {
    const { screen, terminal, input, result } = asked((prompts) =>
      prompts.select({ message: "Pick one", choices: PICKS }),
    );

    await lastFrame(terminal);
    const written = terminal.text;
    await cancelAndLeave({ screen, input, result });

    expect(written).not.toContain(SHOW_CURSOR);
  });

  it("hides the terminal cursor once a select follows a text input", async () => {
    const { screen, terminal, input } = enteredScreen();
    const prompts = new ScreenPrompts(screen, messages);
    const answered = prompts.input({ message: "Your answer" });
    input.write("abc" + ENTER);
    await answered;
    const finished = prompts.select({ message: "Pick one", choices: PICKS }).catch((error: unknown) => error);

    await lastFrame(terminal);
    const written = terminal.text;
    await cancelAndLeave({ screen, input, result: finished });

    expect(written.endsWith(HIDE_CURSOR)).toBe(true);
  });

  it("rejects the prompt with the minimum and the current size when the terminal shrinks below 80×24", async () => {
    const { terminal, result } = asked((prompts) => prompts.input({ message: "Your answer" }));
    await lastFrame(terminal);

    terminal.resize(70, 20);

    expect(await result).toMatchObject({
      name: "TerminalTooSmallError",
      message:
        "The setup needs a terminal of at least 80×24 (columns × rows); this one is 70×20. Enlarge the terminal and run the setup again, or run it with YAAWN_INLINE=1 to set it up inline, without the full-screen view, at any terminal size.",
    });
  });

  it("submits the choice focused with the arrow keys on enter", async () => {
    const { screen, input, result } = asked((prompts) =>
      prompts.select({ message: "Pick one", choices: PICKS }),
    );

    input.write(DOWN + ENTER);
    const answer = await result;
    screen.leave();

    expect(answer).toBe("second");
  });

  it("submits the focused choice of a select on space", async () => {
    const { screen, input, result } = asked((prompts) =>
      prompts.select({ message: "Pick one", choices: PICKS }),
    );

    input.write(DOWN + SPACE);
    const answer = await result;
    screen.leave();

    expect(answer).toBe("second");
  });

  it("toggles the focused checkbox choice with space", async () => {
    const { screen, input, result } = asked((prompts) =>
      prompts.checkbox({
        message: "Pick some",
        choices: PICKS.map((choice) => ({ ...choice, checked: false })),
      }),
    );

    input.write(DOWN + SPACE + ENTER);
    const answer = await result;
    screen.leave();

    expect(answer).toEqual(["second"]);
  });

  it("submits the typed text on enter", async () => {
    const { screen, input, result } = asked((prompts) =>
      prompts.input({ message: "Your answer" }),
    );

    input.write("Ship it" + ENTER);
    const answer = await result;
    screen.leave();

    expect(answer).toBe("Ship it");
  });

  it("submits the default on enter with nothing typed", async () => {
    const { screen, input, result } = asked((prompts) =>
      prompts.input({ message: "Your answer", default: "Keep me" }),
    );

    input.write(ENTER);
    const answer = await result;
    screen.leave();

    expect(answer).toBe("Keep me");
  });

  it("shows the validator's text when it rejects the typed text", async () => {
    const { screen, terminal, input, result } = asked((prompts) =>
      prompts.input({ message: "Your answer", validate: (value) => value !== "" || "Type an answer" }),
    );

    input.write(ENTER);
    const frame = await lastFrame(terminal);
    await cancelAndLeave({ screen, input, result });

    expect(frame).toContain("Type an answer");
  });

  it("keeps a text input open after a rejected answer until a valid one is submitted", async () => {
    const { screen, terminal, input, result } = asked((prompts) =>
      prompts.input({ message: "Your answer", validate: (value) => value !== "" || "Type an answer" }),
    );

    input.write(ENTER);
    await lastFrame(terminal);
    input.write("Ship it" + ENTER);
    const answer = await result;
    screen.leave();

    expect(answer).toBe("Ship it");
  });

  it("warns that nothing is selected on enter in a required checkbox with nothing checked", async () => {
    const { screen, terminal, input, result } = asked((prompts) =>
      prompts.checkbox({
        message: "Pick some",
        choices: PICKS.map((choice) => ({ ...choice, checked: false })),
        required: true,
      }),
    );

    input.write(ENTER);
    const frame = await lastFrame(terminal);
    await cancelAndLeave({ screen, input, result });

    expect(frame).toContain(messages.noneSelected);
  });

  it("rejects the prompt with the cancellation error on ctrl+c", async () => {
    const { screen, terminal, input, result } = asked((prompts) =>
      prompts.input({ message: "Your answer" }),
    );
    await lastFrame(terminal);

    input.write(CTRL_C);
    const error = await result;
    screen.leave();

    expect(error).toMatchObject({ name: "ExitPromptError" });
  });

  it("shows the group opening only on the first prompt of a group", async () => {
    const onScreen = wizardOnScreen(definitionOfDoneWizard("# List\n"));

    onScreen.input.write("Tests pass" + ENTER);
    const frame = await lastFrame(onScreen.terminal);
    await cancelAndLeave(onScreen);

    expect(frame).toContain("Step 1 of 5 — Definition of Done");
    expect(frame).not.toContain("Steps in this group:");
  });

  it("shows the current items with the ones added in this run above the question", async () => {
    const onScreen = wizardOnScreen(definitionOfDoneWizard("# List\n- [ ] Tests pass\n"));

    onScreen.input.write("Docs updated" + ENTER);
    const frame = await lastFrame(onScreen.terminal);
    await cancelAndLeave(onScreen);

    expect(frame).toMatch(
      inOrder([
        "Current items:",
        "Tests pass",
        "Docs updated",
        "Type an item and press enter.",
        "Definition of Done",
        "›",
      ]),
    );
  });

  it("keeps the focused choice of a long list visible", async () => {
    const choices = Array.from({ length: 20 }, (_, index) => ({
      value: index + 1,
      name: `Choice ${index + 1}`,
    }));
    const { screen, terminal, input, result } = asked((prompts) =>
      prompts.select({ message: "Pick one", choices }),
    );

    input.write(UP);
    const frame = await lastFrame(terminal);
    await cancelAndLeave({ screen, input, result });

    expect(frame).toContain("› Choice 20");
  });

  it("says how many choices are hidden below a long list", async () => {
    const choices = Array.from({ length: 11 }, (_, index) => ({
      value: index + 1,
      name: `Choice ${index + 1}`,
    }));
    const { screen, terminal, input, result } = asked((prompts) =>
      prompts.select({ message: "Pick one", choices }),
    );

    const frame = await lastFrame(terminal);
    await cancelAndLeave({ screen, input, result });

    expect(frame).toMatch(inOrder(["Choice 8", "… 3 more"]));
  });

  it("says how many choices are hidden above a long list", async () => {
    const choices = Array.from({ length: 11 }, (_, index) => ({
      value: index + 1,
      name: `Choice ${index + 1}`,
    }));
    const { screen, terminal, input, result } = asked((prompts) =>
      prompts.select({ message: "Pick one", choices }),
    );

    input.write(UP);
    const frame = await lastFrame(terminal);
    await cancelAndLeave({ screen, input, result });

    expect(frame).toMatch(inOrder(["Pick one", "… 3 more", "Choice 4"]));
  });
});
