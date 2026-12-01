import type { Agent } from '../config/index.js';

/** The project-relative directory every link points into. */
export const YAAWN_DIR = '.yaawn';

export const LINK_CREATED = 'created';
export const LINK_EXISTED = 'existed';
export const LINK_SKIPPED = 'skipped';
export const LINK_FAILED = 'failed';
export const LINK_REMOVED = 'removed';
/** A file link whose path is the project's own file, which already names the link's .yaawn file. */
export const LINK_REFERENCED = 'referenced';
/** A file link whose path is the project's own file, kept untouched; it does not name the link's .yaawn file yet. */
export const LINK_KEPT = 'kept';
/**
 * A file link whose path is the project's own file, kept untouched; it
 * names a .yaawn file the link's .yaawn file replaces, such as the Codex
 * instructions while Antigravity is selected, so its agents would load
 * the yaawn instructions twice.
 */
export const LINK_SUPERSEDED = 'superseded';

export const KIND_SYMLINK = 'symlink';

/** A result of placing a link: created, kept, skipped or failed to create. */
export const LINK_ACTION_CREATE = 'create';
/** A result of removing a link: removed or failed to remove. */
export const LINK_ACTION_REMOVE = 'remove';

/** Whether a link result comes from placing or from removing the link. */
export type LinkAction = typeof LINK_ACTION_CREATE | typeof LINK_ACTION_REMOVE;

/** The kind of a yaawn link: every link is a symlink. */
export type LinkKind = typeof KIND_SYMLINK;

/** The fields every link result carries. */
interface LinkResultFields {
  readonly kind: LinkKind;
  /** Whether the result comes from placing or from removing the link. */
  readonly action: LinkAction;
  /** The project-relative, slash-separated link. */
  readonly path: string;
  /**
   * The slash-separated link target relative to the link's folder, as
   * `ln -s <target> <path>` run from the project root would create it;
   * for a referenced, kept or superseded file, the project-relative
   * .yaawn file its own file should name.
   */
  readonly target: string;
  /**
   * For a skipped or failed symlink, the command that creates it by hand
   * from the project root; for a failed removal, the command that removes it.
   */
  readonly manualCommand?: string;
  /** Set when status is "failed". */
  readonly error?: unknown;
}

/** Reports one link the linker created, kept, skipped, removed or failed on. */
export interface LinkPlacementResult extends LinkResultFields {
  readonly status:
    | typeof LINK_CREATED
    | typeof LINK_EXISTED
    | typeof LINK_SKIPPED
    | typeof LINK_FAILED
    | typeof LINK_REMOVED;
}

/** The fields every report of the project's own file at the path of a file link carries. */
interface OwnFileFields extends LinkResultFields {
  /**
   * The agents its .yaawn file is meant for, as the line to add names
   * them, e.g. "Codex or Antigravity"; the report line names them.
   */
  readonly readers: string;
}

/**
 * Reports the project's own file at the path of a file link as referenced
 * or kept.
 */
export interface OwnFileKeptResult extends OwnFileFields {
  readonly status: typeof LINK_REFERENCED | typeof LINK_KEPT;
}

/** Reports the project's own file at the path of a file link as superseded. */
export interface OwnFileSupersededResult extends OwnFileFields {
  readonly status: typeof LINK_SUPERSEDED;
  /**
   * The project-relative .yaawn file its own file still names, whose
   * line target replaces.
   */
  readonly outdated: string;
}

/** Reports the project's own file at the path of a file link: referenced, kept or superseded. */
export type OwnFileResult = OwnFileKeptResult | OwnFileSupersededResult;

/** Reports one link. */
export type LinkResult = LinkPlacementResult | OwnFileResult;

/** The outcome of one link. */
export type LinkStatus = LinkResult['status'];

/** One installed yaawn link, found for removal. */
export interface LinkEntry {
  readonly kind: LinkKind;
  /** The agent the link wires up. */
  readonly agent: Agent;
  /** The project-relative, slash-separated link. */
  readonly path: string;
}

/** Reports whether any link could not be set up. */
export function hasLinkFailure(results: readonly LinkResult[]): boolean {
  return countLinkFailures(results) > 0;
}

/** The folder link through which the Vibe CLI and desktop app find the yaawn skills. */
export const VIBE_SKILLS_LINK = '.vibe/skills';

/**
 * Links whose skipped or failed creation only warns: the report line still
 * names the ln -s command, but the install succeeds. A failed removal of
 * such a link still fails the install.
 */
const WARN_ONLY_LINKS: readonly string[] = [VIBE_SKILLS_LINK];

/**
 * Counts the skipped and failed links: both leave the agent without a
 * yaawn file and fail the install. A kept or superseded file is not
 * counted: the project's own file stays in place and the report names the
 * line to add or to replace.
 * A warn-only link that could not be created is not counted either; one
 * that could not be removed is.
 */
export function countLinkFailures(results: readonly LinkResult[]): number {
  return results.filter(isLinkFailure).length;
}

function isLinkFailure(result: LinkResult): boolean {
  const unusable =
    result.status === LINK_FAILED || result.status === LINK_SKIPPED;
  return unusable && !isWarnOnly(result);
}

function isWarnOnly(result: LinkResult): boolean {
  return (
    result.action === LINK_ACTION_CREATE &&
    WARN_ONLY_LINKS.includes(result.path)
  );
}

const NODE_ERROR_CAUSE = /^[A-Z0-9_]+: ([^,]+)(,|$)/;

/**
 * Keeps only the cause of a file system error, without the absolute
 * paths Node puts into its message; the report line names the path.
 */
export function failureReason(error: unknown): string {
  if (error === undefined) {
    return '';
  }
  if (!(error instanceof Error)) {
    return String(error);
  }
  const match = 'code' in error ? NODE_ERROR_CAUSE.exec(error.message) : null;
  return match?.[1] ?? error.message;
}
