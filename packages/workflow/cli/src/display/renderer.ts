import { confirm, select } from "@inquirer/prompts";

import { fill, type Messages } from "../config/index.js";
import { Palette } from "./palette.js";
import {
  MODE_INSTALL,
  MODE_UNINSTALL,
  type InstallSummary,
  type Mode,
  type ReportLine,
  type UninstallReport,
  type UninstallSummary,
} from "./report.js";
import { sanitize } from "./sanitize.js";
import { withSpinner } from "./spinner.js";

/** The terminal the renderer writes to and prompts on. */
export type Output = NodeJS.WriteStream;

const WARNING_MARKER = "⚠ ";
const LIST_INDENT = "  ";
const BLOCK_SEPARATOR = "\n\n";

/**
 * Writes the installer's output as plain sequential lines. Every text comes
 * from the config messages, and every printed string is sanitized.
 */
export class Renderer {
  private readonly palette: Palette;

  constructor(
    private readonly messages: Messages,
    brandColor: string,
    private readonly output: Output,
  ) {
    this.palette = new Palette(brandColor, output);
  }

  /** Prints the branded title block for the given package version. */
  intro(version: string): void {
    const values = { version };
    this.println(this.palette.title(this.text(this.messages.introTitle, values)));
    this.println(this.palette.muted(this.text(this.messages.introSubtitle, values)));
    this.println("");
    this.println(this.text(this.messages.intro, values));
  }

  /** Prints the closing block with the next steps; values fill its placeholders. */
  outro(values: Readonly<Record<string, string>>): void {
    this.println("");
    this.println(this.palette.title(this.text(this.messages.outroTitle, values)));
    this.println(this.text(this.messages.outro, values));
  }

  info(text: string): void {
    this.println(sanitize(text));
  }

  /** Prints a skipped or unexpected step, marked by a symbol as well as colour. */
  warn(text: string): void {
    this.println(this.warningLine(text));
  }

  /** Runs task behind the "installing" spinner. */
  installing<T>(task: () => Promise<T>): Promise<T> {
    return withSpinner(this.output, this.text(this.messages.installing), task);
  }

  /** Runs task behind the "removing" spinner. */
  uninstalling<T>(task: () => Promise<T>): Promise<T> {
    return withSpinner(this.output, this.text(this.messages.uninstalling), task);
  }

  /** Prints the warnings and install output, then the failure or, on success, the outro. */
  installSummary(summary: InstallSummary): void {
    summary.warnings.forEach((warning) => this.warn(warning));
    summary.lines.forEach((line) => this.println(this.reportLine(line)));
    if (summary.failure !== undefined) {
      this.warn(summary.failure);
      return;
    }
    this.outro(summary.outroValues);
  }

  /** Asks whether to install / update or uninstall, with install preselected. Ctrl+C rejects with ExitPromptError. */
  chooseMode(): Promise<Mode> {
    return select<Mode>(
      {
        message: this.text(this.messages.modeTitle),
        choices: [
          { name: this.text(this.messages.modeInstall), value: MODE_INSTALL },
          { name: this.text(this.messages.modeUninstall), value: MODE_UNINSTALL },
        ],
        default: MODE_INSTALL,
        theme: this.promptTheme(),
      },
      { output: this.output },
    );
  }

  /** Lists entries and asks to remove them, with "No" preselected. Ctrl+C rejects with ExitPromptError. */
  confirmUninstall(entries: readonly string[]): Promise<boolean> {
    this.println(this.palette.title(this.text(this.messages.uninstallHeaderTitle)));
    this.println("");
    this.println(this.pathList(this.messages.uninstallList, entries));
    this.println("");
    return confirm(
      {
        message: this.text(this.messages.uninstallConfirm),
        default: false,
        transformer: (confirmed) => this.text(confirmed ? this.messages.uninstallYes : this.messages.uninstallNo),
        theme: this.promptTheme(),
      },
      { output: this.output },
    );
  }

  uninstallCancelled(): void {
    this.println(this.text(this.messages.uninstallCancelled));
  }

  /** Prints that no yaawn files were found, followed by the npm hint. */
  nothingToRemove(packageName: string): void {
    this.println(this.text(this.messages.nothingToRemove));
    this.println(this.npmHint(packageName));
  }

  /**
   * Lists the removed entries, the pruned folders, the kept-plans note and the
   * npm hint. After a failure it shows the error and what was removed so far
   * instead, without the npm hint.
   */
  uninstallSummary(report: UninstallReport): void {
    const blocks =
      report.failure === undefined
        ? this.uninstallSuccessBlocks(report.summary, report.packageName)
        : this.uninstallFailureBlocks(report.summary, report.failure);
    this.println(blocks.filter((block) => block !== "").join(BLOCK_SEPARATOR));
  }

  private uninstallSuccessBlocks(summary: UninstallSummary, packageName: string): string[] {
    return [
      this.pathList(this.messages.uninstallRemoved, summary.removed),
      this.pathList(this.messages.uninstallPruned, summary.pruned),
      summary.keptPlans ? this.text(this.messages.uninstallKeptPlans) : "",
      this.npmHint(packageName),
    ];
  }

  private uninstallFailureBlocks(summary: UninstallSummary, failure: string): string[] {
    return [
      this.warningLine(fill(this.messages.uninstallFailed, { error: failure })),
      this.pathList(this.messages.uninstallRemovedSoFar, summary.removed),
      this.pathList(this.messages.uninstallPruned, summary.pruned),
    ];
  }

  /** Renders heading and the paths below it, or "" when there are none. */
  private pathList(heading: string, paths: readonly string[]): string {
    if (paths.length === 0) {
      return "";
    }
    const lines = paths.map((path) => LIST_INDENT + sanitize(path));
    return [this.palette.title(sanitize(heading)), ...lines].join("\n");
  }

  private npmHint(packageName: string): string {
    return this.text(this.messages.uninstallNpmHint, { package: packageName });
  }

  private reportLine(line: ReportLine): string {
    return line.warning ? this.warningLine(line.text) : sanitize(line.text);
  }

  private warningLine(text: string): string {
    return this.palette.warning(WARNING_MARKER + sanitize(text));
  }

  private promptTheme(): { style: { highlight: (text: string) => string } } {
    return { style: { highlight: this.palette.brand } };
  }

  /** Fills template, then sanitizes the result so neither config nor values can drive the terminal. */
  private text(template: string, values: Readonly<Record<string, string>> = {}): string {
    return sanitize(fill(template, values));
  }

  private println(text: string): void {
    this.output.write(`${text}\n`);
  }
}
