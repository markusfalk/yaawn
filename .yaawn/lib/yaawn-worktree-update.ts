import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { type GitRunner, gitErrorReason, gitUnattended } from './yaawn-git.js';
import {
  type MainFetch,
  type MainMerge,
  type MainMergeConflict,
  type MainMergeLane,
  type ResolvedMergeCommit,
  abortLeftoverMerge,
  commitLaneWork,
  commitResolvedMerge,
  fastForwardMain,
  fetchMain,
  filesInOneLine,
  hasOwnCommits,
  isBehindMain,
  isLaneStep,
  mergeMain,
  remoteRefPrefix,
} from './yaawn-main-merge.js';
import {
  StepPushFailure,
  issuePattern,
  safeIssueBranch,
  withoutControlCharacters,
} from './yaawn-step-push.js';
import { mainCopy } from './yaawn-worktrees.js';

// Brings an issue worktree up to date with the remote default branch: the
// shared routine every workflow step runs before any other work. It acts on
// the issue's own worktree and branch only, never on the main copy.

// One clashing file and how the conflict session settled it.
export interface SettledFile {
  file: string;
  how: string;
}

// <restored> false: the update could not be undone, so the worktree may
// still hold the merge or its edits; without it, the worktree is as it was.
export type WorktreeUpdate =
  | { kind: 'up-to-date' }
  | { kind: 'updated' }
  | { kind: 'settled'; lines: SettledFile[] }
  | { kind: 'unsettled'; files: string[]; why: string; main?: string; restored?: false }
  | { kind: 'unreachable'; why: string; main?: string; restored?: false }
  | { kind: 'failed'; why: string; main?: string; restored?: false };

// Settles the clashing files of a merge in progress in the worktree. It may
// edit only those files, runs no git write, and writes one
// `<file>: <how it was settled>` line per file to the report path. It
// throws ChangesNotPutBack when it changed files it could not put back.
export type ConflictResolver = (files: string[], reportPath: string) => Promise<void>;

// A resolver's failure that left changes in the worktree: the update is
// then reported as not restored.
export class ChangesNotPutBack extends Error {}

// The workflow step whose work is committed before main is merged, and the
// resolver that settles a clash; without one, a clash stays unsettled.
// <isRunFile> names the files the resolver's run writes itself (its
// transcript and usage files): never a changed file of the merge, and kept
// when the merge is undone.
export interface WorktreeUpdateOptions {
  step: string;
  resolve?: ConflictResolver;
  isRunFile?: (file: string) => boolean;
}

const noRunFile = (): boolean => false;

type ResolvingOptions = WorktreeUpdateOptions & { resolve: ConflictResolver };

// The note in the worktree's git dir that lists the settled files until the
// step's end prints them.
export const mainUpdateNoteName = 'yaawn-main-update.json';

const reportName = 'yaawn-main-update-report.txt';
const maxReportBytes = 64 * 1024;
const reasonLength = 200;
const noNote = 'settled, no note';
const notNoted = "settled, but the settled files could not be noted for the step's end";

const oneLine = (text: string): string =>
  withoutControlCharacters(text).trim().slice(0, reasonLength);

const reasonOf = (error: unknown): string =>
  oneLine(error instanceof StepPushFailure ? error.message : gitErrorReason(error));

// Every guard runs before the fetch, the first git write.
function guardIssueBranch(lane: MainMergeLane): WorktreeUpdate | null {
  try {
    safeIssueBranch(
      lane.worktree,
      lane.issue,
      (lane.mainCopyOf ?? mainCopy)(),
      lane.run ?? gitUnattended,
    );
    return null;
  } catch (error) {
    return { kind: 'failed', why: reasonOf(error) };
  }
}

// <index> is the index before the update, saved as a tree object.
type Behind = { kind: 'behind'; ref: string; head: string; index: string };

const runnerOf = (lane: MainMergeLane): GitRunner => lane.run ?? gitUnattended;

const headOf = (lane: MainMergeLane): string =>
  runnerOf(lane)(['-C', lane.worktree, 'rev-parse', 'HEAD']).trim();

// The work commit stages everything, so undoing the update needs the index
// saved first: staged content that differs from the working file lives only
// there. Throws, before any change, while the index holds unmerged entries.
const indexTreeOf = (lane: MainMergeLane): string =>
  runnerOf(lane)(['-C', lane.worktree, 'write-tree']).trim();

