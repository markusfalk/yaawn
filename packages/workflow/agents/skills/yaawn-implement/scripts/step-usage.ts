import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
  rmSync,
  writeSync,
} from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type LaneSession,
  type StepMetric,
  appendIssueRunMetric,
  metricsDir,
} from './metrics.js';
import { type IssueFacts, ensureIssueWorktree, readIssueFacts } from './issue-worktree.js';
import { commitFailedStepMetrics } from './metrics-commit.js';
import { commitAndPushStep } from '../../../lib/yaawn-step-push.js';
import { mainUpdateLine, takeMainUpdateNote } from '../../../lib/yaawn-worktree-update.js';
import {
  codexHome,
  codexTokenCountEvents,
  sumRolloutTokens,
} from './codex-rollout.js';
import { antigravityHome } from './antigravity-resume.js';
import { agentNames } from '../../../lib/yaawn-agents.js';
import {
  type PeakContext,
  claudeWindowPeak,
  codexWindowPeak,
  forEachSafeLine,
  forEachVibeCallInWindow,
  isInWindow,
  isUuid,
  maxVibeMetaBytes,
  readBoundedRegularFile,
  vibeSessionLastTurn,
  vibeWindowPeak,
} from './peak.js';
import {
  type AgentSession,
  type SessionHomes,
  type SessionIdentity,
  type StepSession,
  type StepStart,
  claudeTranscripts,
  envSessionIdentities,
  isSameEnvironment,
  isSameSession,
  isStartId,
  newStartId,
  plainNamePattern,
  realSubfolders,
  sessionOfStart,
} from './step-session.js';
import {
  type TokenCount,
  addTokens,
  antigravityTokens,
  claudeTokens,
  codexTokenCount,
  noTokens,
  vibeTokens,
} from '../../../lib/yaawn-tokens.js';
import {
  type IssueNumberResolution,
  type RemoteBranchListing,
  listRemoteIssueBranches,
  mainCopy,
  resolveIssueWorktreeByNumber,
} from '../../../lib/yaawn-worktrees.js';
import { gitErrorReason } from '../../../lib/yaawn-git.js';
import { issueBranchQuery } from '../../../lib/yaawn-worktree-names.js';

// Records the token usage of one refine, design, document, or verify step, run
// interactively in the developer's own agent session. `start` drops a marker
// with the step's start time and prints a random start id, which the agent
// writes to its own session log; `finish` takes this session's marker, sums
// the usage of the session whose log holds its start id from that time to
// now, appends one line to the issue's metrics log in the issue's own
// worktree, and deletes the marker. When the session cannot be named with
// certainty, the line says the usage is not assigned instead of showing
// another session's. A green step (`--outcome done`) commits every change of
// the worktree and pushes the issue's branch; any other outcome commits the
// worktree's metrics changes only. The git-ignored markers live in the main
// copy — at the start the issue may not exist yet; the log line never does.
//
// Usage: step-usage.ts start <step>
//        step-usage.ts finish <step> [--issue <n>] [--outcome done|failed]

export type RecordedStep = StepMetric['step'];

export type StepOutcome = 'done' | 'failed';

const stepOutcomes: readonly StepOutcome[] = ['done', 'failed'];

export const recordedSteps: readonly RecordedStep[] = [
  'refine',
  'design',
  'document',
  'verify',
];

export interface StepContext extends SessionHomes {
  mainCopy: string;
  // The issue's worktree the step's line goes to; null records nothing.
  issueWorktree: (issue: number, step: RecordedStep) => Promise<string | null>;
  // The sessions the environment of this command names.
  identities: readonly SessionIdentity[];
  now: Date;
}

interface StepMarker extends StepStart {
  file: string;
}

