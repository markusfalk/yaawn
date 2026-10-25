import process from "node:process";
import { type Writable } from "node:stream";

import { confirm, intro, isCancel, log, outro, select, spinner } from "@clack/prompts";

import { fill, type Messages } from "../config/index.js";
import { FACE_PAUSE_MS, Owl, type OwlFace, type OwlInput } from "./owl.js";
import { Palette } from "./palette.js";
import {
  MODE_INSTALL,
  MODE_UNINSTALL,
  type InstallSummary,
  type Mode,
  type UninstallReport,
} from "./report.js";
import { sanitize } from "./sanitize.js";

/** The terminal the renderer writes to and prompts on. */
export type Output = NodeJS.WriteStream;

const LIST_INDENT = "  ";

/** Throws the same error the guard recognises as a Ctrl+C cancellation. */
function cancelled(): Error {
  return Object.assign(new Error("cancelled"), { name: "ExitPromptError" });
}

/**
 * Writes the installer's output with @clack/prompts: the left-rail guide,
 * step symbols, animated spinner and interactive prompts. Every text comes
 * from the config messages, and every printed string is sanitized.
 */
export class Renderer {
  private readonly palette: Palette;
  private readonly output: Writable;
  private readonly owl: Owl | undefined;

  /** The owl mascot animates only when input is given; without it no owl is shown. */
  constructor(
    private readonly messages: Messages,
    brandColor: string,
    output: Output,
    input?: OwlInput,
    env: NodeJS.ProcessEnv = process.env,
  ) {
    this.palette = new Palette(brandColor, output, env);
    this.output = output;
    this.owl = input === undefined ? undefined : new Owl({ output, input, env, paint: this.palette.brand });
  }

  /** Starts the owl; called by intro and chooseMode. Protected so test subclasses can start it without showing a real prompt. */
  protected startOwl(): void {
    this.owl?.start();
  }

  /** Starts the owl, then prints the branded title block for the given package version below it. */
  intro(version: string): void {
    this.startOwl();
    const values = { version };
    intro(this.palette.title(this.text(this.messages.introTitle, values)), { output: this.output });
    log.message(this.text(this.messages.introSubtitle, values), { output: this.output });
    log.message(this.text(this.messages.intro, values), { output: this.output });
  }

  /** Prints the closing block with the next steps; values fill its placeholders. */
  outro(values: Readonly<Record<string, string>>): void {
    outro(this.text(this.messages.outro, values), { output: this.output });
  }

  info(text: string): void {
    log.info(sanitize(text), { output: this.output });
  }

  /** Prints a skipped or unexpected step, marked by a symbol as well as colour. */
  warn(text: string): void {
    log.warn(sanitize(text), { output: this.output });
  }

  /** Runs task behind the "installing" spinner while the owl waits. */
  async installing<T>(task: () => Promise<T>): Promise<T> {
    this.owl?.wait();
    const s = spinner({ output: this.output });
    s.start(this.text(this.messages.installing));
    try {
      const result = await task();
      s.stop(this.text(this.messages.installing));
      return result;
    } catch (error) {
      s.stop(this.text(this.messages.installing));
      throw error;
    }
  }

  /** Runs task behind the "removing" spinner. */
  async uninstalling<T>(task: () => Promise<T>): Promise<T> {
    const s = spinner({ output: this.output });
    s.start(this.text(this.messages.uninstalling));
    try {
      const result = await task();
      s.stop(this.text(this.messages.uninstalling));
      return result;
    } catch (error) {
      s.stop(this.text(this.messages.uninstalling));
      throw error;
    }
  }

  /**
   * Stops the owl with its final face — love pauses so the user can see it —
   * then prints the warnings and install output, then the failure or, on
   * success, the outro.
   */
  installSummary(summary: InstallSummary): void {
    this.dispose(summary.failure === undefined ? "love" : "shocked", summary.failure === undefined ? FACE_PAUSE_MS : 0);
    summary.warnings.forEach((warning) => this.warn(warning));
    summary.lines.forEach((line) => {
      if (line.warning) {
        this.warn(line.text);
      } else {
        log.step(sanitize(line.text), { output: this.output });
      }
    });
    if (summary.failure !== undefined) {
      log.error(sanitize(summary.failure), { output: this.output });
      return;
    }
    this.outro(summary.outroValues);
  }