// The issue and the step land in a commit message.
function invalidInput(lane: MainMergeLane, step: string): WorktreeUpdate | null {
  if (!issuePattern.test(String(lane.issue))) return { kind: 'failed', why: 'invalid issue' };
  if (!isLaneStep(step)) return { kind: 'failed', why: 'invalid step' };
  return null;
}

function positionOf(lane: MainMergeLane, ref: string): Behind | WorktreeUpdate {
  try {
    if (!isBehindMain(lane, ref)) return { kind: 'up-to-date' };
    return { kind: 'behind', ref, head: headOf(lane), index: indexTreeOf(lane) };
  } catch (error) {
    return { kind: 'failed', why: reasonOf(error) };
  }
}

const unsettledBy = (conflict: MainMergeConflict, why: string): WorktreeUpdate => ({
  kind: 'unsettled',
  files: conflict.files,
  why: oneLine(why),
});

function updateOf(merge: Exclude<MainMerge, MainMergeConflict>): WorktreeUpdate {
  switch (merge.kind) {
    case 'up-to-date':
      return { kind: 'up-to-date' };
    case 'merged':
      return { kind: 'updated' };
    case 'failed':
      return { kind: 'unsettled', files: [], why: merge.reason };
  }
}

const gitDirOf = (lane: MainMergeLane): string =>
  runnerOf(lane)(['-C', lane.worktree, 'rev-parse', '--absolute-git-dir']).trim();

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

// The report is untrusted: a symlink, a non-file, or an oversized report
// counts as no report.
function readReport(reportPath: string): string {
  try {
    const descriptor = openSync(reportPath, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const stats = fstatSync(descriptor);
      if (!stats.isFile() || stats.size > maxReportBytes) return '';
      return readFileSync(descriptor, 'utf-8');
    } finally {
      closeSync(descriptor);
    }
  } catch {
    return '';
  }
}

const howOf = (file: string, reportLines: string[]): string => {
  const prefix = `${file}: `;
  const line = reportLines.find((reported) => reported.startsWith(prefix));
  const how = line === undefined ? '' : oneLine(line.slice(prefix.length));
  return how === '' ? noNote : how;
};

// One line per clashing file; report lines naming other files are dropped.
function settledLines(files: string[], report: string): SettledFile[] {
  const reportLines = report.split(/\r?\n/);
  return files.map((file) => ({ file: oneLine(file), how: howOf(file, reportLines) }));
}

const settledBody = (lines: SettledFile[]): string =>
  lines.map(({ file, how }) => `${file}: ${how}`).join('\n');

function whyNotSettled(commit: Exclude<ResolvedMergeCommit, { kind: 'committed' }>): string {
  switch (commit.kind) {
    case 'markers-remain':
      return `conflict markers left in ${filesInOneLine(commit.files)}`;
    case 'other-files-changed':
      return `other files changed: ${filesInOneLine(commit.files)}`;
    case 'unreadable':
      return `clashing files unreadable: ${filesInOneLine(commit.files)}`;
    case 'failed':
      return commit.reason;
  }
}

// The step's end reports the settled files from the note alone, so false
// when it cannot be written; a partly written note is removed.
function wroteNote(lane: MainMergeLane, lines: SettledFile[]): boolean {
  const note = mainUpdateNoteOf(lane.worktree, runnerOf(lane));
  if (note === null) return false;
  try {
    rmSync(note, { force: true });
    writeFileSync(note, `${JSON.stringify({ lines })}\n`, { flag: 'wx', mode: 0o600 });
    return true;
  } catch {
    removeNote(note);
    return false;
  }
}

// How a settled file is reported to the Developer.
export const mainUpdateLine = ({ file, how }: SettledFile): string => `main: ${file} — ${how}`;

const isSettledFile = (value: unknown): value is SettledFile =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as SettledFile).file === 'string' &&
  typeof (value as SettledFile).how === 'string';

const isFilled = ({ file, how }: SettledFile): boolean => file !== '' && how !== '';

// The note is untrusted: only well-formed lines count, each made one short line.
function noteLines(note: string): SettledFile[] {
  try {
    const { lines } = JSON.parse(note) as { lines?: unknown };
    if (!Array.isArray(lines)) return [];
    return lines
      .filter(isSettledFile)
      .map(({ file, how }) => ({ file: oneLine(file), how: oneLine(how) }))
      .filter(isFilled);
  } catch {
    return [];
  }
}

// Null without a git dir to hold the note.
function mainUpdateNoteOf(worktree: string, run: GitRunner): string | null {
  try {
    const gitDir = run(['-C', worktree, 'rev-parse', '--absolute-git-dir']).trim();
    return path.join(gitDir, mainUpdateNoteName);
  } catch {
    return null;
  }
}

