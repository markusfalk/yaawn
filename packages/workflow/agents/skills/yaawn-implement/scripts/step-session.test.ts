import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  type SessionHomes,
  type StepStart,
  envSessionIdentities,
  isSameEnvironment,
  sessionsHoldingStart,
} from './step-session.js';

const startId = '5f2b8c0d9e4a4b1c8d7e6f5a4b3c2d1e';
const startedAt = new Date('2026-11-07T10:00:00.000Z');
const claudeId = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const codexId = '01a213b6-8e8b-74d3-af5b-e7506ca8cea6';
const vibeId = '3b241101-e2bb-4255-8caf-4136c566a962';
const antigravityId = 'c56a4180-65aa-42ec-a945-5fd21dec0538';

let dir: string;
let homes: SessionHomes;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'yaawn-step-session-'));
  homes = {
    claudeHome: path.join(dir, 'claude'),
    vibeHome: path.join(dir, 'vibe'),
    codexHome: path.join(dir, 'codex'),
    antigravityHome: path.join(dir, 'antigravity'),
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

const claudeTranscript = (): string =>
  path.join(homes.claudeHome, 'projects', '-Users-dev-yaawn', `${claudeId}.jsonl`);

const holders = (): string[] =>
  sessionsHoldingStart(homes, start).map((session) => `${session.agent} ${session.sessionId}`);

describe('session ids from the environment', () => {
  it('names the Claude and Codex sessions from the variables each agent sets', () => {
    expect(
      envSessionIdentities({
        CLAUDE_CODE_SESSION_ID: claudeId,
        CODEX_THREAD_ID: codexId.toUpperCase(),
      }),
    ).toEqual([
      { agent: 'claude', sessionId: claudeId },
      { agent: 'codex', sessionId: codexId },
    ]);
  });

  it('names no session for Vibe, which only marks its commands as run in a session', () => {
    expect(envSessionIdentities({ VIBE_SESSION: '1' })).toEqual([]);
  });

  it('ignores a session id that is not a UUID', () => {
    expect(envSessionIdentities({ CLAUDE_CODE_SESSION_ID: '../../etc' })).toEqual([]);
  });

  it('treats the same session ids in another order as the same environment', () => {
    const claude = { agent: 'claude', sessionId: claudeId } as const;
    const codex = { agent: 'codex', sessionId: codexId } as const;

    expect(isSameEnvironment([claude, codex], [codex, claude])).toBe(true);
  });
});

describe('sessions holding a start id', () => {
  it('finds the Claude session whose main transcript holds it', () => {
    writeIn(
      claudeTranscript(),
      `${JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', content: startOutput }] } })}\n`,
    );

    expect(holders()).toEqual([`claude ${claudeId}`]);
  });

  it('finds the Claude session when only one of its subagent transcripts holds it', () => {
    const project = path.join(homes.claudeHome, 'projects', '-Users-dev-yaawn');
    writeIn(path.join(project, `${claudeId}.jsonl`), '{}\n');
    writeIn(
      path.join(project, claudeId, 'subagents', 'agent-a08d.jsonl'),
      `${JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', content: startOutput }] } })}\n`,
    );

    expect(holders()).toEqual([`claude ${claudeId}`]);
  });

  it('finds the Codex session whose rollout holds it', () => {
    writeIn(
      path.join(homes.codexHome, 'sessions', '2026', '11', '07', `rollout-2026-11-07T10-00-00-${codexId}.jsonl`),
      `${JSON.stringify({ type: 'response_item', payload: { type: 'function_call_output', output: startOutput } })}\n`,
    );

    expect(holders()).toEqual([`codex ${codexId}`]);
  });

  it('finds a unified Vibe session whose record two folders deep holds it', () => {
    const sessionDir = path.join(homes.vibeHome, 'logs', 'session', 'unified', vibeId);
    writeIn(path.join(sessionDir, 'meta.json'), '{}');
    writeIn(
      path.join(sessionDir, 'generations', '0000000000000480', 'checkpoint.json'),
      JSON.stringify({ stdout: startOutput }),
    );

    expect(holders()).toEqual([`vibe ${vibeId}`]);
  });

  it('finds a legacy Vibe session whose messages hold it', () => {
    const sessionDir = path.join(homes.vibeHome, 'logs', 'session', 'session_20261107_095000_abcd1234');
    writeIn(path.join(sessionDir, 'meta.json'), '{}');
    writeIn(path.join(sessionDir, 'messages.jsonl'), `${JSON.stringify({ role: 'tool', content: startOutput })}\n`);

    expect(holders()).toEqual(['vibe session_20261107_095000_abcd1234']);
  });

  it("finds the Antigravity session whose brain folder's transcript holds it", () => {
    writeIn(
      path.join(homes.antigravityHome, 'brain', antigravityId, 'transcript.jsonl'),
      `${JSON.stringify({ type: 'tool_result', output: startOutput })}\n`,
    );

    expect(holders()).toEqual([`antigravity ${antigravityId}`]);
  });

  it('ignores a brain folder that is not a UUID or sits behind a symlink', () => {
    const brain = path.join(homes.antigravityHome, 'brain');
    writeIn(path.join(brain, 'not-a-uuid', 'transcript.jsonl'), `${startOutput}\n`);
    const outside = path.join(dir, 'outside-brain');
    writeIn(path.join(outside, 'transcript.jsonl'), `${startOutput}\n`);
    symlinkSync(outside, path.join(brain, antigravityId));

    expect(holders()).toEqual([]);
  });

  it('reads no log that was last written before the start', () => {
    const transcript = writeIn(claudeTranscript(), `${startOutput}\n`);
    utimesSync(transcript, new Date('2026-11-07T09:00:00.000Z'), new Date('2026-11-07T09:00:00.000Z'));

    expect(holders()).toEqual([]);
  });

  it('never follows a symlinked log', () => {
    const outside = writeIn(path.join(dir, 'outside.jsonl'), `${startOutput}\n`);
    const project = path.join(homes.claudeHome, 'projects', '-Users-dev-yaawn');
    writeIn(path.join(project, `${claudeId}.jsonl`), '{}\n');
    mkdirSync(path.join(project, claudeId, 'subagents'), { recursive: true });
    symlinkSync(outside, path.join(project, claudeId, 'subagents', 'agent-link.jsonl'));

    expect(holders()).toEqual([]);
  });

  it('finds a start id that a read boundary splits in two', () => {
    const padding = 'x'.repeat(64 * 1024 - 10);
    writeIn(claudeTranscript(), `${padding}${startId}\n`);

    expect(holders()).toEqual([`claude ${claudeId}`]);
  });

  it('does not take part of the start id for the whole', () => {
    writeIn(claudeTranscript(), `${startId.slice(0, 16)}\n`);

    expect(holders()).toEqual([]);
  });
});