  /** Stops the owl, showing face when given; without one (Ctrl+C) it just clears. When pauseMs is given with a face, the face stays visible for that long. Safe to call more than once. */
  dispose(face?: OwlFace, pauseMs = 0): void {
    this.owl?.stop(face, pauseMs);
  }

  /** Shows the shocked owl with an "Are you really sure?" speech bubble; the owl stays visible until dispose is called. */
  unsure(): void {
    this.owl?.unsure();
  }

  /** Starts the owl, then asks whether to install / update or uninstall, with install preselected. Ctrl+C rejects with ExitPromptError. */
  async chooseMode(): Promise<Mode> {
    this.startOwl();
    const result = await select<Mode>({
      message: this.text(this.messages.modeTitle),
      options: [
        { value: MODE_INSTALL, label: this.text(this.messages.modeInstall) },
        { value: MODE_UNINSTALL, label: this.text(this.messages.modeUninstall) },
      ],
      initialValue: MODE_INSTALL,
      output: this.output,
    });
    if (isCancel(result)) {
      throw cancelled();
    }
    return result;
  }

  /** Lists entries and asks to remove them, with "No" preselected. Ctrl+C rejects with ExitPromptError. */
  async confirmUninstall(entries: readonly string[]): Promise<boolean> {
    log.message(this.palette.title(this.text(this.messages.uninstallHeaderTitle)), { output: this.output });
    log.message(this.pathList(this.messages.uninstallList, entries), { output: this.output });
    const result = await confirm({
      message: this.text(this.messages.uninstallConfirm),
      active: this.text(this.messages.uninstallYes),
      inactive: this.text(this.messages.uninstallNo),
      initialValue: false,
      output: this.output,
    });
    if (isCancel(result)) {
      throw cancelled();
    }
    return result;
  }

  uninstallCancelled(): void {
    log.warn(this.text(this.messages.uninstallCancelled), { output: this.output });
  }

  /** Prints that no yaawn files were found, followed by the npm hint. */
  nothingToRemove(packageName: string): void {
    log.info(this.text(this.messages.nothingToRemove), { output: this.output });
    log.message(this.npmHint(packageName), { output: this.output });
  }

  /**
   * Lists the removed entries, the pruned folders, the kept-plans note and the
   * npm hint. After a failure it shows the error and what was removed so far
   * instead, without the npm hint.
   */
  uninstallSummary(report: UninstallReport): void {
    if (report.failure !== undefined) {
      log.error(fill(this.messages.uninstallFailed, { error: sanitize(report.failure) }), { output: this.output });
      this.printPathList(this.messages.uninstallRemovedSoFar, report.summary.removed);
      this.printPathList(this.messages.uninstallPruned, report.summary.pruned);
      return;
    }
    this.printPathList(this.messages.uninstallRemoved, report.summary.removed);
    this.printPathList(this.messages.uninstallPruned, report.summary.pruned);
    if (report.summary.keptPlans) {
      log.message(this.text(this.messages.uninstallKeptPlans), { output: this.output });
    }
    log.message(this.npmHint(report.packageName), { output: this.output });
  }

  private printPathList(heading: string, paths: readonly string[]): void {
    if (paths.length === 0) {
      return;
    }
    const lines = paths.map((path) => LIST_INDENT + sanitize(path));
    log.message([this.palette.title(sanitize(heading)), ...lines].join("\n"), { output: this.output });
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

  /** Fills template, then sanitizes the result so neither config nor values can drive the terminal. */
  private text(template: string, values: Readonly<Record<string, string>> = {}): string {
    return sanitize(fill(template, values));
  }
}
