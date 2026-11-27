import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { reviewPerspectives as payloadPerspectives } from "../../../agents/lib/yaawn-review-perspectives.js";
import { loadConfig } from "../config/index.js";
import type { LoggedReview, LoggedReviewTurn, LoggedRun, LoggedSession } from "./log-reader.js";
import { perspectiveStatsOf } from "./perspectives.js";

const packageRoot = fileURLToPath(new URL("../../..", import.meta.url));
const perspectives = loadConfig(packageRoot).reviewPerspectives(packageRoot);

/** A done implement run of issue 1 with the given review and sessions. */
function lane(review: LoggedReview | undefined, sessions: readonly LoggedSession[]): LoggedRun {
  return {
    time: 0,
    issue: 1,
    step: "implement",
    branch: "yaawn/1-slug",
    agent: "claude",
    state: "done",
    cause: undefined,
    stage: undefined,
    stageAgent: undefined,
    durationMs: undefined,
    unassigned: false,
    review,
    sessions,
  };
}

/** A session of the given label with only fresh input tokens and the given duration. */
function session(label: string, inputTokens: number, durationMs: number): LoggedSession {
  return {
    label,
    usage: [{ inputTokens, cachedTokens: 0, outputTokens: 0 }],
    hasPeakContext: false,
    peak: undefined,
    durationMs,
    agent: "claude",
  };
}

/** A session of the given label that logged no usage ("usage": null) but its duration. */
function sessionWithoutUsage(label: string, durationMs: number): LoggedSession {
  return { ...session(label, 0, durationMs), usage: undefined };
}

/** A row's counts for a run that adds only sessions: no findings and no turns. */
const NO_FINDINGS = { blocking: 0, nonBlocking: 0, applied: 0, rejected: 0, nothingToJudge: 0, turnsRun: 0 };

function turn(
  perspective: string,
  cycle: number,
  state: LoggedReviewTurn["state"],
  [blocking, nonBlocking, applied, rejected]: readonly [number, number, number, number],
): LoggedReviewTurn {
  return { cycle, perspective, state, blocking, nonBlocking, applied, rejected };
}

const firstRun = lane(
  {
    turns: [
      turn("correctness", 1, "reviewed", [2, 3, 4, 1]),
      turn("api", 1, "nothing to judge", [0, 0, 0, 0]),
      turn("security", 2, "reviewed", [1, 0, 1, 0]),
      // An id the list does not hold counts for no perspective and no cycle.
      turn("styling", 1, "reviewed", [5, 5, 5, 5]),
    ],
  },
  [
    session("overnight-session-1", 9_999, 600_000),
    session("review-correctness-c1-1", 1_000, 60_000),
    session("review-correctness-c1-whole", 500, 30_000),
    session("fix-correctness-c1-blocking", 700, 20_000),
    session("fix-correctness-c1-repair-review retry 1", 100, 10_000),
    session("review-api-c1-1", 200, 5_000),
    session("review-styling-c1-1", 4_000, 40_000),
  ],
);

const secondRun = lane(
  {
    turns: [
      turn("correctness", 1, "reviewed", [1, 1, 2, 0]),
      turn("api", 1, "reviewed", [0, 2, 1, 1]),
    ],
  },
  [session("review-correctness-c1-1", 300, 15_000), session("fix-api-c1-non-blocking", 400, 25_000)],
);

