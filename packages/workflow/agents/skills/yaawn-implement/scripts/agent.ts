import { execFile, spawn } from 'node:child_process';
import { type Stats, constants, readFileSync } from 'node:fs';
import { access, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  type AgentName,
  agentBinary,
  agentNames,
} from '../../../lib/yaawn-agents.js';
import { errorMessage } from '../../../lib/yaawn-errors.js';
import { succeeds } from '../../../lib/yaawn-gh.js';
import { settingsPath } from '../../../lib/yaawn-paths.js';
import {
  type ReviewPerspective,
  reviewPerspectives,
} from '../../../lib/yaawn-review-perspectives.js';
import { mainCopy } from '../../../lib/yaawn-worktrees.js';
import { antigravityHome, conversationIdPattern } from './antigravity-resume.js';
import { vibeSignInRemedy } from './failure-causes.js';
import type { LaneFailure } from './metrics.js';
import { firstVersion, isVersionBelow } from './versions.js';

// The coding agent CLI that runs each stage's sessions. The binary only ever
// comes from this fixed allow-list — never from the settings file as free
// text — and is spawned with an argument array, never through a shell.

export type SessionKind =
  'implement' | 'summarize' | 'review' | 'fix' | 'verify';

export interface AgentSession {
  kind: SessionKind;
  prompt: string;
  // Vibe's --output-dir; the other agents leave it unused.
  usagePath: string;
  // The lane's worktree; Codex is pinned to it with --cd.
  workingDirectory: string;
  // The interrupted agy conversation to go on with; antigravity only, the
  // other agents ignore it.
  resumeConversation?: string;
}

export interface AgentCommand {
  // From agentBinary: the registry name, or agy for Antigravity.
  binary: string;
  args: string[];
  // Added to the inherited environment of the spawned session.
  env: Record<string, string>;
  // Codex reads its prompt from stdin, so issue text never becomes an
  // argument; null leaves stdin closed.
  stdin: string | null;
}

const execFileAsync = promisify(execFile);
const removedAgentFlag = '--agent';
const maxShownValueLength = 40;

// Per agent and stage defaults; the settings file's `models` overrides them.
const modelDefaultsUrl = new URL(
  '../../../lib/yaawn-model-defaults.json',
  import.meta.url,
);

// Per agent and stage defaults; the settings file's `effort` overrides them.
const effortDefaultsUrl = new URL(
  '../../../lib/yaawn-effort-defaults.json',
  import.meta.url,
);

const transcriptExtensions: Record<AgentName, string> = {
  claude: '.jsonl',
  vibe: '.jsonl',
  codex: '.md',
  // agy's stream-json output is one JSON event per line.
  antigravity: '.jsonl',
};

function isAgentName(value: unknown): value is AgentName {
  return (agentNames as readonly unknown[]).includes(value);
}

function shownValue(value: unknown): string {
  return typeof value === 'string'
    ? JSON.stringify(value.slice(0, maxShownValueLength))
    : 'none';
}

