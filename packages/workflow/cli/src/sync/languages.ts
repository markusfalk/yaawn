import { type Config, contain, type SyncTarget } from '../config/index.js';
import { compareNames, pathExists, readSortedDir } from './fs-utils.js';

/** A language-tagged instruction file in the package. */
export interface LanguageFile {
  readonly target: SyncTarget;
  readonly name: string;
  readonly tag: string;
}

/** A selectable language with its display label; installed when one of its files exists in the project. */
export interface Language {
  readonly tag: string;
  readonly label: string;
  readonly installed: boolean;
}

/** The tagged files and one option per tag, sorted by tag. */
export interface Languages {
  readonly files: readonly LanguageFile[];
  readonly options: readonly Language[];
}

/**
 * Collects the tagged files directly inside every target's
 * languageInstructions directory. A language counts as installed when one
 * of its files already exists in the project.
 */
export async function detectLanguages(config: Config, packageRoot: string, projectRoot: string): Promise<Languages> {
  const files: LanguageFile[] = [];
  const installed = new Set<string>();
  for (const target of config.tasks.syncTargets) {
    const found = await targetLanguageFiles(config, target, packageRoot);
    for (const file of found) {
      if (await isLanguageFileInstalled(file, projectRoot)) {
        installed.add(file.tag);
      }
    }
    files.push(...found);
  }
  return { files, options: languageOptions(files, installed, config.settings.languageLabels) };
}

async function targetLanguageFiles(config: Config, target: SyncTarget, packageRoot: string): Promise<LanguageFile[]> {
  if (target.languageInstructions === undefined) {
    return [];
  }
  const entries = await readSortedDir(contain(packageRoot, target.source, target.languageInstructions));
  const files: LanguageFile[] = [];
  for (const entry of entries ?? []) {
    const tag = languageTag(config, entry.name);
    if (tag !== undefined && entry.isFile()) {
      files.push({ target, name: entry.name, tag });
    }
  }
  return files;
}

async function isLanguageFileInstalled(file: LanguageFile, projectRoot: string): Promise<boolean> {
  const destination = contain(projectRoot, file.target.target, file.target.languageInstructions ?? '', file.name);
  return pathExists(destination);
}

/** The language tag captured from a file name, or undefined for untagged files. */
export function languageTag(config: Config, name: string): string | undefined {
  const match = config.settings.languageRegExp.exec(name);
  const tag = match?.[1];
  return tag === undefined || tag === '' ? undefined : tag;
}

function languageOptions(
  files: readonly LanguageFile[],
  installed: ReadonlySet<string>,
  labels: Readonly<Record<string, string>>,
): Language[] {
  const tags = [...new Set(files.map((file) => file.tag))].sort(compareNames);
  return tags.map((tag) => ({ tag, label: languageLabel(tag, labels), installed: installed.has(tag) }));
}

/** The configured label of tag, or the capitalized tag. */
export function languageLabel(tag: string, labels: Readonly<Record<string, string>>): string {
  if (Object.hasOwn(labels, tag)) {
    return labels[tag] ?? tag;
  }
  return tag.charAt(0).toUpperCase() + tag.slice(1);
}

/** Every detected tag, sorted. */
export function allLanguageTags(languages: Languages): string[] {
  return languages.options.map((option) => option.tag);
}

/** The tags already installed in the project; the wizard preselects them. */
export function installedLanguageTags(languages: Languages): string[] {
  return languages.options.filter((option) => option.installed).map((option) => option.tag);
}

/**
 * Returns selected plus the tags each selected tag implies. Implications
 * apply one way only: an implied tag never adds the tag that implied it.
 */
export function expandLanguages(
  selected: readonly string[],
  implications: Readonly<Record<string, readonly string[]>>,
): string[] {
  const expanded = [...selected];
  for (const tag of selected) {
    const implied = Object.hasOwn(implications, tag) ? (implications[tag] ?? []) : [];
    for (const impliedTag of implied) {
      if (!expanded.includes(impliedTag)) {
        expanded.push(impliedTag);
      }
    }
  }
  return expanded;
}
