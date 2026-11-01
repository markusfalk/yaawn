import { lstatSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { contain, PathEscapeError } from "../config/index.js";
import { DIR_MODE, FILE_MODE, isMissing } from "./fs-utils.js";

/** The new content of a wizard output file; structurally the wizard's FileChange. */
export interface FileChangeInput {
  readonly fileName: string;
  /** Absolute path inside the project. */
  readonly path: string;
  readonly content: string;
  readonly added: number;
  /** A new file that must not exist yet, such as one role file; it is never overwritten. */
  readonly createOnly?: boolean;
}

/** A file change with its destination validated against the project root. */
export interface PlannedFileChange {
  readonly fileName: string;
  /** Project-relative, slash-separated. */
  readonly destination: string;
  readonly content: string;
  readonly added: number;
  readonly createOnly: boolean;
}

/** What happened to one wizard output file. */
export interface FileChangeResult {
  readonly fileName: string;
  readonly added: number;
}

/** Two changes target the same file, or a create-only change targets a file that already exists. */
export class FileChangeConflictError extends Error {
  override readonly name = "FileChangeConflictError";

  constructor(readonly destination: string) {
    super(`refusing to overwrite ${destination}`);
  }
}

/**
 * Validates every change before anything is written: throws
 * PathEscapeError for a path outside the project and
 * FileChangeConflictError for a destination targeted twice or a
 * create-only destination that already exists.
 */
export function planFileChanges(projectRoot: string, changes: readonly FileChangeInput[]): PlannedFileChange[] {
  const seen = new Set<string>();
  return changes.map((change) => {
    const destination = projectRelative(projectRoot, change.path);
    const absolute = contain(projectRoot, destination);
    const key = destination.toLowerCase();
    if (seen.has(key)) {
      throw new FileChangeConflictError(destination);
    }
    seen.add(key);
    const createOnly = change.createOnly === true;
    if (createOnly && existsWithoutFollowing(absolute)) {
      throw new FileChangeConflictError(destination);
    }
    return { fileName: change.fileName, destination, content: change.content, added: change.added, createOnly };
  });
}

function projectRelative(projectRoot: string, target: string): string {
  const relative = path.relative(path.resolve(projectRoot), path.resolve(target));
  if (relative === "" || path.isAbsolute(relative) || relative === ".." || relative.startsWith(`..${path.sep}`)) {
    throw new PathEscapeError(target, projectRoot);
  }
  return relative.split(path.sep).join("/");
}

function existsWithoutFollowing(target: string): boolean {
  try {
    lstatSync(target);
    return true;
  } catch (error) {
    if (isMissing(error)) {
      return false;
    }
    throw error;
  }
}

/**
 * Writes every change that adds at least one item, creating its
 * directory and containing each path again right before the write. A
 * create-only change is written exclusively, so a file that appeared
 * since planning is never overwritten.
 */
export async function writeFileChanges(projectRoot: string, changes: readonly PlannedFileChange[]): Promise<FileChangeResult[]> {
  const results: FileChangeResult[] = [];
  for (const change of changes) {
    if (change.added > 0) {
      await mkdir(contain(projectRoot, path.posix.dirname(change.destination)), { recursive: true, mode: DIR_MODE });
      await writeChange(projectRoot, change);
    }
    results.push({ fileName: change.fileName, added: change.added });
  }
  return results;
}

async function writeChange(projectRoot: string, change: PlannedFileChange): Promise<void> {
  try {
    await writeFile(contain(projectRoot, change.destination), change.content, {
      mode: FILE_MODE,
      flag: change.createOnly ? "wx" : "w",
    });
  } catch (error) {
    if (change.createOnly && isErrorCode(error, "EEXIST")) {
      throw new FileChangeConflictError(change.destination);
    }
    throw error;
  }
}

function isErrorCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}
