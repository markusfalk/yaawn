import { execFile } from 'node:child_process';
import { constants as fsConstants } from 'node:fs';
import fs, { type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  boundedText,
  closeTimeOf,
  countOf,
  hasCode,
  isIssueNumber,
  isRecord,
  ISSUE_LOG_NAME,
  ISSUE_LOGS_SEGMENTS,
  issueLogsDir,
  type LoggedOutcome,
  MAX_BRANCH_LENGTH,
  MAX_NAME_LENGTH,
  type MetricsLog,
  parseOutcomeLine,
  type PrState,
  timeOf,
  UnsafeLogError,
  yaawnLabelsOf,
} from './log-reader.js';
import {
  type IssueOutcome,
  issueOutcomeOf,
  type PrOutcome,
  prOutcomeOf,
  valueLabelAmong,
  valueLabelOf,
} from './report.js';

/** Runs gh with the arguments in the folder and resolves with its stdout; rejects when gh fails or is missing. */
export type GhRunner = (args: readonly string[], cwd: string) => Promise<string>;

/** A log the learned outcomes could not be appended to, and why. */
export interface CacheFailure {
  readonly path: string;
  readonly error: string;
}

/**
 * What one report run learned from GitHub: the outcome lines new to the logs as the logs read them, whether gh
 * answered every call, the open issues when gh listed every one of them, and the logs the new lines could not be
 * appended to.
 */
export interface Enrichment {
  readonly outcomes: readonly LoggedOutcome[];
  readonly online: boolean;
  readonly openIssues: readonly number[] | undefined;
  readonly cacheFailures: readonly CacheFailure[];
}

const GH_TIMEOUT_MS = 20_000;
const GH_MAX_BUFFER_BYTES = 1024 * 1024;
const execFileAsync = promisify(execFile);

/** Runs the real gh without a shell, bounded in time and output. */
export const runGh: GhRunner = async (args, cwd) => {
  const { stdout } = await execFileAsync('gh', [...args], {
    cwd,
    timeout: GH_TIMEOUT_MS,
    maxBuffer: GH_MAX_BUFFER_BYTES,
    encoding: 'utf8',
    windowsHide: true,
  });
  return stdout;
};

// Far below the 1 MiB gh output limit even with many labels per issue.
const OPEN_ISSUES_LIMIT = 500;
const MAX_ISSUE_POLLS = 100;
const MAX_PR_POLLS = 100;
const MAX_DEPLOYMENTS = 5;
// GitHub's largest page.
const DEPLOYMENT_STATUSES_PER_PAGE = 100;
const MAX_DEPLOYMENT_STATUS_PAGES = 3;
const PR_FIELDS = 'number,state,headRefName,createdAt,mergedAt,additions,deletions,reviews,comments,mergeCommit';
const DEPLOY_SOURCE = 'github-deployments';
// A branch passed to gh never starts with "-", so gh can never read it as a flag.
const SAFE_BRANCH = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,254}$/;
const COMMIT_SHA = /^[0-9a-f]{40}$/;
const GH_PR_STATES = new Map<unknown, PrState>([
  ['OPEN', 'open'],
  ['MERGED', 'merged'],
  ['CLOSED', 'closed'],
]);

/** An issue as GitHub knows it; a field is undefined when gh does not report it valid, closedAt null when open. */
type IssueInfo = IssueOutcome;

/** A pull request as GitHub knows it, with the commit it was merged as. */
type GhPullRequest = Omit<PrOutcome, 'verifyResult'> & { readonly mergeCommit: string | undefined };

interface GhDeployment {
  readonly id: number;
  readonly environment: string | undefined;
}

/** The open issues gh listed, and whether they are all of them: every open issue, each with a valid number. */
interface OpenBacklog {
  readonly issues: readonly number[];
  readonly complete: boolean;
}

/** An outcome line ready to append and the outcome the logs will read from it. */
interface LearnedLine {
  readonly line: string;
  readonly outcome: LoggedOutcome;
}

/**
 * Polls GitHub through gh for the outcomes of the logged issues — the open backlog with its labels, each issue's
 * lifecycle, its pull request and the deployments of its merge commit — and appends what the logs do not know yet
 * to each issue's log. The first gh call that fails or answers no JSON ends the polling; what was learned before is
 * still cached. Never throws for gh or the logs: a log that cannot be written is listed in cacheFailures.
 */
