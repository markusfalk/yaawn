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
  type ReviewPerspective,
  ValidationError,
} from "../config/index.js";
import { type ColorTarget, Palette, sanitize } from "../display/index.js";
import {
  clackPrompts,
  type PromptContext,
  type Prompts,
  type SelectChoice,
} from "../wizard/index.js";
import { aggregatesOf } from "./aggregates.js";
import { renderAggregates } from "./aggregates-render.js";
import { isFailedLane } from "./failures.js";
import { renderIssueDetails } from "./issue-details-render.js";
import { type IssueRuns, issuesOf, pickerLabel } from "./issue-picker.js";
import {
  issueLogsDir,
  type MetricsLog,
  mergeMetricsLogs,
  metricsLogPaths,
  readMetricsLog,
  UnsafeLogError,
} from "./log-reader.js";
import { type Enrichment, enrichOutcomes, type GhRunner } from "./outcomes.js";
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
  /** Runs gh to learn the outcomes GitHub knows; without it the report shows the logged outcomes only. */
  readonly gh?: GhRunner;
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
  /** The review perspectives the package ships, in review order; throws when they cannot be read or are invalid. */
  readonly reviewPerspectives: () => readonly ReviewPerspective[];
}

/**
 * Prints the token trend of the project's finished implement runs and the limit check of their
 * peak context; with neither token data nor a logged outcome it prints a hint to run /yaawn-implement first.
 * Logged outcomes alone are enough: the report then shows an empty token trend and the outcomes and runs as usual.
 * An issue picker follows the report: each picked issue clears the screen and prints only its details, then the
 * picker shows again until Quit. Escape or Ctrl+C at the picker ends with exit 0 like Quit. With gh, the outcomes
 * GitHub knows and the logs do not are cached in the logs first; when gh fails, or a log cannot be written, one line
 * after the report says so. The aggregated outcomes close the report: over GitHub's open backlog when gh listed it,
 * else over the logged issues only, marked as such. Without a terminal, a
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
  if (!hasReportableData(log)) {
    deps.stdout.write(`${messages.metricsNoData}\n`);
    return EXIT_OK;
  }
  const perspectives = config.reviewPerspectives();
  const now = new Date();
  const enrichment = deps.gh === undefined ? undefined : await enrichOutcomes(projectRoot, log, deps.gh, now);
  const enrichedLog = withLearnedOutcomes(log, enrichment);
  const style: ReportStyle = {
    width: reportWidth(deps.stdout.columns),
    palette: new Palette(config.brandColor, deps.stdout, deps.env),
  };
  const lines = [
    ...renderReport(buildReport(enrichedLog, limit, perspectives), messages, style, perspectives),
    "",
    ...renderAggregates(aggregatesOf(enrichedLog, enrichment?.openIssues), messages, style),
  ];
  deps.stdout.write(`${[...lines, ...enrichmentNotes(enrichment, messages)].join("\n")}\n`);
  try {
    await pickIssues(enrichedLog, limit, messages, deps, style, perspectives, now.getTime());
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
 * on the first issue and returns to the last picked one; more than PICKER_ROWS options scroll. now is the report
 * time an open pull request's waiting time runs to.
 */
async function pickIssues(
  log: MetricsLog,
  limit: number,
  messages: Messages,
  deps: MetricsDeps,
  style: ReportStyle,
  perspectives: readonly ReviewPerspective[],
  now: number,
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
    deps.stdout.write(
      `${CLEAR_SCREEN}${renderIssueDetails(picked, limit, messages, style, perspectives, log.outcomes, now).join("\n")}\n`,
    );
  }
}

/**
 * The log has something to report: a run with token data, a failed lane, whose cause matters even without usage, or
 * a logged outcome even when no run has token data.
 */
function hasReportableData(log: MetricsLog): boolean {
  return log.runs.some(hasTokenData) || log.runs.some(isFailedLane) || log.outcomes.length > 0;
}

/** The log with the outcomes learned from GitHub after its logged ones, as the logs will read them. */
function withLearnedOutcomes(log: MetricsLog, enrichment: Enrichment | undefined): MetricsLog {
  return enrichment === undefined ? log : { ...log, outcomes: [...log.outcomes, ...enrichment.outcomes] };
}

/** One line when gh could not be reached and one per log the learned outcomes could not be cached in. */
function enrichmentNotes(enrichment: Enrichment | undefined, messages: Messages): string[] {
  if (enrichment === undefined) {
    return [];
  }
  const offline = enrichment.online ? [] : [messages.metricsOffline];
  const cacheFailures = enrichment.cacheFailures.map(({ path: logPath, error }) =>
    fill(messages.metricsCacheFailed, { path: oneLine(logPath), error: oneLine(error) }),
  );
  return [...offline, ...cacheFailures];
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

/** Reads every issue's own log; the first failing one is reported. */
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
    return mergeMetricsLogs(logs);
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
