import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../config/index.js";
import { type InstallSummary, type Output, Renderer, Screen } from "../display/index.js";
import { CTRL_C, DOWN, ENTER, FakeTerminal, nextTick, screenText } from "../display/virtual-terminal.test-harness.js";
import { ScreenPrompts } from "../wizard/index.js";
import { ScreenUi } from "./screen-ui.js";

const config = loadConfig(fileURLToPath(new URL("../../..", import.meta.url)));
const messages = config.wizard.messages;
const LEAVE_ALTERNATE_SCREEN = "\u001b[?1049l";
const GROUPS = ["Coding agents", "Team content", "Overnight run"] as const;
/** The summary of an install that wrote its files without a warning. */
const SUCCESS: InstallSummary = { warnings: [], lines: [], outroValues: config.outroValues() };

/** A ScreenUi on a fresh fake 80×24 terminal, its final faces held for pauseMs — no time by default. */
function screenUi(pauseMs = 0): { ui: ScreenUi; prompts: ScreenPrompts; terminal: FakeTerminal; input: PassThrough } {
  const terminal = new FakeTerminal();
  const input = new PassThrough();
  const brandColor = config.settings.brandColor;
  const screen = new Screen({
    messages,
    output: terminal,
    input,
    brandColor,
    env: {},
    exitEmitter: new EventEmitter(),
  });
  const prompts = new ScreenPrompts(screen, messages, GROUPS);
  const ui = new ScreenUi({
    screen,
    prompts,
    inline: new Renderer(messages, brandColor, terminal as unknown as Output, input, {}),
    messages,
    pauseMs,
  });
  return { ui, prompts, terminal, input };
}

/** Everything written once the alternate screen was left. */
function afterScreen(terminal: FakeTerminal): string {
  return terminal.text.split(LEAVE_ALTERNATE_SCREEN).at(-1) ?? "";
}

/** Waits until a prompt waits for a key, then returns what the screen showed last before the alternate screen was left, whitespace collapsed. */
async function lastFrame(terminal: FakeTerminal): Promise<string> {
  await nextTick();
  return screenText(terminal.text.split(LEAVE_ALTERNATE_SCREEN)[0] ?? "", terminal);
}

