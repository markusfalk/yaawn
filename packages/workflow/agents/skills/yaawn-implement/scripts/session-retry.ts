import {
  type Dirent,
  closeSync,
  constants,
  fstatSync,
  openSync,
  readSync,
  readdirSync,
  statfsSync,
} from 'node:fs';
import path from 'node:path';
import type { AgentName } from '../../../lib/yaawn-agents.js';
import { isSuccessResult } from './antigravity-resume.js';
import { type FailureCause, type UnblockCall, unblockText } from './failure-causes.js';

// How long the lane waits before it reruns a session (or a gh call) that hit
// a usage limit or an outage.

const minuteMs = 60_000;
// A usage limit is waited out however long it lasts: the stated reset plus a
// margin, else probes whose pauses grow to 30 minutes and then repeat.
const usageProbePausesMs = [5, 10, 20, 30].map((minutes) => minutes * minuteMs);
const resetMarginMs = 30_000;
// About an hour in all; an outage that outlasts it is an outside cause.
const outagePausesMs = [1, 2, 4, 8, 15, 30].map((minutes) => minutes * minuteMs);
// Bounds the regex work on a long line of tool output.
const maxLineLength = 500;
const dayMs = 24 * 60 * 60_000;

// <probe> counts the earlier probes without a stated reset (0 for the first).
// An unreadable reset (not a finite time) is probed like no reset at all.
export function usageLimitWaitMs(
  resetAt: number | null,
  probe: number,
  now: number,
): { readonly ms: number; readonly stated: boolean } {
  const untilReset = resetAt === null ? Number.NaN : resetAt - now;
  if (Number.isFinite(untilReset)) {
    return { ms: Math.max(untilReset, 0) + resetMarginMs, stated: true };
  }
  const pause = usageProbePausesMs[Math.min(probe, usageProbePausesMs.length - 1)];
  return { ms: pause ?? 0, stated: false };
}

// <wait> counts the earlier outage waits; null once the schedule is used up.
export const outageWaitMs = (wait: number): number | null =>
  outagePausesMs[wait] ?? null;

// The cause classifier reads the error output of a failed session or
// command and decides whether its cause lies outside the project — an
// expired login, a full disk, a tool the project never declared — or is one
// worth waiting out — a usage limit, an outage. null always means no such
// signal: the cause is inside the project, and the run repairs it.

export type OutsideCause =
  | { readonly kind: 'expired-login'; readonly tool: AgentName | 'gh' }
  | { readonly kind: 'full-disk' }
  | { readonly kind: 'undeclared-tool'; readonly tool: string }
  // Set by the run, never by the classifier: an outage outlasted its waits.
  | { readonly kind: 'lasting-outage'; readonly tool: AgentName | 'gh' };

export type ClassifiedCause =
  | { readonly kind: 'usage-limit'; readonly resetAt: number | null }
  | { readonly kind: 'outage' }
  | OutsideCause;

export const isOutsideCause = (cause: ClassifiedCause): cause is OutsideCause =>
  cause.kind === 'expired-login' ||
  cause.kind === 'full-disk' ||
  cause.kind === 'undeclared-tool' ||
  cause.kind === 'lasting-outage';

// The id and To-unblock parameters of an outside cause. The tool names come
// from a fixed set, or passed missingToolName's allow-list. <subject> is
// what needs the undeclared tool.
export function outsideUnblockCall(
  cause: OutsideCause,
  subject = 'the run',
): UnblockCall<FailureCause> {
  switch (cause.kind) {
    case 'expired-login':
      return cause.tool === 'gh'
        ? { cause: 'gh-login', params: {} }
        : { cause: 'agent-login', params: { agent: cause.tool } };
    case 'lasting-outage':
      return cause.tool === 'gh'
        ? { cause: 'github-outage', params: {} }
        : { cause: 'agent-outage', params: { agent: cause.tool } };
    case 'full-disk':
      return { cause: 'disk-full', params: {} };
    case 'undeclared-tool':
      return { cause: 'undeclared-tool', params: { tool: cause.tool, subject } };
  }
}