// Which of the step's markers belong to this session.
type StartClaim =
  // No session started the step: nothing to record.
  | { kind: 'none' }
  // Only other sessions started the step.
  | { kind: 'others' }
  // This session started the step, at its newest marker.
  | { kind: 'own'; start: StepMarker; markers: StepMarker[]; session: StepSession }
  // Several sessions without a session id started the step, and this one
  // cannot be told apart from the others.
  | { kind: 'ambiguous'; count: number };

type Fields = Record<string, unknown>;

const markersDir = `${metricsDir}/step-markers`;
const maxMarkerBytes = 4 * 1024;
// A marker older than this is a leftover of an earlier day's session, not a
// step still running; the next start deletes it.
const markerLifetimeMs = 12 * 60 * 60 * 1000;
// A marker is named after the first part of its start id.
const markerIdLength = 16;
const markerIdPattern = `[0-9a-f]{${markerIdLength}}`;

function fieldsOf(value: unknown): Fields | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Fields)
    : null;
}

// lstat, so a symlink is never a directory here.
function isRealDirectory(dir: string): boolean {
  try {
    return lstatSync(dir).isDirectory();
  } catch {
    return false;
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// A failed read never blocks the step, but it is reported, so "no data" in
// the log is never a silent surprise.
function orWarn<T>(what: string, find: () => T | null): T | null {
  try {
    return find();
  } catch (error) {
    console.error(`step-usage: could not read ${what} (${messageOf(error)}); recorded as no data`);
    return null;
  }
}

const markersPath = (mainCopy: string): string => path.join(mainCopy, markersDir);

const isMarkerOf = (step: RecordedStep, name: string): boolean =>
  new RegExp(`^${step}-${markerIdPattern}\\.json$`).test(name);

// O_NOFOLLOW guards only the file itself, so the folder must be real too.
function isInRealFolder(file: string): boolean {
  return isRealDirectory(path.dirname(file));
}

// O_EXCL and O_NOFOLLOW: never write through a symlink, or over any file,
// planted at the marker path.
function writeMarker(file: string, start: StepStart): void {
  mkdirSync(path.dirname(file), { recursive: true });
  if (!isInRealFolder(file)) {
    throw new Error('the step-markers folder is not a real directory');
  }
  const descriptor = openSync(
    file,
    constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
    0o600,
  );
  try {
    writeSync(
      descriptor,
      `${JSON.stringify({
        startedAt: start.startedAt.toISOString(),
        startId: start.startId,
        identities: start.identities,
      })}\n`,
    );
  } finally {
    closeSync(descriptor);
  }
}

function identitiesOf(value: unknown): SessionIdentity[] | null {
  if (!Array.isArray(value)) return null;
  const identities = value.flatMap((entry): SessionIdentity[] => {
    const fields = fieldsOf(entry);
    const agent = agentNames.find((name) => name === fields?.agent);
    const sessionId = fields?.sessionId;
    return agent && typeof sessionId === 'string' && isUuid(sessionId)
      ? [{ agent, sessionId: sessionId.toLowerCase() }]
      : [];
  });
  return identities.length === value.length ? identities : null;
}

function startOf(text: string): StepStart | null {
  const fields = fieldsOf(JSON.parse(text));
  const startedAt = new Date(String(fields?.startedAt));
  const startId = fields?.startId;
  const identities = identitiesOf(fields?.identities);
  if (Number.isNaN(startedAt.getTime()) || !isStartId(startId) || !identities) return null;
  return { startedAt, startId, identities };
}

function readMarker(file: string): StepMarker | null {
  let descriptor: number;
  try {
    descriptor = openSync(
      file,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
  } catch {
    return null;
  }
  try {
    if (!fstatSync(descriptor).isFile()) return null;
    const buffer = Buffer.alloc(maxMarkerBytes);
    const length = readSync(descriptor, buffer, 0, maxMarkerBytes, 0);
    const start = startOf(buffer.toString('utf-8', 0, length));
    return start && { ...start, file };
  } catch {
    return null;
  } finally {
    closeSync(descriptor);
  }
}

const isLive = (startedAt: Date, now: Date): boolean =>
  now.getTime() - startedAt.getTime() < markerLifetimeMs;

// The step's markers under their lifetime, from any session.
function liveMarkers(step: RecordedStep, context: StepContext): StepMarker[] {
  const dir = markersPath(context.mainCopy);
  if (!isRealDirectory(dir)) return [];
  return readdirSync(dir)
    .filter((name) => isMarkerOf(step, name))
    .map((name) => readMarker(path.join(dir, name)))
    .filter((marker): marker is StepMarker => marker !== null && isLive(marker.startedAt, context.now));
}

function writtenAt(file: string): Date | null {
  try {
    return lstatSync(file).mtime;
  } catch {
    return null;
  }
}

// Markers past their lifetime were never finished; their sessions are long
// gone, so any step's may go.
function removeExpiredMarkers(context: StepContext): void {
  const dir = markersPath(context.mainCopy);
  if (!isRealDirectory(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !plainNamePattern.test(entry.name)) continue;
    const file = path.join(dir, entry.name);
    const time = writtenAt(file);
    if (time && !isLive(time, context.now)) rmSync(file, { force: true });
  }
}

function removeMarkers(markers: readonly StepMarker[]): void {
  for (const marker of markers) rmSync(marker.file, { force: true });
}

interface ClaudeMessage {
  id: string;
  tokens: TokenCount;
}

// Mapped with the shared Claude usage parser: input includes cache reads and
// writes, cached counts the reads.
function claudeMessageInWindow(
  line: string,
  from: Date,
  to: Date,
): ClaudeMessage | null {
  try {
    const event = fieldsOf(JSON.parse(line));
    if (event?.type !== 'assistant') return null;
    if (!isInWindow(event.timestamp, from, to)) return null;
    const message = fieldsOf(event.message);
    const usage = fieldsOf(message?.usage);
    if (typeof message?.id !== 'string' || !usage) return null;
    return { id: message.id, tokens: claudeTokens(usage) };
  } catch {
    return null;
  }
}

// Content blocks of one message repeat its usage, and subagent transcripts
// repeat sidechain lines, so each message id counts once (its last line).
export function claudeWindowUsage(
  transcripts: readonly string[],
  from: Date,
  to: Date,
): TokenCount | null {
  const messages = new Map<string, TokenCount>();
  for (const transcript of transcripts) {
    forEachSafeLine(transcript, (line) => {
      const message = claudeMessageInWindow(line, from, to);
      if (message) messages.set(message.id, message.tokens);
    });
  }
  let total: TokenCount | null = null;
  for (const tokens of messages.values()) total = addTokens(total ?? noTokens, tokens);
  return total;
}

// The calls in the window, each token_count event repeated by Codex once;
// null when the window holds no call. Throws when the rollout cannot be read
// or a count in the window is malformed.
export function codexWindowUsage(
  rolloutPath: string,
  from: Date,
  to: Date,
): TokenCount | null {
  const events = codexTokenCountEvents(rolloutPath).filter((event) =>
    isInWindow(fieldsOf(event)?.timestamp, from, to),
  );
  const tokens = sumRolloutTokens(rolloutPath, events);
  return events.some((event) => codexTokenCount(event) !== null) ? tokens : null;
}

const antigravityTranscriptName = 'transcript.jsonl';

// The usage of one agy transcript line in the window; null for any other
// line, and for a malformed usage, so one bad line hides none of the others.
// The transcript's schema is undocumented: a top-level ISO timestamp and the
// result event's usage fields are the best guess.
function antigravityTokensInWindow(line: string, from: Date, to: Date): TokenCount | null {
  try {
    const event = fieldsOf(JSON.parse(line));
    if (!isInWindow(event?.timestamp, from, to)) return null;
    const usage = fieldsOf(event?.usage);
    return usage && antigravityTokens(usage);
  } catch {
    return null;
  }
}

// Every usage line of the transcript in the window; null when the window
// holds none. Throws when the transcript cannot be read.
export function antigravityWindowUsage(
  transcriptPath: string,
  from: Date,
  to: Date,
): TokenCount | null {
  let total: TokenCount | null = null;
  forEachSafeLine(transcriptPath, (line) => {
    const tokens = antigravityTokensInWindow(line, from, to);
    if (tokens) total = addTokens(total ?? noTokens, tokens);
  });
  return total;
}

interface WindowRecord {
  usage: TokenCount | null;
  peakContext: PeakContext | null;
}

const maxVibeChildDepth = 4;

function vibeChildIdOf(entry: unknown): unknown {
  return typeof entry === 'string' ? entry : fieldsOf(entry)?.session_id;
}

function isMissingFile(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | null)?.code === 'ENOENT';
}

// The meta.json of every unified session. A folder without one is not a
// session and is skipped. Throws when a meta.json cannot be read or parsed,
// as it might link one of the step's child sessions and skipping it would
// record partial usage.
function unifiedVibeMetas(unifiedDir: string): Map<string, Fields> {
  const metas = new Map<string, Fields>();
  for (const sessionId of realSubfolders(unifiedDir, isUuid)) {
    const metaPath = path.join(unifiedDir, sessionId, 'meta.json');
    let text: string;
    try {
      text = readBoundedRegularFile(metaPath, maxVibeMetaBytes);
    } catch (error) {
      if (isMissingFile(error)) continue;
      throw error;
    }
    const meta = fieldsOf(JSON.parse(text));
    if (!meta) throw new Error(`${metaPath} is not a JSON object`);
    metas.set(sessionId, meta);
  }
  return metas;
}

// How unified Vibe sessions link their child sessions: a session's own
// meta.json lists them, and a child names its parent.
interface VibeLinks {
  metas: Map<string, Fields>;
  childrenOf: Map<string, string[]>;
}

// Every session that names a parent, grouped by that parent's id.
function vibeChildrenByParent(
  metas: Map<string, Fields>,
): Map<string, string[]> {
  const childrenOf = new Map<string, string[]>();
  for (const [sessionId, meta] of metas) {
    const parentId = meta.parent_session_id;
    if (typeof parentId !== 'string') continue;
    childrenOf.set(parentId, [...(childrenOf.get(parentId) ?? []), sessionId]);
  }
  return childrenOf;
}

function vibeChildCandidates(parentId: string, links: VibeLinks): unknown[] {
  const listed = links.metas.get(parentId)?.child_sessions;
  return [
    ...(Array.isArray(listed) ? listed.map((entry) => vibeChildIdOf(entry)) : []),
    ...(links.childrenOf.get(parentId) ?? []),
  ];
}

const isVibeChildId = (childId: unknown): childId is string =>
  typeof childId === 'string' && isUuid(childId);

// The children of <level> not visited yet, each once, in the order found.
function nextVibeLevel(
  level: string[],
  links: VibeLinks,
  visited: Set<string>,
): string[] {
  const candidates = level.flatMap((parentId) =>
    vibeChildCandidates(parentId, links),
  );
  return [...new Set(candidates.filter((childId) => isVibeChildId(childId)))].filter(
    (childId) => !visited.has(childId),
  );
}

// The session's folder followed by its child sessions' (subagents), linked
// either by the child's parent_session_id or the parent's child_sessions,
// down to a bounded depth. Only UUIDs become path segments; each session is
// visited once.
export function vibeSessionDirs(sessionDir: string): string[] {
  const unifiedDir = path.dirname(sessionDir);
  const metas = unifiedVibeMetas(unifiedDir);
  const links = { metas, childrenOf: vibeChildrenByParent(metas) };
  const visited = new Set([path.basename(sessionDir)]);
  let level = [...visited];
  for (let depth = 0; depth < maxVibeChildDepth && level.length > 0; depth++) {
    level = nextVibeLevel(level, links, visited);
    level.forEach((childId) => visited.add(childId));
  }
  visited.delete(path.basename(sessionDir));
  return [sessionDir, ...[...visited].map((childId) => path.join(unifiedDir, childId))];
}

// Every journaled call in the window of the given unified Vibe sessions (a
// session and its child sessions), each action once; a call with malformed
// usage is skipped. Null when the window holds no call. Throws when a
// journal cannot be read.
export function vibeWindowUsage(
  sessionDirs: readonly string[],
  from: Date,
  to: Date,
): TokenCount | null {
  let total: TokenCount | null = null;
  const seenActionIds = new Set<string>();
  for (const dir of sessionDirs) {
    forEachVibeCallInWindow(
      dir,
      from,
      to,
      ({ usage }) => {
        try {
          total = addTokens(total ?? noTokens, vibeTokens(usage));
        } catch {
          // A malformed call must not hide the others.
        }
      },
      seenActionIds,
    );
  }
  return total;
}

const noWindow: WindowRecord = { usage: null, peakContext: null };

function windowRecord(session: AgentSession, from: Date, to: Date): WindowRecord {
  // An unreadable log is "no data": recording must never block a step.
  if (session.agent === 'claude') {
    const claude = session;
    const transcripts = orWarn('the Claude transcripts', () => claudeTranscripts(claude));
    if (!transcripts) return noWindow;
    return {
      usage: orWarn('the Claude usage', () => claudeWindowUsage(transcripts, from, to)),
      peakContext: orWarn('the Claude peak context', () => claudeWindowPeak(transcripts, from, to)),
    };
  }
  if (session.agent === 'codex') {
    const { rolloutPath } = session;
    return {
      usage: orWarn('the Codex usage', () => codexWindowUsage(rolloutPath, from, to)),
      peakContext: orWarn('the Codex peak context', () => codexWindowPeak(rolloutPath, from, to)),
    };
  }
  // agy names no per-call context size, so its peak stays "no data".
  if (session.agent === 'antigravity') {
    const transcriptPath = path.join(session.sessionDir, antigravityTranscriptName);
    return {
      usage: orWarn('the Antigravity usage', () =>
        antigravityWindowUsage(transcriptPath, from, to),
      ),
      peakContext: null,
    };
  }
  // Unified Vibe sessions journal every call, so they window like the others,
  // subagent (child) sessions included.
  if (session.format === 'unified') {
    const vibe = session;
    const sessionDirs = orWarn('the Vibe sessions', () => vibeSessionDirs(vibe.sessionDir));
    if (!sessionDirs) return noWindow;
    return {
      usage: orWarn('the Vibe usage', () => vibeWindowUsage(sessionDirs, from, to)),
      peakContext: orWarn('the Vibe peak context', () => vibeWindowPeak(sessionDirs, from, to)),
    };
  }
  // Legacy Vibe exposes no per-call usage, so its usage stays "no data"; its
  // last turn's context stands in for the peak.
  const { sessionDir } = session;
  return {
    usage: null,
    peakContext: orWarn('the Vibe last turn', () => vibeSessionLastTurn(sessionDir)),
  };
}

function stepSession(
  step: RecordedStep,
  window: WindowRecord,
  durationMs: number | undefined,
): LaneSession {
  return {
    session: step,
    usage: window.usage && { allAgents: window.usage },
    peakContext: window.peakContext,
    ...(durationMs !== undefined && { durationMs }),
  };
}

// Writes the step's marker and returns its start id, which the caller prints
// so the agent writes it to its own session log. The marker's name repeats
// only part of the id, so listing the markers never reveals a whole one.
export function startStep(step: RecordedStep, context: StepContext): string {
  removeExpiredMarkers(context);
  const startId = newStartId();
  const markerId = startId.slice(0, markerIdLength);
  writeMarker(path.join(markersPath(context.mainCopy), `${step}-${markerId}.json`), {
    startId,
    startedAt: context.now,
    identities: context.identities,
  });
  return startId;
}

const newestStart = (markers: readonly StepMarker[]): StepMarker =>
  markers.reduce((newest, marker) => (marker.startedAt > newest.startedAt ? marker : newest));

const sessionOfMarker = (marker: StepMarker, context: StepContext): StepSession =>
  sessionOfStart(context, marker, context.identities);

// Without a session id, the starts of several sessions look alike: they are
// this session's only when one session's log holds all of them, as after a
// repeated start.
function claimWithoutSessionId(markers: StepMarker[], context: StepContext): StartClaim {
  const sessions = markers.map((marker) => sessionOfMarker(marker, context));
  const [first] = sessions;
  const isOneSession =
    first?.assigned === true &&
    sessions.every((other) => other.assigned && isSameSession(other.session, first.session));
  if (!isOneSession) return { kind: 'ambiguous', count: markers.length };
  return { kind: 'own', start: newestStart(markers), markers, session: first };
}

// A marker is this session's when its start ran with the same session ids
// in its environment as this finish.
function claimStart(step: RecordedStep, context: StepContext): StartClaim {
  const markers = liveMarkers(step, context);
  if (markers.length === 0) return { kind: 'none' };
  const own = markers.filter((marker) => isSameEnvironment(marker.identities, context.identities));
  if (own.length === 0) return { kind: 'others' };
  if (context.identities.length === 0 && own.length > 1) {
    return claimWithoutSessionId(own, context);
  }
  const start = newestStart(own);
  return { kind: 'own', start, markers: own, session: sessionOfMarker(start, context) };
}

// The step line. Without a session named with certainty, the usage is not
// assigned: no tokens, no agent, rather than another session's. Without
// this session's own start, the duration is unknown too.
function stepRecord(
  step: RecordedStep,
  issue: number | undefined,
  claim: Extract<StartClaim, { kind: 'own' | 'ambiguous' }>,
  now: Date,
): StepMetric {
  const start = claim.kind === 'own' ? claim.start : null;
  const session = claim.kind === 'own' && claim.session.assigned ? claim.session.session : null;
  const durationMs = start ? Math.max(0, now.getTime() - start.startedAt.getTime()) : undefined;
  const window = start && session ? windowRecord(session, start.startedAt, now) : noWindow;
  return {
    timestamp: now.toISOString(),
    ...(issue !== undefined && { issue }),
    step,
    state: 'done',
    agent: session?.agent ?? 'unknown',
    ...(durationMs !== undefined && { durationMs }),
    ...(session === null && { unassigned: true }),
    sessions: [stepSession(step, window, durationMs)],
  };
}

function unassignedReason(
  step: RecordedStep,
  claim: Extract<StartClaim, { kind: 'own' | 'ambiguous' }>,
): string | null {
  if (claim.kind === 'ambiguous') {
    return `${claim.count} sessions without a session id started the ${step} step, and this one cannot be told apart`;
  }
  if (claim.session.assigned) return null;
  const { holders } = claim.session;
  return holders === 0
    ? `the ${step} step's start id is in no agent session log`
    : `the ${step} step's start id is in ${holders} agent session logs, and no session id picks one`;
}

// Says why the line names no session, so a line without usage is never a
// silent surprise.
function reportUnassigned(
  step: RecordedStep,
  claim: Extract<StartClaim, { kind: 'own' | 'ambiguous' }>,
): void {
  const reason = unassignedReason(step, claim);
  if (reason !== null) {
    console.error(`step-usage: usage not assigned (${reason}); recorded as not assigned`);
  }
}

// Without a marker nothing is recorded: the step never started, or it was
// already finished. A marker of another session is left for that session;
// the line says this session's own start is missing. Without an issue, or
// without the issue's worktree, this session's markers go and nothing is
// recorded: the main copy is never written. Only an outcome of `done`
// commits and pushes the whole worktree; anything else commits its metrics
// alone and pushes them only when no other local commit would be published
// with them. Either way, the step ends by printing the files a clash with
// main settled, even when the commit or push throws.
export async function finishStep(
  step: RecordedStep,
  issue: number | undefined,
  context: StepContext,
  outcome?: StepOutcome,
): Promise<StepMetric | null> {
  const claim = claimStart(step, context);
  if (claim.kind === 'none') return null;
  if (claim.kind === 'others') {
    console.error(
      `step-usage: not recorded (the ${step} step was started in another session — this session has no start marker for it)`,
    );
    return null;
  }
  const record = stepRecord(step, issue, claim, context.now);
  try {
    if (issue === undefined) return null;
    const worktree = await context.issueWorktree(issue, step);
    if (worktree === null) return null;
    try {
      reportUnassigned(step, claim);
      appendIssueRunMetric(worktree, issue, record);
      if (outcome === 'done') {
        commitAndPushStep({ worktree, step, issue, mainCopyOf: () => context.mainCopy });
      } else {
        commitFailedStepMetrics(worktree, step, issue, () => context.mainCopy);
      }
    } finally {
      reportMainUpdate(worktree);
    }
  } finally {
    // Ambiguous markers stay: one of them is another session's, still running.
    if (claim.kind === 'own') removeMarkers(claim.markers);
  }
  return record;
}

// The files a conflict session settled while main was brought in, so the
// Developer sees them at the step's very end.
function reportMainUpdate(worktree: string): void {
  takeMainUpdateNote(worktree).map(mainUpdateLine).forEach((line) => console.log(line));
}

// --- command line

const issuePattern = /^[1-9][0-9]{0,8}$/;

interface StepCommand {
  command: 'start' | 'finish';
  step: RecordedStep;
  issue?: number;
  // Missing when the flag or its value is missing or unknown.
  outcome?: StepOutcome;
}

const finishFlagsUsage =
  'finish takes --issue <positive issue number> and --outcome done|failed, each at most once';

const finishFlagNames = ['--issue', '--outcome'];

// Flag and value pairs; a trailing flag has an undefined value.
function finishFlags(rest: readonly string[]): Map<string, string | undefined> {
  const flags = new Map<string, string | undefined>();
  for (let index = 0; index < rest.length; index += 2) {
    const flag = rest[index];
    if (!finishFlagNames.includes(flag) || flags.has(flag)) throw new Error(finishFlagsUsage);
    flags.set(flag, rest[index + 1]);
  }
  return flags;
}

function parsedIssue(flags: Map<string, string | undefined>): number | undefined {
  if (!flags.has('--issue')) return undefined;
  const issueArgument = flags.get('--issue');
  if (issueArgument === undefined || !issuePattern.test(issueArgument)) {
    throw new Error('--issue takes one positive issue number, on finish only');
  }
  return Number(issueArgument);
}

const parsedOutcome = (flags: Map<string, string | undefined>): StepOutcome | undefined =>
  stepOutcomes.find((known) => known === flags.get('--outcome'));

export function parseStepCommand(args: readonly string[]): StepCommand {
  const [command, stepArgument, ...rest] = args;
  if (command !== 'start' && command !== 'finish') {
    throw new Error(
      'usage: step-usage.ts start|finish <step> [--issue <n>] [--outcome done|failed]',
    );
  }
  const step = recordedSteps.find((known) => known === stepArgument);
  if (!step) {
    throw new Error(`step must be one of ${recordedSteps.join(', ')}`);
  }
  if (rest.length === 0) return { command, step };
  if (command !== 'finish') throw new Error(finishFlagsUsage);
  const flags = finishFlags(rest);
  const issue = parsedIssue(flags);
  const outcome = parsedOutcome(flags);
  return {
    command,
    step,
    ...(issue !== undefined && { issue }),
    ...(outcome !== undefined && { outcome }),
  };
}

// The recorder knows only the issue number, so it searches both prefixes.
// Two branches or a failed lookup throw with the reason and the fix, so the
// step's single `step-usage:` line names them and nothing is recorded.
function existingCheckout(resolution: IssueNumberResolution): string | null {
  if (resolution.kind === 'ambiguous' || resolution.kind === 'fail') {
    throw new Error(`${resolution.reason}; ${resolution.fix}`);
  }
  return resolution.kind === 'checkout' ? resolution.path : null;
}

// Fails closed: a listing that throws is a failed listing, so nothing is
// created and the step's line names the reason.
function stepRemoteListing(issue: number, identity: IssueFacts): RemoteBranchListing {
  try {
    return listRemoteIssueBranches([issueBranchQuery(issue), issueBranchQuery(issue, identity)]);
  } catch (error) {
    return {
      kind: 'fail',
      reason: `could not look up the branches of #${issue}: ${gitErrorReason(error)}`,
      fix: 'fix that git error, then rerun',
    };
  }
}

// Verify works on an issue that was implemented already: it never creates a
// worktree. Every earlier step creates the issue's worktree on first use —
// only after the number-only lookup found no second branch, since the
// label-based lookup searches one prefix. Both find the issue's branch by
// number, so a renamed issue's usage lands in its old checkout, and both
// share one remote listing made for both queries — the label-based one adds
// a slugless title-derived branch.
export async function issueWorktreeOfStep(
  issue: number,
  step: RecordedStep,
  factsOf: (issue: number) => Promise<IssueFacts> = readIssueFacts,
): Promise<string | null> {
  if (step === 'verify') return existingCheckout(resolveIssueWorktreeByNumber(issue));
  const identity = await factsOf(issue);
  const remoteListing = stepRemoteListing(issue, identity);
  existingCheckout(resolveIssueWorktreeByNumber(issue, { remoteListing }));
  return ensureIssueWorktree(issue, async () => identity, { remoteListing });
}

// Where each agent keeps its session logs: the folder its own environment
// variable names, else its default below the user's home.
export function agentHomes(
  env: NodeJS.ProcessEnv,
  home: string,
): Pick<StepContext, 'claudeHome' | 'vibeHome'> {
  return {
    claudeHome: env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'),
    vibeHome: env.VIBE_HOME || path.join(home, '.vibe'),
  };
}

function liveContext(): StepContext {
  return {
    mainCopy: mainCopy(),
    issueWorktree: (issue, step) => issueWorktreeOfStep(issue, step),
    ...agentHomes(process.env, homedir()),
    codexHome: codexHome(),
    antigravityHome: antigravityHome(),
    identities: envSessionIdentities(process.env),
    now: new Date(),
  };
}

// Recording must never block a workflow step: report and return cleanly.
// The start line must reach the agent's own session log: it carries the
// start id that ties the step to the session.
export async function runStepUsage(
  args: readonly string[],
  contextOf: () => StepContext = liveContext,
): Promise<void> {
  try {
    const { command, step, issue, outcome } = parseStepCommand(args);
    if (command === 'start') {
      const startId = startStep(step, contextOf());
      console.log(`step-usage: started the ${step} step (start id ${startId})`);
    } else {
      // Fail closed: a forgotten or mistyped outcome never pushes the step's work.
      if (outcome === undefined) console.error('step-usage: --outcome missing — treated as failed');
      await finishStep(step, issue, contextOf(), outcome);
    }
  } catch (error) {
    console.error(
      `step-usage: not recorded (${error instanceof Error ? error.message : 'unknown error'})`,
    );
  }
}

// Only the script entry point runs main, so tests can import the functions.
function isEntryPoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) void runStepUsage(process.argv.slice(2));