// Removes the note itself, never what a symlinked note points to; a note
// that cannot be removed only repeats its lines at a later step's end.
function removeNote(note: string): void {
  try {
    rmSync(note, { force: true });
  } catch {
    // The lines were reported already.
  }
}

export function removeMainUpdateNote(worktree: string, run: GitRunner = gitUnattended): void {
  const note = mainUpdateNoteOf(worktree, run);
  if (note !== null) removeNote(note);
}

// The settled files the note lists, read with the report's guards; the note
// goes either way. Without a git dir or a note, there are none.
export function takeMainUpdateNote(worktree: string, run: GitRunner = gitUnattended): SettledFile[] {
  const note = mainUpdateNoteOf(worktree, run);
  if (note === null) return [];
  const lines = noteLines(readReport(note));
  removeNote(note);
  return lines;
}

// Marks an update whose undo failed, or whose resolver left changes it
// could not put back; the mark survives every later undo.
const notRestored = (update: WorktreeUpdate): WorktreeUpdate =>
  'why' in update
    ? { ...update, restored: false }
    : { kind: 'failed', why: 'the update could not be undone', restored: false };

// Null once the resolver returned; else the unsettled update.
async function runResolver(
  resolve: ConflictResolver,
  conflict: MainMergeConflict,
  reportPath: string,
): Promise<WorktreeUpdate | null> {
  try {
    await resolve([...conflict.files], reportPath);
    return null;
  } catch (error) {
    const unsettled = unsettledBy(conflict, `conflict session failed: ${messageOf(error)}`);
    return error instanceof ChangesNotPutBack ? notRestored(unsettled) : unsettled;
  }
}

// Settled means: no marker left, only the clashing files changed, the merge
// commit succeeded (checked by commitResolvedMerge), and the note for the
// step's end was written.
async function settleWith(
  lane: MainMergeLane,
  conflict: MainMergeConflict,
  { resolve, isRunFile = noRunFile }: ResolvingOptions,
  reportPath: string,
): Promise<WorktreeUpdate> {
  const failure = await runResolver(resolve, conflict, reportPath);
  if (failure !== null) return failure;
  const lines = settledLines(conflict.files, readReport(reportPath));
  const message = `${conflict.message}\n\n${settledBody(lines)}`;
  const commit = commitResolvedMerge(lane, { ...conflict, message }, isRunFile);
  if (commit.kind !== 'committed') return unsettledBy(conflict, whyNotSettled(commit));
  if (!wroteNote(lane, lines)) return unsettledBy(conflict, notNoted);
  return { kind: 'settled', lines };
}

// The report sits in the git dir, so it never counts as a changed file.
function freshReportPath(lane: MainMergeLane): string | null {
  try {
    const reportPath = path.join(gitDirOf(lane), reportName);
    rmSync(reportPath, { force: true });
    return reportPath;
  } catch {
    return null;
  }
}

async function settledOrNot(
  lane: MainMergeLane,
  conflict: MainMergeConflict,
  options: WorktreeUpdateOptions,
): Promise<WorktreeUpdate> {
  const { resolve } = options;
  if (resolve === undefined) return unsettledBy(conflict, 'no conflict session');
  const reportPath = freshReportPath(lane);
  if (reportPath === null) return unsettledBy(conflict, 'no place for the conflict report');
  try {
    return await settleWith(lane, conflict, { ...options, resolve }, reportPath);
  } catch (error) {
    // Unsettled, so settleClash still undoes the merge.
    return unsettledBy(conflict, `conflict not settled: ${reasonOf(error)}`);
  } finally {
    removeReport(reportPath);
  }
}

// Never throws past the merge's outcome; a report left behind makes the next
// update find no place for its report, so that one stays unsettled.
function removeReport(reportPath: string): void {
  try {
    rmSync(reportPath, { force: true });
  } catch {
    // The merge's outcome stands; the report is outside the worktree.
  }
}

const untrackedFiles = (lane: MainMergeLane): string[] =>
  runnerOf(lane)(['-C', lane.worktree, 'ls-files', '--others', '--exclude-standard', '-z'])
    .split('\0')
    .filter(Boolean);