export async function enrichOutcomes(
  projectRoot: string,
  log: MetricsLog,
  gh: GhRunner,
  now: Date,
): Promise<Enrichment> {
  const session = new GhSession(gh, projectRoot);
  const enricher = new OutcomeEnricher(session, log, now.toISOString());
  const backlog = await enricher.learnOpenIssues();
  await enricher.learnIssueLifecycles(backlog?.issues ?? []);
  await enricher.learnPullRequests();
  return {
    outcomes: enricher.learned.map((learned) => learned.outcome),
    online: session.online,
    openIssues: backlog?.complete === true ? backlog.issues : undefined,
    cacheFailures: await cacheLearnedLines(projectRoot, enricher.learned),
  };
}

/**
 * Calls gh until the first call fails or answers no JSON; from then on every call answers undefined without
 * running gh.
 */
class GhSession {
  private failed = false;

  constructor(
    private readonly gh: GhRunner,
    private readonly cwd: string,
  ) {}

  get online(): boolean {
    return !this.failed;
  }

  /** gh's answer parsed as JSON; undefined once gh failed, and an answer that is no JSON fails the session. */
  async json(args: readonly string[]): Promise<unknown> {
    if (this.failed) {
      return undefined;
    }
    try {
      return JSON.parse(await this.gh(args, this.cwd)) as unknown;
    } catch {
      this.failed = true;
      return undefined;
    }
  }
}

/** Learns the outcomes GitHub knows and the logs do not; learned holds them in the order they were learned. */
class OutcomeEnricher {
  readonly learned: LearnedLine[] = [];

  constructor(
    private readonly gh: GhSession,
    private readonly log: MetricsLog,
    private readonly timestamp: string,
  ) {}

  /**
   * Learns the open issues with their labels; undefined when gh listed none. Asks for one issue more than it reads,
   * so a backlog larger than that is known as incomplete rather than taken for the whole backlog.
   */
  async learnOpenIssues(): Promise<OpenBacklog | undefined> {
    const answer = await this.gh.json([
      'issue',
      'list',
      '--state',
      'open',
      '--json',
      'number,createdAt,labels',
      '--limit',
      String(OPEN_ISSUES_LIMIT + 1),
    ]);
    if (!Array.isArray(answer)) {
      return undefined;
    }
    const listed = answer.slice(0, OPEN_ISSUES_LIMIT);
    const openIssues = listed.flatMap(openIssueOf);
    openIssues.forEach(({ issue, info }) => this.learnIssue(issue, info));
    return {
      issues: openIssues.map(({ issue }) => issue),
      complete: answer.length <= OPEN_ISSUES_LIMIT && openIssues.length === listed.length,
    };
  }

  /** Learns when each logged issue that is neither open nor known as closed was created and closed. */
  async learnIssueLifecycles(openIssues: readonly number[]): Promise<void> {
    const unsettled = this.loggedIssues()
      .filter((issue) => !openIssues.includes(issue) && !this.isKnownClosed(issue))
      .slice(0, MAX_ISSUE_POLLS);
    for (const issue of unsettled) {
      const answer = await this.gh.json(['issue', 'view', String(issue), '--json', 'createdAt,closedAt,labels']);
      const info = issueInfoOf(answer);
      if (info !== undefined) {
        this.learnIssue(issue, info);
      }
    }
  }

  /**
   * Learns the pull request of each worked issue and, once merged, the deployments of its merge commit. A closed
   * pull request can reopen and a merged one gain deployments, so every one is asked again — those not merged first.
   */
  async learnPullRequests(): Promise<void> {
    for (const issue of this.pullRequestPolls()) {
      await this.learnPullRequest(issue);
    }
  }

  private async learnPullRequest(issue: number): Promise<void> {
    const cached = prOutcomeOf(this.outcomesOf(issue));
    const pullRequest = await this.fetchPullRequest(issue, cached);
    if (pullRequest === undefined) {
      return;
    }
    if (prChanged(cached, pullRequest)) {
      this.learn(issue, 'pr', prFieldsOf(pullRequest));
    }
    if (pullRequest.state === 'merged' && pullRequest.mergeCommit !== undefined) {
      await this.learnDeployments(issue, pullRequest.mergeCommit);
    }
  }