/** Matches the texts in the given order, anything in between. */
function inOrder(texts: readonly string[]): RegExp {
  return new RegExp(texts.map((text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\s\\S]*"));
}

/** Asks a text prompt after the intro and cancels it with ctrl+c, leaving the ui as the installer finds it before it disposes it. */
async function cancelledAfterIntro(pauseMs = 0): Promise<{ ui: ScreenUi; terminal: FakeTerminal }> {
  const { ui, prompts, terminal, input } = screenUi(pauseMs);
  ui.intro("1.2.3");
  const asked = prompts.input({ message: "Your answer" }).catch((error: unknown) => error);
  await nextTick();
  input.write(CTRL_C);
  await asked;
  return { ui, terminal };
}

/** Cancels a text prompt with ctrl+c after the intro, then disposes the ui as the installer does. */
async function disposedAfterCtrlC(): Promise<FakeTerminal> {
  const { ui, terminal } = await cancelledAfterIntro();
  await ui.dispose();
  return terminal;
}

describe("ScreenUi", () => {
  it("draws the intro title in the intro frame", async () => {
    const { ui, terminal } = screenUi();

    ui.intro("1.2.3");

    expect(await lastFrame(terminal)).toMatch(
      inOrder(["yaawn", "@yaawn/workflow v1.2.3", "Installing skills, instructions, output styles and issue templates..."]),
    );
  });

  it("shows the mode choices and the choices help bar on the mode menu", async () => {
    const { ui, terminal, input } = screenUi();
    const mode = ui.chooseMode().catch((error: unknown) => error);

    const frame = await lastFrame(terminal);
    input.write(ENTER);
    await mode;

    expect(frame).toMatch(
      inOrder(["› ● Install / update", "○ Uninstall", "↑/↓ navigate · space select · enter submit · ctrl+c cancel"]),
    );
  });

  it("leaves the already-installed question off the mode menu", async () => {
    const { ui, terminal, input } = screenUi();
    const mode = ui.chooseMode().catch((error: unknown) => error);

    const frame = await lastFrame(terminal);
    input.write(ENTER);
    await mode;

    expect(frame).not.toContain(messages.modeTitle);
  });

  it("shows every group as upcoming in the breadcrumb of the mode menu", async () => {
    const { ui, terminal, input } = screenUi();
    const mode = ui.chooseMode().catch((error: unknown) => error);

    const frame = await lastFrame(terminal);
    input.write(ENTER);
    await mode;

    expect(frame).toMatch(inOrder(["○ Coding agents", "○ Team content", "○ Overnight run"]));
  });

  it("resolves the mode menu with install on enter", async () => {
    const { ui, terminal, input } = screenUi();
    const mode = ui.chooseMode().catch((error: unknown) => error);

    await lastFrame(terminal);
    input.write(ENTER);

    expect(await mode).toBe("install");
  });

  it("shows the installing text while the spinner runs", async () => {
    const { ui, terminal } = screenUi();
    let finishTask = (): void => undefined;
    ui.intro("1.2.3");
    const installing = ui.installing(() => new Promise<void>((resolve) => (finishTask = resolve)));

    const frame = await lastFrame(terminal);
    finishTask();
    await installing;

    expect(frame).toContain("◒ Installing…");
  });

  it("leaves the screen at once on success, without an owl in love or a pause inside it", async () => {
    const { ui, terminal } = screenUi(60_000);
    ui.intro("1.2.3");

    await ui.installSummary(SUCCESS);

    const [inScreen = "", afterScreen = ""] = terminal.text.split(LEAVE_ALTERNATE_SCREEN);
    expect(inScreen).not.toContain("(♥,♥)");
    expect(afterScreen).toContain("(♥,♥)");
  });

  it("says how to start the first story exactly once in the whole output of a successful install", async () => {
    const { ui, terminal } = screenUi();
    ui.intro("1.2.3");

    await ui.installSummary(SUCCESS);

    expect(terminal.text.split("Start your first story with /yaawn-refine")).toHaveLength(2);
  });

  it("prints the warnings of a successful install once the screen is left", async () => {
    const { ui, terminal } = screenUi();
    ui.intro("1.2.3");

    await ui.installSummary({ ...SUCCESS, warnings: ["Step skipped"] });

    expect(afterScreen(terminal)).toContain("Step skipped");
  });

  it("leaves the written files out of the summary and keeps their warnings", async () => {
    const { ui, terminal } = screenUi();
    ui.intro("1.2.3");

    await ui.installSummary({
      ...SUCCESS,
      lines: [
        { text: "Synced .yaawn/", warning: false },
        { text: "Kept AGENTS.md", warning: true },
      ],
    });

    expect(terminal.text).not.toContain("Synced .yaawn/");
    expect(afterScreen(terminal)).toContain("Kept AGENTS.md");
  });

  it("prints the owl in love with its speech bubble once the screen is left", async () => {
    const { ui, terminal } = screenUi();
    ui.intro("1.2.3");

    await ui.installSummary(SUCCESS);

    expect(terminal.text.split(LEAVE_ALTERNATE_SCREEN).at(-1)).toMatch(
      /\(♥,♥\)\s+< Start your first story with \/yaawn-refine/,
    );
  });

  it("fails with the size error after the summary when the terminal shrank below 80×24 during the install", async () => {
    const { ui, terminal } = screenUi();
    ui.intro("1.2.3");
    await ui.installing(async () => terminal.resize(70, 20));

    const summary = ui.installSummary(SUCCESS);

    await expect(summary).rejects.toMatchObject({ name: "TerminalTooSmallError" });
  });

  it("says the setup finished, without asking to run it again, when the terminal shrank below 80×24 during the install", async () => {
    const { ui, terminal } = screenUi();
    ui.intro("1.2.3");
    await ui.installing(async () => terminal.resize(70, 20));

    const summary = ui.installSummary(SUCCESS);

    await expect(summary).rejects.toThrow(
      "The setup finished and wrote its files; only the full-screen view closed early, because the terminal shrank to 70×20, below the minimum of 80×24 (columns × rows). The summary above is complete — there is no need to run the setup again.",
    );
  });

  it("prints the summary below the normal screen when the terminal shrank below 80×24 during the install", async () => {
    const { ui, terminal } = screenUi();
    ui.intro("1.2.3");
    await ui.installing(async () => terminal.resize(70, 20));

    await ui.installSummary(SUCCESS).catch(() => undefined);

    expect(terminal.text.split(LEAVE_ALTERNATE_SCREEN).at(-1)).toContain("Start your first story with /yaawn-refine");
  });

  it("leaves the alternate screen after the success summary", async () => {
    const { ui, terminal } = screenUi();
    ui.intro("1.2.3");

    await ui.installSummary(SUCCESS);

    expect(terminal.text).toContain(LEAVE_ALTERNATE_SCREEN);
  });

  it("shows the shocked owl with the failure of a failed install", async () => {
    const { ui, terminal } = screenUi();
    ui.intro("1.2.3");

    await ui.installSummary({ ...SUCCESS, outroValues: {}, failure: "Disk full" });

    expect(await lastFrame(terminal)).toMatch(inOrder(["(x,x)", "■ Disk full"]));
  });

  it("marks a skipped-step warning with ▲ in the failure summary, so it shows without colour", async () => {
    const { ui, terminal } = screenUi();
    ui.intro("1.2.3");

    await ui.installSummary({ ...SUCCESS, warnings: ["Step skipped"], failure: "Disk full" });

    expect(await lastFrame(terminal)).toContain("▲ Step skipped");
  });

  it("marks a warning report line with ▲ in the failure summary", async () => {
    const { ui, terminal } = screenUi();
    ui.intro("1.2.3");

    await ui.installSummary({ ...SUCCESS, lines: [{ text: "Kept a changed file", warning: true }], failure: "Disk full" });

    expect(await lastFrame(terminal)).toContain("▲ Kept a changed file");
  });

  it("leaves a normal report line in the summary unmarked", async () => {
    const { ui, terminal } = screenUi();
    ui.intro("1.2.3");

    await ui.installSummary({ ...SUCCESS, lines: [{ text: "Wrote the files", warning: false }] });

    expect(await lastFrame(terminal)).not.toContain("▲ Wrote the files");
  });

  it("shows the shocked owl when disposed after ctrl+c", async () => {
    const terminal = await disposedAfterCtrlC();

    expect(await lastFrame(terminal)).toContain("(x,x)");
  });

  it("leaves the alternate screen when disposed after ctrl+c", async () => {
    const terminal = await disposedAfterCtrlC();

    expect(terminal.text).toContain(LEAVE_ALTERNATE_SCREEN);
  });

  it("keeps the shocked owl on the alternate screen until the pause ends when disposed after ctrl+c", async () => {
    const { ui, terminal } = await cancelledAfterIntro(50);

    const disposed = ui.dispose();
    await nextTick();
    const leftDuringPause = terminal.text.includes(LEAVE_ALTERNATE_SCREEN);
    await disposed;

    expect(leftDuringPause).toBe(false);
  });

  it("shows the owl with open eyes while a wizard prompt is asked", async () => {
    const { ui, prompts, terminal, input } = screenUi();
    ui.intro("1.2.3");
    const asked = prompts.input({ message: "Your answer" }).catch((error: unknown) => error);

    const frame = await lastFrame(terminal);
    input.write(CTRL_C);
    await asked;

    expect(frame).toContain("(◉,◉)");
  });

  it("shows the unsure speech bubble below the normal screen when uninstall is chosen", async () => {
    const { ui, terminal, input } = screenUi();
    const mode = ui.chooseMode();
    await nextTick();
    input.write(DOWN);
    input.write(ENTER);
    await mode;

    ui.unsure();
    await ui.dispose();

    expect(terminal.text.split(LEAVE_ALTERNATE_SCREEN).at(-1)).toContain("Are you really sure?");
  });
});
