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
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`usage field ${label} is not an object`);
  }
  return value as Fields;
}

export function nonNegative(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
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
  return counts.reduce(addTokens, noTokens);
}

export function subtractTokens(total: TokenCount, part: TokenCount): TokenCount {
  return {
    inputTokens: Math.max(0, total.inputTokens - part.inputTokens),
    cachedTokens: Math.max(0, total.cachedTokens - part.cachedTokens),
    outputTokens: Math.max(0, total.outputTokens - part.outputTokens),
  };
}

// One Copilot usage object (a model's usage, or one usage record): its
// inputTokens already include cache reads and writes.
export function copilotTokens(usage: unknown): TokenCount {
  const fields = fieldsOf(usage, "usage");
  return {
    inputTokens: nonNegative(fields.inputTokens, "inputTokens"),
    cachedTokens: optionalCount(fields.cacheReadTokens, "cacheReadTokens"),
    outputTokens: nonNegative(fields.outputTokens, "outputTokens"),
  };
}

// One Vibe usage object (a session export or one journaled call): its
// snake_case input_tokens already include cached_input_tokens.
export function vibeTokens(usage: unknown): TokenCount {
  const fields = fieldsOf(usage, "usage");
  return {
    inputTokens: nonNegative(fields.input_tokens, "input_tokens"),
    cachedTokens: optionalCount(
      fields.cached_input_tokens,
      "cached_input_tokens",
    ),
    outputTokens: nonNegative(fields.output_tokens, "output_tokens"),
  };
}

// One Claude API usage object: input_tokens count neither cache reads nor
// cache writes, so both are added; cached counts the reads.
export function claudeTokens(usage: unknown): TokenCount {
  const fields = fieldsOf(usage, "usage");
  const cachedTokens = optionalCount(
    fields.cache_read_input_tokens,
    "cache_read_input_tokens",
  );
  return {
    inputTokens:
      nonNegative(fields.input_tokens, "input_tokens") +
      cachedTokens +
      optionalCount(
        fields.cache_creation_input_tokens,
        "cache_creation_input_tokens",
      ),
    cachedTokens,
    outputTokens: nonNegative(fields.output_tokens, "output_tokens"),
  };
}
