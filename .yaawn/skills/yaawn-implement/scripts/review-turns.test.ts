import { describe, expect, it } from "vitest";
import type { ReviewPerspective } from "../../../lib/yaawn-review-perspectives.js";
import type { FixCounts } from "./review-report.js";
import type { ReviewState, StoredTurn } from "./review-state.js";
import {
  type ChangeFound,
  type ReviewEnding,
  type ReviewTurnSteps,
  endingText,
  runReviewCycles,
} from "./review-turns.js";
import type { ReviewTurn } from "./session-files.js";
import type { FixTurn, ReviewedTurn } from "./session-specs.js";

const perspective = (id: string): ReviewPerspective => ({
  id,
  name: id,
  onDemand: false,
  persona: `.yaawn/personas/yaawn-reviewer-${id}.md`,
});

const turnKey = ({ perspective: { id }, cycle }: ReviewTurn): string => `${id} c${cycle}`;

interface Script {
  change?: ChangeFound;
  // The finding numbers a turn raises, by "<id> c<cycle>"; none by default.
  raised?: Record<string, number[]>;
  // The findings a turn's fix rejects, by "<id> c<cycle>"; none by default.
  rejected?: Record<string, number>;
  failedReview?: string;
  // Every position store fails.
  failedSave?: boolean;
}

// The fake tree's fingerprint: 64 hex digits, like a real one.
const fingerprint = (tree: number): string => tree.toString(16).padStart(64, "0");

// A fake session handle: the tree changes whenever a fix applies a finding.
class FakeSteps implements ReviewTurnSteps {
  readonly calls: string[] = [];
  readonly saved: ReviewState[] = [];
  private tree = 0;
  private readonly script: Script;

  constructor(script: Script = {}) {
    this.script = script;
  }

  async findChange(): Promise<ChangeFound> {
    return this.script.change ?? "change";
  }

  snapshot(): string {
    return fingerprint(this.tree);
  }

  async review(turn: ReviewTurn): Promise<ReviewedTurn | null> {
    const key = turnKey(turn);
    this.calls.push(`review ${key}`);
    if (this.script.failedReview === key) return null;
    const numbers = this.script.raised?.[key] ?? [];
    return {
      ...turn,
      numbers,
      blockingNumbers: numbers,
      fixLinesBefore: numbers.map(() => 0),
      raised: { blocking: numbers.length, nonBlocking: 0 },
      parts: 1,
      nothingToJudge: false,
    };
  }

  async fix(turn: FixTurn): Promise<FixCounts | null> {
    const key = turnKey(turn);
    this.calls.push(`fix ${key} #${turn.numbers.join(", #")}`);
    const rejected = this.script.rejected?.[key] ?? 0;
    const applied = turn.numbers.length - rejected;
    if (applied > 0) this.tree += 1;
    return { applied, rejected };
  }

  save(state: ReviewState): boolean {
    this.saved.push(state);
    return this.script.failedSave !== true;
  }
}

const abc = ["a", "b", "c"].map(perspective);
const settings = (perspectives: ReviewPerspective[], cycles: number) => ({ perspectives, cycles });

