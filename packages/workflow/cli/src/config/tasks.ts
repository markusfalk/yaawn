import { isFileName, isRelativeDir, isRelativePath, isRemovePattern } from "./names.js";
import {
  JsonLocation,
  optional,
  readArray,
  readStrictObject,
  readString,
  readStringArray,
  readStringRecord,
  required,
  sortedKeys,
  toRecord,
} from "./strict-json.js";

/** Name of the sync task config file. */
export const INSTALL_TASKS_FILE = "install-tasks.json";

/** One payload directory synced into the project. */
export interface SyncTarget {
  readonly source: string;
  readonly target: string;
  readonly seedOnly: readonly string[];
  readonly removeFirst: readonly string[];
  readonly languageInstructions?: string;
  /** Maps a file name directly inside the source to the name it is installed under, for files npm pack would drop (.gitignore). */
  readonly renames: Readonly<Record<string, string>>;
}

/** The sync targets in install order. */
export interface InstallTasks {
  readonly syncTargets: readonly SyncTarget[];
}

const TASKS_KEYS = ["syncTargets"] as const;
const SYNC_TARGET_KEYS = ["source", "target", "seedOnly", "removeFirst", "languageInstructions", "renames"] as const;

export function decodeInstallTasks(document: unknown): InstallTasks {
  const at = new JsonLocation(INSTALL_TASKS_FILE);
  const object = readStrictObject(document, at, TASKS_KEYS);
  return {
    syncTargets: required(object, "syncTargets", at, (value, location) => readArray(value, location, decodeSyncTarget)),
  };
}

function decodeSyncTarget(value: unknown, at: JsonLocation): SyncTarget {
  const object = readStrictObject(value, at, SYNC_TARGET_KEYS);
  const languageInstructions = optional(object, "languageInstructions", at, readString, "");
  return {
    source: required(object, "source", at, readString),
    target: required(object, "target", at, readString),
    seedOnly: optional(object, "seedOnly", at, readStringArray, []),
    removeFirst: optional(object, "removeFirst", at, readStringArray, []),
    ...(languageInstructions === "" ? {} : { languageInstructions }),
    renames: optional(object, "renames", at, readStringRecord, toRecord([])),
  };
}

export function validateInstallTasks(tasks: InstallTasks, ownedPrefix: string): void {
  const at = new JsonLocation(INSTALL_TASKS_FILE).key("syncTargets");
  if (tasks.syncTargets.length === 0) {
    throw at.error("must be a non-empty array");
  }
  tasks.syncTargets.forEach((target, position) => validateSyncTarget(target, at.index(position), ownedPrefix));
}

function validateSyncTarget(target: SyncTarget, at: JsonLocation, ownedPrefix: string): void {
  if (!isRelativeDir(target.source)) {
    throw at.key("source").error("must be a relative directory inside the package");
  }
  if (!isRelativeDir(target.target)) {
    throw at.key("target").error("must be a relative directory inside the project");
  }
  validateSeedOnly(target.seedOnly, at.key("seedOnly"));
  validateRemoveFirst(target.removeFirst, at.key("removeFirst"), ownedPrefix);
  if (target.languageInstructions !== undefined && !isRelativeDir(target.languageInstructions)) {
    throw at.key("languageInstructions").error("must be a relative directory name");
  }
  validateRenames(target.renames, at.key("renames"));
}

function validateSeedOnly(seedOnly: readonly string[], at: JsonLocation): void {
  const position = seedOnly.findIndex((entry) => !isRelativePath(entry));
  if (position !== -1) {
    throw at.index(position).error("must be a relative path inside the target");
  }
}

function validateRemoveFirst(removeFirst: readonly string[], at: JsonLocation, ownedPrefix: string): void {
  const position = removeFirst.findIndex((pattern) => !isRemovePattern(pattern, ownedPrefix));
  if (position !== -1) {
    throw at.index(position).error(`must look like "dir/${ownedPrefix}*" (relative, no "..")`);
  }
}

/** Keeps both sides plain file names, so a rename can never point outside the target directory. */
function validateRenames(renames: Readonly<Record<string, string>>, at: JsonLocation): void {
  const invalidSource = sortedKeys(renames).find((source) => !isFileName(source) || !isFileName(renames[source] ?? ""));
  if (invalidSource !== undefined) {
    throw at.key(invalidSource).error("must map a plain file name to a plain file name");
  }
}

/** Reports whether the source-relative path is only copied when it is missing in the project. */
export function isSeedOnly(target: SyncTarget, relative: string): boolean {
  return target.seedOnly.includes(relative);
}

/** Returns the name a file directly inside the source is installed under. */
export function installedName(target: SyncTarget, name: string): string {
  return Object.hasOwn(target.renames, name) ? (target.renames[name] ?? name) : name;
}

/** Lists the renamed destination names in stable order. */
export function installedRenames(target: SyncTarget): string[] {
  return sortedKeys(target.renames).map((source) => target.renames[source] ?? source);
}