// The classifier hands on this id; the tool stays out of it.
export const outsideCauseId = (cause: OutsideCause): FailureCause =>
  outsideUnblockCall(cause).cause;

// The one line that names an outside cause and how to remove it. It carries
// no raw output.
export const outsideCauseLine = (cause: OutsideCause, subject?: string): string =>
  unblockText(outsideUnblockCall(cause, subject));

export interface SessionOutput {
  // null: killed by a signal — the stop or timeout path, never classified.
  readonly code: number | null;
  readonly errorLines: readonly string[];
  readonly outputLines: readonly string[];
  // claude's or agy's final stream-json result event, else null.
  readonly resultEvent: unknown;
}

export interface CauseCheckOptions {
  readonly now: number;
  readonly freeBytes?: () => number | null;
}

export interface CommandOutcome {
  readonly exitCode: number | null;
  readonly logLines: readonly string[];
  readonly projectRoot: string;
}

export const minFreeDiskBytes = 1024 ** 3;

// Only the tail of each source counts, and every line is cut to
// maxLineLength before any pattern runs on it.
const maxSourceLines = 200;
// A session keeps as much error output as the classifier reads, apart from
// its short display tail, so a cause survives later diagnostic lines.
export const sessionEvidenceLimits = { maxLines: maxSourceLines, maxLineLength };
const commandNotFoundExitCode = 127;

type Signal = 'expired-login' | 'usage-limit' | 'outage';

interface Evidence {
  readonly lines: readonly string[];
  readonly signals: readonly Signal[];
}

const fullDiskPattern = /ENOSPC|no space left on device/i;
const expiredLoginPattern =
  /run \/login|failed to authenticate|login expired|oauth token revoked|not (?:logged|signed) in|sign in again|log ?in again|refresh token|re-?authenticat|could not be refreshed|codex login|claude auth login|(?:status|HTTP) 401|401 unauthorized|no authentication information found|authentication failed|authorization error|invalid api key|missing api key|no api key provided|vibe --setup|bad credentials|gh auth login|token for \S+ has expired|(?:access|auth) token[^\n]{0,80}(?:expired|invalid|revoked)|authentication required|\bunauthenticated\b/i;
const usageLimitPattern =
  /usage limit|hit your [\w -]{0,40}limit|out of usage credits|rate.?limit|quota exceeded|too many requests|spend limit|(?:status:? |HTTP |\()429\b|exhausted your [\w -]{0,40}quota|resource.?exhausted/i;
const outagePattern =
  /overloaded|service unavailable|bad gateway|gateway time-?out|server error|server-side issue|stream disconnected|at capacity|capacity issue|high demand|connection dropped|connection to the api was lost|unable to connect|error connecting to|fetch failed|infrastructure error|transient api error|timed out connecting|timed out waiting for the model|request timed out|E(?:CONNRESET|CONNREFUSED|NOTFOUND|AI_AGAIN|TIMEDOUT|NETUNREACH)|(?:status:? |HTTP |API Error: )5\d\d\b/i;
const signalPatterns: ReadonlyArray<readonly [Signal, RegExp]> = [
  ['expired-login', expiredLoginPattern],
  ['usage-limit', usageLimitPattern],
  ['outage', outagePattern],
];
// codex exec writes its whole transcript to stderr; only its own fatal
// errors ("ERROR: …") speak about the session.
const codexErrorLinePattern = /^\s{0,8}(?:\[[^\]\n]{1,64}\]\s{0,4})?ERROR:/;
const resetPhrasePattern = /\b(?:resets?|try again)\s+(\S.*)$/i;

const tailOf = (lines: readonly string[]): string[] =>
  lines.slice(-maxSourceLines).map((line) => line.slice(0, maxLineLength));

const isPresent = <T>(value: T | null | undefined): value is T =>
  value !== null && value !== undefined;

export function classifySession(
  agent: AgentName,
  output: SessionOutput,
  options: CauseCheckOptions,
): ClassifiedCause | null {
  if (output.code === 0 || output.code === null) return null;
  try {
    return causeOf(sessionEvidence(agent, output), agent, options);
  } catch {
    return null;
  }
}

