// The context limit rule of the metrics report, mirrored for the payload,
// which cannot import CLI code: the CLI's DEFAULT_CONTEXT_LIMIT_TOKENS and
// SETTING_CONTEXT_LIMIT_TOKENS (cli/src/config/agents.ts) and its peakLevel
// (cli/src/metrics/report.ts). A CLI contract test keeps the two equal.

// The context limit peaks are checked against when the settings file sets none.
export const DEFAULT_CONTEXT_LIMIT_TOKENS = 120_000;

// The settings file key that holds the context limit.
export const SETTING_CONTEXT_LIMIT_TOKENS = 'contextLimitTokens';

// A peak at this share of the limit or more is near it.
export const NEAR_LIMIT_PERCENT = 90;

// How close a peak is to the limit: over it, at or above NEAR_LIMIT_PERCENT
// of it, or below.
export type PeakLevel = 'ok' | 'near' | 'over';

export function peakLevel(tokens: number, limit: number): PeakLevel {
  if (tokens > limit) return 'over';
  if (tokens * 100 >= limit * NEAR_LIMIT_PERCENT) return 'near';
  return 'ok';
}
