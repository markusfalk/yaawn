import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type SessionHomes,
  type StepStart,
  envSessionIdentities,
  isSameEnvironment,
  sessionsHoldingStart,
} from "./step-session.js";

const startId = "5f2b8c0d9e4a4b1c8d7e6f5a4b3c2d1e";
const startedAt = new Date("2026-11-07T10:00:00.000Z");
const claudeId = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const codexId = "01a213b6-8e8b-74d3-af5b-e7506ca8cea6";
const copilotId = "0f8fad5b-d9cb-469f-a165-70867728950e";
const vibeId = "3b241101-e2bb-4255-8caf-4136c566a962";

let dir: string;
let homes: SessionHomes;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "yaawn-step-session-"));
  homes = {
    copilotHome: path.join(dir, "copilot"),
    claudeHome: path.join(dir, "claude"),
    vibeHome: path.join(dir, "vibe"),
    codexHome: path.join(dir, "codex"),
  };
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const start: StepStart = { startId, startedAt, identities: [] };

const writeIn = (file: string, content: string): string => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
};

const startOutput = `step-usage: started the design step (start id ${startId})`;

const holders = (): string[] =>
  sessionsHoldingStart(homes, start).map((session) => `${session.agent} ${session.sessionId}`);

describe("session ids from the environment", () => {
  it("names the Claude, Codex and Copilot sessions from the variables each agent sets", () => {
    expect(
      envSessionIdentities({
        CLAUDE_CODE_SESSION_ID: claudeId,
        CODEX_THREAD_ID: codexId,
        COPILOT_AGENT_SESSION_ID: copilotId.toUpperCase(),
      }),
    ).toEqual([
      { agent: "claude", sessionId: claudeId },
      { agent: "codex", sessionId: codexId },
      { agent: "copilot", sessionId: copilotId },
    ]);
  });

  it("names no session for Vibe, which only marks its commands as run in a session", () => {
    expect(envSessionIdentities({ VIBE_SESSION: "1" })).toEqual([]);
  });

  it("ignores a session id that is not a UUID", () => {
    expect(envSessionIdentities({ CLAUDE_CODE_SESSION_ID: "../../etc" })).toEqual([]);
  });

  it("treats the same session ids in another order as the same environment", () => {
    const claude = { agent: "claude", sessionId: claudeId } as const;
    const codex = { agent: "codex", sessionId: codexId } as const;

    expect(isSameEnvironment([claude, codex], [codex, claude])).toBe(true);
  });
});

describe("sessions holding a start id", () => {
  it("finds the Copilot session whose events log holds it", () => {
    writeIn(
      path.join(homes.copilotHome, "session-state", copilotId, "events.jsonl"),
      `${JSON.stringify({ type: "tool.execution_complete", data: { result: { content: startOutput } } })}\n`,
    );

    expect(holders()).toEqual([`copilot ${copilotId}`]);
  });

  it("finds the Claude session when only one of its subagent transcripts holds it", () => {
    const project = path.join(homes.claudeHome, "projects", "-Users-dev-yaawn");
    writeIn(path.join(project, `${claudeId}.jsonl`), "{}\n");
    writeIn(
      path.join(project, claudeId, "subagents", "agent-a08d.jsonl"),
      `${JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", content: startOutput }] } })}\n`,
    );

    expect(holders()).toEqual([`claude ${claudeId}`]);
  });

  it("finds the Codex session whose rollout holds it", () => {
    writeIn(
      path.join(homes.codexHome, "sessions", "2026", "11", "07", `rollout-2026-11-07T10-00-00-${codexId}.jsonl`),
      `${JSON.stringify({ type: "response_item", payload: { type: "function_call_output", output: startOutput } })}\n`,
    );

    expect(holders()).toEqual([`codex ${codexId}`]);
  });

  it("finds a unified Vibe session whose record two folders deep holds it", () => {
    const sessionDir = path.join(homes.vibeHome, "logs", "session", "unified", vibeId);
    writeIn(path.join(sessionDir, "meta.json"), "{}");
    writeIn(
      path.join(sessionDir, "generations", "0000000000000480", "checkpoint.json"),
      JSON.stringify({ stdout: startOutput }),
    );

    expect(holders()).toEqual([`vibe ${vibeId}`]);
  });

  it("finds a legacy Vibe session whose messages hold it", () => {
    const sessionDir = path.join(homes.vibeHome, "logs", "session", "session_20261107_095000_abcd1234");
    writeIn(path.join(sessionDir, "meta.json"), "{}");
    writeIn(path.join(sessionDir, "messages.jsonl"), `${JSON.stringify({ role: "tool", content: startOutput })}\n`);

    expect(holders()).toEqual(["vibe session_20261107_095000_abcd1234"]);
  });

  it("reads no log that was last written before the start", () => {
    const events = writeIn(
      path.join(homes.copilotHome, "session-state", copilotId, "events.jsonl"),
      `${startOutput}\n`,
    );
    utimesSync(events, new Date("2026-11-07T09:00:00.000Z"), new Date("2026-11-07T09:00:00.000Z"));

    expect(holders()).toEqual([]);
  });

  it("never follows a symlinked log", () => {
    const outside = writeIn(path.join(dir, "outside.jsonl"), `${startOutput}\n`);
    const project = path.join(homes.claudeHome, "projects", "-Users-dev-yaawn");
    writeIn(path.join(project, `${claudeId}.jsonl`), "{}\n");
    mkdirSync(path.join(project, claudeId, "subagents"), { recursive: true });
    symlinkSync(outside, path.join(project, claudeId, "subagents", "agent-link.jsonl"));

    expect(holders()).toEqual([]);
  });

  it("finds a start id that a read boundary splits in two", () => {
    const padding = "x".repeat(64 * 1024 - 10);
    writeIn(
      path.join(homes.copilotHome, "session-state", copilotId, "events.jsonl"),
      `${padding}${startId}\n`,
    );

    expect(holders()).toEqual([`copilot ${copilotId}`]);
  });

  it("does not take part of the start id for the whole", () => {
    writeIn(
      path.join(homes.copilotHome, "session-state", copilotId, "events.jsonl"),
      `${startId.slice(0, 16)}\n`,
    );

    expect(holders()).toEqual([]);
  });
});
