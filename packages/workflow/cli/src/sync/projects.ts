import { randomBytes } from 'node:crypto';
import { chmod, lstat, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { type Config, contain, removeDir } from '../config/index.js';
import { readSortedDir, toDisplayPath } from './fs-utils.js';

const ISSUE_TEMPLATE_DIR = 'ISSUE_TEMPLATE';
const FRONTMATTER_FENCE = '---';
const PROJECTS_KEY = 'projects:';

/**
 * The project names read from the issue templates before the sync
 * replaces them, keyed by absolute template path, and the templates that
 * could not be read: symlinks or no parseable projects line.
 */
export interface ProjectsCapture {
  readonly names: ReadonlyMap<string, readonly string[]>;
  readonly skipped: ReadonlySet<string>;
}

/**
 * The templates whose projects line was rewritten and the ones left
 * untouched, as project-relative, slash-separated paths.
 */
export interface ProjectsResult {
  readonly updated: readonly string[];
  readonly skipped: readonly string[];
}

/** The frontmatter projects line of one template. */
interface ProjectsLine {
  readonly start: number;
  readonly end: number;
  readonly ending: string;
  readonly names: readonly string[];
}

interface ParsedItem {
  readonly name: string;
  readonly remainder: string;
}

/**
 * Reads the projects line of every prefixed issue template before the
 * sync deletes and re-copies them. It only reads; templates it cannot
 * read are remembered so mergeProjects skips them.
 */
export async function captureProjects(config: Config, projectRoot: string): Promise<ProjectsCapture> {
  const names = new Map<string, readonly string[]>();
  const skipped = new Set<string>();
  for (const template of await issueTemplates(config, projectRoot)) {
    const content = await readTemplate(template);
    const line = content === undefined ? undefined : findProjectsLine(content);
    if (line === undefined) {
      skipped.add(template);
    } else {
      names.set(template, line.names);
    }
  }
  return { names, skipped };
}

/**
 * Writes the union of each template's current names, the captured names
 * and the entered names into its projects line. A template is only
 * written when the merged list differs. Templates skipped at capture are
 * never written, so their earlier names are not silently replaced; they
 * are reported as skipped.
 */
export async function mergeProjects(
  config: Config,
  projectRoot: string,
  capture: ProjectsCapture,
  entered: readonly string[],
): Promise<ProjectsResult> {
  const updated: string[] = [];
  const skipped: string[] = [];
  for (const template of await issueTemplates(config, projectRoot)) {
    const display = toDisplayPath(projectRoot, template);
    if (capture.skipped.has(template)) {
      skipped.push(display);
      continue;
    }
    const outcome = await mergeTemplate(template, capture.names.get(template) ?? [], entered);
    if (outcome === 'skipped') {
      skipped.push(display);
    } else if (outcome === 'updated') {
      updated.push(display);
    }
  }
  return { updated, skipped };
}

async function mergeTemplate(
  template: string,
  captured: readonly string[],
  entered: readonly string[],
): Promise<'updated' | 'unchanged' | 'skipped'> {
  const content = await readTemplate(template);
  const line = content === undefined ? undefined : findProjectsLine(content);
  if (content === undefined || line === undefined) {
    return 'skipped';
  }
  const merged = unionNames(line.names, captured, entered);
  if (merged.length === unionNames(line.names).length) {
    return 'unchanged';
  }
  const rewritten = content.slice(0, line.start) + renderProjectsLine(merged) + line.ending + content.slice(line.end);
  await writeTemplate(template, rewritten);
  return 'updated';
}

/** Lists the prefixed entries of every removeFirst directory named ISSUE_TEMPLATE, in directory order. */
async function issueTemplates(config: Config, projectRoot: string): Promise<string[]> {
  const templates: string[] = [];
  for (const dir of issueTemplateDirs(config, projectRoot)) {
    for (const entry of (await readSortedDir(dir)) ?? []) {
      const template = path.join(dir, entry.name);
      if (entry.name.startsWith(config.settings.filePrefix) && !entry.isDirectory() && !templates.includes(template)) {
        templates.push(template);
      }
    }
  }
  return templates;
}

/** Skips directories that escape the project; the sync plan rejects those itself. */
function issueTemplateDirs(config: Config, projectRoot: string): string[] {
  const dirs: string[] = [];
  for (const target of config.tasks.syncTargets) {
    for (const pattern of target.removeFirst) {
      const dir = removeDir(pattern);
      if (path.posix.basename(dir) !== ISSUE_TEMPLATE_DIR) {
        continue;
      }
      const contained = containOrUndefined(projectRoot, target.target, dir);
      if (contained !== undefined && !dirs.includes(contained)) {
        dirs.push(contained);
      }
    }
  }
  return dirs;
}

function containOrUndefined(root: string, ...elements: string[]): string | undefined {
  try {
    return contain(root, ...elements);
  } catch {
    return undefined;
  }
}

/** Returns undefined when the template is not a regular file, so symlinks are never followed. */
async function readTemplate(template: string): Promise<string | undefined> {
  const info = await lstat(template);
  if (!info.isFile()) {
    return undefined;
  }
  return readFile(template, 'utf8');
}

/** Replaces the template atomically, keeping its file mode, so a failed write never leaves a half-written template. */
async function writeTemplate(template: string, content: string): Promise<void> {
  const info = await lstat(template);
  const temp = path.join(path.dirname(template), `.${path.basename(template)}.${randomBytes(6).toString('hex')}`);
  try {
    await writeFile(temp, content, { flag: 'wx', mode: info.mode & 0o777 });
    await chmod(temp, info.mode & 0o777);
    await rename(temp, template);
  } finally {
    await rm(temp, { force: true });
  }
}

/** Locates the first projects line inside the leading frontmatter block; undefined when there is none or it does not parse. */
export function findProjectsLine(content: string): ProjectsLine | undefined {
  let lineStart = 0;
  let index = 0;
  while (lineStart < content.length) {
    const { body, ending, next } = splitLine(content, lineStart);
    const isFence = body.trim() === FRONTMATTER_FENCE;
    if ((index === 0 && !isFence) || (index > 0 && isFence)) {
      return undefined;
    }
    if (body.startsWith(PROJECTS_KEY)) {
      const names = parseFlowList(body.slice(PROJECTS_KEY.length).trim());
      return names === undefined ? undefined : { start: lineStart, end: next, ending, names };
    }
    lineStart = next;
    index++;
  }
  return undefined;
}

/** Returns the line starting at start without its ending, the ending ("\n", "\r\n" or "") and the start of the next line. */
function splitLine(content: string, start: number): { body: string; ending: string; next: number } {
  const end = content.indexOf('\n', start);
  if (end < 0) {
    return { body: content.slice(start), ending: '', next: content.length };
  }
  const body = content.slice(start, end);
  if (body.endsWith('\r')) {
    return { body: body.slice(0, -1), ending: '\r\n', next: end + 1 };
  }
  return { body, ending: '\n', next: end + 1 };
}

/** Parses a YAML flow sequence of scalars such as ["A", 'B', C]; undefined for anything else. */
export function parseFlowList(value: string): string[] | undefined {
  if (!value.startsWith('[') || !value.endsWith(']') || value.length < 2) {
    return undefined;
  }
  const names: string[] = [];
  let rest = value.slice(1, -1).trim();
  while (rest !== '') {
    const item = parseFlowItem(rest);
    if (item === undefined) {
      return undefined;
    }
    names.push(item.name);
    rest = item.remainder.trim();
    if (rest === '') {
      break;
    }
    if (!rest.startsWith(',')) {
      return undefined;
    }
    rest = rest.slice(1).trim();
    if (rest === '') {
      return undefined;
    }
  }
  return names;
}

function parseFlowItem(item: string): ParsedItem | undefined {
  if (item.startsWith('"')) {
    return parseDoubleQuoted(item);
  }
  if (item.startsWith("'")) {
    return parseSingleQuoted(item);
  }
  const comma = item.indexOf(',');
  const end = comma < 0 ? item.length : comma;
  const name = item.slice(0, end).trim();
  if (name === '' || /["'[\]{}#]/.test(name)) {
    return undefined;
  }
  return { name, remainder: item.slice(end) };
}

function parseDoubleQuoted(item: string): ParsedItem | undefined {
  for (let index = 1; index < item.length; index++) {
    if (item[index] === '\\') {
      index++;
    } else if (item[index] === '"') {
      const name = unquoteDouble(item.slice(1, index));
      return name === undefined ? undefined : { name, remainder: item.slice(index + 1) };
    }
  }
  return undefined;
}

const SIMPLE_ESCAPES: Readonly<Record<string, string>> = {
  a: '\u0007',
  b: '\b',
  f: '\f',
  n: '\n',
  r: '\r',
  t: '\t',
  v: '\v',
  '\\': '\\',
  '"': '"',
  '/': '/',
};

const HEX_ESCAPE_LENGTHS: Readonly<Record<string, number>> = { x: 2, u: 4, U: 8 };

/** One decoded token of a double-quoted scalar and how many characters of the body it spans. */
interface DecodedToken {
  readonly text: string;
  readonly length: number;
}

/** Decodes the body of a double-quoted scalar; undefined for an invalid escape or a raw line break. */
function unquoteDouble(body: string): string | undefined {
  let decoded = '';
  let index = 0;
  while (index < body.length) {
    const token = decodeToken(body, index);
    if (token === undefined) {
      return undefined;
    }
    decoded += token.text;
    index += token.length;
  }
  return decoded;
}

/** Decodes the character or escape sequence starting at start; undefined for a raw line break or an invalid escape. */
function decodeToken(body: string, start: number): DecodedToken | undefined {
  const character = body.charAt(start);
  if (character === '\n' || character === '\r') {
    return undefined;
  }
  if (character !== '\\') {
    return { text: character, length: 1 };
  }
  return decodeEscape(body, start);
}

/** Decodes the escape sequence whose backslash sits at start; undefined when it is not a valid YAML escape. */
function decodeEscape(body: string, start: number): DecodedToken | undefined {
  const escape = body.charAt(start + 1);
  const simple = Object.hasOwn(SIMPLE_ESCAPES, escape) ? SIMPLE_ESCAPES[escape] : undefined;
  if (simple !== undefined) {
    return { text: simple, length: 2 };
  }
  return decodeHexEscape(body, start);
}

/** Decodes a \x, \u or \U escape whose backslash sits at start; undefined for bad digits or a non-scalar code point. */
function decodeHexEscape(body: string, start: number): DecodedToken | undefined {
  const escape = body.charAt(start + 1);
  const digits = Object.hasOwn(HEX_ESCAPE_LENGTHS, escape) ? (HEX_ESCAPE_LENGTHS[escape] ?? 0) : 0;
  const hex = body.slice(start + 2, start + 2 + digits);
  if (digits === 0 || !/^[0-9a-fA-F]+$/.test(hex) || hex.length !== digits) {
    return undefined;
  }
  const codePoint = Number.parseInt(hex, 16);
  if (!isUnicodeScalar(codePoint)) {
    return undefined;
  }
  return { text: String.fromCodePoint(codePoint), length: 2 + digits };
}

/** Whether the code point is a Unicode scalar value: in range and not a surrogate. */
function isUnicodeScalar(codePoint: number): boolean {
  return codePoint <= 0x10ffff && (codePoint < 0xd800 || codePoint > 0xdfff);
}

/** Reads a YAML single-quoted scalar, where a doubled quote stands for one quote. */
function parseSingleQuoted(item: string): ParsedItem | undefined {
  let name = '';
  for (let index = 1; index < item.length; index++) {
    if (item[index] !== "'") {
      name += item.charAt(index);
      continue;
    }
    if (item[index + 1] === "'") {
      name += "'";
      index++;
      continue;
    }
    return { name, remainder: item.slice(index + 1) };
  }
  return undefined;
}

/** The comparison key of a project name; matches the wizard's duplicate check. */
function normalizeName(name: string): string {
  return name.replaceAll('`', '').trim().toLowerCase();
}

/** Merges the lists in order, dropping blanks and case-insensitive duplicates. */
function unionNames(...lists: (readonly string[])[]): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const name of lists.flat().map((entry) => entry.trim())) {
    const key = normalizeName(name);
    if (key !== '' && !seen.has(key)) {
      seen.add(key);
      names.push(name);
    }
  }
  return names;
}

/** Double-quotes and escapes every name, so no name can break out of the sequence. */
function renderProjectsLine(names: readonly string[]): string {
  return `${PROJECTS_KEY} [${names.map((name) => JSON.stringify(name)).join(', ')}]`;
}
