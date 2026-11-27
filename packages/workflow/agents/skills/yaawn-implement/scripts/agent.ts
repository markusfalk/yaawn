import { execFile, spawn } from "node:child_process";
import { type Stats, constants, readFileSync } from "node:fs";
import { access, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { type AgentName, agentNames } from "../../../lib/yaawn-agents.js";
import { errorMessage } from "../../../lib/yaawn-errors.js";
import { succeeds } from "../../../lib/yaawn-gh.js";
import { settingsPath } from "../../../lib/yaawn-paths.js";
import {
  type ReviewPerspective,
  reviewPerspectives,
} from "../../../lib/yaawn-review-perspectives.js";
import { mainCopy } from "../../../lib/yaawn-worktrees.js";
import type { LaneFailure } from "./metrics.js";

// The coding agent CLI that runs each stage's sessions. The binary only ever
// comes from this fixed allow-list — never from the settings file as free
// text — and is spawned with an argument array, never through a shell.

export type SessionKind =
  "implement" | "summarize" | "review" | "fix" | "verify";

export interface AgentSession {
  kind: SessionKind;
  prompt: string;
  name: string;
  transcriptPath: string;
  // Copilot writes a usage JSON file here, Vibe an output directory.
  usagePath: string;
  // A UUID chosen by the lane; Copilot writes its per-call event log under it.
  sessionId: string;
  // The lane's worktree; Codex is pinned to it with --cd.
  workingDirectory: string;
}

export interface AgentCommand {
  binary: AgentName;
  args: string[];
  // Claude, Vibe and Codex have no --share: the caller writes their stdout
  // to the transcript.
  transcriptFromStdout: boolean;
  // Added to the inherited environment of the spawned session.
  env: Record<string, string>;
  // Codex reads its prompt from stdin, so issue text never becomes an
  // argument; null leaves stdin closed.
  stdin: string | null;
}

const execFileAsync = promisify(execFile);
const removedAgentFlag = "--agent";
const maxShownValueLength = 40;

// Per agent and stage defaults; the settings file's `models` overrides them.
const modelDefaultsUrl = new URL(
  "../../../lib/yaawn-model-defaults.json",
  import.meta.url,
);

// Per agent and stage defaults; the settings file's `effort` overrides them.
// Vibe has no entry: it takes no thinking effort per session.
const effortDefaultsUrl = new URL(
  "../../../lib/yaawn-effort-defaults.json",
  import.meta.url,
);

const transcriptExtensions: Record<AgentName, string> = {
  copilot: ".md",
  claude: ".jsonl",
  vibe: ".jsonl",
  codex: ".md",
};

// Claude reports usage on stdout only and Codex in its own session rollout
// file; their usage paths stay unused.
const usageExtensions: Record<AgentName, string> = {
  copilot: ".json",
  claude: "",
  vibe: "",
  codex: "",
};

function isAgentName(value: unknown): value is AgentName {
  return (agentNames as readonly unknown[]).includes(value);
}

function shownValue(value: unknown): string {
  return typeof value === "string"
    ? JSON.stringify(value.slice(0, maxShownValueLength))
    : "none";
}

function readSettingsText(file: string): string | null {
  try {
    return readFileSync(file, "utf-8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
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
  return typeof record === "object" &&
    record !== null &&
    Object.hasOwn(record, key)
    ? (record as Record<string, unknown>)[key]
    : undefined;
}

const claudeMinimumVersion = [2, 1, 211] as const;
const versionPattern = /(\d+)\.(\d+)\.(\d+)/;

// The output comes from a binary on the PATH: only the first x.y.z is trusted.
export function claudeVersionFailure(versionOutput: string): string | null {
  const match = versionPattern.exec(versionOutput.slice(0, 1024));
  if (match === null) return "unreadable claude version";
  const found = [Number(match[1]), Number(match[2]), Number(match[3])];
  const shown = found.join(".");
  if (!found.every(Number.isSafeInteger))
    return `unreadable claude version (${shown})`;
  const needed = `claude ${claudeMinimumVersion.join(".")}+ needed (found ${shown})`;
  for (const [index, minimum] of claudeMinimumVersion.entries()) {
    if (found[index] > minimum) return null;
    if (found[index] < minimum) return needed;
  }
  return null;
}

const claudeVersionArgs = ["--version"];
const claudeVersionTimeoutMs = 10_000;

async function claudeVersionProbeFailure(): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync("claude", claudeVersionArgs, {
      encoding: "utf-8",
      timeout: claudeVersionTimeoutMs,
    });
    return claudeVersionFailure(stdout);
  } catch {
    return "unreadable claude version";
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

// The output is discarded unread — `gh auth token` prints a credential — so
// only the exit code is ever seen. A probe that fails to run or outlasts the
// timeout counts as not signed in.
function exitsCleanly(command: string, args: string[]): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const probe = spawn(command, args, {
        stdio: "ignore",
        timeout: signInProbeTimeoutMs,
      });
      probe.on("error", () => resolve(false));
      probe.on("close", (code) => resolve(code === 0));
    } catch {
      resolve(false);
    }
  });
}

