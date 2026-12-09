import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  writeFileSync,
  type Stats,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  installedPayloadPaths,
  outsideInstalledPayload,
  plansDir,
} from '../../../lib/yaawn-paths.js';
import { compareStrings } from '../../../lib/yaawn-sort.js';
import { suitesPath } from '../../../lib/yaawn-verification.js';
import {
  removeRepairDiff,
  repairDiffPath,
  saveRepairDiff,
} from './session-files.js';
import type { Stage } from './stages.js';

// The repair guard: an unattended repair session must never weaken the
// project's checks. Before the session the worktree's content (tracked and
// untracked files, minus ignored ones and the run's own files, plus the
// commands file) is written to a git tree through a temporary index, and the
// real index file is kept as it was — HEAD, refs and the shared stash stay
// untouched. After the session the diff between the two trees is checked:
// the commands file and CI config unchanged, no deleted test file, no added
// skip/disable marker, dependency files unchanged unless the plan's Files to
// Change lists them, and no staged change in the real index (the run owns
// git). A violation restores the worktree and the real index (fails closed);
// a clean session's diff is saved for the repair review. Git runs with argument arrays only, never
// through a shell. File names come from the agent: shown only sanitized.

// <entries> is `ls-files --stage` (unmerged stages included); <file> is the
// index file's bytes, null when there was none.
interface IndexSnapshot {
  entries: string;
  file: Buffer | null;
}

export interface RepairSnapshot {
  tree: string;
  index: IndexSnapshot;
}

export interface RepairCheck {
  issue: number;
  stage: Stage;
  repair: number;
  // Repo-relative paths of the plan's Files to Change.
  allowedFiles: string[];
}

export interface RepairGuardResult {
  changed: string[];
  violations: string[];
  undone: boolean;
}

// One entry of the session's diff; <from> is set for a rename.
export interface FileChange {
  status: string;
  path: string;
  from?: string;
}

interface TreeChange extends FileChange {
  beforeMode: string;
  afterMode: string;
  beforeBlob: string;
  afterBlob: string;
}

type Git = (args: string[], input?: string) => string;

const maxGitOutput = 256 * 1024 * 1024;
const maxShownViolations = 10;
const maxShownPathLength = 120;
const gitlinkMode = '160000';
const symlinkMode = '120000';
const snapshotArgs = [
  'ls-files',
  '-z',
  '--cached',
  '--others',
  '--exclude-standard',
  '--',
  '.',
  `:(exclude)${plansDir}`,
  ':(exclude).yaawn/metrics',
];

// --- path rules

const testDirectories = new Set([
  '__tests__',
  '__snapshots__',
  'test',
  'tests',
  'spec',
  'e2e',
]);
const testFileNames = [
  /\.(?:test|spec)\./,
  /_(?:test|spec)\./,
  /^test_.+\.py$/,
];

const ciDirectories = [
  '.github/workflows/',
  '.github/actions/',
  '.circleci/',
  '.azure-pipelines/',
  '.buildkite/',
  '.woodpecker/',
];
const ciFiles = new Set([
  '.gitlab-ci.yml',
  'azure-pipelines.yml',
  'Jenkinsfile',
  '.travis.yml',
  'bitbucket-pipelines.yml',
  '.drone.yml',
  '.woodpecker.yml',
  'appveyor.yml',
  '.appveyor.yml',
]);

const dependencyFiles = new Set([
  'package.json',
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'bun.lock',
  'bun.lockb',
  'Pipfile',
  'Pipfile.lock',
  'pyproject.toml',
  'poetry.lock',
  'uv.lock',
  'setup.py',
  'setup.cfg',
  'Cargo.toml',
  'Cargo.lock',
  'go.mod',
  'go.sum',
  'Gemfile',
  'Gemfile.lock',
  'composer.json',
  'composer.lock',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'gradle.lockfile',
  'packages.lock.json',
  'Directory.Packages.props',
  'mix.exs',
  'mix.lock',
  'pubspec.yaml',
  'pubspec.lock',
  'Package.swift',
  'Package.resolved',
  'Podfile',
  'Podfile.lock',
  'deno.json',
  'deno.lock',
]);
const dependencyFileNames = [
  /^requirements.*\.txt$/,
  /\.gemspec$/,
  /\.csproj$/,
  /\.fsproj$/,
];

