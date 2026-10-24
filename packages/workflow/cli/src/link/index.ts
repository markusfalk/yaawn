export { MalformedBlockError, MemoryTooLargeError, UnmanagedFileError, UnmanagedLinkError } from "./errors.js";
export { linkAgent } from "./install.js";
export {
  findInstalledLinks,
  removeLink,
  removeLinks,
  type LinkRemovalFailure,
  type LinkRemovalResult,
} from "./uninstall.js";
export {
  AGENTS_DIR,
  countLinkFailures,
  failureReason,
  hasLinkFailure,
  KIND_IMPORTS,
  KIND_SYMLINK,
  LINK_CREATED,
  LINK_EXISTED,
  LINK_FAILED,
  LINK_SKIPPED,
  type LinkEntry,
  type LinkKind,
  type LinkResult,
  type LinkStatus,
} from "./types.js";
