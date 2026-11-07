import path from "node:path";
import { isPromptCancellation, printError } from "../cli/errors.js";
import { EXIT_ERROR, EXIT_OK, type ExitCode } from "../cli/exit-codes.js";
import { resolveProjectRoot } from "../cli/project-root.js";
import {
  fill,
  LoadError,
  type Messages,
  PROJECT_DIR,
  readContextLimitSetting,
  ValidationError,
} from "../config/index.js";
import { type ColorTarget, Palette, sanitize } from "../display/index.js";
import {
  clackPrompts,
  type PromptContext,
  type Prompts,
  type SelectChoice,
} from "../wizard/index.js";
import { type IssueRuns, issuesOf, pickerLabel, renderIssueDetails } from "./issue-details.js";
import {
  issueLogsDir,
  type MetricsLog,
  mergeMetricsLogs,
  metricsLogPath,
  metricsLogPaths,
  readMetricsLog,
  UnsafeLogError,
} from "./log-reader.js";
import { buildReport, hasTokenData } from "./report.js";
import { renderReport, type ReportStyle, reportWidth } from "./render.js";

/** The process dependencies of the metrics report. */
export interface MetricsDeps {
  /** Where the issue picker reads the keys from. */
  readonly stdin: NodeJS.ReadableStream;
  /**
   * Where the report goes; its columns set the width and its colour support the palette. The screen is cleared
   * by writing CLEAR_SCREEN to it.
   */
  readonly stdout: ColorTarget & NodeJS.WritableStream & { readonly columns?: number };
  readonly stderr: NodeJS.WritableStream;
  readonly env: NodeJS.ProcessEnv;
  readonly cwd: () => string;
  /** Reports whether stdin and stdout are both terminals. */
  readonly isTTY: () => boolean;
  /** The issue picker's prompt functions; @clack/prompts by default. */
  readonly prompts?: Prompts;
}

const QUIT = Symbol("quit");
/** Moves the cursor home and clears the screen, so a picked issue's details show without the output before them. */
export const CLEAR_SCREEN = "\u001b[H\u001b[2J";
/** How many picker options show at once. */
const PICKER_ROWS = 10;

/** Where the project's settings file lives; throws when the path would escape the project. */
export type SettingsPathOf = (projectRoot: string) => string;

/** The parts of the installer config the metrics report needs. */
export interface MetricsConfig {
  readonly settingsPathOf: SettingsPathOf;
  /** The brand colour of the bars; plain text where the palette allows no colour. */
  readonly brandColor: string;
}

/**
 * Prints the token trend of the project's finished implement-plan runs and the limit check of their
 * peak context; without token data it prints a hint to run /yaawn-implement-plan first. An issue
 * picker follows the report: each picked issue clears the screen and prints only its details, then the
 * picker shows again until Quit. Escape or Ctrl+C at the picker ends with exit 0 like Quit. Without a terminal, a
 * bad limit setting or a read error it is one stderr line and exit 1, with nothing on stdout; the
 * terminal is checked before anything is read. Any other picker error is one stderr line and exit 1.
 */
export async function runMetrics(
  messages: Messages,
  deps: MetricsDeps,
  config: MetricsConfig,
): Promise<ExitCode> {
  if (!deps.isTTY()) {
    printError(deps.stderr, messages.metricsNoTerminal);
    return EXIT_ERROR;
  }
  const projectRoot = resolveProjectRoot(deps.env, deps.cwd());
  const limit = readLimitOrReport(projectRoot, config.settingsPathOf, messages, deps.stderr);
  if (limit === undefined) {
    return EXIT_ERROR;
  }
  const log = await readLogsOrReport(projectRoot, messages, deps.stderr);
  if (log === undefined) {
    return EXIT_ERROR;
  }
  if (!log.runs.some(hasTokenData)) {
    deps.stdout.write(`${messages.metricsNoData}\n`);
    return EXIT_OK;
  }
  const style: ReportStyle = {
    width: reportWidth(deps.stdout.columns),
    palette: new Palette(config.brandColor, deps.stdout, deps.env),
  };
  const lines = renderReport(buildReport(log, limit), messages, style);
  deps.stdout.write(`${lines.join("\n")}\n`);
  try {
    await pickIssues(log, limit, messages, deps, style);
  } catch (error) {
    if (isPromptCancellation(error)) {
      return EXIT_OK;
    }
    printError(deps.stderr, fill(messages.metricsPickerFailed, { error: oneLine(messageOf(error)) }));
    return EXIT_ERROR;
  }
  return EXIT_OK;
}