describe("runReviewCycles", () => {
  it("runs each perspective's review, and its fix after its findings, in list order", async () => {
    const steps = new FakeSteps({ raised: { "b c1": [1] } });

    await runReviewCycles(settings(abc, 1), steps);

    expect(steps.calls).toEqual(["review a c1", "review b c1", "fix b c1 #1", "review c c1"]);
  });

  it("lets a perspective sit a cycle out when the change is the same as when it last reviewed", async () => {
    const steps = new FakeSteps({ raised: { "a c1": [1] } });

    await runReviewCycles(settings(abc.slice(0, 2), 2), steps);

    expect(steps.calls).toEqual(["review a c1", "fix a c1 #1", "review b c1", "review a c2"]);
  });

  it("ends clean after a cycle without findings although more cycles are configured", async () => {
    const steps = new FakeSteps();

    const result = await runReviewCycles(settings(abc, 3), steps);

    expect(result).toEqual({
      kind: "ended",
      ending: { kind: "clean" },
      cyclesRun: 1,
      findingsRaised: false,
    });
  });

  it("ends clean after a later cycle without findings once an earlier cycle raised some", async () => {
    const steps = new FakeSteps({ raised: { "a c1": [1] } });

    const result = await runReviewCycles(settings(abc.slice(0, 2), 3), steps);

    expect(result).toEqual({
      kind: "ended",
      ending: { kind: "clean" },
      cyclesRun: 2,
      findingsRaised: true,
    });
  });

  it("ends at the configured number when the last cycle still raised findings", async () => {
    const steps = new FakeSteps({ raised: { "a c1": [1], "a c2": [2] } });

    const result = await runReviewCycles(settings(abc.slice(0, 2), 2), steps);

    expect(result).toEqual({
      kind: "ended",
      ending: { kind: "configured" },
      cyclesRun: 2,
      findingsRaised: true,
    });
  });

  it("ends unchanged with the rejected count when the fixes rejected every finding of the cycle", async () => {
    const steps = new FakeSteps({
      raised: { "a c1": [1, 2], "b c1": [3] },
      rejected: { "a c1": 2, "b c1": 1 },
    });

    const result = await runReviewCycles(settings(abc.slice(0, 2), 3), steps);

    expect(result).toEqual({
      kind: "ended",
      ending: { kind: "unchanged", rejected: 3 },
      cyclesRun: 1,
      findingsRaised: true,
    });
  });

  it("reviews and fixes again a finding a later cycle raises again", async () => {
    const steps = new FakeSteps({ raised: { "a c1": [1], "a c2": [1] } });

    await runReviewCycles(settings([perspective("a")], 2), steps);

    expect(steps.calls).toEqual(["review a c1", "fix a c1 #1", "review a c2", "fix a c2 #1"]);
  });

  it("starts no review when every perspective is switched off", async () => {
    const steps = new FakeSteps();

    const result = await runReviewCycles(settings([], 2), steps);

    expect({ result, calls: steps.calls }).toEqual({
      result: {
        kind: "ended",
        ending: { kind: "switched off" },
        cyclesRun: 0,
        findingsRaised: false,
      },
      calls: [],
    });
  });

  it("starts no review when no file changed", async () => {
    const steps = new FakeSteps({ change: "no change" });

    const result = await runReviewCycles(settings(abc, 2), steps);

    expect({ result, calls: steps.calls }).toEqual({
      result: {
        kind: "ended",
        ending: { kind: "nothing to review" },
        cyclesRun: 0,
        findingsRaised: false,
      },
      calls: [],
    });
  });

  it("fails without a further turn when a review fails", async () => {
    const steps = new FakeSteps({ failedReview: "a c1" });

    const result = await runReviewCycles(settings(abc, 1), steps);

    expect({ result, calls: steps.calls }).toEqual({
      result: { kind: "failed" },
      calls: ["review a c1"],
    });
  });
});

// A finished turn that reviewed the fake tree <tree> and raised nothing.
const cleanTurn = (id: string, cycle: number, tree = 0): StoredTurn => ({
  perspective: id,
  cycle,
  state: "reviewed",
  parts: 1,
  blocking: 0,
  nonBlocking: 0,
  applied: 0,
  rejected: 0,
  numbers: [],
  blockingNumbers: [],
  fixLinesBefore: [],
  snapshot: fingerprint(tree),
  finished: true,
});

const storedAt = (cycle: number, turns: StoredTurn[]): ReviewState => ({
  version: 1,
  cycles: 3,
  cycle,
  turns,
  end: null,
});

