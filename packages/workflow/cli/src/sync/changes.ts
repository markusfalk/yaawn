import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { contain, PathEscapeError } from "../config/index.js";
import { DIR_MODE, FILE_MODE } from "./fs-utils.js";

/** The new content of a wizard text-list output file; structurally the wizard's FileChange. */
export interface FileChangeInput {
  readonly fileName: string;
  /** Absolute path inside the project. */
  readonly path: string;
  readonly content: string;
  readonly added: number;
}

/** A file change with its destination validated against the project root. */
export interface PlannedFileChange {
  readonly fileName: string;
  /** Project-relative, slash-separated. */
  readonly destination: string;
  readonly content: string;
  readonly added: number;
}

/** What happened to one wizard output file. */
export interface FileChangeResult {
  readonly fileName: string;
  readonly added: number;
}

/** Validates every change before anything is written; throws PathEscapeError for a path outside the project. */
export function planFileChanges(projectRoot: string, changes: readonly FileChangeInput[]): PlannedFileChange[] {
  return changes.map((change) => {
    const destination = projectRelative(projectRoot, change.path);
    contain(projectRoot, destination);
    return { fileName: change.fileName, destination, content: change.content, added: change.added };
  });
}

function projectRelative(projectRoot: string, target: string): string {
  const relative = path.relative(path.resolve(projectRoot), path.resolve(target));
  if (relative === "" || path.isAbsolute(relative) || relative === ".." || relative.startsWith(`..${path.sep}`)) {
    throw new PathEscapeError(target, projectRoot);
  }
  return relative.split(path.sep).join("/");
}

/** Writes every change that adds at least one item, containing each path again right before the write. */
export async function writeFileChanges(projectRoot: string, changes: readonly PlannedFileChange[]): Promise<FileChangeResult[]> {
  const results: FileChangeResult[] = [];
  for (const change of changes) {
    if (change.added > 0) {
      await mkdir(contain(projectRoot, path.posix.dirname(change.destination)), { recursive: true, mode: DIR_MODE });
      await writeFile(contain(projectRoot, change.destination), change.content, { mode: FILE_MODE });
    }
    results.push({ fileName: change.fileName, added: change.added });
  }
  return results;
}
