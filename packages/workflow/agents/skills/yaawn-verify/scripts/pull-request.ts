import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
} from 'node:fs';
import path from 'node:path';
import { gh } from '../../../lib/yaawn-gh.js';
import { changedDomains, changedFilesSince } from '../../../lib/yaawn-changed-domains.js';
import { git, gitErrorReason } from '../../../lib/yaawn-git.js';
import { fetchIssue } from '../../../lib/yaawn-issues.js';
import { type CommitType, type WorkItemType, workItemTypes } from '../../../lib/yaawn-work-item-types.js';
import { mainCopy } from '../../../lib/yaawn-worktrees.js';
import {
  type PrOutcomeMetric,
  issueMetricsLogPath,
  outcomeMetricOf,
} from '../../yaawn-implement/scripts/metrics.js';
import {
  type RecordedOutcome,
  pushMetricsChanges,
  recordIssueOutcome,
} from '../../yaawn-implement/scripts/metrics-commit.js';

// Decisions and gh/git wiring for `verify.ts finish <issue>`: it opens a
// pull request for the issue's branch. It commits and pushes nothing but the
// metrics folder, once the pull request outcome is recorded.

export type VerifyResult = 'passed' | 'failed' | 'missing';

export interface PushedState {
  uncommittedChanges: string;
  hasUpstream: boolean;
  aheadCount: number;
}

const resultPattern = /^Result:\s*(passed|failed)\s*$/m;

export function pushedStateFailures(state: PushedState): string[] {
  const failures: string[] = [];
  if (state.uncommittedChanges.trim() !== '') {
    failures.push('uncommitted changes outside .yaawn/plans — commit and push them, then run again');
  }
  if (!state.hasUpstream) {
    failures.push('the branch has no upstream — push it (git push -u), then run again');
  } else if (state.aheadCount > 0) {
    failures.push(`${state.aheadCount} commit(s) not pushed — push them, then run again`);
  }
  return failures;
}

export function defaultBranchFailure(current: string, defaultBranch: string): string | null {
  if (current === '') {
    return 'HEAD is detached — check out a branch, commit, push, then run again';
  }
  return current === defaultBranch
    ? `on the default branch ${defaultBranch} — create a branch, commit, push, then run again`
    : null;
}

export function parseVerifyResult(summary: string | null): VerifyResult {
  if (summary === null) return 'missing';
  const match = resultPattern.exec(summary);
  return match ? (match[1] as VerifyResult) : 'missing';
}

export function readVerifyResult(summaryPath: string): VerifyResult {
  return parseVerifyResult(existsSync(summaryPath) ? readFileSync(summaryPath, 'utf-8') : null);
}

// --- gh/git wiring

export const currentBranch = (): string => git(['branch', '--show-current']).trim();

export const defaultBranch = async (): Promise<string> =>
  (await gh(['repo', 'view', '--json', 'defaultBranchRef', '--jq', '.defaultBranchRef.name'])).trim();