export function classifyGhFailure(
  lines: readonly string[],
  options: CauseCheckOptions,
): ClassifiedCause | null {
  try {
    return causeOf({ lines: tailOf(lines), signals: [] }, 'gh', options);
  } catch {
    return null;
  }
}

// A verification command: a full disk on any exit code, or a missing tool
// (exit 127) that no manifest of the project declares. A declared tool that
// is not installed stays inside: the repair installs it. So does a tool the
// search cannot rule out.
export function classifyCommandFailure(
  command: CommandOutcome,
  options: Omit<CauseCheckOptions, 'now'>,
): OutsideCause | null {
  try {
    const lines = tailOf(command.logLines);
    if (diskIsFull(lines, options.freeBytes)) return { kind: 'full-disk' };
    if (command.exitCode !== commandNotFoundExitCode) return null;
    const tool = missingToolName(lines);
    if (tool === null || toolDeclaration(tool, command.projectRoot) !== 'undeclared') return null;
    return { kind: 'undeclared-tool', tool };
  } catch {
    return null;
  }
}

function causeOf(
  evidence: Evidence,
  tool: AgentName | 'gh',
  options: CauseCheckOptions,
): ClassifiedCause | null {
  if (diskIsFull(evidence.lines, options.freeBytes)) return { kind: 'full-disk' };
  const signals = new Set([...evidence.signals, ...lineSignals(evidence.lines)]);
  if (signals.has('expired-login')) return { kind: 'expired-login', tool };
  if (signals.has('usage-limit')) {
    return { kind: 'usage-limit', resetAt: statedReset(evidence.lines, options.now) };
  }
  if (signals.has('outage')) return { kind: 'outage' };
  return null;
}

const lineSignals = (lines: readonly string[]): Signal[] =>
  signalPatterns
    .filter(([, pattern]) => lines.some((line) => pattern.test(line)))
    .map(([signal]) => signal);

function diskIsFull(
  lines: readonly string[],
  freeBytes: () => number | null = () => freeDiskBytes(process.cwd()),
): boolean {
  if (lines.some((line) => fullDiskPattern.test(line))) return true;
  const free = freeSpace(freeBytes);
  return free !== null && free < minFreeDiskBytes;
}

function freeSpace(freeBytes: () => number | null): number | null {
  try {
    return freeBytes();
  } catch {
    return null;
  }
}

// Never stdout: it is the agent's own answer, which may quote any of these
// messages. Vibe's stdout is its streamed answer too, with no error
// boundary to tell its own failure apart, so only its stderr counts.
function sessionEvidence(agent: AgentName, output: SessionOutput): Evidence {
  const errorLines = tailOf(output.errorLines);
  if (agent === 'claude') {
    const resultError = claudeResultError(output.resultEvent);
    return {
      lines: [...tailOf(resultError?.text.split('\n') ?? []), ...errorLines],
      signals: resultError?.signals ?? [],
    };
  }
  if (agent === 'codex') {
    return { lines: errorLines.filter((line) => codexErrorLinePattern.test(line)), signals: [] };
  }
  if (agent === 'antigravity') {
    return { lines: [...antigravityResultErrorLines(output.resultEvent), ...errorLines], signals: [] };
  }
  return { lines: errorLines, signals: [] };
}

// agy's stream-json schema is undocumented. A result event that states a
// status other than success may carry its error in `error` (a string, or an
// object with a string `message`), `message`, or `result`. A success event,
// or one that states no status, is the agent's answer and is never read.
function antigravityResultErrorLines(event: unknown): string[] {
  if (!isRecord(event)) return [];
  if (typeof event.status !== 'string' || isSuccessResult(event)) return [];
  const nestedError = isRecord(event.error) ? event.error.message : undefined;
  return tailOf(
    [event.error, nestedError, event.message, event.result]
      .filter((text): text is string => typeof text === 'string')
      .flatMap((text) => text.split('\n')),
  );
}

interface ClaudeResultError {
  readonly text: string;
  readonly signals: readonly Signal[];
}

