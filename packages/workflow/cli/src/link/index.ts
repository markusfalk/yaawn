export { MissingLinkLayoutError, UnmanagedLinkError } from "./errors.js";
export { linkAgents } from "./install.js";
export {
  countLinkFailures,
  failureReason,
  hasLinkFailure,
  KIND_SYMLINK,
  LINK_ACTION_CREATE,
  LINK_ACTION_REMOVE,
  LINK_CREATED,
  LINK_EXISTED,
  LINK_FAILED,
  LINK_KEPT,
  LINK_REFERENCED,
  LINK_REMOVED,
  LINK_SKIPPED,
  YAAWN_DIR,
  type LinkAction,
  type LinkEntry,
  type LinkKind,
  type LinkResult,
  type LinkStatus,
} from "./types.js";
export {
  findInstalledLinks,
  linkedAgents,
  removeLink,
  removeLinks,
  type LinkRemovalFailure,
  type LinkRemovalResult,
} from "./uninstall.js";