  /** The cached pull request by its number, else the pull request of the issue's latest branch. */
  private async fetchPullRequest(issue: number, cached: PrOutcome | undefined): Promise<GhPullRequest | undefined> {
    if (cached !== undefined) {
      return pullRequestOf(await this.gh.json(['pr', 'view', String(cached.number), '--json', PR_FIELDS]));
    }
    const branch = this.latestBranchOf(issue);
    if (branch === undefined) {
      return undefined;
    }
    const answer = await this.gh.json([
      'pr',
      'list',
      '--head',
      branch,
      '--state',
      'all',
      '--json',
      PR_FIELDS,
      '--limit',
      '1',
    ]);
    return Array.isArray(answer) ? pullRequestOf(answer[0]) : undefined;
  }

  private async learnDeployments(issue: number, mergeCommit: string): Promise<void> {
    const answer = await this.gh.json([
      'api',
      `repos/{owner}/{repo}/deployments?sha=${mergeCommit}&per_page=${String(MAX_DEPLOYMENTS)}`,
    ]);
    const deployments = Array.isArray(answer) ? answer.slice(0, MAX_DEPLOYMENTS).flatMap(deploymentOf) : [];
    for (const { id, environment } of deployments) {
      const deployedAt = await this.firstSuccessOf(id);
      if (deployedAt !== undefined && !this.hasDeploy(issue, deployedAt, environment)) {
        this.learn(issue, 'deploy', { deployedAt: isoOf(deployedAt), environment, source: DEPLOY_SOURCE });
      }
    }
  }

  /**
   * When the deployment first succeeded: the earliest valid success among all its statuses, whatever order GitHub
   * lists them in. Undefined without a valid success, or when its statuses span more pages than are read, since the
   * first success may lie beyond them.
   */
  private async firstSuccessOf(deployment: number): Promise<number | undefined> {
    const successTimes: number[] = [];
    for (let page = 1; page <= MAX_DEPLOYMENT_STATUS_PAGES; page += 1) {
      const statuses = await this.gh.json([
        'api',
        `repos/{owner}/{repo}/deployments/${String(deployment)}/statuses?per_page=${String(DEPLOYMENT_STATUSES_PER_PAGE)}&page=${String(page)}`,
      ]);
      if (!Array.isArray(statuses)) {
        return undefined;
      }
      successTimes.push(...statuses.slice(0, DEPLOYMENT_STATUSES_PER_PAGE).flatMap(successTimeOf));
      if (statuses.length < DEPLOYMENT_STATUSES_PER_PAGE) {
        return successTimes.length === 0 ? undefined : Math.min(...successTimes);
      }
    }
    return undefined;
  }

  /**
   * Learns the issue's lifecycle and labels when they or its value class differ from the cached ones, and its value
   * class when GitHub labels it with a new one. A value label removed on GitHub is learned as the issue line's
   * labels without it, which clears the cached value class.
   */
  private learnIssue(issue: number, info: IssueInfo): void {
    const outcomes = this.outcomesOf(issue);
    const cachedValueLabel = valueLabelOf(outcomes);
    const valueLabel = info.labels === undefined ? cachedValueLabel : valueLabelAmong(info.labels);
    if (issueChanged(issueOutcomeOf(outcomes), info) || valueLabel !== cachedValueLabel) {
      this.learn(issue, 'issue', {
        createdAt: isoOf(info.createdAt),
        closedAt: closedAtFieldOf(info.closedAt),
        labels: info.labels,
      });
    }
    if (valueLabel !== undefined && valueLabel !== cachedValueLabel) {
      this.learn(issue, 'value-class', { label: valueLabel });
    }
  }

  /** Learns one outcome line; a line the logs would not read back the same, or too long a line, is dropped. */
  private learn(issue: number, kind: LoggedOutcome['kind'], fields: Readonly<Record<string, unknown>>): void {
    const line = JSON.stringify({ type: 'outcome', timestamp: this.timestamp, issue, kind, ...fields });
    const outcome = parseOutcomeLine(line);
    if (outcome !== undefined && Buffer.byteLength(line, 'utf8') < MAX_LINE_BYTES) {
      this.learned.push({ line, outcome });
    }
  }