// An API error ends claude's turn with is_error true, the error text in
// `result`, and the HTTP status and error type copied into api_error_*.
function claudeResultError(event: unknown): ClaudeResultError | null {
  if (typeof event !== 'object' || event === null) return null;
  const fields = event as Record<string, unknown>;
  if (fields.is_error !== true) return null;
  return {
    text: typeof fields.result === 'string' ? fields.result : '',
    signals: claudeFieldSignals(fields),
  };
}

function claudeFieldSignals(fields: Record<string, unknown>): Signal[] {
  const status = typeof fields.api_error_status === 'number' ? fields.api_error_status : null;
  const type = fields.api_error_type;
  const statedSignals: ReadonlyArray<readonly [Signal, boolean]> = [
    ['expired-login', status === 401 || type === 'authentication_error'],
    [
      'usage-limit',
      status === 429 || type === 'rate_limit_error' || fields.api_error === 'usage_limit_reached',
    ],
    ['outage', (status !== null && status >= 500) || type === 'overloaded_error' || type === 'api_error'],
  ];
  return statedSignals.filter(([, stated]) => stated).map(([signal]) => signal);
}

// The reset stated on the last line that states a readable one.
const statedReset = (lines: readonly string[], now: number): number | null =>
  lines
    .map((line) => resetPhrasePattern.exec(line)?.[1])
    .filter(isPresent)
    .map((phrase) => parseResetTime(phrase, now))
    .filter(isPresent)
    .at(-1) ?? null;

// A zone in parentheses, "(Europe/Berlin)" or "(UTC)". Other parenthesized
// text, such as "Learn More (https://…)", names no zone and is ignored.
const statedZonePattern =
  /\(\s*((?:[A-Za-z][A-Za-z0-9_+-]{0,31}\/){1,2}[A-Za-z0-9_+-]{1,32}|UTC|GMT)\s*\)/;

// The words after "resets", "reset" or "try again", in the stated zone, else
// in local time: a clock time ("3pm", "3:05 PM") means its next occurrence,
// a date without a year ("Nov 28, 3pm") this year unless that lies over a
// day back, a duration ("in 2 hours 5 minutes") counts from now. A zone
// this machine does not know makes the reset unreadable.
export function parseResetTime(text: string, now: number): number | null {
  const words = text.slice(0, maxLineLength);
  const phrase = words.replace(/\([^)]*\)/g, ' ').trim();
  const duration = /^in\s+(.*)$/i.exec(phrase);
  if (duration) {
    const wait = waitMs(duration[1] ?? '');
    return wait === null ? null : now + wait;
  }
  const zone = wallTimeFormat(statedZonePattern.exec(words)?.[1]);
  if (zone === null) return null;
  const moment = phrase.replace(/^(?:at|on)\s+/i, '');
  return nextClockTime(moment, now, zone) ?? calendarTime(moment, now, zone);
}

interface WallTime {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
}

// Reads wall-clock times in <zone>, or in this machine's zone without one;
// null for a zone Intl rejects (a RangeError).
function wallTimeFormat(zone: string | undefined): Intl.DateTimeFormat | null {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
  } catch {
    return null;
  }
}

function wallTimeAt(instant: number, zone: Intl.DateTimeFormat): WallTime {
  const parts = Object.fromEntries(
    zone.formatToParts(instant).map(({ type, value }): [string, number] => [type, Number(value)]),
  );
  return {
    year: parts.year,
    month: parts.month - 1,
    day: parts.day,
    hour: parts.hour,
    minute: parts.minute,
    second: parts.second,
  };
}

// How far the zone's wall clock runs ahead of UTC at <instant>.
function zoneOffsetMs(instant: number, zone: Intl.DateTimeFormat): number {
  const wall = wallTimeAt(instant, zone);
  const wallAsUtc = Date.UTC(wall.year, wall.month, wall.day, wall.hour, wall.minute, wall.second);
  return wallAsUtc - Math.floor(instant / 1000) * 1000;
}

