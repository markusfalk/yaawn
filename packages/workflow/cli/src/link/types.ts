import type { Agent } from "../config/index.js";

/** The project-relative directory every link points into. */
export const YAAWN_DIR = ".yaawn";

export const LINK_CREATED = "created";
export const LINK_EXISTED = "existed";
export const LINK_SKIPPED = "skipped";
export const LINK_FAILED = "failed";
export const LINK_REMOVED = "removed";
/** A file link whose path is the project's own file, which already names the link's .yaawn file. */
export const LINK_REFERENCED = "referenced";
/** A file link whose path is the project's own file, kept untouched; it does not name the link's .yaawn file yet. */
export const LINK_KEPT = "kept";

/** The outcome of one link or of the Vibe skill_paths entry. */
export type LinkStatus =
  | typeof LINK_CREATED
  | typeof LINK_EXISTED
  | typeof LINK_SKIPPED
  | typeof LINK_FAILED
  | typeof LINK_REMOVED
  | typeof LINK_REFERENCED
  | typeof LINK_KEPT;

export const KIND_SYMLINK = "symlink";
export const KIND_CONFIG = "config";

/** Tells a symlink from the ".yaawn/skills" entry in Vibe's skill_paths. */
export type LinkKind = typeof KIND_SYMLINK | typeof KIND_CONFIG;

/** Reports one link or the Vibe skill_paths entry. */
export interface LinkResult {
  readonly kind: LinkKind;
  readonly status: LinkStatus;
  /** The project-relative, slash-separated link or config file. */
  readonly path: string;
  /**
   * The slash-separated link target relative to the link's folder, as
   * `ln -s <target> <path>` run from the project root would create it;
   * for the config file, the skill_paths entry; for a referenced or kept
   * file, the project-relative .yaawn file its own file should name.
   */
  readonly target: string;
  /** For a skipped or failed symlink, the command that creates it by hand from the project root. */
  readonly manualCommand?: string;
  /** Set when status is "failed". */
  readonly error?: unknown;
}

/** One installed yaawn link or skill_paths entry, found for removal. */
export interface LinkEntry {
  readonly kind: LinkKind;
  /** The agent the link or entry wires up. */
  readonly agent: Agent;
  /** The project-relative, slash-separated link or config file. */
  readonly path: string;
}

/** Reports whether any link could not be set up. */
export function hasLinkFailure(results: readonly LinkResult[]): boolean {
  return countLinkFailures(results) > 0;
}

/**
 * Counts the skipped and failed links: both leave the agent without a
 * yaawn file and fail the install. A kept file is not counted: the
 * project's own file stays in place and the report names the line to add.
 */
export function countLinkFailures(results: readonly LinkResult[]): number {
  return results.filter(
    (result) => result.status === LINK_FAILED || result.status === LINK_SKIPPED,
  ).length;
}

const NODE_ERROR_CAUSE = /^[A-Z0-9_]+: ([^,]+)(,|$)/;

/**
 * Keeps only the cause of a file system error, without the absolute
 * paths Node puts into its message; the report line names the path.
 */
export function failureReason(error: unknown): string {
  if (error === undefined) {
    return "";
  }
  if (!(error instanceof Error)) {
    return String(error);
  }
  const match = "code" in error ? NODE_ERROR_CAUSE.exec(error.message) : null;
  return match?.[1] ?? error.message;
}
