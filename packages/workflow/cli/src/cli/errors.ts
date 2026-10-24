import process from "node:process";

import { fill, LoadError, PathEscapeError, ValidationError, type Messages } from "../config/index.js";
import { packageRootFlag } from "./args.js";
import { EXIT_ERROR, EXIT_INTERRUPTED, type ExitCode } from "./exit-codes.js";

export const fallbackMissingPackageRoot = `workflow: missing ${packageRootFlag} <dir>`;

/** The message templates used to describe an error. */
export interface ErrorTemplates {
  readonly invalidConfig: string;
  readonly configLoadFailed: string;
  readonly pathOutsideRoot: string;
  readonly failed: string;
}

/** Before the config is loaded its messages are unavailable, so these mirror wizard.json. */
export const fallbackTemplates: ErrorTemplates = {
  invalidConfig: "Invalid {file}: {field} {problem}",
  configLoadFailed: "Could not load {file}: {error}",
  pathOutsideRoot: "Path {path} escapes {root}",
  failed: "Install failed: {error}",
};

export function templatesFrom(messages: Messages): ErrorTemplates {
  return {
    invalidConfig: messages.invalidConfig,
    configLoadFailed: messages.configLoadFailed,
    pathOutsideRoot: messages.pathOutsideRoot,
    failed: messages.installFailed,
  };
}

/** Templates without the install-failed prefix, for messages that add their own prefix such as uninstallFailed. */
export function detailTemplates(templates: ErrorTemplates): ErrorTemplates {
  return { ...templates, failed: "{error}" };
}

/** Turns error into one short line naming the file and field where possible; never a stack trace. */
export function describeError(templates: ErrorTemplates, error: unknown): string {
  const validation = findInCauseChain(error, ValidationError);
  if (validation !== undefined) {
    return fillSafely(templates.invalidConfig, {
      file: validation.file,
      field: validation.field,
      problem: validation.problem,
    });
  }
  const load = findInCauseChain(error, LoadError);
  if (load !== undefined) {
    return fillSafely(templates.configLoadFailed, { file: load.file, error: messageOf(load.cause) });
  }
  const escape = findInCauseChain(error, PathEscapeError);
  if (escape !== undefined) {
    return fillSafely(templates.pathOutsideRoot, { path: escape.path, root: escape.root });
  }
  return fillSafely(templates.failed, { error: messageOf(error) });
}

/** Reports whether error is the rejection of a prompt cancelled with Ctrl+C. */
export function isPromptCancellation(error: unknown): boolean {
  return error instanceof Error && error.name === "ExitPromptError";
}

export function printError(stream: NodeJS.WritableStream, text: string): void {
  stream.write(`${text}\n`);
}

/**
 * Runs the installer and turns any escaped error into one stderr line and
 * exit code 1; a cancelled prompt exits with 130 instead.
 */
export async function runWithSafetyNet(
  stderr: NodeJS.WritableStream,
  run: () => Promise<ExitCode>,
): Promise<ExitCode> {
  try {
    return await run();
  } catch (error) {
    return reportEscaped(stderr, error);
  }
}

/** Catches errors thrown outside the awaited run, such as from stray callbacks, and fails closed. */
export function installProcessSafetyNet(stderr: NodeJS.WritableStream): void {
  const failClosed = (error: unknown): void => {
    process.exit(reportEscaped(stderr, error));
  };
  process.on("uncaughtException", failClosed);
  process.on("unhandledRejection", failClosed);
  process.on("SIGINT", () => process.exit(EXIT_INTERRUPTED));
}

function reportEscaped(stderr: NodeJS.WritableStream, error: unknown): ExitCode {
  if (isPromptCancellation(error)) {
    return EXIT_INTERRUPTED;
  }
  printError(stderr, describeError(fallbackTemplates, error));
  return EXIT_ERROR;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

type ErrorClass<T extends Error> = abstract new (...args: never[]) => T;

const maxCauseDepth = 16;

function findInCauseChain<T extends Error>(error: unknown, errorClass: ErrorClass<T>): T | undefined {
  let current = error;
  for (let depth = 0; depth < maxCauseDepth && current instanceof Error; depth++) {
    if (current instanceof errorClass) {
      return current;
    }
    current = current.cause;
  }
  return undefined;
}

// eslint-disable-next-line no-control-regex -- strips terminal control sequences from untrusted values
const controlCharacters = /[\u0000-\u001f\u007f-\u009f]+/g;

/** Keeps every value on one line and free of terminal escape sequences, since paths and errors come from the user's disk. */
function fillSafely(template: string, values: Readonly<Record<string, string>>): string {
  const sanitized = Object.fromEntries(
    Object.entries(values).map(([name, value]): [string, string] => [
      name,
      value.replace(controlCharacters, " ").trim(),
    ]),
  );
  return fill(template, sanitized);
}