// The instant a wall-clock time names in the zone. The offset is read again
// at the first guess, so a daylight-saving change in between lands right.
function instantOf(wall: WallTime, zone: Intl.DateTimeFormat): number {
  const wallAsUtc = Date.UTC(wall.year, wall.month, wall.day, wall.hour, wall.minute, wall.second);
  const guess = wallAsUtc - zoneOffsetMs(wallAsUtc, zone);
  return wallAsUtc - zoneOffsetMs(guess, zone);
}

const durationUnitNames: ReadonlyArray<readonly [number, readonly string[]]> = [
  [1_000, ['s', 'sec', 'secs', 'second', 'seconds']],
  [60_000, ['m', 'min', 'mins', 'minute', 'minutes']],
  [60 * 60_000, ['h', 'hr', 'hrs', 'hour', 'hours']],
  [dayMs, ['d', 'day', 'days']],
];
const durationUnitMs = new Map(
  durationUnitNames.flatMap(([unitMs, names]) => names.map((name) => [name, unitMs] as const)),
);

function waitMs(text: string): number | null {
  if (/^under a minute\b/i.test(text)) return 60_000;
  return leadingDurationMs(text);
}

// "2 hours 5 minutes or switch …": the amounts at the start, up to the
// first word that is not one.
function leadingDurationMs(text: string): number | null {
  const part = /^(\d{1,6})\s*([a-z]{1,7})\b[\s,]*/i.exec(text);
  const unitMs = durationUnitMs.get(part?.[2]?.toLowerCase() ?? '');
  if (!part || unitMs === undefined) return null;
  const rest = leadingDurationMs(text.slice(part[0].length)) ?? 0;
  return Number(part[1]) * unitMs + rest;
}

interface ClockTime {
  readonly hour: number;
  readonly minute: number;
}

// "3pm", "3:30pm", "3:05 PM", "15:05" — a bare number is no time.
function readClock(text: string): ClockTime | null {
  const match = /^(\d{1,2})(?::(\d{2}))?\s?([ap]m)?\b/i.exec(text);
  if (!match) return null;
  const [, hours = '', minutes, meridiem] = match;
  if (minutes === undefined && meridiem === undefined) return null;
  const hour = hourOfDay(Number(hours), meridiem);
  const minute = Number(minutes ?? 0);
  return hour === null || minute > 59 ? null : { hour, minute };
}

function hourOfDay(hours: number, meridiem: string | undefined): number | null {
  if (meridiem === undefined) return hours <= 23 ? hours : null;
  if (hours < 1 || hours > 12) return null;
  return (hours % 12) + (meridiem.toLowerCase() === 'pm' ? 12 : 0);
}

function nextClockTime(text: string, now: number, zone: Intl.DateTimeFormat): number | null {
  const clock = readClock(text);
  if (!clock) return null;
  const today = wallTimeAt(now, zone);
  const daysAhead = (days: number) =>
    instantOf({ ...today, ...clock, day: today.day + days, second: 0 }, zone);
  const todays = daysAhead(0);
  return todays > now ? todays : daysAhead(1);
}

const monthNames = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
];

const monthIndex = (word: string): number =>
  word.length < 3 ? -1 : monthNames.findIndex((name) => name.startsWith(word.toLowerCase()));

// "Nov 28, 3pm", "Nov 28th, 2026 3:05 PM", "November 28, 2026 at 3:05 PM".
function calendarTime(text: string, now: number, zone: Intl.DateTimeFormat): number | null {
  const match =
    /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(?:(\d{4}),?\s+)?(?:at\s+)?(.*)$/i.exec(text);
  if (!match) return null;
  const [, monthWord = '', dayText = '', yearText, timeText = ''] = match;
  const month = monthIndex(monthWord);
  const clock = readClock(timeText);
  const day = Number(dayText);
  if (month < 0 || !clock || day < 1 || day > 31) return null;
  const dateIn = (year: number) => instantOf({ year, month, day, ...clock, second: 0 }, zone);
  if (yearText !== undefined) return dateIn(Number(yearText));
  const thisYear = wallTimeAt(now, zone).year;
  const thisYears = dateIn(thisYear);
  return thisYears < now - dayMs ? dateIn(thisYear + 1) : thisYears;
}

