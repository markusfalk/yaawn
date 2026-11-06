import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { succeeds } from "./targets.js";

// The coding agent CLI that runs the sessions. The binary only ever comes
// from this fixed allow-list — never from the settings file or a flag as
// free text — and is spawned with an argument array, never through a shell.

export const agentNames = ["copilot", "claude", "vibe"] as const;

export type AgentName = (typeof agentNames)[number];

export type AgentChoice =
  { ok: true; agent: AgentName } | { ok: false; failure: string };

export type SessionKind = "implement" | "summarize" | "review" | "fix";

export interface AgentSession {
  kind: SessionKind;
  prompt: string;
  name: string;
  transcriptPath: string;
  // Copilot writes a usage JSON file here, Vibe an output directory.
  usagePath: string;
  // A UUID chosen by the lane; Copilot writes its per-call event log under it.
  sessionId: string;
}

export interface AgentCommand {
  binary: AgentName;
  args: string[];
  // Claude and Vibe have no --share: the caller writes their stdout to the
  // transcript.
  transcriptFromStdout: boolean;
}

export interface AgentArguments {
  agentOption: string | null;
  rest: string[];
}

export const settingsPath = ".yaawn/yaawn-settings.json";
const defaultAgent: AgentName = "copilot";
const agentFlag = "--agent";
const maxShownValueLength = 40;
const copilotEffort = "medium";

// The reviewer runs on a different model than the implementer.
const copilotModels: Record<SessionKind, string> = {
  implement: "claude-opus-5.5",
  summarize: "claude-opus-5.5",
  review: "gpt-5.3-codex",
  fix: "claude-opus-5.5",
};

const claudeModels: Record<SessionKind, string> = {
  implement: "opus",
  summarize: "opus",
  review: "sonnet",
  fix: "opus",
};

const transcriptExtensions: Record<AgentName, string> = {
  copilot: ".md",
  claude: ".jsonl",
  vibe: ".jsonl",
};

// Claude reports usage on stdout only; its usage path stays unused.
const usageExtensions: Record<AgentName, string> = {
  copilot: ".json",
  claude: "",
  vibe: "",
};

function isAgentName(value: unknown): value is AgentName {
  return (agentNames as readonly unknown[]).includes(value);
}

function shownValue(value: unknown): string {
  return typeof value === "string"
    ? JSON.stringify(value.slice(0, maxShownValueLength))
    : "none";
}

function agentFrom(value: unknown, source: string): AgentChoice {
  if (isAgentName(value)) return { ok: true, agent: value };
  return {
    ok: false,
    failure: `${source}: unknown agent ${shownValue(value)} (expected one of: ${agentNames.join(", ")})`,
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function readSettingsText(): string | null {
  try {
    return readFileSync(settingsPath, "utf-8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

function settingsAgent(): AgentChoice {
  let text: string | null;
  try {
    text = readSettingsText();
  } catch (error) {
    return {
      ok: false,
      failure: `could not read ${settingsPath}: ${errorMessage(error)}`,
    };
  }
  if (text === null) return { ok: true, agent: defaultAgent };
  let settings: unknown;
  try {
    settings = JSON.parse(text);
  } catch {
    return { ok: false, failure: `${settingsPath} is not valid JSON` };
  }
  const agent =
    typeof settings === "object" &&
    settings !== null &&
    Object.hasOwn(settings, "agent")
      ? (settings as { agent: unknown }).agent
      : undefined;
  return agentFrom(agent, settingsPath);
}

// --agent overrides the settings file; a missing settings file means copilot.
// Never throws: a bad choice comes back as a failure for the pre-flight.
export function readAgent(agentOption: string | null): AgentChoice {
  return agentOption === null
    ? settingsAgent()
    : agentFrom(agentOption, agentFlag);
}

export function agentArguments(args: string[]): AgentArguments {
  const index = args.indexOf(agentFlag);
  if (index === -1) return { agentOption: null, rest: args };
  const value = args[index + 1];
  if (value === undefined || value.startsWith("-")) {
    throw new Error(`${agentFlag} needs a value: ${agentNames.join(" or ")}`);
  }
  const rest = [...args.slice(0, index), ...args.slice(index + 2)];
  if (rest.includes(agentFlag))
    throw new Error(`${agentFlag} given more than once`);
  return { agentOption: value, rest };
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

export const claudeVersionArgs = ["--version"];
export const claudeVersionTimeoutMs = 10_000;

function claudeVersionProbeFailure(): string | null {
  const result = spawnSync("claude", claudeVersionArgs, {
    encoding: "utf-8",
    timeout: claudeVersionTimeoutMs,
    stdio: ["ignore", "pipe", "ignore"],
  });
  if (result.status !== 0 || typeof result.stdout !== "string")
    return "unreadable claude version";
  return claudeVersionFailure(result.stdout);
}

export function agentToolCheck(choice: AgentChoice): [string, boolean] {
  if (!choice.ok) return [choice.failure, false];
  const notInstalled = `${choice.agent} not installed`;
  if (!succeeds("which", [choice.agent])) return [notInstalled, false];
  if (choice.agent !== "claude") return [notInstalled, true];
  const failure = claudeVersionProbeFailure();
  return failure === null ? [notInstalled, true] : [failure, false];
}

export function transcriptExtension(agent: AgentName): string {
  return transcriptExtensions[agent];
}

export function usageExtension(agent: AgentName): string {
  return usageExtensions[agent];
}

function copilotArgs(session: AgentSession): string[] {
  return [
    "-p",
    session.prompt,
    "--model",
    copilotModels[session.kind],
    "--effort",
    copilotEffort,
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
    claudeModels[session.kind],
    "--dangerously-skip-permissions",
    "--output-format",
    "stream-json",
    "--verbose",
    "--forward-subagent-text",
  ];
}

// No model: Vibe uses the user's active_model (overridable via VIBE_ACTIVE_MODEL).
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

export function agentCli(
  agent: AgentName,
  session: AgentSession,
): AgentCommand {
  if (agent === "claude") {
    return {
      binary: "claude",
      args: claudeArgs(session),
      transcriptFromStdout: true,
    };
  }
  if (agent === "vibe") {
    return {
      binary: "vibe",
      args: vibeArgs(session),
      transcriptFromStdout: true,
    };
  }
  return {
    binary: "copilot",
    args: copilotArgs(session),
    transcriptFromStdout: false,
  };
}