// The tracked tree was clean when the merge started, so going back to the
// merge's HEAD loses nothing of the Developer's; files the conflict session
// created are removed, files untracked before the merge and the run's own
// files are kept.
function discardMergeEdits(
  lane: MainMergeLane,
  conflict: MainMergeConflict,
  isRunFile: (file: string) => boolean,
): boolean {
  if (abortLeftoverMerge(lane).kind === 'failed') return false;
  try {
    const run = runnerOf(lane);
    run(['-C', lane.worktree, 'reset', '-q', '--hard', conflict.snapshot.head]);
    const created = untrackedFiles(lane).filter(
      (file) => !conflict.snapshot.untracked.includes(file) && !isRunFile(file),
    );
    if (created.length > 0)
      run(['--literal-pathspecs', '-C', lane.worktree, 'clean', '-f', '-q', '--', ...created]);
    return true;
  } catch {
    return false;
  }
}

// Back to the HEAD and the index before the update, with the work commit's
// content left uncommitted in the worktree; read-tree changes the index only.
function restoreWorktree(lane: MainMergeLane, { head, index }: Behind): boolean {
  if (abortLeftoverMerge(lane).kind === 'failed') return false;
  try {
    const run = runnerOf(lane);
    run(['-C', lane.worktree, 'reset', '-q', '--mixed', head]);
    run(['-C', lane.worktree, 'read-tree', index]);
    return true;
  } catch {
    return false;
  }
}


// An unsettled clash throws away every edit made during the merge.
async function settleClash(
  lane: MainMergeLane,
  conflict: MainMergeConflict,
  options: WorktreeUpdateOptions,
): Promise<WorktreeUpdate> {
  const update = await settledOrNot(lane, conflict, options);
  if (update.kind === 'settled') return update;
  return discardMergeEdits(lane, conflict, options.isRunFile ?? noRunFile)
    ? update
    : notRestored(update);
}

// A branch without own commits fast-forwards; one with own commits gets a
// merge commit.
function mergeMainInto(lane: MainMergeLane, ref: string): MainMerge {
  try {
    return hasOwnCommits(lane, ref) ? mergeMain(lane, ref) : fastForwardMain(lane, ref);
  } catch (error) {
    return { kind: 'failed', reason: reasonOf(error) };
  }
}

async function commitAndMerge(
  lane: MainMergeLane,
  options: WorktreeUpdateOptions,
  ref: string,
): Promise<WorktreeUpdate> {
  const work = commitLaneWork(lane, options.step);
  if (work.kind === 'failed') return { kind: 'failed', why: oneLine(work.reason) };
  const merge = mergeMainInto(lane, ref);
  return merge.kind === 'conflict'
    ? settleClash(lane, merge, options)
    : updateOf(merge);
}

// Fails closed: a throw after the work commit still gets the commit undone.
async function commitAndMergeOrFailed(
  lane: MainMergeLane,
  options: WorktreeUpdateOptions,
  ref: string,
): Promise<WorktreeUpdate> {
  try {
    return await commitAndMerge(lane, options, ref);
  } catch (error) {
    return { kind: 'failed', why: reasonOf(error) };
  }
}

const isMergedIn = (update: WorktreeUpdate): boolean =>
  update.kind === 'updated' || update.kind === 'settled';

// Every change is committed before main is merged; when main is not merged,
// that commit is undone, so the worktree is left as it was.
async function mergeWithWork(
  lane: MainMergeLane,
  options: WorktreeUpdateOptions,
  behind: Behind,
): Promise<WorktreeUpdate> {
  const update = await commitAndMergeOrFailed(lane, options, behind.ref);
  if (isMergedIn(update)) return update;
  return restoreWorktree(lane, behind) ? update : notRestored(update);
}

// `<remote>/<branch>` of a remote-tracking ref.
const mainNameOf = (ref: string): string => oneLine(ref.slice(remoteRefPrefix.length));

// An update that did not bring main in names the main it stayed behind,
// when that main is known.
const namingMain = (update: WorktreeUpdate, ref: string | undefined): WorktreeUpdate =>
  'why' in update && ref !== undefined ? { ...update, main: mainNameOf(ref) } : update;

const unreachableBy = ({ reason, ref }: Extract<MainFetch, { kind: 'skip' }>): WorktreeUpdate =>
  namingMain({ kind: 'unreachable', why: reason }, ref);

export async function updateWorktreeFromMain(
  lane: MainMergeLane,
  options: WorktreeUpdateOptions,
): Promise<WorktreeUpdate> {
  const refused = invalidInput(lane, options.step) ?? guardIssueBranch(lane);
  if (refused !== null) return refused;
  const fetched = fetchMain(lane);
  if (fetched.kind === 'skip') return unreachableBy(fetched);
  const position = positionOf(lane, fetched.ref);
  if (position.kind !== 'behind') return namingMain(position, fetched.ref);
  return namingMain(await mergeWithWork(lane, options, position), fetched.ref);
}
