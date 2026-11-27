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
  type ReportLine,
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
  /** Prints the summary again once the screen is left, and runs the uninstall. */
  readonly inline: Ui;
  readonly messages: Messages;
  /** How long the final pose — on success, failure, cancel or error — stays visible before the screen is left; FACE_PAUSE_MS by default. */
  readonly pauseMs?: number;
}

/**
 * The install flow in the full-screen shell: the intro, the mode menu, the
 * spinner and the summary are frames with the owl pinned left — happy while
 * asking, in love on success, shocked on a failure, an error or ctrl+c. The
 * summary is printed inline again once the screen is left, so the next steps
 * stay in the scrollback; the uninstall runs inline.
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

  /** Enters the screen and asks whether to install / update or uninstall, install preselected; ctrl+c holds the shocked owl, leaves the screen and rejects. */
  async chooseMode(): Promise<Mode> {
    this.screen.enter();
    try {
      return await this.prompts.select<Mode>({
        message: this.messages.modeTitle,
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
   * Draws the warnings, the report lines and the failure with the shocked owl
   * or the outro with the owl in love, holds that frame, leaves the screen and
   * prints the same summary inline. When a resize shrank the terminal below
   * the minimum during the install, which is never interrupted, the screen is
   * already left: the summary is printed inline and the size error thrown —
   * after a successful install worded for a finished setup so nobody runs it
   * again, after a failed one the usual size error.
   */
  async installSummary(summary: InstallSummary): Promise<void> {
    try {
      if (this.screen.isEntered) {
        this.screen.render({
          breadcrumb: this.breadcrumb("done"),
          content: this.summaryLines(summary),
          help: "",
          pose: summary.failure === undefined ? "love" : "shocked",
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

  private summaryLines(summary: InstallSummary): ContentLine[] {
    const ending: ContentLine =
      summary.failure === undefined
        ? { text: fill(this.messages.outro, summary.outroValues) }
        : { text: `${FAILURE_SYMBOL} ${summary.failure}`, style: "warning" };
    return [
      ...summary.warnings.map(warningLine),
      ...summary.lines.map(reportLine),
      { text: "" },
      ending,
    ];
  }
}

function reportLine(line: ReportLine): ContentLine {
  return line.warning ? warningLine(line.text) : { text: line.text };
}

function warningLine(text: string): ContentLine {
  return { text: `${WARNING_SYMBOL} ${text}`, style: "warning" };
}