/**
 * Asks for an issue, clears the screen and prints only its details, until Quit is picked. The cursor starts
 * on the first issue and returns to the last picked one; more than PICKER_ROWS options scroll.
 */
async function pickIssues(
  log: MetricsLog,
  limit: number,
  messages: Messages,
  deps: MetricsDeps,
  style: ReportStyle,
): Promise<void> {
  const prompts = deps.prompts ?? clackPrompts;
  const context: PromptContext = { input: deps.stdin, output: deps.stdout };
  const issues = issuesOf(log.runs);
  const choices: SelectChoice<IssueRuns | typeof QUIT>[] = [
    ...issues.map((issue) => ({ value: issue, ...pickerLabel(issue, limit, messages, style.palette) })),
    { value: QUIT, name: sanitize(messages.metricsQuit) },
  ];
  let cursor: IssueRuns | typeof QUIT = issues[0] ?? QUIT;
  for (;;) {
    const picked: IssueRuns | typeof QUIT = await prompts.select<IssueRuns | typeof QUIT>(
      { message: sanitize(messages.metricsPickIssue), choices, default: cursor, maxItems: PICKER_ROWS },
      context,
    );
    if (picked === QUIT) {
      return;
    }
    cursor = picked;
    deps.stdout.write(`${CLEAR_SCREEN}${renderIssueDetails(picked, limit, messages, style).join("\n")}\n`);
  }
}

/** The context limit, or undefined after one stderr line naming the bad setting file or key. */
function readLimitOrReport(
  projectRoot: string,
  settingsPathOf: SettingsPathOf,
  messages: Messages,
  stderr: NodeJS.WritableStream,
): number | undefined {
  try {
    return readContextLimitSetting(settingsPathOf(projectRoot));
  } catch (error) {
    if (error instanceof ValidationError) {
      printError(
        stderr,
        fill(messages.metricsLimitInvalid, { path: oneLine(error.file), setting: error.field }),
      );
      return undefined;
    }
    const loadError = error instanceof LoadError ? error : undefined;
    const file = loadError?.file ?? path.join(projectRoot, PROJECT_DIR);
    const cause = loadError === undefined ? error : loadError.cause;
    printError(
      stderr,
      fill(messages.metricsLimitReadFailed, { path: oneLine(file), error: oneLine(messageOf(cause)) }),
    );
    return undefined;
  }
}

/** Reads the shared log and every issue's own log; the first failing one is reported. */
async function readLogsOrReport(
  projectRoot: string,
  messages: Messages,
  stderr: NodeJS.WritableStream,
): Promise<MetricsLog | undefined> {
  let logPath = issueLogsDir(projectRoot);
  try {
    const logs: { path: string; log: MetricsLog }[] = [];
    for (const nextPath of await metricsLogPaths(projectRoot)) {
      logPath = nextPath;
      logs.push({ path: nextPath, log: await readMetricsLog(nextPath) });
    }
    return mergeMetricsLogs(logs, metricsLogPath(projectRoot));
  } catch (error) {
    if (error instanceof UnsafeLogError) {
      printError(stderr, fill(messages.metricsLogNotRegular, { path: oneLine(logPath) }));
      return undefined;
    }
    printError(
      stderr,
      fill(messages.metricsReadFailed, { path: oneLine(logPath), error: oneLine(messageOf(error)) }),
    );
    return undefined;
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Keeps a value from the disk on one line and free of terminal escape sequences. */
function oneLine(text: string): string {
  return sanitize(text).replace(/\s+/g, " ").trim();
}