// Markers in prose skip nothing.
const docExtensions = new Set([
  '.md',
  '.mdx',
  '.markdown',
  '.txt',
  '.rst',
  '.adoc',
]);

export function isTestPath(file: string): boolean {
  const segments = file.split('/');
  const name = segments.at(-1) ?? '';
  return (
    segments.slice(0, -1).some((segment) => testDirectories.has(segment)) ||
    testFileNames.some((pattern) => pattern.test(name))
  );
}

export const isCiConfig = (file: string): boolean =>
  ciFiles.has(file) || ciDirectories.some((dir) => file.startsWith(dir));

export function isDependencyFile(file: string): boolean {
  const name = path.posix.basename(file);
  return (
    dependencyFiles.has(name) ||
    dependencyFileNames.some((pattern) => pattern.test(name))
  );
}

const isDocFile = (file: string): boolean =>
  docExtensions.has(path.posix.extname(file).toLowerCase());

// --- skip/disable markers: each regex is linear (no nested quantifiers)

const testCall = String.raw`(?<![\w$])(?:it|test|describe|context|suite|specify|bench)`;
const modifier = (name: string): [string, RegExp] => [
  `.${name}`,
  new RegExp(String.raw`${testCall}\.${name}\b`, 'g'),
];

const markers: [string, RegExp][] = [
  modifier('skip'),
  modifier('only'),
  modifier('todo'),
  modifier('skipIf'),
  modifier('runIf'),
  [
    'xit/xdescribe',
    /(?<![\w$.])(?:xit|xdescribe|xtest|xcontext|xspecify)\s*\(/g,
  ],
  ['fit/fdescribe', /(?<![\w$.])(?:fit|fdescribe)\s*\(/g],
  ['this.skip()', /\bthis\.skip\s*\(/g],
  ['@Disabled', /@Disabled\b/g],
  ['@Ignore', /@Ignore\b/g],
  ['pytest.mark.skip/skipif/xfail', /\bpytest\.mark\.(?:skip|skipif|xfail)\b/g],
  ['pytest.skip()', /\bpytest\.skip\s*\(/g],
  ['unittest.skip', /\bunittest\.skip/g],
  ['t.Skip()', /\bt\.(?:Skip|SkipNow|Skipf)\s*\(/g],
  ['#[ignore]', /#\[ignore\b/g],
  ['eslint-disable', /eslint-disable/g],
  ['stylelint-disable', /stylelint-disable/g],
  ['@ts-ignore', /@ts-ignore/g],
  ['@ts-nocheck', /@ts-nocheck/g],
  ['@ts-expect-error', /@ts-expect-error/g],
  ['# type: ignore', /#\s*type:\s*ignore/g],
  ['# noqa', /#\s*noqa\b/g],
  ['pylint: disable', /pylint:\s*disable/g],
  ['rubocop:disable', /rubocop:\s*disable/g],
  ['nolint', /\/\/\s*nolint\b/g],
  ['istanbul ignore', /istanbul\s+ignore/g],
  ['c8 ignore', /\bc8\s+ignore/g],
  ['v8 ignore', /\bv8\s+ignore/g],
  ['biome-ignore', /biome-ignore/g],
  ['deno-lint-ignore', /deno-lint-ignore/g],
  ['prettier-ignore', /prettier-ignore/g],
];

const occurrences = (text: string, marker: RegExp): number =>
  text.match(marker)?.length ?? 0;

const trimmedLines = (text: string): string[] =>
  text.split('\n').map((line) => line.trim());

// Lines of <after> no line of <before> pairs with, counting repeats.
function unpairedLines(before: string[], after: string[]): string[] {
  const unpaired = new Map<string, number>();
  before.forEach((line) => unpaired.set(line, (unpaired.get(line) ?? 0) + 1));
  return after.filter((line) => {
    const count = unpaired.get(line) ?? 0;
    unpaired.set(line, count - 1);
    return count <= 0;
  });
}

// Labels of the markers on a line <before> lacks, or that <after> holds more
// often than <before>. An unchanged marker line that only moved is no new
// marker; a marker moved to another test is, and so is an edited line that
// carries one (fails closed).
export function addedMarkers(
  file: string,
  before: string,
  after: string,
): string[] {
  if (isDocFile(file)) return [];
  const newLines = unpairedLines(trimmedLines(before), trimmedLines(after));
  return markers
    .filter(
      ([, marker]) =>
        occurrences(after, marker) > occurrences(before, marker) ||
        newLines.some((line) => occurrences(line, marker) > 0),
    )
    .map(([label]) => label);
}

// --- violation texts

const invisibleCharacters =
  /[\p{Cc}\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/gu;

function shownPath(file: string): string {
  const line = file
    .replace(invisibleCharacters, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return line.length > maxShownPathLength
    ? `${line.slice(0, maxShownPathLength)}…`
    : line;
}

const touchedPaths = (change: FileChange): string[] =>
  change.from === undefined ? [change.path] : [change.from, change.path];

function pathViolations(file: string, allowed: Set<string>): string[] {
  const shown = shownPath(file);
  return [
    file === suitesPath && `changed the verification commands file ${shown}`,
    isCiConfig(file) && `changed the CI config ${shown}`,
    isDependencyFile(file) &&
      !allowed.has(file) &&
      `changed the dependency file ${shown}, which the plan's Files to Change does not list`,
  ].filter((violation): violation is string => violation !== false);
}

function testFileViolations(change: FileChange): string[] {
  if (change.status === 'D' && isTestPath(change.path))
    return [`deleted the test file ${shownPath(change.path)}`];
  if (
    change.from !== undefined &&
    isTestPath(change.from) &&
    !isTestPath(change.path)
  )
    return [
      `renamed the test file ${shownPath(change.from)} to ${shownPath(change.path)}, which is no test path`,
    ];
  return [];
}

// Every rule on the session's changes except the marker rule, which needs
// the files' content.
export function changeViolations(
  changes: FileChange[],
  allowedFiles: string[],
): string[] {
  const allowed = new Set(allowedFiles);
  return changes.flatMap((change) => [
    ...touchedPaths(change).flatMap((file) => pathViolations(file, allowed)),
    ...testFileViolations(change),
  ]);
}

function cappedViolations(violations: string[]): string[] {
  const hidden = violations.length - maxShownViolations;
  return hidden > 0
    ? [...violations.slice(0, maxShownViolations), `and ${hidden} more`]
    : violations;
}

// The note the next repair prompt carries about an undone session.
export const undoneNote = (violations: string[]): string =>
  violations.length === 0
    ? ''
    : ` — the previous repair session was undone because it ${violations.join('; ')}; repair without breaking these guardrails`;

// --- git

const gitEnv = (indexFile?: string): NodeJS.ProcessEnv => ({
  ...process.env,
  GIT_TERMINAL_PROMPT: '0',
  ...(indexFile === undefined ? {} : { GIT_INDEX_FILE: indexFile }),
});

const gitWith =
  (env: NodeJS.ProcessEnv): Git =>
  (args, input) =>
    execFileSync('git', args, {
      env,
      input,
      encoding: 'utf-8',
      maxBuffer: maxGitOutput,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

const git: Git = (args, input) => gitWith(gitEnv())(args, input);

// Runs <work> with a git bound to a fresh, empty temporary index.
function withTempIndex<T>(work: (tempGit: Git) => T): T {
  const dir = mkdtempSync(path.join(tmpdir(), 'yaawn-repair-guard-'));
  try {
    return work(gitWith(gitEnv(path.join(dir, 'index'))));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const nulSeparated = (output: string): string[] =>
  output.split('\0').filter((entry) => entry !== '');

function snapshotPaths(): string[] {
  const listed = nulSeparated(git(snapshotArgs));
  return [
    ...new Set([...listed, ...(existsSync(suitesPath) ? [suitesPath] : [])]),
  ];
}

// Paths are relative to the working directory, so the guard runs only at
// the worktree root (fails closed anywhere else).
function assertWorktreeRoot(): void {
  if (git(['rev-parse', '--show-prefix']).trim() !== '')
    throw new Error('the repair guard runs only at the worktree root');
}

// A git tree of <paths>' worktree content, written through a temporary
// index.
function treeOf(paths: string[]): string {
  return withTempIndex((tempGit) => {
    tempGit(
      ['update-index', '--add', '--remove', '-z', '--stdin'],
      paths.map((file) => `${file}\0`).join(''),
    );
    return tempGit(['write-tree']).trim();
  });
}

function worktreeTree(): string {
  assertWorktreeRoot();
  return treeOf(snapshotPaths());
}

const indexEntries = (): string => git(['ls-files', '--stage', '-z']);

const indexPath = (): string =>
  git(['rev-parse', '--git-path', 'index']).trim();

function takeIndexSnapshot(): IndexSnapshot {
  const file = indexPath();
  return {
    entries: indexEntries(),
    file: existsSync(file) ? readFileSync(file) : null,
  };
}

export function takeRepairSnapshot(): RepairSnapshot {
  return { tree: worktreeTree(), index: takeIndexSnapshot() };
}

// An entry is "<mode> <blob> <stage>\t<path>".
const entryPath = (entry: string): string =>
  entry.slice(entry.indexOf('\t') + 1);

// Paths whose real-index entries differ between <before> and <after>.
export function changedIndexPaths(before: string, after: string): string[] {
  const beforeEntries = nulSeparated(before);
  const afterEntries = nulSeparated(after);
  const beforeSet = new Set(beforeEntries);
  const afterSet = new Set(afterEntries);
  const differing = [
    ...beforeEntries.filter((entry) => !afterSet.has(entry)),
    ...afterEntries.filter((entry) => !beforeSet.has(entry)),
  ];
  return [...new Set(differing.map(entryPath))].sort(compareStrings);
}

const indexViolations = (before: string, after: string): string[] =>
  changedIndexPaths(before, after).map(
    (file) =>
      `changed the git index entry of ${shownPath(file)} (the run owns git)`,
  );

// Parses `diff-tree --raw -z`: ":<mode> <mode> <blob> <blob> <status>\0<path>\0",
// with a second path for a rename or copy.
function treeChanges(before: string, after: string): TreeChange[] {
  const tokens = nulSeparated(
    git(['diff-tree', '-r', '-z', '-M', '--raw', before, after]),
  );
  const changes: TreeChange[] = [];
  let index = 0;
  while (index < tokens.length) {
    const [beforeMode, afterMode, beforeBlob, afterBlob, status] = tokens[index]
      .slice(1)
      .split(' ');
    const kind = status.charAt(0);
    const twoPaths = kind === 'R' || kind === 'C';
    changes.push({
      status: kind,
      path: tokens[index + (twoPaths ? 2 : 1)],
      ...(twoPaths ? { from: tokens[index + 1] } : {}),
      beforeMode,
      afterMode,
      beforeBlob,
      afterBlob,
    });
    index += twoPaths ? 3 : 2;
  }
  return changes;
}

function blobText(blob: string): string | null {
  const content = execFileSync('git', ['cat-file', 'blob', blob], {
    env: gitEnv(),
    maxBuffer: maxGitOutput,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return content.includes(0) ? null : content.toString('utf-8');
}

function markerViolations(change: TreeChange): string[] {
  if (change.status === 'D' || isDocFile(change.path)) return [];
  if ([change.beforeMode, change.afterMode].includes(gitlinkMode)) return [];
  const after = blobText(change.afterBlob);
  const before = change.status === 'A' ? '' : blobText(change.beforeBlob);
  if (after === null || before === null) return [];
  return addedMarkers(change.path, before, after).map(
    (label) =>
      `added the skip/disable marker ${label} in ${shownPath(change.path)}`,
  );
}

// --- restore and save

function removeAddedFile(file: string): void {
  if (path.isAbsolute(file) || file.split('/').includes('..'))
    throw new Error(
      `refusing to remove ${shownPath(file)} outside the worktree`,
    );
  // Removes a symlink itself, never what it points to.
  rmSync(file, { force: true });
}

// Files the session added are removed first, so a symlink it put in place of
// a directory is gone before the snapshot's files are written back.
function restoreSnapshot(before: string, after: string): void {
  const entries = nulSeparated(
    git([
      'diff-tree',
      '-r',
      '-z',
      '--no-renames',
      '--name-status',
      before,
      after,
    ]),
  );
  const pairs = entries.flatMap((entry, index) =>
    index % 2 === 0 ? [{ status: entry, file: entries[index + 1] }] : [],
  );
  pairs
    .filter(({ status }) => status === 'A')
    .forEach(({ file }) => removeAddedFile(file));
  const restored = pairs.filter(({ status }) => status !== 'A');
  if (restored.length === 0) return;
  withTempIndex((tempGit) => {
    tempGit(['read-tree', before]);
    tempGit(
      ['checkout-index', '-f', '-q', '-z', '--stdin'],
      restored.map(({ file }) => `${file}\0`).join(''),
    );
  });
}

// Writes through git's own lock file, so a running git process is never
// overwritten: a held lock throws (fails closed).
function replaceIndexFile(file: string, content: Buffer): void {
  const lock = `${file}.lock`;
  closeSync(openSync(lock, 'wx'));
  try {
    writeFileSync(lock, content);
    renameSync(lock, file);
  } catch (error) {
    rmSync(lock, { force: true });
    throw error;
  }
}

// Puts the real index file back when its entries changed; a failing
// restore throws.
function restoreIndex(index: IndexSnapshot): void {
  if (indexEntries() === index.entries) return;
  if (index.file === null) rmSync(indexPath(), { force: true });
  else replaceIndexFile(indexPath(), index.file);
}

// Puts the worktree and the real index back to <snapshot> without checking
// any rule: for a read-only session that changed files anyway. A failing
// restore throws.
export function restoreRepairSnapshot(snapshot: RepairSnapshot): void {
  restoreSnapshot(snapshot.tree, worktreeTree());
  restoreIndex(snapshot.index);
}

// The repair review reads this diff, so the installed yaawn payload stays
// out of it like out of every review; the guard's own checks still see it.
function saveDiff(before: string, after: string, diffPath: string): void {
  const diff = git([
    'diff',
    '--binary',
    '--no-color',
    '--no-ext-diff',
    '--no-textconv',
    '-M',
    before,
    after,
    '--',
    '.',
    ...outsideInstalledPayload,
  ]);
  mkdirSync(plansDir, { recursive: true });
  saveRepairDiff(diffPath, diff);
}

const changedPaths = (changes: FileChange[]): string[] =>
  [...new Set(changes.flatMap(touchedPaths))].sort(compareStrings);

// --- installed yaawn file detection: checks no rule and restores nothing

// The files at <pathspecs>: tracked, untracked, and ignored alike.
const filesAt = (
  pathspecs: readonly string[],
  gitOptions: string[] = [],
): string[] =>
  nulSeparated(
    git([
      ...gitOptions,
      'ls-files',
      '-z',
      '--cached',
      '--others',
      '--',
      ...pathspecs,
    ]),
  );

// "<mode> <type> <object>" per present path, as `ls-tree` shows it. Built
// without writing to the object database, so an ignored file's content (a
// credential, say) never lands in the repository.
export type InstalledPayloadSnapshot = ReadonlyMap<string, string>;

interface EntryContext {
  blobs: ReadonlyMap<string, string>;
  trustsExecutableBit: boolean;
  objectFormat: string;
}

const trustsExecutableBit = (): boolean =>
  git([
    'config',
    '--type=bool',
    '--default=true',
    '--get',
    'core.fileMode',
  ]).trim() === 'true';

const objectFormat = (): string =>
  git(['rev-parse', '--show-object-format']).trim();

// `hash-object --stdin-paths` reads a path back unchanged only when it is
// one line and not C-quoted.
const isStdinPath = (file: string): boolean => !/^"|[\r\n]/.test(file);

const hashedInLines = (files: string[]): string[] =>
  files.length === 0
    ? []
    : git(
        ['hash-object', '--stdin-paths'],
        files.map((file) => `${file}\n`).join(''),
      )
        .split('\n')
        .filter((line) => line !== '');

// The blob ids `update-index` would store for the regular <files>, with the
// same clean filters — hashed only: without `-w`, nothing is written.
function fileBlobs(files: string[]): Map<string, string> {
  const lined = files.filter(isStdinPath);
  const unlined = files.filter((file) => !isStdinPath(file));
  const hashes = [
    ...hashedInLines(lined),
    ...unlined.map((file) => git(['hash-object', '--', file]).trim()),
  ];
  const ordered = [...lined, ...unlined];
  return new Map(ordered.map((file, index) => [file, hashes[index]]));
}

// Git's blob id of a link's target, hashed in memory.
function symlinkBlob(file: string, format: string): string {
  const target = readlinkSync(file, { encoding: 'buffer' });
  return createHash(format)
    .update(`blob ${target.length}\0`)
    .update(target)
    .digest('hex');
}

// A directory is a nested repository, whose commit the entry leaves out; a
// special file is never read.
function snapshotEntry(
  file: string,
  stats: Stats,
  context: EntryContext,
): string {
  if (stats.isFile()) {
    const executable =
      context.trustsExecutableBit && (stats.mode & 0o100) !== 0;
    const mode = executable ? '100755' : '100644';
    return `${mode} blob ${context.blobs.get(file)}`;
  }
  if (stats.isSymbolicLink())
    return `${symlinkMode} blob ${symlinkBlob(file, context.objectFormat)}`;
  if (stats.isDirectory()) return `${gitlinkMode} commit`;
  return 'special file';
}

// A missing path, such as a deleted tracked file, has no entry.
function snapshotOf(files: string[]): InstalledPayloadSnapshot {
  const present = [...new Set(files)].flatMap((file) => {
    const stats = lstatSync(file, { throwIfNoEntry: false });
    return stats === undefined ? [] : [{ file, stats }];
  });
  const context: EntryContext = {
    blobs: fileBlobs(
      present.filter(({ stats }) => stats.isFile()).map(({ file }) => file),
    ),
    trustsExecutableBit: trustsExecutableBit(),
    objectFormat: objectFormat(),
  };
  return new Map(
    present.map(({ file, stats }) => [
      file,
      snapshotEntry(file, stats, context),
    ]),
  );
}

// A listed path without a wildcard is one link or file the install places;
// a real directory there (a project's own `.vibe/skills`, say) is the
// project's, which the linker leaves alone — its content is never hashed.
const isProjectOwnedDirectory = (pathspec: string): boolean =>
  !pathspec.includes('*') &&
  lstatSync(pathspec, { throwIfNoEntry: false })?.isDirectory() === true;

// The installed yaawn payload's worktree content, ignored files included,
// which the guard's own snapshot leaves out. A link the session swaps for a
// real directory still shows: its entry is gone afterwards.
export function installedPayloadSnapshot(): InstalledPayloadSnapshot {
  assertWorktreeRoot();
  return snapshotOf(
    filesAt(
      installedPayloadPaths.filter(
        (pathspec) => !isProjectOwnedDirectory(pathspec),
      ),
    ),
  );
}

// The installed payload paths a session added, removed, or changed since
// <before>, an installedPayloadSnapshot().
export function installedChangedSince(
  before: InstalledPayloadSnapshot,
): string[] {
  const after = installedPayloadSnapshot();
  const paths = new Set([...before.keys(), ...after.keys()]);
  return [...paths]
    .filter((file) => before.get(file) !== after.get(file))
    .sort(compareStrings);
}

// "<mode> <type> <blob>" per path of <tree> among <paths>.
function treeEntries(tree: string, paths: string[]): Map<string, string> {
  const listed = nulSeparated(
    git(['--literal-pathspecs', 'ls-tree', '-r', '-z', tree, '--', ...paths]),
  );
  return new Map(
    listed.map((entry) => [entryPath(entry), entry.slice(0, entry.indexOf('\t'))]),
  );
}

// The <paths> whose worktree content and mode equal <revision>'s, or that
// neither holds: a conflict session kept that revision's version there.
export function pathsKeptFrom(paths: string[], revision: string): string[] {
  if (paths.length === 0) return [];
  assertWorktreeRoot();
  const worktree = snapshotOf(filesAt(paths, ['--literal-pathspecs']));
  const kept = treeEntries(revision, paths);
  return paths.filter((file) => worktree.get(file) === kept.get(file));
}

// Checks the session since <snapshot>. On a violation the snapshot is
// restored; a failing restore throws, so the stage fails closed.
export function checkRepair(
  snapshot: RepairSnapshot,
  { issue, stage, repair, allowedFiles }: RepairCheck,
): RepairGuardResult {
  const after = worktreeTree();
  const changes = treeChanges(snapshot.tree, after);
  const changed = changedPaths(changes);
  const violations = [
    ...changeViolations(changes, allowedFiles),
    ...changes.flatMap(markerViolations),
    ...indexViolations(snapshot.index.entries, indexEntries()),
  ];
  const diffPath = repairDiffPath(issue, stage, repair);
  if (violations.length === 0) {
    saveDiff(snapshot.tree, after, diffPath);
    return { changed, violations, undone: false };
  }
  removeRepairDiff(diffPath);
  restoreSnapshot(snapshot.tree, after);
  restoreIndex(snapshot.index);
  return { changed, violations: cappedViolations(violations), undone: true };
}