// Asks only whether the item exists: without -w, security never reads the
// secret itself.
function keyringHas(service: string): Promise<boolean> {
  if (process.platform === "darwin")
    return exitsCleanly("/usr/bin/security", ["find-generic-password", "-s", service]);
  if (process.platform === "linux")
    return exitsCleanly("secret-tool", ["lookup", "service", service]);
  return Promise.resolve(false);
}

// Only presence signals count as signed in: no credential is ever read, so
// none can reach a log.
async function codexSignInFailure(): Promise<string | null> {
  const codexHome = process.env.CODEX_HOME || path.join(homedir(), ".codex");
  const authPath = path.join(codexHome, "auth.json");
  return (await isReadableFile(authPath))
    ? null
    : `codex not signed in: no readable ${authPath} (run codex login)`;
}

const claudeSignInEnvNames = [
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "CLAUDE_CODE_OAUTH_TOKEN",
  "CLAUDE_CODE_USE_BEDROCK",
  "CLAUDE_CODE_USE_VERTEX",
  "CLAUDE_CODE_USE_FOUNDRY",
];

async function claudeSignInFailure(): Promise<string | null> {
  if (hasEnvValue(claudeSignInEnvNames)) return null;
  const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(homedir(), ".claude");
  const credentialsPath = path.join(configDir, ".credentials.json");
  const signedIn = await anySignal([
    isReadableFile(credentialsPath),
    keyringHas("Claude Code-credentials"),
    exitsCleanly("claude", ["auth", "status"]),
  ]);
  return signedIn
    ? null
    : `claude not signed in: no ANTHROPIC_API_KEY or CLAUDE_CODE_OAUTH_TOKEN, no readable ${credentialsPath}, no keychain login and claude auth status fails (run claude, then /login)`;
}

