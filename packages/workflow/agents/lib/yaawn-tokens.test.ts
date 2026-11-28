import { describe, expect, it } from "vitest";
import { antigravityTokens, sumCodexTokenCounts } from "./yaawn-tokens.js";

interface CodexUsage {
  input: number;
  cached: number;
  output: number;
}

const codexUsage = ({ input, cached, output }: CodexUsage) => ({
  input_tokens: input,
  cached_input_tokens: cached,
  output_tokens: output,
  reasoning_output_tokens: Math.min(output, 10),
  total_tokens: input + output,
});

const tokenCount = (last: CodexUsage, total: CodexUsage) => ({
  timestamp: "2026-11-14T01:02:05.000Z",
  type: "event_msg",
  payload: {
    type: "token_count",
    info: {
      total_token_usage: codexUsage(total),
      last_token_usage: codexUsage(last),
      model_context_window: 272_000,
    },
    rate_limits: null,
  },
});

const sessionMeta = {
  timestamp: "2026-11-14T01:02:03.456Z",
  type: "session_meta",
  payload: { id: "0f8fad5b-d9cb-469f-a165-70867728950e", cwd: "/work/yaawn-134" },
};

const firstCall = { input: 1_000, cached: 400, output: 50 };
const secondCall = { input: 3_000, cached: 2_000, output: 70 };
const afterSecondCall = { input: 4_000, cached: 2_400, output: 120 };

describe("sumCodexTokenCounts", () => {
  it("sums last_token_usage over the token_count events, cached tokens inside input", () => {
    const events = [
      sessionMeta,
      tokenCount(firstCall, firstCall),
      { type: "response_item", payload: { type: "message" } },
      tokenCount(secondCall, afterSecondCall),
    ];

    expect(sumCodexTokenCounts(events)).toEqual({
      inputTokens: 4_000,
      cachedTokens: 2_400,
      outputTokens: 120,
    });
  });

  it("skips a token_count event without info", () => {
    const noInfo = {
      type: "event_msg",
      payload: { type: "token_count", info: null, rate_limits: {} },
    };

    expect(sumCodexTokenCounts([noInfo, tokenCount(firstCall, firstCall)])).toEqual({
      inputTokens: 1_000,
      cachedTokens: 400,
      outputTokens: 50,
    });
  });

  it("counts a token_count event repeated with an unchanged total once", () => {
    const events = [
      tokenCount(firstCall, firstCall),
      tokenCount(firstCall, firstCall),
      tokenCount(secondCall, afterSecondCall),
    ];

    expect(sumCodexTokenCounts(events)).toEqual({
      inputTokens: 4_000,
      cachedTokens: 2_400,
      outputTokens: 120,
    });
  });

  it("throws naming the field when a count is malformed", () => {
    const malformed = tokenCount({ input: -1, cached: 0, output: 5 }, firstCall);

    expect(() => sumCodexTokenCounts([malformed])).toThrow("input_tokens");
  });
});

// The usage of an agy stream-json result event, Gemini API semantics.
const antigravityUsage = {
  input_tokens: 12_000,
  output_tokens: 300,
  thinking_tokens: 200,
  cache_read_tokens: 9_000,
  total_tokens: 12_500,
};

describe("antigravityTokens", () => {
  it("keeps cache reads inside input and counts thinking tokens as output", () => {
    expect(antigravityTokens(antigravityUsage)).toEqual({
      inputTokens: 12_000,
      cachedTokens: 9_000,
      outputTokens: 500,
    });
  });

  it("counts missing cache reads and thinking tokens as zero", () => {
    expect(antigravityTokens({ input_tokens: 800, output_tokens: 40 })).toEqual({
      inputTokens: 800,
      cachedTokens: 0,
      outputTokens: 40,
    });
  });

  it("throws naming the field when a count is malformed", () => {
    expect(() =>
      antigravityTokens({ ...antigravityUsage, thinking_tokens: "200" }),
    ).toThrow("thinking_tokens");
  });
});