function readSettingsText(file: string): string | null {
  try {
    return readFileSync(file, 'utf-8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

type SettingsRead =
  { ok: true; settings: unknown } | { ok: false; failure: string };

// The settings file is gitignored, so only the main copy has it: a lane's
// worktree reads the main copy's. A missing settings file reads as undefined
// settings; a main copy that cannot be found fails like an unreadable file.
function readSettings(): SettingsRead {
  let text: string | null;
  try {
    text = readSettingsText(path.join(mainCopy(), settingsPath));
  } catch (error) {
    return {
      ok: false,
      failure: `could not read ${settingsPath}: ${errorMessage(error)}`,
    };
  }
  if (text === null) return { ok: true, settings: undefined };
  try {
    return { ok: true, settings: JSON.parse(text) };
  } catch {
    return { ok: false, failure: `${settingsPath} is not valid JSON` };
  }
}

function ownValue(record: unknown, key: string): unknown {
  return typeof record === 'object' &&
    record !== null &&
    Object.hasOwn(record, key)
    ? (record as Record<string, unknown>)[key]
    : undefined;
}

const claudeMinimumVersion = [2, 1, 211] as const;

export function claudeVersionFailure(versionOutput: string): string | null {
  const found = firstVersion(versionOutput);
  if (found === null) return 'unreadable claude version';
  const shown = found.join('.');
  if (!found.every(Number.isSafeInteger))
    return `unreadable claude version (${shown})`;
  return isVersionBelow(found, claudeMinimumVersion)
    ? `claude ${claudeMinimumVersion.join('.')}+ needed (found ${shown})`
    : null;
}

const claudeVersionArgs = ['--version'];
const claudeVersionTimeoutMs = 10_000;

async function claudeVersionProbeFailure(): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('claude', claudeVersionArgs, {
      encoding: 'utf-8',
      timeout: claudeVersionTimeoutMs,
    });
    return claudeVersionFailure(stdout);
  } catch {
    return 'unreadable claude version';
  }
}

async function readableStats(filePath: string): Promise<Stats | null> {
  try {
    await access(filePath, constants.R_OK);
    return await stat(filePath);
  } catch {
    return null;
  }
}

async function isReadableFile(filePath: string): Promise<boolean> {
  return (await readableStats(filePath))?.isFile() ?? false;
}

// Vibe also reads its .env from a named pipe, as secret managers provide it.
async function isReadableFileOrPipe(filePath: string): Promise<boolean> {
  const stats = await readableStats(filePath);
  return stats !== null && (stats.isFile() || stats.isFIFO());
}

function hasEnvValue(names: readonly string[]): boolean {
  return names.some((name) => Boolean(process.env[name]));
}

async function anySignal(signals: Promise<boolean>[]): Promise<boolean> {
  return (await Promise.all(signals)).some(Boolean);
}

const signInProbeTimeoutMs = 10_000;

type ProbeExit = 'clean' | 'failed' | 'not-started';

// The output is discarded unread — `gh auth token` prints a credential — so
// only the exit code is ever seen. A probe that outlasts the timeout is
// killed and counts as failed; SIGKILL, so a probe ignoring SIGTERM never
// hangs the pre-flight.
function probeExit(command: string, args: string[]): Promise<ProbeExit> {
  return new Promise((resolve) => {
    try {
      const probe = spawn(command, args, {
        stdio: 'ignore',
        timeout: signInProbeTimeoutMs,
        killSignal: 'SIGKILL',
      });
      probe.on('error', () => resolve('not-started'));
      probe.on('close', (code) => resolve(code === 0 ? 'clean' : 'failed'));
    } catch {
      resolve('not-started');
    }
  });
}

// A probe that fails to run counts as not signed in.
async function exitsCleanly(command: string, args: string[]): Promise<boolean> {
  return (await probeExit(command, args)) === 'clean';
}

// Asks only whether the item exists: without -w, security never reads the
// secret itself.
function keyringHas(service: string): Promise<boolean> {
  if (process.platform === 'darwin')
    return exitsCleanly('/usr/bin/security', ['find-generic-password', '-s', service]);
  if (process.platform === 'linux')
    return exitsCleanly('secret-tool', ['lookup', 'service', service]);
  return Promise.resolve(false);
}

// Only presence signals count as signed in: no credential is ever read, so
// none can reach a log.
async function codexSignInFailure(): Promise<string | null> {
  const codexHome = process.env.CODEX_HOME || path.join(homedir(), '.codex');
  const authPath = path.join(codexHome, 'auth.json');
  return (await isReadableFile(authPath))
    ? null
    : `codex not signed in: no readable ${authPath} (run codex login)`;
}

const claudeSignInEnvNames = [
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
];

async function claudeSignInFailure(): Promise<string | null> {
  if (hasEnvValue(claudeSignInEnvNames)) return null;
  const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(homedir(), '.claude');
  const credentialsPath = path.join(configDir, '.credentials.json');
  const signedIn = await anySignal([
    isReadableFile(credentialsPath),
    keyringHas('Claude Code-credentials'),
    exitsCleanly('claude', ['auth', 'status']),
  ]);
  return signedIn
    ? null
    : `claude not signed in: no ANTHROPIC_API_KEY or CLAUDE_CODE_OAUTH_TOKEN, no readable ${credentialsPath}, no keychain login and claude auth status fails (run claude, then /login)`;
}

const vibeDefaultKeyEnvName = 'MISTRAL_API_KEY';
const vibeKeyEnvNamePattern =
  /^\s*api_key_env_var\s*=\s*["']([A-Za-z_][A-Za-z0-9_]*)["']/gm;

// config.toml only names the variables a provider's key is read from; it
// holds no key.
async function hasConfiguredVibeKeyEnv(configPath: string): Promise<boolean> {
  try {
    const config = await readFile(configPath, 'utf-8');
    return hasEnvValue([...config.matchAll(vibeKeyEnvNamePattern)].map(([, name]) => name));
  } catch {
    return false;
  }
}

const vibeSubscriptionMechanism = 'oidc';
const vibeSubscriptionKeyringService = 'ai.mistral.vibe.oidc';
const vibeKeyringServices = [vibeSubscriptionKeyringService, 'ai.mistral.vibe', 'vibe'];

// The subscription login writes auth_mechanism.json with only the name of the
// sign-in method; its credential stays in the keychain. An unreadable or
// malformed file counts as no signal.
async function hasVibeSubscriptionLogin(authMechanismPath: string): Promise<boolean> {
  try {
    const authMechanism: unknown = JSON.parse(await readFile(authMechanismPath, 'utf-8'));
    return (
      typeof authMechanism === 'object' &&
      authMechanism !== null &&
      'mechanism' in authMechanism &&
      authMechanism.mechanism === vibeSubscriptionMechanism
    );
  } catch {
    return false;
  }
}

async function vibeSignInFailure(): Promise<string | null> {
  if (hasEnvValue([vibeDefaultKeyEnvName])) return null;
  const vibeHome = process.env.VIBE_HOME || path.join(homedir(), '.vibe');
  const configPath = path.join(vibeHome, 'config.toml');
  const envFilePath = path.join(vibeHome, '.env');
  const authMechanismPath = path.join(vibeHome, 'auth_mechanism.json');
  const signedIn = await anySignal([
    hasConfiguredVibeKeyEnv(configPath),
    isReadableFileOrPipe(envFilePath),
    hasVibeSubscriptionLogin(authMechanismPath),
    ...vibeKeyringServices.map(keyringHas),
  ]);
  return signedIn ? null : vibeNotSignedInMessage({ configPath, envFilePath, authMechanismPath });
}

type VibeSignInPaths = {
  readonly configPath: string;
  readonly envFilePath: string;
  readonly authMechanismPath: string;
};

function vibeNotSignedInMessage({
  configPath,
  envFilePath,
  authMechanismPath,
}: VibeSignInPaths): string {
  const keyringServiceList = new Intl.ListFormat('en', { type: 'disjunction' }).format(
    vibeKeyringServices,
  );
  const missingSignals = new Intl.ListFormat('en', { type: 'conjunction' }).format([
    `no ${vibeDefaultKeyEnvName} or key variable named in ${configPath}`,
    `no readable ${envFilePath}`,
    `no subscription login (${authMechanismPath} naming ${vibeSubscriptionMechanism})`,
    `no ${keyringServiceList} keychain item`,
  ]);
  return `vibe not signed in: ${missingSignals} (${vibeSignInRemedy}, then rerun)`;
}

// authSmoke adds a sign-in check that calls the agent's service; without it
// only local signals count.
type SignInCheckOptions = { readonly authSmoke: boolean };

// agy keeps its OAuth token in the OS keyring under an undocumented name, so
// its home folder — created by the first interactive sign-in — stands in for
// it. A Gemini API key alone is no signal: agy ignores it unless its
// settings.json names the gemini model provider, and that file lives in the
// same folder. Vertex ADC needs no folder. Nothing in the folder is read.
const agyAdcEnvName = 'AGY_ADC_AUTH';

async function hasAntigravitySignInSignal(agyHome: string): Promise<boolean> {
  if (process.env[agyAdcEnvName] === 'true') return true;
  return (await readableStats(agyHome))?.isDirectory() ?? false;
}

// The folder outlives a /logout and ADC may be stale, so a call that needs a
// valid sign-in confirms it. It starts agy and asks Google for the models, so
// only the pre-flight runs it; mid-run, the cause classifier catches an
// expired sign-in. An agy that cannot start adds nothing: the install check
// already names the missing binary.
async function antigravityAuthSmokeFailure(): Promise<string | null> {
  return (await probeExit(agentBinary('antigravity'), ['models'])) === 'failed'
    ? `antigravity sign-in not working: agy models failed (run agy and sign in again, or check the ${agyAdcEnvName} credentials)`
    : null;
}

async function antigravitySignInFailure({
  authSmoke,
}: SignInCheckOptions): Promise<string | null> {
  const agyHome = antigravityHome();
  if (await hasAntigravitySignInSignal(agyHome))
    return authSmoke ? antigravityAuthSmokeFailure() : null;
  return `antigravity not signed in: no ${agyHome} from a first agy sign-in and ${agyAdcEnvName} is not true (run agy once to sign in, or set GEMINI_API_KEY with "modelProvider": "gemini" in ${path.join(agyHome, 'settings.json')})`;
}

const signInFailures: Record<
  AgentName,
  (options: SignInCheckOptions) => Promise<string | null>
> = {
  claude: claudeSignInFailure,
  vibe: vibeSignInFailure,
  codex: codexSignInFailure,
  antigravity: antigravitySignInFailure,
};

// The agent comes from the allow-list, so `which` never gets free text.
async function installFailure(agent: AgentName): Promise<string | null> {
  const binary = agentBinary(agent);
  if (!(await succeeds('which', [binary])))
    return binary === agent
      ? `${agent} not installed`
      : `${agent} not installed (no ${binary} on the PATH)`;
  return agent === 'claude' ? claudeVersionProbeFailure() : null;
}

// AgentName is a plain string, so every per-agent table fails closed for an
// agent it has no entry for. Callers pass only allow-listed names, so naming
// the agent in the failure echoes no free text.
function hasAgentEntry(entries: object, agent: AgentName): boolean {
  return Object.hasOwn(entries, agent);
}

function missingAgentEntry(entryName: string, agent: AgentName): string {
  return `no ${entryName} for the ${agent} agent`;
}

function agentEntry<Entry>(
  entries: Readonly<Record<AgentName, Entry>>,
  agent: AgentName,
  entryName: string,
): Entry {
  if (!hasAgentEntry(entries, agent))
    throw new Error(missingAgentEntry(entryName, agent));
  return entries[agent];
}

// Names every missing piece at once.
export async function agentToolFailure(
  agent: AgentName,
  { authSmoke = false }: Partial<SignInCheckOptions> = {},
): Promise<string | null> {
  if (!hasAgentEntry(signInFailures, agent))
    return missingAgentEntry('sign-in check', agent);
  const failures = await Promise.all([
    installFailure(agent),
    signInFailures[agent]({ authSmoke }),
  ]);
  const missing = failures.filter((failure): failure is string => failure !== null);
  return missing.length > 0 ? missing.join('; ') : null;
}

export function transcriptExtension(agent: AgentName): string {
  return agentEntry(transcriptExtensions, agent, 'transcript extension');
}

function settingsOrThrow(): unknown {
  const read = readSettings();
  if (!read.ok) throw new Error(read.failure);
  return read.settings;
}

// An empty string reads as absent, as the setup treats it when it saves.
function stringOrAbsent(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function configuredModel(settings: unknown, kind: SessionKind): string | undefined {
  return stringOrAbsent(ownValue(ownValue(settings, 'models'), kind));
}

function readDefaults(defaultsUrl: URL, setting: string): unknown {
  try {
    return JSON.parse(readFileSync(defaultsUrl, 'utf-8'));
  } catch (error) {
    throw new Error(`could not read the ${setting} defaults: ${errorMessage(error)}`);
  }
}

function defaultIn(
  defaults: unknown,
  setting: string,
  agent: AgentName,
  kind: SessionKind,
): string {
  const value = ownValue(ownValue(defaults, agent), kind);
  if (typeof value !== 'string')
    throw new Error(`no default ${setting} for ${agent} ${kind} sessions`);
  return value;
}

function defaultFor(
  defaultsUrl: URL,
  setting: string,
  agent: AgentName,
  kind: SessionKind,
): string {
  return defaultIn(readDefaults(defaultsUrl, setting), setting, agent, kind);
}

// The model for already-read settings, so one read serves a whole tag.
function modelFrom(settings: unknown, agent: AgentName, kind: SessionKind): string {
  return configuredModel(settings, kind) ?? defaultFor(modelDefaultsUrl, 'model', agent, kind);
}

// Read at every session start, so a changed setting reaches only new
// sessions. The name is never validated: an unsupported model fails with the
// agent CLI's own error. Throws when the settings or defaults are unusable.
export function sessionModel(agent: AgentName, kind: SessionKind): string {
  return modelFrom(settingsOrThrow(), agent, kind);
}

function configuredEffortIn(
  settings: unknown,
  model: string,
  kind: SessionKind,
): string | undefined {
  const stageEffort = ownValue(ownValue(settings, 'effort'), kind);
  return (
    stringOrAbsent(ownValue(ownValue(stageEffort, 'models'), model)) ??
    stringOrAbsent(ownValue(stageEffort, 'default'))
  );
}

// The effort saved in the settings for the model at this stage, if any. A
// non-string entry reads as absent, so only a well-formed effort string ever
// reaches the agent CLI.
export function configuredEffort(model: string, kind: SessionKind): string | undefined {
  return configuredEffortIn(settingsOrThrow(), model, kind);
}

// Model-specific effort, else the stage's effort, else the defaults file —
// for already-read settings; the defaults are read only when the settings
// name no effort.
function effortFrom(
  settings: unknown,
  effortDefaults: () => unknown,
  agent: AgentName,
  kind: SessionKind,
  model: string,
): string {
  return (
    configuredEffortIn(settings, model, kind) ??
    defaultIn(effortDefaults(), 'effort', agent, kind)
  );
}

// Read at every session start like sessionModel. The value is never
// validated: an unsupported effort fails with the agent CLI's own error.
export function sessionEffort(agent: AgentName, kind: SessionKind): string {
  const settings = settingsOrThrow();
  return effortFrom(
    settings,
    () => readDefaults(effortDefaultsUrl, 'effort'),
    agent,
    kind,
    modelFrom(settings, agent, kind),
  );
}

// Agents with an entry in the effort defaults take a thinking effort per
// session, so their tag names it.
function takesEffort(effortDefaults: unknown, agent: AgentName): boolean {
  return ownValue(effortDefaults, agent) !== undefined;
}

// The effort the session runs with: an agy slug's own effort wins, as
// antigravityEffortArgs leaves --effort out for it. The effort defaults are
// read once for both checks.
function tagEffort(
  settings: unknown,
  agent: AgentName,
  kind: SessionKind,
  model: string,
): string[] {
  const effortDefaults = readDefaults(effortDefaultsUrl, 'effort');
  if (!takesEffort(effortDefaults, agent)) return [];
  const slug = agent === 'antigravity' ? slugEffort(model) : undefined;
  return [slug ?? effortFrom(settings, () => effortDefaults, agent, kind, model)];
}

// Printable ASCII without spaces, bounded: a settings value that would carry
// control or escape sequences to the terminal leaves the whole tag out.
const tagSegmentPattern = /^[!-~]{1,64}$/;

// The `[agent / model / effort]` tag of a stage's session, read from the main
// copy's settings like the session itself — once per tag, since it runs on
// the launcher's event loop at every stage line. Never throws: any unreadable
// or unprintable value returns undefined, and the line stays untagged.
export function agentTag(agent: AgentName, kind: SessionKind): string | undefined {
  try {
    const settings = settingsOrThrow();
    const model = modelFrom(settings, agent, kind);
    const segments = [agent, model, ...tagEffort(settings, agent, kind, model)];
    if (!segments.every((segment) => tagSegmentPattern.test(segment))) return undefined;
    return `[${segments.join(' / ')}]`;
  } catch {
    return undefined;
  }
}

const rerunSetupHint = 're-run the setup (npx @yaawn/workflow)';

export const sessionKinds: readonly SessionKind[] = [
  'implement',
  'summarize',
  'review',
  'fix',
  'verify',
];

export type StageAgents = Record<SessionKind, AgentName>;

export type StageAgentsRead =
  { ok: true; agents: StageAgents } | { ok: false; failure: string };

type SavedAgent = { ok: true; agent: AgentName } | { ok: false; problem: string };

// Only a name from the allow-list passes; the problem never says how to fix it.
function savedAgent(settings: unknown, kind: SessionKind): SavedAgent {
  const value = ownValue(ownValue(settings, 'agents'), kind);
  if (isAgentName(value)) return { ok: true, agent: value };
  return {
    ok: false,
    problem:
      value === undefined
        ? `no agent saved for the ${kind} stage`
        : `unknown agent ${shownValue(value)} for the ${kind} stage (expected one of: ${agentNames.join(', ')})`,
  };
}

function stageAgentsFailure(problems: string[]): string {
  return `${settingsPath}: ${problems.join('; ')} — ${rerunSetupHint}`;
}

// The agent saved for the stage, read at every session start like
// sessionModel. A missing or unknown entry throws, so a stage never silently
// runs on another agent.
export function sessionAgent(kind: SessionKind): AgentName {
  const saved = savedAgent(settingsOrThrow(), kind);
  if (saved.ok) return saved.agent;
  throw new Error(stageAgentsFailure([saved.problem]));
}

// The stage a failed lane failed in, with the agent the settings assign to
// it when the metric line is recorded; an agent the settings cannot name is
// left out. Never throws.
export function failedStageFields(
  stage: SessionKind | undefined,
): Pick<LaneFailure, 'stage' | 'stageAgent'> {
  if (stage === undefined) return {};
  let stageAgent: AgentName;
  try {
    stageAgent = sessionAgent(stage);
  } catch {
    return { stage };
  }
  return { stage, stageAgent };
}

// Every stage's saved agent, read at run start so an incomplete setup fails
// before any session. Never throws: one failure names every unusable stage.
export function readStageAgents(): StageAgentsRead {
  const read = readSettings();
  if (!read.ok) return read;
  const saved = sessionKinds.map(
    (kind) => [kind, savedAgent(read.settings, kind)] as const,
  );
  const problems = saved.flatMap(([, entry]) => (entry.ok ? [] : [entry.problem]));
  if (problems.length > 0)
    return { ok: false, failure: stageAgentsFailure(problems) };
  const agents = Object.fromEntries(
    saved.flatMap(([kind, entry]) => (entry.ok ? [[kind, entry.agent]] : [])),
  );
  return { ok: true, agents: agents as StageAgents };
}

// Each agent with the stages saved for it, in stage order.
export function stagesByAgent(agents: StageAgents): Map<AgentName, SessionKind[]> {
  const distinct = [...new Set(sessionKinds.map((kind) => agents[kind]))];
  return new Map(
    distinct.map((agent) => [
      agent,
      sessionKinds.filter((kind) => agents[kind] === agent),
    ]),
  );
}

// The run-wide --agent is gone: one source of truth, the setup's per-stage
// choice. A removed flag keeps erroring with a hint instead of being ignored.
export function rejectAgentFlag(args: readonly string[]): void {
  if (args.some((arg) => arg === removedAgentFlag || arg.startsWith(`${removedAgentFlag}=`)))
    throw new Error(
      `${removedAgentFlag} is no longer supported: each stage's agent is chosen in the setup — ${rerunSetupHint}`,
    );
}

function claudeArgs(session: AgentSession): string[] {
  return [
    '-p',
    session.prompt,
    '--model',
    sessionModel('claude', session.kind),
    '--effort',
    sessionEffort('claude', session.kind),
    '--dangerously-skip-permissions',
    '--output-format',
    'stream-json',
    '--verbose',
    '--forward-subagent-text',
  ];
}

// Vibe has no --model flag: its model goes in through VIBE_ACTIVE_MODEL.
// --trust only trusts the session's working directory and is not persisted.
function vibeArgs(session: AgentSession): string[] {
  return [
    '-p',
    session.prompt,
    '--trust',
    '--auto-approve',
    '--disabled-tools',
    'ask_user_question',
    '--output',
    'streaming',
    '--output-dir',
    session.usagePath,
    '--thinking',
    vibeEffort(session.kind),
  ];
}

// Fails closed: a settings value the agent's pattern rejects throws before it
// can reach the argv. `allowed` describes the pattern in the error.
function plainWordOrThrow(
  label: string,
  value: string,
  pattern: RegExp,
  allowed: string,
): string {
  if (!pattern.test(value))
    throw new Error(
      `${label} must be a plain word (${allowed}), got ${shownValue(value)}`,
    );
  return value;
}

// Vibe takes its effort as a separate argument: only a plain word that does
// not start with "-" may become it, so a settings value can never be read as
// another flag.
const vibeEffortPattern = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

function vibeEffort(kind: SessionKind): string {
  return plainWordOrThrow(
    'vibe effort',
    sessionEffort('vibe', kind),
    vibeEffortPattern,
    'letters, digits, - or _, not starting with -',
  );
}

// Codex parses a -c value as TOML: only a plain word may become the effort,
// so a settings value can never smuggle in other config.
const plainWordPattern = /^[A-Za-z0-9_-]+$/;

function codexEffort(kind: SessionKind): string {
  return plainWordOrThrow(
    'codex effort',
    sessionEffort('codex', kind),
    plainWordPattern,
    'letters, digits, - or _',
  );
}

// The flags override any config.toml, a cloned repo's own included, so the
// sandbox never depends on project trust. A headless run has nobody to
// approve an escalation: approval "never" makes it fail inside the sandbox.
// The trailing "-" reads the prompt from stdin.
function codexArgs(session: AgentSession): string[] {
  return [
    'exec',
    '--cd',
    session.workingDirectory,
    '--sandbox',
    'workspace-write',
    '-c',
    'approval_policy="never"',
    '-m',
    sessionModel('codex', session.kind),
    '-c',
    `model_reasoning_effort=${codexEffort(session.kind)}`,
    '-',
  ];
}

// agy takes its model and effort as separate arguments: a value must not
// start with "-", so a settings value can never be read as another flag.
const agyValuePattern = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function agyValue(setting: 'model' | 'effort', value: string): string {
  return plainWordOrThrow(
    `antigravity ${setting}`,
    value,
    agyValuePattern,
    'letters, digits, ., - or _, not starting with -',
  );
}

// An agy model slug such as gemini-4-neon-high already names its effort, and
// a differing --effort may conflict with it: --effort goes only with a slug
// that names none.
const agyEffortSuffixPattern = /-(low|medium|high|xhigh|max)$/;

// The effort an agy model slug names, or undefined for a slug that names none.
export function slugEffort(model: string): string | undefined {
  return agyEffortSuffixPattern.exec(model)?.[1];
}

function antigravityEffortArgs(model: string, kind: SessionKind): string[] {
  if (slugEffort(model) !== undefined) return [];
  return ['--effort', agyValue('effort', sessionEffort('antigravity', kind))];
}

// The id comes from an earlier transcript the session could write: checked
// again here, so it can never be read as another flag.
function resumeArgs(session: AgentSession): string[] {
  const id = session.resumeConversation;
  if (id === undefined) return [];
  if (!conversationIdPattern.test(id))
    throw new Error(
      `antigravity conversation id must be letters, digits and - (not starting with -), got ${shownValue(id)}`,
    );
  return ['--conversation', id];
}

// agy's own --print-timeout stops the session at the lane's session timeout
// too, next to yaawn's watchdog. The session runs in the lane's worktree as
// its working directory, so agy needs no directory flag. Headless agy fails
// with "authentication required" instead of waiting for a sign-in.
function antigravityArgs(session: AgentSession): string[] {
  const model = agyValue('model', sessionModel('antigravity', session.kind));
  const timeoutMinutes = readLaneTimeouts().timeouts.sessionMs / minuteMs;
  return [
    '-p',
    session.prompt,
    '--output-format',
    'stream-json',
    '--dangerously-skip-permissions',
    '--model',
    model,
    ...antigravityEffortArgs(model, session.kind),
    '--print-timeout',
    `${timeoutMinutes}m`,
    ...resumeArgs(session),
  ];
}

const agentCommands: Record<AgentName, (session: AgentSession) => AgentCommand> = {
  claude: (session) => ({
    binary: 'claude',
    args: claudeArgs(session),
    env: {},
    stdin: null,
  }),
  vibe: (session) => ({
    binary: 'vibe',
    args: vibeArgs(session),
    env: { VIBE_ACTIVE_MODEL: sessionModel('vibe', session.kind) },
    stdin: null,
  }),
  codex: (session) => ({
    binary: 'codex',
    args: codexArgs(session),
    env: {},
    stdin: session.prompt,
  }),
  antigravity: (session) => ({
    binary: agentBinary('antigravity'),
    args: antigravityArgs(session),
    env: {},
    stdin: null,
  }),
};

export function agentCli(
  agent: AgentName,
  session: AgentSession,
): AgentCommand {
  return agentEntry(agentCommands, agent, 'command')(session);
}

export interface LaneTimeouts {
  readonly verifyCommandMs: number;
  readonly sessionMs: number;
}

export interface LaneTimeoutsRead {
  timeouts: LaneTimeouts;
  warnings: string[];
}

const minuteMs = 60_000;
// setTimeout fires at once for a delay above 2^31 - 1 ms, so a longer
// timeout would cut off every command and session instead of none.
const maxTimeoutMinutes = Math.floor(2_147_483_647 / minuteMs);

const timeoutSettings = [
  { key: 'verifyCommandTimeoutMinutes', field: 'verifyCommandMs', defaultMinutes: 60 },
  { key: 'sessionTimeoutMinutes', field: 'sessionMs', defaultMinutes: 120 },
] as const;

const isTimeoutMinutes = (value: unknown): value is number =>
  Number.isInteger(value) &&
  (value as number) >= 1 &&
  (value as number) <= maxTimeoutMinutes;

// Settings text is untrusted: only a number or a cut string is ever shown.
const shownSetting = (value: unknown): string =>
  typeof value === 'number' ? String(value) : shownValue(value);

type TimeoutSetting = (typeof timeoutSettings)[number];

function timeoutMinutes(
  settings: unknown,
  { key, defaultMinutes }: TimeoutSetting,
): { minutes: number; warning?: string } {
  const value = ownValue(settings, key);
  if (value === undefined || isTimeoutMinutes(value))
    return { minutes: value ?? defaultMinutes };
  return {
    minutes: defaultMinutes,
    warning: `${key} in ${settingsPath} is not a whole number of minutes from 1 to ${maxTimeoutMinutes} (got ${shownSetting(value)}) — using the default of ${defaultMinutes} min`,
  };
}

// Read once per lane. An invalid value falls back to its default with one
// warning; an unreadable settings file gives the defaults, since the stage
// agents read at run start already fails the run on it.
export function readLaneTimeouts(): LaneTimeoutsRead {
  const read = readSettings();
  const settings = read.ok ? read.settings : undefined;
  const entries = timeoutSettings.map((setting) => ({
    setting,
    ...timeoutMinutes(settings, setting),
  }));
  const timeouts = Object.fromEntries(
    entries.map(({ setting, minutes }) => [setting.field, minutes * minuteMs]),
  ) as unknown as LaneTimeouts;
  const warnings = entries.flatMap(({ warning }) =>
    warning === undefined ? [] : [warning],
  );
  return { timeouts, warnings };
}

export interface ReviewSettingsRead {
  // The switched-on perspectives, in list order.
  perspectives: ReviewPerspective[];
  cycles: number;
  warnings: string[];
}

const reviewPerspectivesKey = 'reviewPerspectives';
const reviewCyclesKey = 'reviewCycles';
const defaultReviewCycles = 1;
// Design Decision 43 sets no upper limit, but each cycle may run every
// switched-on perspective's review and fix again, so a typo such as 100 for
// 10 can fill the night: above this number the run obeys with one warning.
const manyReviewCycles = 5;

const isSettingsMap = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isReviewCycles = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 1;

// The ids the settings switch off. A missing map or id counts as on; an
// unknown id or a value that is not true or false counts as on with one
// warning, so a typo never silently switches a review off.
function switchedOffPerspectives(
  settings: unknown,
  ids: string[],
): { switchedOff: string[]; warnings: string[] } {
  const switches = ownValue(settings, reviewPerspectivesKey);
  if (switches === undefined) return { switchedOff: [], warnings: [] };
  if (!isSettingsMap(switches))
    return {
      switchedOff: [],
      warnings: [
        `${reviewPerspectivesKey} in ${settingsPath} is not a map of perspective ids to true or false (got ${shownSetting(switches)}) — keeping every perspective switched on`,
      ],
    };
  const unknownIds = Object.keys(switches).filter((key) => !ids.includes(key));
  const notBoolean = ids.filter((id) => {
    const value = ownValue(switches, id);
    return value !== undefined && typeof value !== 'boolean';
  });
  return {
    switchedOff: ids.filter((id) => ownValue(switches, id) === false),
    warnings: [
      ...unknownIds.map(
        (key) =>
          `${reviewPerspectivesKey} in ${settingsPath} names an unknown perspective ${shownValue(key)} (expected one of: ${ids.join(', ')}) — ignoring it`,
      ),
      ...notBoolean.map(
        (id) =>
          `${reviewPerspectivesKey}.${id} in ${settingsPath} is not true or false (got ${shownSetting(ownValue(switches, id))}) — keeping the perspective switched on`,
      ),
    ],
  };
}

function reviewCycles(settings: unknown): { cycles: number; warning?: string } {
  const value = ownValue(settings, reviewCyclesKey);
  if (value === undefined) return { cycles: defaultReviewCycles };
  if (!isReviewCycles(value))
    return {
      cycles: defaultReviewCycles,
      warning: `${reviewCyclesKey} in ${settingsPath} is not a whole number from 1 (got ${shownSetting(value)}) — using ${defaultReviewCycles} cycle`,
    };
  if (value > manyReviewCycles)
    return {
      cycles: value,
      warning: `${reviewCyclesKey} in ${settingsPath} is ${value}, more than ${manyReviewCycles} — each cycle may run every switched-on perspective's review and fix again; running up to ${value} cycles`,
    };
  return { cycles: value };
}

// Which perspectives review and in how many cycles. Like the lane
// timeouts, an unreadable settings file gives the defaults: every
// perspective on, one cycle.
export function readReviewSettings(): ReviewSettingsRead {
  const read = readSettings();
  const settings = read.ok ? read.settings : undefined;
  const all = reviewPerspectives();
  const { switchedOff, warnings } = switchedOffPerspectives(
    settings,
    all.map(({ id }) => id),
  );
  const { cycles, warning } = reviewCycles(settings);
  return {
    perspectives: all.filter(({ id }) => !switchedOff.includes(id)),
    cycles,
    warnings: warning === undefined ? warnings : [...warnings, warning],
  };
}