const toolNamePattern = /^[A-Za-z0-9][A-Za-z0-9._+@-]{0,63}$/;
// sh, /bin/sh, bash, dash ("dash: 1: …", "bash: line 0: exec: …") and env.
const shellMissingToolPattern =
  /^(?:\S{0,64}sh|env): (?:line \d{1,6}: )?(?:exec: )?(?:\d{1,6}: )?([^:]{1,500}): (?:command not found|not found|No such file or directory)$/;
const zshMissingToolPattern =
  /^zsh:(?:\d{1,6}:)? (?:command not found|no such file or directory): (.{1,500})$/;

// The tool an exit-127 output names, from its last such line; a path names
// its basename. null when none, or when the name is not a plain tool name.
export function missingToolName(lines: readonly string[]): string | null {
  const named = lines
    .map((line) => line.slice(0, maxLineLength).trimEnd())
    .map((line) => shellMissingToolPattern.exec(line)?.[1] ?? zshMissingToolPattern.exec(line)?.[1])
    .filter(isPresent)
    .at(-1);
  const tool = named?.split('/').at(-1);
  return tool !== undefined && toolNamePattern.test(tool) ? tool : null;
}

const manifestNames = new Set([
  'package.json', 'package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock',
  'pyproject.toml', 'requirements.txt', 'Pipfile', 'poetry.lock', 'uv.lock',
  'Cargo.toml', 'Cargo.lock', 'go.mod', 'Gemfile', 'Gemfile.lock',
  'composer.json', '.tool-versions', 'mise.toml',
]);
// The npm lockfiles list every installed package's commands by name.
const npmLockfileNames = new Set(['package-lock.json', 'npm-shrinkwrap.json']);
const maxDirectories = 5_000;
const maxManifests = 200;
const maxManifestBytes = 8 * 1024 ** 2;
const toolTokenCharacters = 'A-Za-z0-9._+-';
const packageDependencyFields = [
  'dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies',
];

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');

// "unknown": the search could not finish (a cap, an unreadable directory, a
// symlinked, unparsable or cut-off manifest) and nothing it read declares
// the tool — only a finished search proves a tool undeclared.
export type ToolDeclaration = 'declared' | 'undeclared' | 'unknown';

// Whether a manifest or lockfile anywhere in the project declares the tool.
// Reading stops at the first manifest that does. A package.json script that
// calls the tool rules it out only beside an npm lockfile (in its directory
// or at the root): every other lockfile omits command names, so a package
// of another name may still provide it ("tsc" from typescript).
export function toolDeclaration(tool: string, projectRoot: string): ToolDeclaration {
  if (!toolNamePattern.test(tool)) return 'unknown';
  const search = findManifests(projectRoot);
  let ruledOut = search.complete;
  for (const file of search.files) {
    const verdict = manifestVerdict(file, tool);
    if (verdict === 'declares') return 'declared';
    ruledOut &&=
      verdict === 'silent' ||
      (verdict === 'calls-in-script' && hasNpmLockfile(search.files, [path.dirname(file), projectRoot]));
  }
  return ruledOut ? 'undeclared' : 'unknown';
}

function hasNpmLockfile(files: readonly string[], directories: readonly string[]): boolean {
  const searched = directories.map((directory) => path.resolve(directory));
  return files.some(
    (file) =>
      npmLockfileNames.has(path.basename(file)) && searched.includes(path.resolve(path.dirname(file))),
  );
}

interface ManifestSearch {
  readonly files: readonly string[];
  readonly complete: boolean;
}

// Breadth-first from the root, so the root's manifests come first.
function findManifests(root: string): ManifestSearch {
  const directories = [root];
  const files: string[] = [];
  let complete = true;
  for (const directory of directories) {
    const listing = listDirectory(directory);
    complete &&= listing !== null && !listing.hasManifestLink;
    files.push(...(listing?.manifests ?? []));
    directories.push(...(listing?.subdirectories ?? []));
    if (directories.length > maxDirectories || files.length > maxManifests) {
      return { files: files.slice(0, maxManifests), complete: false };
    }
  }
  return { files, complete };
}

