import {
  JsonLocation,
  optional,
  readStrictObject,
  readString,
  readStringArrayRecord,
  readStringRecord,
  required,
  sortedKeys,
  toRecord,
} from "./strict-json.js";
import { isFileName } from "./names.js";
import { ValidationError } from "./errors.js";

/** Name of the settings config file. */
export const SETTINGS_FILE = "settings.json";

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const OWNED_PREFIX = /^[a-z0-9]+(-[a-z0-9]+)*-$/;
const LANGUAGE_TAG = /^[a-z0-9]+$/;

const SETTINGS_KEYS = [
  "brandColor",
  "filePrefix",
  "outputFileNames",
  "outputDirNames",
  "settingsFileName",
  "languagePattern",
  "languageLabels",
  "languageImplications",
] as const;

/** settings.json as written: branding, naming and language settings. */
export interface SettingsDocument {
  readonly brandColor: string;
  readonly filePrefix: string;
  readonly outputFileNames: Readonly<Record<string, string>>;
  /** Directories in PROJECT_DIR the wizard writes one file per item into, e.g. one file per user role. */
  readonly outputDirNames: Readonly<Record<string, string>>;
  /** Project settings file in PROJECT_DIR that records the chosen coding agent. */
  readonly settingsFileName: string;
  readonly languagePattern: string;
  readonly languageLabels: Readonly<Record<string, string>>;
  /** Maps a language tag to the tags whose files install along with it, e.g. TypeScript also installs JavaScript. */
  readonly languageImplications: Readonly<Record<string, readonly string[]>>;
}

/** Validated settings; languageRegExp is the compiled languagePattern whose single capture group is the language tag. */
export interface Settings extends SettingsDocument {
  readonly languageRegExp: RegExp;
}

export function decodeSettings(document: unknown): SettingsDocument {
  const at = new JsonLocation(SETTINGS_FILE);
  const object = readStrictObject(document, at, SETTINGS_KEYS);
  return {
    brandColor: required(object, "brandColor", at, readString),
    filePrefix: required(object, "filePrefix", at, readString),
    outputFileNames: required(object, "outputFileNames", at, readStringRecord),
    outputDirNames: optional(object, "outputDirNames", at, readStringRecord, toRecord([])),
    settingsFileName: required(object, "settingsFileName", at, readString),
    languagePattern: required(object, "languagePattern", at, readString),
    languageLabels: required(object, "languageLabels", at, readStringRecord),
    languageImplications: optional(object, "languageImplications", at, readStringArrayRecord, toRecord([])),
  };
}

export function validateSettings(settings: SettingsDocument): Settings {
  if (!HEX_COLOR.test(settings.brandColor)) {
    throw settingsError("brandColor", "must be a hex colour like #0096ff");
  }
  if (!OWNED_PREFIX.test(settings.filePrefix)) {
    throw settingsError("filePrefix", 'must be lowercase letters, digits and hyphens ending in "-"');
  }
  validateOutputFileNames(settings.outputFileNames);
  validateOutputDirNames(settings.outputDirNames, settings.outputFileNames);
  if (!isFileName(settings.settingsFileName)) {
    throw settingsError("settingsFileName", "must be a plain file name");
  }
  validateLanguageLabels(settings.languageLabels);
  validateLanguageImplications(settings.languageImplications);
  return { ...settings, languageRegExp: compileLanguagePattern(settings.languagePattern) };
}

function validateOutputFileNames(outputFileNames: Readonly<Record<string, string>>): void {
  const keys = sortedKeys(outputFileNames);
  if (keys.length === 0) {
    throw settingsError("outputFileNames", "must be a non-empty object");
  }
  const invalidKey = keys.find((key) => !isFileName(outputFileNames[key] ?? ""));
  if (invalidKey !== undefined) {
    throw settingsError(`outputFileNames.${invalidKey}`, "must be a plain file name");
  }
}

/** Keeps every directory a single path segment whose key and name never clash with an output file. */
function validateOutputDirNames(
  outputDirNames: Readonly<Record<string, string>>,
  outputFileNames: Readonly<Record<string, string>>,
): void {
  const fileNames = Object.values(outputFileNames);
  for (const key of sortedKeys(outputDirNames)) {
    const field = `outputDirNames.${key}`;
    const name = outputDirNames[key] ?? "";
    if (!isFileName(name)) {
      throw settingsError(field, "must be a plain directory name");
    }
    if (Object.hasOwn(outputFileNames, key)) {
      throw settingsError(field, "must not reuse a key of outputFileNames");
    }
    if (fileNames.includes(name)) {
      throw settingsError(field, "must not reuse a name of outputFileNames");
    }
  }
}

function compileLanguagePattern(pattern: string): RegExp {
  if (pattern === "") {
    throw settingsError("languagePattern", "is required");
  }
  let compiled: RegExp;
  try {
    compiled = new RegExp(pattern);
  } catch {
    throw settingsError("languagePattern", "must be a valid regular expression");
  }
  if (countCaptureGroups(pattern) !== 1) {
    throw settingsError("languagePattern", "must have exactly one capture group");
  }
  return compiled;
}

// An empty alternative always matches, so the match array has one slot per group.
function countCaptureGroups(pattern: string): number {
  const match = new RegExp(`${pattern}|`).exec("");
  return match === null ? 0 : match.length - 1;
}

function validateLanguageLabels(languageLabels: Readonly<Record<string, string>>): void {
  const invalidKey = sortedKeys(languageLabels).find((key) => key === "" || languageLabels[key] === "");
  if (invalidKey !== undefined) {
    throw settingsError(`languageLabels.${invalidKey}`, "must map a tag to a non-empty label");
  }
}

/** Accepts no implications, but rejects any tag that is not lowercase letters and digits. */
function validateLanguageImplications(implications: Readonly<Record<string, readonly string[]>>): void {
  for (const key of sortedKeys(implications)) {
    const field = `languageImplications.${key}`;
    if (!LANGUAGE_TAG.test(key)) {
      throw settingsError(field, "must be keyed by a language tag of lowercase letters and digits");
    }
    const implied = implications[key] ?? [];
    if (implied.length === 0) {
      throw settingsError(field, "must list at least one language tag");
    }
    if (!implied.every((tag) => LANGUAGE_TAG.test(tag))) {
      throw settingsError(field, "must list language tags of lowercase letters and digits");
    }
  }
}

export function settingsError(field: string, problem: string): ValidationError {
  return new ValidationError(SETTINGS_FILE, field, problem);
}