  private isKnownClosed(issue: number): boolean {
    return typeof issueOutcomeOf(this.outcomesOf(issue)).closedAt === 'number';
  }

  private hasDeploy(issue: number, deployedAt: number, environment: string | undefined): boolean {
    return this.outcomesOf(issue).some(
      (outcome) =>
        outcome.kind === 'deploy' && outcome.deployedAt === deployedAt && outcome.environment === environment,
    );
  }

  /** The issue's logged outcomes and the ones learned so far, in log order. */
  private outcomesOf(issue: number): readonly LoggedOutcome[] {
    return [...this.log.outcomes, ...this.learned.map((learned) => learned.outcome)].filter(
      (outcome) => outcome.issue === issue,
    );
  }

  /** The worked issues whose pull request is asked for: those without a merged one first, at most MAX_PR_POLLS. */
  private pullRequestPolls(): readonly number[] {
    const worked = this.workedIssues();
    const merged = worked.filter((issue) => prOutcomeOf(this.outcomesOf(issue))?.state === 'merged');
    return [...worked.filter((issue) => !merged.includes(issue)), ...merged].slice(0, MAX_PR_POLLS);
  }

  /** The issues of the logged runs and outcomes. */
  private loggedIssues(): readonly number[] {
    return distinct([...this.runIssues(), ...this.log.outcomes.map((outcome) => outcome.issue)]);
  }

  /** The issues worked on: those with a logged run or a logged pull request. */
  private workedIssues(): readonly number[] {
    const prIssues = this.log.outcomes.filter((outcome) => outcome.kind === 'pr').map((outcome) => outcome.issue);
    return distinct([...this.runIssues(), ...prIssues]);
  }

  private runIssues(): readonly number[] {
    return this.log.runs.flatMap((run) => (isIssueNumber(run.issue) ? [run.issue] : []));
  }

  /** The branch of the issue's latest run with a branch; undefined when it is none gh can safely be given. */
  private latestBranchOf(issue: number): string | undefined {
    const branch = this.log.runs
      .filter((run) => run.issue === issue && run.branch !== undefined)
      .sort((a, b) => a.time - b.time)
      .at(-1)?.branch;
    return branch !== undefined && SAFE_BRANCH.test(branch) ? branch : undefined;
  }
}

/**
 * Whether GitHub reports a field of the issue the cache does not hold — an issue reopened after a cached close
 * too; a field gh does not report never differs.
 */
function issueChanged(cached: IssueInfo, info: IssueInfo): boolean {
  return (
    (info.createdAt !== undefined && info.createdAt !== cached.createdAt) ||
    (info.closedAt !== undefined && info.closedAt !== cached.closedAt) ||
    (info.labels !== undefined && !sameLabels(info.labels, cached.labels))
  );
}

function sameLabels(labels: readonly string[], cached: readonly string[] | undefined): boolean {
  return cached !== undefined && labels.length === cached.length && labels.every((label, at) => label === cached[at]);
}

const PR_COMPARED_FIELDS = [
  'number',
  'branch',
  'state',
  'openedAt',
  'mergedAt',
  'additions',
  'deletions',
  'reviewRounds',
  'comments',
] as const;

/** Whether GitHub reports a field of the pull request the cache does not hold. */
function prChanged(cached: PrOutcome | undefined, pullRequest: GhPullRequest): boolean {
  if (cached === undefined) {
    return true;
  }
  return PR_COMPARED_FIELDS.some((field) => pullRequest[field] !== undefined && pullRequest[field] !== cached[field]);
}

/** The fields of a pr line; the verification result is never taken from GitHub. */
function prFieldsOf(pullRequest: GhPullRequest): Readonly<Record<string, unknown>> {
  return {
    number: pullRequest.number,
    branch: pullRequest.branch,
    state: pullRequest.state,
    openedAt: isoOf(pullRequest.openedAt),
    mergedAt: isoOf(pullRequest.mergedAt),
    additions: pullRequest.additions,
    deletions: pullRequest.deletions,
    reviewRounds: pullRequest.reviewRounds,
    comments: pullRequest.comments,
  };
}