describe("runReviewCycles from a stored position", () => {
  it("continues in the stored cycle at the first perspective turn that is not finished", async () => {
    const steps = new FakeSteps();
    const started: StoredTurn = { ...cleanTurn("b", 1), state: "started", parts: 0, finished: false };

    await runReviewCycles(settings(abc, 1), steps, storedAt(1, [cleanTurn("a", 1), started]));

    expect(steps.calls).toEqual(["review b c1", "review c c1"]);
  });

  it("skips a perspective switched off since the position was stored", async () => {
    const steps = new FakeSteps();

    await runReviewCycles(settings([abc[0], abc[2]], 1), steps, storedAt(1, [cleanTurn("a", 1)]));

    expect(steps.calls).toEqual(["review c c1"]);
  });

  it("resumes a turn whose review was stored but whose fix was not at its fix", async () => {
    const steps = new FakeSteps();
    const reviewed: StoredTurn = {
      ...cleanTurn("a", 1),
      blocking: 1,
      numbers: [4],
      blockingNumbers: [4],
      finished: false,
    };

    await runReviewCycles(settings(abc.slice(0, 2), 1), steps, storedAt(1, [reviewed]));

    expect(steps.calls).toEqual(["fix a c1 #4", "review b c1"]);
  });

  it("ends at the configured number without a session when the stored cycle is past the cycles configured now", async () => {
    const steps = new FakeSteps();
    const stored = storedAt(3, [cleanTurn("a", 1), cleanTurn("a", 2), cleanTurn("a", 3)]);

    const result = await runReviewCycles(settings([abc[0]], 2), steps, {
      ...stored,
      turns: [...stored.turns.slice(0, 2), { ...stored.turns[2], state: "started", finished: false }],
    });

    expect({ result, calls: steps.calls }).toEqual({
      result: { kind: "ended", ending: { kind: "configured" }, cyclesRun: 2, findingsRaised: false },
      calls: [],
    });
  });

  it("returns a stored ending without a session", async () => {
    const steps = new FakeSteps();
    const end = { ending: { kind: "clean" } as const, cyclesRun: 2, findingsRaised: true };

    const result = await runReviewCycles(settings(abc, 3), steps, { ...storedAt(2, []), end });

    expect({ result, calls: steps.calls }).toEqual({
      result: { kind: "ended", ending: { kind: "clean" }, cyclesRun: 2, findingsRaised: true },
      calls: [],
    });
  });

  it("counts the cycle's stored turns and their reviewed snapshots in the ending", async () => {
    const steps = new FakeSteps();
    const rejected: StoredTurn = {
      ...cleanTurn("a", 1),
      blocking: 1,
      rejected: 1,
      numbers: [1],
      blockingNumbers: [1],
    };

    const result = await runReviewCycles(settings(abc.slice(0, 2), 3), steps, storedAt(1, [rejected]));

    expect(result).toEqual({
      kind: "ended",
      ending: { kind: "unchanged", rejected: 1 },
      cyclesRun: 1,
      findingsRaised: true,
    });
  });
});

describe("runReviewCycles storing its position", () => {
  const lastTurnOf = ({ turns }: ReviewState): string => {
    const turn = turns.at(-1);
    // The fresh position stored before the first session has no turn yet.
    if (turn === undefined) return "no turn";
    return `${turn.perspective} c${turn.cycle} ${turn.state}${turn.finished ? " finished" : ""}`;
  };

  it("stores the position after every step of a turn", async () => {
    const steps = new FakeSteps({ raised: { "a c1": [1] } });

    await runReviewCycles(settings(abc.slice(0, 2), 1), steps);

    expect(steps.saved.slice(1, -1).map(lastTurnOf)).toEqual([
      "a c1 started",
      "a c1 reviewed",
      "a c1 reviewed finished",
      "b c1 started",
      "b c1 reviewed finished",
    ]);
  });

  it("stores the fresh position before the first session", async () => {
    const steps = new FakeSteps();

    await runReviewCycles(settings(abc, 1), steps);

    expect(steps.saved[0]).toEqual({ version: 1, cycles: 1, cycle: 1, turns: [], end: null });
  });

  it("stores the ending with the turns", async () => {
    const steps = new FakeSteps();

    await runReviewCycles(settings([abc[0]], 1), steps);

    expect(steps.saved[steps.saved.length - 1]).toEqual({
      version: 1,
      cycles: 1,
      cycle: 1,
      turns: [cleanTurn("a", 1)],
      end: { ending: { kind: "clean" }, cyclesRun: 1, findingsRaised: false },
    });
  });

  it("stores a sat-out turn as finished", async () => {
    const steps = new FakeSteps({ raised: { "a c1": [1] } });

    await runReviewCycles(settings(abc.slice(0, 2), 2), steps);

    expect(steps.saved.map(lastTurnOf)).toContain("b c2 sat out finished");
  });

  it("stores its own position again when a turn fails", async () => {
    const steps = new FakeSteps({ failedReview: "a c1" });

    await runReviewCycles(settings(abc, 1), steps);

    expect(steps.saved.slice(-2).map(lastTurnOf)).toEqual(["a c1 started", "a c1 started"]);
  });

  it("fails without a session when the position cannot be stored", async () => {
    const steps = new FakeSteps({ failedSave: true });

    const result = await runReviewCycles(settings(abc, 1), steps);

    expect({ result, calls: steps.calls }).toEqual({ result: { kind: "failed" }, calls: [] });
  });
});

describe("endingText", () => {
  it.each<[ReviewEnding, string]>([
    [{ kind: "clean" }, "clean"],
    [{ kind: "configured" }, "at the configured number"],
    [{ kind: "unchanged", rejected: 3 }, "nothing changed since the last review, 3 findings rejected"],
    [{ kind: "nothing to review" }, "nothing to review"],
    [{ kind: "switched off" }, "every perspective is switched off"],
  ])("names the %o ending %s", (ending, text) => {
    expect(endingText(ending)).toBe(text);
  });
});
