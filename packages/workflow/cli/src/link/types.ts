/** The project-relative directory every link points into. */
export const AGENTS_DIR = ".agents";

export const LINK_CREATED = "created";
export const LINK_EXISTED = "existed";
export const LINK_SKIPPED = "skipped";
export const LINK_FAILED = "failed";

/** The outcome of one link or of the managed instruction block. */
export type LinkStatus = typeof LINK_CREATED | typeof LINK_EXISTED | typeof LINK_SKIPPED | typeof LINK_FAILED;

export const KIND_SYMLINK = "symlink";
export const KIND_IMPORTS = "imports";

/** Tells a symlink from the managed instruction block in an agent's memory file (.claude/CLAUDE.md or AGENTS.md). */
export type LinkKind = typeof KIND_SYMLINK | typeof KIND_IMPORTS;

/** Reports one link or the managed instruction block. */
export interface LinkResult {
  readonly kind: LinkKind;
  readonly status: LinkStatus;
  /** The project-relative, slash-separated link or memory file. */
  readonly path: string;
  /**
   * The slash-separated link target relative to the link's folder, as
   * `ln -s <target> <path>` run from the project root would create it;
   * for the instruction block, the instructions folder its lines name.
   */
  readonly target: string;
  /** For a failed symlink, the command that creates it by hand from the project root. */
  readonly manualCommand?: string;
  /** Set when status is "failed". */
  readonly error?: unknown;
}

/** One installed yaawn link or managed instruction block, found for removal. */
export interface LinkEntry {
  readonly kind: LinkKind;
  /** The project-relative, slash-separated link or memory file. */
  readonly path: string;
}

/** Reports whether any result failed. */
export function hasLinkFailure(results: readonly LinkResult[]): boolean {
  return countLinkFailures(results) > 0;
}

export function countLinkFailures(results: readonly LinkResult[]): number {
  return results.filter((result) => result.status === LINK_FAILED).length;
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