/** An open issue of gh's issue list, recorded as open; none unless its number is valid. */
function openIssueOf(value: unknown): { issue: number; info: IssueInfo }[] {
  if (!isRecord(value)) {
    return [];
  }
  const issue = value['number'];
  return isIssueNumber(issue) ? [{ issue, info: { ...issueInfoOrEmpty(value), closedAt: null } }] : [];
}

function issueInfoOf(value: unknown): IssueInfo | undefined {
  return isRecord(value) ? issueInfoOrEmpty(value) : undefined;
}

function issueInfoOrEmpty(value: Readonly<Record<string, unknown>>): IssueInfo {
  return {
    createdAt: timeOf(value['createdAt']),
    closedAt: closeTimeOf(value['closedAt']),
    labels: labelNamesOf(value['labels']),
  };
}

/** The yaawn labels among gh's label objects; undefined unless gh gave a list. */
function labelNamesOf(value: unknown): readonly string[] | undefined {
  return Array.isArray(value)
    ? yaawnLabelsOf(value.map((label: unknown) => (isRecord(label) ? label['name'] : undefined)))
    : undefined;
}

/** A pull request of gh's answer; undefined unless its number is valid. Only the fields below are ever kept. */
function pullRequestOf(value: unknown): GhPullRequest | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const { number, reviews, comments } = value;
  if (!isIssueNumber(number)) {
    return undefined;
  }
  return {
    number,
    branch: boundedText(value['headRefName'], MAX_BRANCH_LENGTH),
    state: GH_PR_STATES.get(value['state']),
    openedAt: timeOf(value['createdAt']),
    mergedAt: timeOf(value['mergedAt']),
    additions: countOf(value['additions']),
    deletions: countOf(value['deletions']),
    reviewRounds: Array.isArray(reviews) ? reviews.filter(isSubmittedReview).length : undefined,
    comments: Array.isArray(comments) ? comments.length : undefined,
    mergeCommit: mergeCommitOf(value['mergeCommit']),
  };
}

/** A review that was submitted, so it counts as a round; a pending one is a draft. */
function isSubmittedReview(review: unknown): boolean {
  return isRecord(review) && typeof review['state'] === 'string' && review['state'] !== 'PENDING';
}

function mergeCommitOf(value: unknown): string | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const oid = value['oid'];
  return typeof oid === 'string' && COMMIT_SHA.test(oid) ? oid : undefined;
}

/** A deployment of gh's answer; none unless its id is valid. */
function deploymentOf(value: unknown): GhDeployment[] {
  if (!isRecord(value)) {
    return [];
  }
  const id = value['id'];
  return isIssueNumber(id) ? [{ id, environment: boundedText(value['environment'], MAX_NAME_LENGTH) }] : [];
}

/** The time of a status that is a success; none unless its time is valid. */
function successTimeOf(status: unknown): number[] {
  if (!isRecord(status) || status['state'] !== 'success') {
    return [];
  }
  const time = timeOf(status['created_at']);
  return time === undefined ? [] : [time];
}

function isoOf(time: number | undefined): string | undefined {
  return time === undefined ? undefined : new Date(time).toISOString();
}

/** An issue line's closedAt: null records the issue as open, undefined leaves the field out. */
function closedAtFieldOf(closedAt: number | null | undefined): string | null | undefined {
  return closedAt === null ? null : isoOf(closedAt);
}

function distinct(issues: readonly number[]): readonly number[] {
  return [...new Set(issues)];
}

