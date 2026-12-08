import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CONTEXT_LIMIT_TOKENS,
  peakLevel,
} from './yaawn-context-limit.js';

describe('peakLevel', () => {
  const limit = DEFAULT_CONTEXT_LIMIT_TOKENS;

  it('reads a peak below 90 % of the limit as ok', () => {
    expect(peakLevel(107_880, limit)).toBe('ok');
  });

  it('reads a peak at exactly 90 % of the limit as near', () => {
    expect(peakLevel(108_000, limit)).toBe('near');
  });

  it('reads a peak at exactly the limit as near, not over', () => {
    expect(peakLevel(120_000, limit)).toBe('near');
  });

  it('reads a peak just above the limit as over', () => {
    expect(peakLevel(120_120, limit)).toBe('over');
  });
});