function hasUpstream(): boolean {
  try {
    git(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']);
    return true;
  } catch {
    return false;
  }
}

function aheadOfUpstream(): number {
  const count = Number(git(['rev-list', '--count', '@{u}..HEAD']).trim());
  if (!Number.isInteger(count)) throw new Error('could not count unpushed commits');
  return count;
}

export function readPushedState(uncommittedChanges: string): PushedState {
  const upstream = hasUpstream();
  return {
    uncommittedChanges,
    hasUpstream: upstream,
    aheadCount: upstream ? aheadOfUpstream() : 0,
  };
}

export async function openPullRequestUrl(branch: string): Promise<string | null> {
  const urls = (await gh([
    'pr', 'list', '--head', branch, '--state', 'open', '--json', 'url', '--jq', '.[].url',
  ]))
    .split('\n')
    .map((url) => url.trim())
    .filter(Boolean);
  return urls[0] ?? null;
}

// A conventional-commit title: `<type>(<domain1>,<domain2>): <issue title>`,
// the scope left out when no domain changed. The issue title stays verbatim.
export function pullRequestTitle(
  commitType: CommitType,
  domains: readonly string[],
  title: string,
): string {
  const scope = domains.length > 0 ? `(${domains.join(',')})` : '';
  return `${commitType}${scope}: ${title}`;
}

const untypedCommitType: CommitType = 'chore';

type ChangedFilesOf = (base: string) => readonly string[];

// The pipeline only opens pull requests for typed issues; an untyped one
// still opens, as a chore without a label.
function workItemTypeOf(issue: number, labels: readonly string[]): WorkItemType | undefined {
  const type = workItemTypes.find((workItemType) => labels.includes(workItemType.typeLabel));
  if (!type) {
    console.log(
      `WARN #${issue} has no type label — the pull request opens with the ${untypedCommitType} type and no label`,
    );
  }
  return type;
}

// The scope is metadata: a failed or empty diff warns and leaves it out
// instead of blocking an already verified pull request.
function scopeDomains(base: string, changedFilesOf: ChangedFilesOf): string[] {
  let files: readonly string[];
  try {
    files = changedFilesOf(base);
  } catch (error) {
    console.log(
      `WARN could not read the changed files against ${base} — the pull request opens without a scope: ${gitErrorReason(error)}`,
    );
    return [];
  }
  if (files.length === 0) {
    console.log(`WARN the diff against ${base} lists no changed files — the pull request opens without a scope`);
  }
  return changedDomains(files);
}

// Title and label travel to gh as separate arguments, never through a shell,
// so an issue title cannot inject commands.
export async function createPullRequest(
  issue: number,
  branch: string,
  base: string,
  changedFilesOf: ChangedFilesOf = changedFilesSince,
): Promise<string> {
  const { title, labels } = await fetchIssue(issue);
  const type = workItemTypeOf(issue, labels);
  const commitType = type?.commitType ?? untypedCommitType;
  const output = await gh([
    'pr', 'create',
    '--title', pullRequestTitle(commitType, scopeDomains(base, changedFilesOf), title),
    '--body', `Closes #${issue}`,
    '--assignee', '@me',
    ...(type ? ['--label', type.typeLabel] : []),
    '--base', base,
    '--head', branch,
  ]);
  const url = output.split('\n').map((line) => line.trim()).filter(Boolean).pop();
  if (!url) throw new Error('gh pr create returned no pull request link');
  return url;
}

// A create that GitHub carried out but answered with an error (say, a 502)
// can leave the pull request without its assignee, and the retry only finds
// it. Assigns the developer then; a pull request someone already assigned is
// left as it is. True when it assigned.
export async function assignIfUnassigned(url: string): Promise<boolean> {
  const assignees = await gh(['pr', 'view', url, '--json', 'assignees', '--jq', '.assignees | length']);
  if (assignees.trim() !== '0') return false;
  await gh(['pr', 'edit', url, '--add-assignee', '@me']);
  return true;
}

export interface PullRequestOutcomeInput {
  readonly issue: number;
  readonly url: string;
  readonly branch: string;
  readonly verifyResult: VerifyResult;
  readonly worktree: string;
  readonly now?: Date;
  readonly mainCopyOf?: () => string;
}

// Records through the metrics seam, which commits and pushes the line and
// returns a failure for the caller's one warning. An outcome already in the
// log is not appended again, but its commit and push still run, so a line an
// earlier finish left behind is pushed now.
export async function recordPullRequestOutcome({
  issue,
  url,
  branch,
  verifyResult,
  worktree,
  now = new Date(),
  mainCopyOf = mainCopy,
}: PullRequestOutcomeInput): Promise<RecordedOutcome> {
  const { number, createdAt } = await pullRequestFacts(url);
  const outcome: PrOutcomeMetric = {
    type: 'outcome',
    timestamp: now.toISOString(),
    issue,
    kind: 'pr',
    number,
    branch,
    state: 'open',
    openedAt: createdAt,
    verifyResult,
  };
  if (logRecordsPullRequest(readLogLines(worktree, issue), outcome)) {
    return {
      logPath: path.join(worktree, issueMetricsLogPath(issue)),
      ...pushMetricsChanges(worktree, 'verify', issue, mainCopyOf),
    };
  }
  return recordIssueOutcome(worktree, issue, outcome, mainCopyOf);
}

interface PullRequestFacts {
  number: number;
  createdAt: string;
}

const pullRequestUrlPattern = /^https:\/\/[^\s]+\/pull\/[1-9]\d*$/;
const maxTimestampLength = 64;
const maxLogBytes = 5 * 1024 * 1024;

// Fails closed: a guessed number or open time is never written to the log.
async function pullRequestFacts(url: string): Promise<PullRequestFacts> {
  if (!pullRequestUrlPattern.test(url)) {
    throw new Error('the pull request link is not a GitHub pull request URL');
  }
  const answer: unknown = JSON.parse(await gh(['pr', 'view', url, '--json', 'number,createdAt']));
  if (!isPullRequestFacts(answer)) {
    throw new Error('gh pr view returned no valid pull request number and open time');
  }
  return { number: answer.number, createdAt: answer.createdAt };
}

function isPullRequestFacts(value: unknown): value is PullRequestFacts {
  if (typeof value !== 'object' || value === null) return false;
  const { number, createdAt } = value as Record<string, unknown>;
  return (
    Number.isSafeInteger(number) &&
    (number as number) > 0 &&
    typeof createdAt === 'string' &&
    createdAt.length <= maxTimestampLength &&
    !Number.isNaN(Date.parse(createdAt))
  );
}

// Windows has no O_NOFOLLOW or O_NONBLOCK.
const O_NOFOLLOW: number | undefined = constants.O_NOFOLLOW;
const O_NONBLOCK: number | undefined = constants.O_NONBLOCK;

// Only a regular file within the size limit is read: never a planted
// symlink, named pipe, or oversized file. A missing log holds no lines.
function readLogLines(worktree: string, issue: number): string[] {
  const logPath = path.join(worktree, issueMetricsLogPath(issue));
  const descriptor = openLog(logPath);
  if (descriptor === undefined) return [];
  try {
    const stats = fstatSync(descriptor);
    if (!stats.isFile()) throw new Error(`${logPath} is not a regular file`);
    if (stats.size > maxLogBytes) {
      throw new Error(`${logPath} is ${stats.size} bytes (limit ${maxLogBytes})`);
    }
    return readFileSync(descriptor, 'utf-8').split('\n');
  } finally {
    closeSync(descriptor);
  }
}

// O_NONBLOCK keeps a named pipe at the log path from blocking the open;
// without it or O_NOFOLLOW, lstat rejects a special file or symlink first.
function openLog(logPath: string): number | undefined {
  try {
    if ((O_NOFOLLOW === undefined || O_NONBLOCK === undefined) && !lstatSync(logPath).isFile()) {
      throw new Error(`${logPath} is not a regular file`);
    }
    return openSync(logPath, constants.O_RDONLY | (O_NOFOLLOW ?? 0) | (O_NONBLOCK ?? 0));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

// Folds the issue's valid lines for this pull request like `npx @yaawn/workflow metrics`
// does — log order, later fields winning — and counts it as recorded only
// when the fold already holds the branch, an open time, and the current
// verification result. Any open time counts: enrichment may rewrite it in
// another format, and re-appending on every finish would break idempotency.
function logRecordsPullRequest(lines: string[], outcome: PrOutcomeMetric): boolean {
  const recorded = lines
    .map(prOutcomeOf)
    .filter(
      (line): line is PrOutcomeMetric =>
        line?.issue === outcome.issue && line.number === outcome.number,
    )
    .reduce<Partial<PrOutcomeMetric>>((folded, line) => ({ ...folded, ...line }), {});
  return (
    recorded.branch === outcome.branch &&
    recorded.openedAt !== undefined &&
    recorded.verifyResult === outcome.verifyResult
  );
}

// A malformed or invalid line records nothing.
function prOutcomeOf(line: string): PrOutcomeMetric | undefined {
  try {
    const outcome = outcomeMetricOf(JSON.parse(line));
    return outcome.kind === 'pr' ? outcome : undefined;
  } catch {
    return undefined;
  }
}