/** Appends each issue's learned lines to its own log; a log that fails is listed and the others still written. */
async function cacheLearnedLines(projectRoot: string, learned: readonly LearnedLine[]): Promise<CacheFailure[]> {
  const failures: CacheFailure[] = [];
  for (const issue of distinct(learned.map(({ outcome }) => outcome.issue))) {
    const logPath = path.join(issueLogsDir(projectRoot), `yaawn-${String(issue)}.jsonl`);
    const lines = learned.filter(({ outcome }) => outcome.issue === issue).map(({ line }) => line);
    try {
      await ensureLogsFolder(projectRoot);
      await appendLines(logPath, lines);
    } catch (error) {
      failures.push({ path: logPath, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return failures;
}

// Far below the 1 MiB line limit of the log reader.
const MAX_LINE_BYTES = 64 * 1024;
const LOG_FILE_MODE = 0o644;
const NEWLINE = 0x0a;
// A symbolic link opened with O_NOFOLLOW fails with ELOOP (EMLINK on FreeBSD); a folder on Windows with EISDIR.
const UNSAFE_OPEN_CODES = ['ELOOP', 'EMLINK', 'EISDIR'] as const;
// Windows has no O_NOFOLLOW or O_NONBLOCK.
const O_NOFOLLOW: number | undefined = fsConstants.O_NOFOLLOW;
const O_NONBLOCK: number | undefined = fsConstants.O_NONBLOCK;

/**
 * Appends the lines to the log in one write, never through a symbolic link and only to a regular file; a log that
 * does not end with a newline gets one first, so no line is glued to a partial one.
 */
async function appendLines(logPath: string, lines: readonly string[]): Promise<void> {
  if (!ISSUE_LOG_NAME.test(path.basename(logPath))) {
    throw new Error('not an issue log name');
  }
  const handle = await openForAppend(logPath);
  try {
    const stats = await handle.stat();
    if (!stats.isFile()) {
      throw new UnsafeLogError();
    }
    const separator = (await endsWithNewline(handle, stats.size)) ? '' : '\n';
    const bytes = Buffer.from(`${separator}${lines.map((line) => `${line}\n`).join('')}`, 'utf8');
    const { bytesWritten } = await handle.write(bytes, 0, bytes.length);
    if (bytesWritten !== bytes.length) {
      throw new Error('the log was written only in part');
    }
  } finally {
    await handle.close();
  }
}

/**
 * Creates the logs folder below the project root one folder at a time; throws unless every folder from the root
 * down is a real folder, not a symbolic link, and the logs folder resolves inside the root. The root itself may lie
 * below a symbolic link.
 */
async function ensureLogsFolder(projectRoot: string): Promise<void> {
  const canonicalRoot = await fs.realpath(projectRoot);
  let folder = canonicalRoot;
  for (const segment of ISSUE_LOGS_SEGMENTS) {
    folder = path.join(folder, segment);
    await ensureRealFolder(folder);
  }
  if ((await fs.realpath(issueLogsDir(projectRoot))) !== folder) {
    throw new Error('the logs folder resolves outside the project');
  }
}

/** Creates the folder when it is missing; throws unless it is a real folder, not a symbolic link. */
async function ensureRealFolder(folder: string): Promise<void> {
  try {
    await fs.mkdir(folder);
  } catch (error) {
    if (!hasCode(error, ['EEXIST'])) {
      throw error;
    }
  }
  if (!(await fs.lstat(folder)).isDirectory()) {
    throw new Error(`${folder} is a symbolic link or no directory`);
  }
}

async function openForAppend(logPath: string): Promise<FileHandle> {
  try {
    if (O_NOFOLLOW === undefined && (await isSymbolicLink(logPath))) {
      throw new UnsafeLogError();
    }
    // Read access lets the last byte be checked; O_NONBLOCK keeps a named pipe at the log path from blocking.
    const flags =
      fsConstants.O_RDWR | fsConstants.O_APPEND | fsConstants.O_CREAT | (O_NOFOLLOW ?? 0) | (O_NONBLOCK ?? 0);
    return await fs.open(logPath, flags, LOG_FILE_MODE);
  } catch (error) {
    if (hasCode(error, UNSAFE_OPEN_CODES)) {
      throw new UnsafeLogError();
    }
    throw error;
  }
}

async function isSymbolicLink(logPath: string): Promise<boolean> {
  try {
    return (await fs.lstat(logPath)).isSymbolicLink();
  } catch (error) {
    if (hasCode(error, ['ENOENT'])) {
      return false;
    }
    throw error;
  }
}

async function endsWithNewline(handle: FileHandle, size: number): Promise<boolean> {
  if (size === 0) {
    return true;
  }
  const lastByte = Buffer.alloc(1);
  await handle.read(lastByte, 0, 1, size - 1);
  return lastByte[0] === NEWLINE;
}
