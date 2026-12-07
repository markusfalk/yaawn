// Token counts as the coding agents report them, mapped to one shape. Every
// parser throws on a malformed field, so the caller decides whether that is
// an error or "no data".

export interface TokenCount {
  // Including cached tokens.
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
}

export type Fields = Record<string, unknown>;

export const noTokens: TokenCount = {
  inputTokens: 0,
  cachedTokens: 0,
  outputTokens: 0,
};

export function fieldsOf(value: unknown, label: string): Fields {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`usage field ${label} is not an object`);
  }
  return value as Fields;
}

export function nonNegative(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new Error(`usage field ${label} is not a non-negative number`);
  }
  return value;
}

// A missing (or null) optional count is zero.
export function optionalCount(value: unknown, label: string): number {
  return value === undefined || value === null ? 0 : nonNegative(value, label);
}

export function addTokens(total: TokenCount, tokens: TokenCount): TokenCount {
  return {
    inputTokens: total.inputTokens + tokens.inputTokens,
    cachedTokens: total.cachedTokens + tokens.cachedTokens,
    outputTokens: total.outputTokens + tokens.outputTokens,
  };
}

export function sumTokens(counts: TokenCount[]): TokenCount {
  return counts.reduce((total, tokens) => addTokens(total, tokens), noTokens);
}

export function subtractTokens(total: TokenCount, part: TokenCount): TokenCount {
  return {
    inputTokens: Math.max(0, total.inputTokens - part.inputTokens),
    cachedTokens: Math.max(0, total.cachedTokens - part.cachedTokens),
    outputTokens: Math.max(0, total.outputTokens - part.outputTokens),
  };
}

// One Vibe usage object (a session export or one journaled call): its
// snake_case input_tokens already include cached_input_tokens.
export function vibeTokens(usage: unknown): TokenCount {
  const fields = fieldsOf(usage, 'usage');
  return {
    inputTokens: nonNegative(fields.input_tokens, 'input_tokens'),
    cachedTokens: optionalCount(
      fields.cached_input_tokens,
      'cached_input_tokens',
    ),
    outputTokens: nonNegative(fields.output_tokens, 'output_tokens'),
  };
}

// One Claude API usage object: input_tokens count neither cache reads nor
// cache writes, so both are added; cached counts the reads.
export function claudeTokens(usage: unknown): TokenCount {
  const fields = fieldsOf(usage, 'usage');
  const cachedTokens = optionalCount(
    fields.cache_read_input_tokens,
    'cache_read_input_tokens',
  );
  return {
    inputTokens:
      nonNegative(fields.input_tokens, 'input_tokens') +
      cachedTokens +
      optionalCount(
        fields.cache_creation_input_tokens,
        'cache_creation_input_tokens',
      ),
    cachedTokens,
    outputTokens: nonNegative(fields.output_tokens, 'output_tokens'),
  };
}

// One Codex usage object (a token_count event's last_token_usage or
// total_token_usage) has Vibe's fields: input_tokens already include
// cached_input_tokens, output_tokens already include reasoning_output_tokens.
export function codexTokens(usage: unknown): TokenCount {
  return vibeTokens(usage);
}

// The usage of one Antigravity (agy) result event, for the whole run, with
// Gemini API semantics: input_tokens already include cache_read_tokens, and
// thinking_tokens come apart from output_tokens, so they are added to the
// output like Codex counts its reasoning tokens.
export function antigravityTokens(usage: unknown): TokenCount {
  const fields = fieldsOf(usage, 'usage');
  return {
    inputTokens: nonNegative(fields.input_tokens, 'input_tokens'),
    cachedTokens: optionalCount(fields.cache_read_tokens, 'cache_read_tokens'),
    outputTokens:
      nonNegative(fields.output_tokens, 'output_tokens') +
      optionalCount(fields.thinking_tokens, 'thinking_tokens'),
  };
}

// One token_count event of a Codex session rollout: the call it reports and
// the session's running total after it.
export interface CodexTokenCount {
  last: TokenCount;
  total: TokenCount;
}

// null for any other rollout line, and for a token_count event without
// info (Codex sends one before the first call).
export function codexTokenCount(event: unknown): CodexTokenCount | null {
  const fields = fieldsOf(event, 'event');
  if (fields.type !== 'event_msg') return null;
  const payload = fieldsOf(fields.payload, 'payload');
  if (payload.type !== 'token_count') return null;
  if (payload.info === null || payload.info === undefined) return null;
  const info = fieldsOf(payload.info, 'info');
  return {
    last: codexTokens(info.last_token_usage),
    total: codexTokens(info.total_token_usage),
  };
}

function isSameCount(first: TokenCount, second: TokenCount): boolean {
  return (
    first.inputTokens === second.inputTokens &&
    first.cachedTokens === second.cachedTokens &&
    first.outputTokens === second.outputTokens
  );
}

// The rollout's token_count events, without the repeats: Codex sends an
// event again with an unchanged running total, e.g. when only its rate
// limits changed, and that repeat reports no new call.
function distinctCodexCounts(events: readonly unknown[]): CodexTokenCount[] {
  const counts = events
    .map(codexTokenCount)
    .filter((count): count is CodexTokenCount => count !== null);
  return counts.filter(
    (count, index) => index === 0 || !isSameCount(count.total, counts[index - 1].total),
  );
}

// Sums the calls (last_token_usage) of a rollout's parsed lines.
export function sumCodexTokenCounts(events: readonly unknown[]): TokenCount {
  return sumTokens(distinctCodexCounts(events).map((count) => count.last));
}
