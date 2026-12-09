import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import type { AgentName } from '../../../lib/yaawn-agents.js';
import {
  type CodexSessionContext,
  codexTokenCountEvents,
  findCodexRollout,
  sumRolloutTokens,
} from './codex-rollout.js';
import {
  type Fields,
  type TokenCount,
  addTokens,
  antigravityTokens,
  claudeTokens,
  fieldsOf,
  nonNegative,
  optionalCount,
  subtractTokens,
  sumTokens,
  vibeTokens,
} from '../../../lib/yaawn-tokens.js';

// Token usage per agent session. Vibe writes it to export.json in
// --output-dir, Claude and Antigravity (agy) only to stdout as the last
// stream-json "result" event, Codex only to its own session rollout under
// $CODEX_HOME/sessions as token_count events.

// Vibe, Codex and Antigravity report one total for the session, without a
// subagent split.
export type Usage =
  { mainAgent: TokenCount; subagents: TokenCount } | { allAgents: TokenCount };

// null: the session reported no usage.
export type SessionUsage = Usage | null;

// One session's usage under the name it ran as, e.g. "overnight-session-2",
// "summarize", "review-correctness-c1-1", or "fix-correctness-c1-blocking".
export interface NamedSessionUsage {
  session: string;
  usage: SessionUsage;
}

const maxUsageFileBytes = 1024 * 1024;
const vibeExportFile = 'export.json';
// A cheap check before JSON.parse: the "type" key set to "result", with or
// without whitespace around the colon (Claude prints none, agy's spacing is
// undocumented). The parse below still decides.
const resultMarker = /"type"\s*:\s*"result"/;
const compactNumber = new Intl.NumberFormat('en', {
  notation: 'compact',
  maximumFractionDigits: 1,
});

function sumOf(
  entries: Fields[],
  field: string,
  count: (value: unknown, label: string) => number = nonNegative,
): number {
  return entries.reduce((sum, entry) => sum + count(entry[field], field), 0);
}

function perModel(value: unknown, label: string): Fields[] {
  return Object.entries(fieldsOf(value, label)).map(([model, metrics]) =>
    fieldsOf(metrics, model),
  );
}

// The event's usage covers only the main agent loop; modelUsage covers the
// subagents too. Neither counts cache reads and writes as input tokens.
function claudeAllAgentsTokens(models: Fields[]): TokenCount {
  const cachedTokens = sumOf(models, 'cacheReadInputTokens', optionalCount);
  return {
    inputTokens:
      sumOf(models, 'inputTokens') +
      cachedTokens +
      sumOf(models, 'cacheCreationInputTokens', optionalCount),
    cachedTokens,
    outputTokens: sumOf(models, 'outputTokens'),
  };
}

export function claudeUsage(resultEvent: unknown): Usage {
  const fields = fieldsOf(resultEvent, 'result event');
  const mainAgent = claudeTokens(fields.usage);
  const allAgents = claudeAllAgentsTokens(
    perModel(fields.modelUsage, 'modelUsage'),
  );
  return { mainAgent, subagents: subtractTokens(allAgents, mainAgent) };
}

export function antigravityUsage(resultEvent: unknown): Usage {
  const fields = fieldsOf(resultEvent, 'result event');
  return { allAgents: antigravityTokens(fields.usage) };
}

export function vibeUsage(exported: unknown): Usage {
  return { allAgents: vibeTokens(fieldsOf(exported, 'export').usage) };
}

export function codexUsage(rolloutPath: string): Usage {
  return {
    allAgents: sumRolloutTokens(rolloutPath, codexTokenCountEvents(rolloutPath)),
  };
}

// Sessions run with all tools allowed and could leave a symlink, FIFO, or
// device at the usage path: never follow, never block, never read unbounded.
function readUsageFile(file: string): unknown {
  const descriptor = openSync(
    file,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stats = fstatSync(descriptor);
    if (!stats.isFile()) throw new Error(`${file} is not a regular file`);
    if (stats.size > maxUsageFileBytes) {
      throw new Error(
        `${file} is ${stats.size} bytes (limit ${maxUsageFileBytes})`,
      );
    }
    return JSON.parse(readFileSync(descriptor, 'utf-8'));
  } finally {
    closeSync(descriptor);
  }
}

// So a session that writes no usage never shows an earlier run's numbers.
export function removeUsageReport(usagePath: string): void {
  rmSync(usagePath, { recursive: true, force: true });
}

function parsedResultEvent(line: string): unknown {
  if (!resultMarker.test(line)) return null;
  try {
    const event: unknown = JSON.parse(line);
    return fieldsOf(event, 'event').type === 'result' ? event : null;
  } catch {
    return null;
  }
}

// Returns a reader for the last "result" event seen on the stream.
export function watchResultEvent(stream: Readable | null): () => unknown {
  let resultEvent: unknown = null;
  if (stream) {
    createInterface({ input: stream }).on('line', (line) => {
      resultEvent = parsedResultEvent(line) ?? resultEvent;
    });
  }
  return () => resultEvent;
}

function stdoutResultEvent(resultEvent: unknown): unknown {
  if (resultEvent === null) throw new Error('no result event on stdout');
  return resultEvent;
}

// codexSession locates a Codex session's rollout; other agents ignore it.
export function readSessionUsage(
  agent: AgentName,
  usagePath: string,
  resultEvent: unknown,
  codexSession?: CodexSessionContext,
): Usage {
  if (agent === 'codex') {
    if (!codexSession) throw new Error('no Codex session to find the rollout of');
    return codexUsage(findCodexRollout(codexSession));
  }
  if (agent === 'claude') return claudeUsage(stdoutResultEvent(resultEvent));
  if (agent === 'antigravity') {
    return antigravityUsage(stdoutResultEvent(resultEvent));
  }
  if (agent === 'vibe') {
    return vibeUsage(readUsageFile(path.join(usagePath, vibeExportFile)));
  }
  throw new Error(`no usage reader for the ${agent} agent`);
}

function allAgentsTokens(usage: Usage): TokenCount {
  return 'allAgents' in usage
    ? usage.allAgents
    : addTokens(usage.mainAgent, usage.subagents);
}

// A count in the compact form of the token cells, e.g. 98000 → "98K".
export const compactCount = (count: number): string => compactNumber.format(count);

// Tokens processed: input (cached tokens included) and output, without a
// cached part.
function formatTokens(tokens: TokenCount): string {
  return `${compactCount(tokens.inputTokens)} input, ${compactCount(tokens.outputTokens)} output`;
}

// One line with the tokens processed by every session that reported usage
// summed, e.g. "21.8M input, 161.2K output"; "no usage reported" when none
// did. null when no session ran.
export function usageLine(sessions: SessionUsage[]): string | null {
  if (sessions.length === 0) return null;
  const reported = sessions.filter((usage): usage is Usage => usage !== null);
  if (reported.length === 0) return 'no usage reported';
  return formatTokens(sumTokens(reported.map(allAgentsTokens)));
}