const copilotTokenEnvNames = ["COPILOT_GITHUB_TOKEN", "GH_TOKEN", "GITHUB_TOKEN"];
const copilotLoginUserPattern =
  /"(?:lastLoggedInUser|last_logged_in_user|loggedInUsers|logged_in_users)"\s*:\s*\[?\s*\{/;

// Matches the shape of the login-user key only; the config's token fields,
// present when tokens are stored in plain text, are never looked at.
async function hasCopilotLoginUser(configPath: string): Promise<boolean> {
  try {
    return copilotLoginUserPattern.test(await readFile(configPath, "utf-8"));
  } catch {
    return false;
  }
}

// Copilot falls back to the gh CLI's login when it has none of its own.
async function copilotSignInFailure(): Promise<string | null> {
  if (hasEnvValue(copilotTokenEnvNames)) return null;
  const copilotHome = process.env.COPILOT_HOME || path.join(homedir(), ".copilot");
  const configPath = path.join(copilotHome, "config.json");
  const signedIn = await anySignal([
    hasCopilotLoginUser(configPath),
    exitsCleanly("gh", ["auth", "token"]),
  ]);
  return signedIn
    ? null
    : `copilot not signed in: no COPILOT_GITHUB_TOKEN, GH_TOKEN or GITHUB_TOKEN, no logged-in user in ${configPath} and no gh login (run copilot login)`;
}

const vibeDefaultKeyEnvName = "MISTRAL_API_KEY";
const vibeKeyEnvNamePattern =
  /^\s*api_key_env_var\s*=\s*["']([A-Za-z_][A-Za-z0-9_]*)["']/gm;

// config.toml only names the variables a provider's key is read from; it
// holds no key.
async function hasConfiguredVibeKeyEnv(vibeHome: string): Promise<boolean> {
  try {
    const config = await readFile(path.join(vibeHome, "config.toml"), "utf-8");
    return hasEnvValue([...config.matchAll(vibeKeyEnvNamePattern)].map(([, name]) => name));
  } catch {
    return false;
  }
}

async function vibeSignInFailure(): Promise<string | null> {
  if (hasEnvValue([vibeDefaultKeyEnvName])) return null;
  const vibeHome = process.env.VIBE_HOME || path.join(homedir(), ".vibe");
  const envFilePath = path.join(vibeHome, ".env");
  const signedIn = await anySignal([
    hasConfiguredVibeKeyEnv(vibeHome),
    isReadableFileOrPipe(envFilePath),
    keyringHas("ai.mistral.vibe"),
    keyringHas("vibe"),
  ]);
  return signedIn
    ? null
    : `vibe not signed in: no ${vibeDefaultKeyEnvName}, no readable ${envFilePath} and no keychain key (run vibe --setup)`;
}

const signInFailures: Record<AgentName, () => Promise<string | null>> = {
  copilot: copilotSignInFailure,
  claude: claudeSignInFailure,
  vibe: vibeSignInFailure,
  codex: codexSignInFailure,
};

// The agent comes from the allow-list, so `which` never gets free text.
async function installFailure(agent: AgentName): Promise<string | null> {
  if (!(await succeeds("which", [agent]))) return `${agent} not installed`;
  return agent === "claude" ? claudeVersionProbeFailure() : null;
}

// Names every missing piece at once.
export async function agentToolFailure(agent: AgentName): Promise<string | null> {
  const failures = await Promise.all([installFailure(agent), signInFailures[agent]()]);
  const missing = failures.filter((failure): failure is string => failure !== null);
  return missing.length > 0 ? missing.join("; ") : null;
}

export function transcriptExtension(agent: AgentName): string {
  return transcriptExtensions[agent];
}

export function usageExtension(agent: AgentName): string {
  return usageExtensions[agent];
}

function settingsOrThrow(): unknown {
  const read = readSettings();
  if (!read.ok) throw new Error(read.failure);
  return read.settings;
}

// An empty string reads as absent, as the setup treats it when it saves.
function stringOrAbsent(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

function configuredModel(kind: SessionKind): string | undefined {
  return stringOrAbsent(ownValue(ownValue(settingsOrThrow(), "models"), kind));
}

function defaultFor(
  defaultsUrl: URL,
  setting: string,
  agent: AgentName,
  kind: SessionKind,
): string {
  let defaults: unknown;
  try {
    defaults = JSON.parse(readFileSync(defaultsUrl, "utf-8"));
  } catch (error) {
    throw new Error(`could not read the ${setting} defaults: ${errorMessage(error)}`);
  }
  const value = ownValue(ownValue(defaults, agent), kind);
  if (typeof value !== "string")
    throw new Error(`no default ${setting} for ${agent} ${kind} sessions`);
  return value;
}

// Read at every session start, so a changed setting reaches only new
// sessions. The name is never validated: an unsupported model fails with the
// agent CLI's own error. Throws when the settings or defaults are unusable.
export function sessionModel(agent: AgentName, kind: SessionKind): string {
  return configuredModel(kind) ?? defaultFor(modelDefaultsUrl, "model", agent, kind);
}

// A non-string entry reads as absent, so only a well-formed effort string
// ever reaches the agent CLI.
function configuredEffort(model: string, kind: SessionKind): string | undefined {
  const stageEffort = ownValue(ownValue(settingsOrThrow(), "effort"), kind);
  return (
    stringOrAbsent(ownValue(ownValue(stageEffort, "models"), model)) ??
    stringOrAbsent(ownValue(stageEffort, "default"))
  );
}

// Model-specific effort, else the stage's effort, else the defaults file.
// Read at every session start like sessionModel. The value is never
// validated: an unsupported effort fails with the agent CLI's own error.
export function sessionEffort(agent: AgentName, kind: SessionKind): string {
  return (
    configuredEffort(sessionModel(agent, kind), kind) ??
    defaultFor(effortDefaultsUrl, "effort", agent, kind)
  );
}

const rerunSetupHint = "re-run the setup (npx @yaawn/workflow)";

export const sessionKinds: readonly SessionKind[] = [
  "implement",
  "summarize",
  "review",
  "fix",
  "verify",
];

export type StageAgents = Record<SessionKind, AgentName>;

export type StageAgentsRead =
  { ok: true; agents: StageAgents } | { ok: false; failure: string };

type SavedAgent = { ok: true; agent: AgentName } | { ok: false; problem: string };

// Only a name from the allow-list passes; the problem never says how to fix it.
function savedAgent(settings: unknown, kind: SessionKind): SavedAgent {
  const value = ownValue(ownValue(settings, "agents"), kind);
  if (isAgentName(value)) return { ok: true, agent: value };
  return {
    ok: false,
    problem:
      value === undefined
        ? `no agent saved for the ${kind} stage`
        : `unknown agent ${shownValue(value)} for the ${kind} stage (expected one of: ${agentNames.join(", ")})`,
  };
}

function stageAgentsFailure(problems: string[]): string {
  return `${settingsPath}: ${problems.join("; ")} — ${rerunSetupHint}`;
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
): Pick<LaneFailure, "stage" | "stageAgent"> {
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

function copilotArgs(session: AgentSession): string[] {
  return [
    "-p",
    session.prompt,
    "--model",
    sessionModel("copilot", session.kind),
    "--effort",
    sessionEffort("copilot", session.kind),
    "--yolo",
    "--no-ask-user",
    "--experimental",
    "--name",
    session.name,
    "--share",
    session.transcriptPath,
    "--usage-output-file",
    session.usagePath,
    "--session-id",
    session.sessionId,
  ];
}

function claudeArgs(session: AgentSession): string[] {
  return [
    "-p",
    session.prompt,
    "--model",
    sessionModel("claude", session.kind),
    "--effort",
    sessionEffort("claude", session.kind),
    "--dangerously-skip-permissions",
    "--output-format",
    "stream-json",
    "--verbose",
    "--forward-subagent-text",
  ];
}

// Vibe has no --model flag: its model goes in through VIBE_ACTIVE_MODEL.
// --trust only trusts the session's working directory and is not persisted.
function vibeArgs(session: AgentSession): string[] {
  return [
    "-p",
    session.prompt,
    "--trust",
    "--auto-approve",
    "--disabled-tools",
    "ask_user_question",
    "--output",
    "streaming",
    "--output-dir",
    session.usagePath,
  ];
}

// Codex parses a -c value as TOML: only a plain word may become the effort,
// so a settings value can never smuggle in other config.
const plainWordPattern = /^[A-Za-z0-9_-]+$/;

function codexEffort(kind: SessionKind): string {
  const effort = sessionEffort("codex", kind);
  if (!plainWordPattern.test(effort))
    throw new Error(
      `codex effort must be a plain word (letters, digits, - or _), got ${shownValue(effort)}`,
    );
  return effort;
}

// The flags override any config.toml, a cloned repo's own included, so the
// sandbox never depends on project trust. A headless run has nobody to
// approve an escalation: approval "never" makes it fail inside the sandbox.
// The trailing "-" reads the prompt from stdin.
function codexArgs(session: AgentSession): string[] {
  return [
    "exec",
    "--cd",
    session.workingDirectory,
    "--sandbox",
    "workspace-write",
    "-c",
    'approval_policy="never"',
    "-m",
    sessionModel("codex", session.kind),
    "-c",
    `model_reasoning_effort=${codexEffort(session.kind)}`,
    "-",
  ];
}

export function agentCli(
  agent: AgentName,
  session: AgentSession,
): AgentCommand {
  if (agent === "claude") {
    return {
      binary: "claude",
      args: claudeArgs(session),
      transcriptFromStdout: true,
      env: {},
      stdin: null,
    };
  }
  if (agent === "vibe") {
    return {
      binary: "vibe",
      args: vibeArgs(session),
      transcriptFromStdout: true,
      env: { VIBE_ACTIVE_MODEL: sessionModel("vibe", session.kind) },
      stdin: null,
    };
  }
  if (agent === "codex") {
    return {
      binary: "codex",
      args: codexArgs(session),
      transcriptFromStdout: true,
      env: {},
      stdin: session.prompt,
    };
  }
  return {
    binary: "copilot",
    args: copilotArgs(session),
    transcriptFromStdout: false,
    env: {},
    stdin: null,
  };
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
  { key: "verifyCommandTimeoutMinutes", field: "verifyCommandMs", defaultMinutes: 60 },
  { key: "sessionTimeoutMinutes", field: "sessionMs", defaultMinutes: 120 },
] as const;

const isTimeoutMinutes = (value: unknown): value is number =>
  Number.isInteger(value) &&
  (value as number) >= 1 &&
  (value as number) <= maxTimeoutMinutes;

// Settings text is untrusted: only a number or a cut string is ever shown.
const shownSetting = (value: unknown): string =>
  typeof value === "number" ? String(value) : shownValue(value);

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

const reviewPerspectivesKey = "reviewPerspectives";
const reviewCyclesKey = "reviewCycles";
const defaultReviewCycles = 1;
// Design Decision 43 sets no upper limit, but each cycle may run every
// switched-on perspective's review and fix again, so a typo such as 100 for
// 10 can fill the night: above this number the run obeys with one warning.
const manyReviewCycles = 5;

const isSettingsMap = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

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
    return value !== undefined && typeof value !== "boolean";
  });
  return {
    switchedOff: ids.filter((id) => ownValue(switches, id) === false),
    warnings: [
      ...unknownIds.map(
        (key) =>
          `${reviewPerspectivesKey} in ${settingsPath} names an unknown perspective ${shownValue(key)} (expected one of: ${ids.join(", ")}) — ignoring it`,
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
