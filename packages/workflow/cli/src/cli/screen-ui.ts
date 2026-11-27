import { setTimeout as delay } from "node:timers/promises";

import { fill, type Messages } from "../config/index.js";
import {
  type BreadcrumbGroup,
  type ContentLine,
  FACE_PAUSE_MS,
  type GroupState,
  type InstallSummary,
  MODE_INSTALL,
  MODE_UNINSTALL,
  type Mode,
  type OwlFace,
  type Screen,
  type UninstallReport,
} from "../display/index.js";
import type { ScreenPrompts } from "../wizard/index.js";
import type { Ui } from "./session.js";

const SPINNER_FRAMES = ["◒", "◐", "◓", "◑"] as const;
const SPINNER_INTERVAL_MS = 80;
/** The marks the inline renderer's log.warn and log.error put in front, so a warning or the failure is told apart without colour. */
const WARNING_SYMBOL = "▲";
const FAILURE_SYMBOL = "■";

export interface ScreenUiOptions {
  /** The shell every frame is drawn in. */
  readonly screen: Screen;
  /** The prompts drawn in screen; they ask the mode and hand over the group titles of the breadcrumb. */
  readonly prompts: ScreenPrompts;
  /** Prints how the install ended once the screen is left, and runs the uninstall. */
  readonly inline: Ui;
  readonly messages: Messages;
  /** How long the final pose — on success, failure, cancel or error — stays visible before the screen is left; FACE_PAUSE_MS by default. */
  readonly pauseMs?: number;
}

/**
 * The install flow in the full-screen shell: the intro, the mode menu, the
 * spinner and a failed install are frames with the owl pinned left — blinking,
 * and reading while keys arrive, as it asks, shocked on a failure, an error or ctrl+c. Once
 * the screen is left, the owl in love or the warnings and the failure are
 * printed inline, so they stay in the scrollback; the uninstall runs inline.
 */
export class ScreenUi implements Ui {
  private readonly screen: Screen;
  private readonly prompts: ScreenPrompts;
  private readonly inline: Ui;
  private readonly messages: Messages;
  private readonly pauseMs: number;

  constructor(options: ScreenUiOptions) {
    this.screen = options.screen;
    this.prompts = options.prompts;
    this.inline = options.inline;
    this.messages = options.messages;
    this.pauseMs = options.pauseMs ?? FACE_PAUSE_MS;
  }

  /** Enters the screen, unless the mode menu did, and draws the intro; a too small terminal fails closed before anything is drawn. */
  intro(version: string): void {
    this.screen.enter();
    const values = { version };
    this.screen.render({
      breadcrumb: this.breadcrumb("upcoming"),
      content: [
        { text: fill(this.messages.introTitle, values), style: "title" },
        { text: fill(this.messages.introSubtitle, values) },
        { text: "" },
        { text: fill(this.messages.intro, values) },
      ],
      help: "",
    });
  }

  /**
   * Enters the screen and asks whether to install / update or uninstall, install preselected; ctrl+c holds the shocked owl, leaves the screen and rejects.
   * The menu shows only the two choices — the inline renderer alone asks it with the modeTitle question.
   */
  async chooseMode(): Promise<Mode> {
    this.screen.enter();
    try {
      return await this.prompts.select<Mode>({
        message: "",
        choices: [
          { value: MODE_INSTALL, name: this.messages.modeInstall },
          { value: MODE_UNINSTALL, name: this.messages.modeUninstall },
        ],
        default: MODE_INSTALL,
      });
    } catch (error) {
      await this.dispose();
      throw error;
    }
  }

  /** Draws the spinner with the installing text while task runs. */
  async installing<T>(task: () => Promise<T>): Promise<T> {
    let tick = 0;
    const draw = (): void =>
      this.screen.render({
        breadcrumb: this.breadcrumb("done"),
        content: [{ text: `${SPINNER_FRAMES[tick % SPINNER_FRAMES.length]} ${this.messages.installing}` }],
        help: "",
      });
    draw();
    const timer = setInterval(() => {
      tick += 1;
      draw();
    }, SPINNER_INTERVAL_MS);
    try {
      return await task();
    } finally {
      clearInterval(timer);
    }
  }

  /**
   * Leaves the screen and prints the warnings and the failure, or the owl in
   * love with its speech bubble, inline; a failure is first drawn in the
   * screen with the shocked owl and held for the pause. The lines of every
   * file written are left out, as the project's diff shows them. When a
   * resize shrank the terminal below the minimum during the install, which is
   * never interrupted, the screen is already left: the summary is printed
   * inline and the size error thrown — after a successful install worded for
   * a finished setup so nobody runs it again, after a failed one the usual
   * size error.
   */
  async installSummary(summary: InstallSummary): Promise<void> {
    try {
      if (this.screen.isEntered && summary.failure !== undefined) {
        this.screen.render({
          breadcrumb: this.breadcrumb("done"),
          content: failureLines(summary, summary.failure),
          help: "",
          pose: "shocked",
        });
        await delay(this.pauseMs);
      }
    } finally {
      this.screen.leave();
    }
    await this.inline.installSummary(summary);
    this.screen.throwIfTooSmall(
      summary.failure === undefined
        ? this.messages.terminalTooSmallAfterInstall
        : this.messages.terminalTooSmall,
    );
  }

  /**
   * In the screen, which is disposed only on ctrl+c or an error, draws the
   * last frame again with the shocked owl, holds it for the pause and leaves
   * the screen, even when drawing fails; outside it — never entered, or left
   * by a resize below the minimum — the inline renderer shows face at once.
   */
  async dispose(face?: OwlFace): Promise<void> {
    if (!this.screen.isEntered) {
      await this.inline.dispose(face);
      return;
    }
    try {
      this.screen.showPose("shocked");
      await delay(this.pauseMs);
    } finally {
      this.screen.leave();
    }
  }

  unsure(): void {
    this.leftScreen().unsure();
  }

  confirmUninstall(entries: readonly string[]): Promise<boolean> {
    return this.leftScreen().confirmUninstall(entries);
  }

  uninstalling<T>(task: () => Promise<T>): Promise<T> {
    return this.leftScreen().uninstalling(task);
  }

  uninstallCancelled(): void {
    this.leftScreen().uninstallCancelled();
  }

  nothingToRemove(packageName: string): void {
    this.leftScreen().nothingToRemove(packageName);
  }

  uninstallSummary(report: UninstallReport): void {
    this.leftScreen().uninstallSummary(report);
  }

  /** Leaves the screen and returns the inline renderer, as the uninstall runs inline. */
  private leftScreen(): Ui {
    this.screen.leave();
    return this.inline;
  }

  private breadcrumb(state: GroupState): BreadcrumbGroup[] {
    return this.prompts.groupTitles.map((title) => ({ title, state }));
  }
}

/** The warnings, then the failure, each marked by a symbol as well as colour. */
function failureLines(summary: InstallSummary, failure: string): ContentLine[] {
  const warnings = [...summary.warnings, ...summary.lines.filter((line) => line.warning).map((line) => line.text)];
  const separator: ContentLine[] = warnings.length > 0 ? [{ text: "" }] : [];
  return [...warnings.map(warningLine), ...separator, { text: `${FAILURE_SYMBOL} ${failure}`, style: "warning" }];
}

function warningLine(text: string): ContentLine {
  return { text: `${WARNING_SYMBOL} ${text}`, style: "warning" };
}