interface DirectoryListing {
  readonly manifests: string[];
  readonly subdirectories: string[];
  readonly hasManifestLink: boolean;
}

// Symlinks are never followed: a Dirent describes the link itself.
function listDirectory(directory: string): DirectoryListing | null {
  const entries = directoryEntries(directory);
  if (entries === null) return null;
  const pathsOf = (keep: (entry: Dirent) => boolean): string[] =>
    entries.filter(keep).map((entry) => path.join(directory, entry.name));
  return {
    manifests: pathsOf((entry) => entry.isFile() && manifestNames.has(entry.name)),
    subdirectories: pathsOf(isSearchedDirectory),
    hasManifestLink: entries.some((entry) => entry.isSymbolicLink() && manifestNames.has(entry.name)),
  };
}

const isSearchedDirectory = (entry: Dirent): boolean =>
  entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules';

function directoryEntries(directory: string): Dirent[] | null {
  try {
    return readdirSync(directory, { withFileTypes: true });
  } catch {
    return null;
  }
}

// "unreadable": unreadable, or cut off before naming the tool.
// "calls-in-script": a package.json whose scripts call the tool, which its
// dependency and bin fields do not name.
type ManifestVerdict = 'declares' | 'calls-in-script' | 'silent' | 'unreadable';

// A package.json declares only through its dependency and bin fields. Every
// other manifest and lockfile declares by naming the tool as a whole token.
function manifestVerdict(file: string, tool: string): ManifestVerdict {
  const manifest = readManifest(file);
  if (manifest === null) return 'unreadable';
  const token = new RegExp(
    `(?<![${toolTokenCharacters}])${escapeRegExp(tool)}(?![${toolTokenCharacters}])`,
  );
  if (path.basename(file) === 'package.json') return packageVerdict(manifest, tool, token);
  if (token.test(manifest.text)) return 'declares';
  return manifest.complete ? 'silent' : 'unreadable';
}

function packageVerdict(manifest: ManifestText, tool: string, token: RegExp): ManifestVerdict {
  const fields = manifest.complete ? jsonObject(manifest.text) : null;
  if (fields === null) return 'unreadable';
  const names = packageCommandNames(fields);
  if (names.some((name) => name === tool || name.split('/').at(-1) === tool)) return 'declares';
  const scripts = isRecord(fields.scripts) ? Object.values(fields.scripts) : [];
  const callsTool = scripts.some((script) => typeof script === 'string' && token.test(script));
  return callsTool ? 'calls-in-script' : 'silent';
}

// Each dependency by its package name ("@biomejs/biome" also as biome), and
// the package's own commands: the keys of `bin`, or its name for a single bin.
function packageCommandNames(fields: Record<string, unknown>): string[] {
  const dependencies = packageDependencyFields.flatMap((field) => keysOf(fields[field]));
  const singleBin = typeof fields.bin === 'string' && typeof fields.name === 'string';
  return [...dependencies, ...(singleBin ? [String(fields.name)] : keysOf(fields.bin))];
}

const keysOf = (value: unknown): string[] => (isRecord(value) ? Object.keys(value) : []);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function jsonObject(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

interface ManifestText {
  readonly text: string;
  // false when the file is larger than maxManifestBytes.
  readonly complete: boolean;
}

// At most maxManifestBytes of a regular file, never through a symlink; null
// on any error.
function readManifest(file: string): ManifestText | null {
  let descriptor: number | null = null;
  try {
    descriptor = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    const stats = fstatSync(descriptor);
    if (!stats.isFile()) return null;
    const buffer = Buffer.alloc(Math.min(stats.size, maxManifestBytes));
    const bytesRead = readSync(descriptor, buffer, 0, buffer.length, 0);
    return { text: buffer.toString('utf8', 0, bytesRead), complete: bytesRead === stats.size };
  } catch {
    return null;
  } finally {
    if (descriptor !== null) closeSync(descriptor);
  }
}

export function freeDiskBytes(directory: string): number | null {
  try {
    const stats = statfsSync(directory);
    return stats.bavail * stats.bsize;
  } catch {
    return null;
  }
}