describe("perspectiveStatsOf", () => {
  it("sums each perspective's review and fix sessions and its findings over all runs, in list order", () => {
    const stats = perspectiveStatsOf([firstRun, secondRun], perspectives);

    expect(stats.runs).toBe(2);
    // The styling session names an id the list does not hold, and a plan step names no perspective.
    expect(stats.sessions).toBe(7);
    expect(stats.perspectives.map((row) => row.id)).toEqual(perspectives.map(({ id }) => id));
    expect(stats.perspectives.find((row) => row.id === "correctness")).toMatchObject({
      name: "Correctness & robustness",
      onDemand: false,
      review: { tokens: 1_800, partial: false, durationMs: 105_000 },
      fix: { tokens: 800, partial: false, durationMs: 30_000 },
      blocking: 3,
      nonBlocking: 4,
      applied: 6,
      rejected: 1,
    });
    expect(stats.perspectives.find((row) => row.id === "api")).toMatchObject({
      onDemand: true,
      review: { tokens: 200, partial: false, durationMs: 5_000 },
      fix: { tokens: 400, partial: false, durationMs: 25_000 },
      blocking: 0,
      nonBlocking: 2,
      applied: 1,
      rejected: 1,
      nothingToJudge: 1,
      turnsRun: 2,
    });
    expect(stats.perspectives.find((row) => row.id === "security")).toMatchObject({
      review: { tokens: undefined, partial: false, durationMs: undefined },
      fix: { tokens: undefined, partial: false, durationMs: undefined },
      blocking: 1,
      nonBlocking: 0,
      applied: 1,
      rejected: 0,
    });
    expect(stats.cycles).toEqual([
      { cycle: 1, blocking: 3, nonBlocking: 6 },
      { cycle: 2, blocking: 1, nonBlocking: 0 },
    ]);
  });

  it("sums only the sessions that logged usage, marked partial, and has no tokens when none of them did", () => {
    const run = lane({ turns: [] }, [
      session("review-correctness-c1-1", 1_000, 60_000),
      sessionWithoutUsage("review-correctness-c1-whole", 30_000),
      sessionWithoutUsage("fix-correctness-c1-blocking", 20_000),
      sessionWithoutUsage("fix-correctness-c1-blocking retry 1", 5_000),
    ]);

    const correctness = perspectiveStatsOf([run], perspectives).perspectives.find((row) => row.id === "correctness");

    expect(correctness).toMatchObject({
      review: { tokens: 1_000, partial: true, durationMs: 90_000 },
      fix: { tokens: undefined, partial: false, durationMs: 25_000 },
    });
  });

  it("attributes the sessions of a run without a review object by their labels, counting no run and no finding", () => {
    const withoutReview = lane(undefined, [
      session("review-correctness-c1-1", 5_000, 50_000),
      session("fix-correctness-c1-blocking retry 1", 2_000, 20_000),
      // Labels from before review perspectives existed name no perspective.
      session("review-1", 3_000, 30_000),
      session("fix-session-blocking", 2_000, 20_000),
    ]);

    const stats = perspectiveStatsOf([withoutReview], perspectives);

    expect(stats).toMatchObject({ runs: 0, sessions: 2, cycles: [] });
    expect(stats.perspectives.find((row) => row.id === "correctness")).toMatchObject({
      review: { tokens: 5_000, partial: false, durationMs: 50_000 },
      fix: { tokens: 2_000, partial: false, durationMs: 20_000 },
      ...NO_FINDINGS,
    });
    for (const row of stats.perspectives.filter(({ id }) => id !== "correctness")) {
      expect(row).toMatchObject({
        review: { tokens: undefined, durationMs: undefined },
        fix: { tokens: undefined, durationMs: undefined },
        ...NO_FINDINGS,
      });
    }
  });

  it("finds nothing to judge out of the turns that ran the perspective, never counting a sat-out turn", () => {
    const run = lane(
      {
        turns: [
          turn("performance", 1, "nothing to judge", [0, 0, 0, 0]),
          turn("performance", 2, "sat out", [0, 0, 0, 0]),
          turn("performance", 3, "reviewed", [0, 1, 1, 0]),
        ],
      },
      [],
    );

    const performance = perspectiveStatsOf([run], perspectives).perspectives.find((row) => row.id === "performance");

    expect(performance).toMatchObject({ nothingToJudge: 1, turnsRun: 2 });
  });
});

describe("review perspectives contract", () => {
  it("reads the same perspective ids in the same order as the payload's own reader", () => {
    expect(perspectives.map(({ id }) => id)).toEqual(payloadPerspectives().map(({ id }) => id));
  });
});
