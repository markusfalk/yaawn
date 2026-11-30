import { describe, it, expect } from "vitest";
import {
  type LaneOutcome,
  STAGES,
  findingBullet,
  findingMarker,
  fixLine,
  fixMarker,
  laneStartedLabel,
  parseFindingMarker,
  parseFixMarker,
  parseReviewTurnMarker,
  parseStageMarker,
  parseStepMarker,
  parseUnblockMarker,
  reviewTurnMarker,
  runResultLine,
  runningResult,
  stageMarker,
  stepBullet,
  stepMarker,
  stoppedResult,
  unblockMarker,
  waitLine,
  waitMarker,
  parseWaitMarker,
  withAgentTag,
} from "./stages.js";

describe("STAGES", () => {
  it("lists the lane stages in the order a lane runs them", () => {
    expect(STAGES).toEqual([
      "implement",
      "summarize",
      "review",
      "fix",
      "verify",
    ]);
  });

  it("runs summarize after the last implement chunk and before the review", () => {
    const position = (stage: (typeof STAGES)[number]): number =>
      STAGES.indexOf(stage);

    expect(position("summarize")).toBe(position("implement") + 1);
    expect(position("summarize")).toBe(position("review") - 1);
  });
});

describe("stageMarker", () => {
  it("names the issue and the stage", () => {
    expect(stageMarker(51, "review")).toBe("yaawn-stage: 51 review");
  });
});

describe("parseStageMarker", () => {
  it.each(STAGES)("accepts the %s marker of the lane's own issue", (stage) => {
    expect(parseStageMarker(`yaawn-stage: 51 ${stage}`, 51)).toBe(stage);
  });

  it("rejects a marker of another issue", () => {
    expect(parseStageMarker("yaawn-stage: 52 review", 51)).toBeUndefined();
  });

  it("rejects an issue number that only starts with the lane's issue", () => {
    expect(parseStageMarker("yaawn-stage: 510 review", 51)).toBeUndefined();
  });

  it("rejects an unknown stage", () => {
    expect(parseStageMarker("yaawn-stage: 51 deploy", 51)).toBeUndefined();
  });

  it("rejects leading text", () => {
    expect(parseStageMarker("echo yaawn-stage: 51 review", 51)).toBeUndefined();
  });

  it("rejects trailing text", () => {
    expect(parseStageMarker("yaawn-stage: 51 review now", 51)).toBeUndefined();
  });

  it("rejects leading whitespace", () => {
    expect(parseStageMarker(" yaawn-stage: 51 review", 51)).toBeUndefined();
  });

  it("rejects trailing whitespace", () => {
    expect(parseStageMarker("yaawn-stage: 51 review ", 51)).toBeUndefined();
  });

  it("rejects a stage inherited from the object prototype", () => {
    expect(parseStageMarker("yaawn-stage: 51 toString", 51)).toBeUndefined();
  });

  it("rejects an empty line", () => {
    expect(parseStageMarker("", 51)).toBeUndefined();
  });
});

describe("reviewTurnMarker", () => {
  it("names the issue, the perspective id, the cycle, and the configured cycles", () => {
    expect(reviewTurnMarker(51, "security", 1, 2)).toBe("yaawn-review-turn: 51 security 1 2");
  });
});

describe("parseReviewTurnMarker", () => {
  it("accepts the built marker of the lane's own issue with the perspective and the cycles", () => {
    expect(parseReviewTurnMarker("yaawn-review-turn: 51 security 1 2", 51)).toEqual({
      perspective: expect.objectContaining({ id: "security", name: "Security & privacy" }),
      cycle: 1,
      cycles: 2,
    });
  });

  it("accepts the last cycle of the configured ones", () => {
    expect(parseReviewTurnMarker("yaawn-review-turn: 51 maintainability 3 3", 51)).toEqual(
      expect.objectContaining({ cycle: 3, cycles: 3 }),
    );
  });

  it.each([
    ["an unknown id", "yaawn-review-turn: 51 style 1 2"],
    ["an id inherited from the object prototype", "yaawn-review-turn: 51 toString 1 2"],
    ["a cycle that is not a number", "yaawn-review-turn: 51 security one 2"],
    ["cycles that are not a number", "yaawn-review-turn: 51 security 1 two"],
    ["a cycle that is not whole", "yaawn-review-turn: 51 security 1.5 2"],
    ["a negative cycle", "yaawn-review-turn: 51 security -1 2"],
    ["a cycle with a leading zero", "yaawn-review-turn: 51 security 01 2"],
    ["cycle 0", "yaawn-review-turn: 51 security 0 2"],
    ["a cycle above the configured cycles", "yaawn-review-turn: 51 security 3 2"],
    ["cycles beyond a safe whole number", "yaawn-review-turn: 51 security 1 99999999999999999999"],
    ["another issue", "yaawn-review-turn: 52 security 1 2"],
    ["an issue that only starts with the lane's issue", "yaawn-review-turn: 510 security 1 2"],
    ["trailing text", "yaawn-review-turn: 51 security 1 2 now"],
    ["trailing whitespace", "yaawn-review-turn: 51 security 1 2 "],
    ["leading text", "echo yaawn-review-turn: 51 security 1 2"],
    ["a missing number", "yaawn-review-turn: 51 security 1"],
    ["a stage marker", "yaawn-stage: 51 review"],
  ])("rejects %s", (_case, line) => {
    expect(parseReviewTurnMarker(line, 51)).toBeUndefined();
  });
});

// Characters a hostile lane could use to rewrite the developer's terminal.
const hostileCharacters: [string, string][] = [
  ["an escape sequence", "\u001b[2J"],
  ["a carriage return", "\r"],
  ["a line feed", "\n"],
  ["a tab", "\t"],
  ["a bell", "\u0007"],
  ["a delete character", "\u007f"],
  ["a C1 control", "\u009b"],
  ["a bidi override", "\u202e"],
  ["a bidi isolate", "\u2066"],
  ["a zero-width joiner", "\u200d"],
  ["a line separator", "\u2028"],
  ["a non-breaking space", "\u00a0"],
  ["a lone surrogate", "\ud800"],
];

describe("stepMarker", () => {
  it("names the issue, the stage, the step number, and the text", () => {
    expect(stepMarker(51, "implement", 3, "Step bullets")).toBe(
      "yaawn-step: 51 implement 3 Step bullets",
    );
  });

  it("folds control characters and runs of whitespace into single spaces", () => {
    expect(stepMarker(51, "verify", 1, "  npm\ttest\u001b[2J \r\n  --run ")).toBe(
      "yaawn-step: 51 verify 1 npm test [2J --run",
    );
  });

  it("caps the text at 240 characters with an ellipsis", () => {
    const marker = stepMarker(51, "verify", 1, "x".repeat(300));

    expect(marker).toBe(`yaawn-step: 51 verify 1 ${"x".repeat(239)}…`);
    expect(parseStepMarker(marker, 51)?.text).toHaveLength(240);
  });
});

describe("parseStepMarker", () => {
  it("accepts the built marker of the lane's own issue", () => {
    expect(parseStepMarker("yaawn-step: 51 implement 3 Step bullets", 51)).toEqual({
      stage: "implement",
      step: 3,
      text: "Step bullets",
    });
  });

  it.each(["implement", "summarize", "verify"] as const)("accepts a %s step", (stage) => {
    expect(parseStepMarker(`yaawn-step: 51 ${stage} 1 npm test`, 51)?.stage).toBe(stage);
  });

  it("accepts text of exactly 240 characters", () => {
    const text = "é".repeat(240);

    expect(parseStepMarker(`yaawn-step: 51 verify 1 ${text}`, 51)?.text).toBe(text);
  });

  it.each([
    ["a stage without steps", "yaawn-step: 51 review 1 npm test"],
    ["an unknown stage", "yaawn-step: 51 deploy 1 npm test"],
    ["a stage inherited from the object prototype", "yaawn-step: 51 toString 1 npm test"],
    ["step 0", "yaawn-step: 51 verify 0 npm test"],
    ["a step with a leading zero", "yaawn-step: 51 verify 01 npm test"],
    ["a negative step", "yaawn-step: 51 verify -1 npm test"],
    ["a step with ten digits", "yaawn-step: 51 verify 1234567890 npm test"],
    ["a missing text", "yaawn-step: 51 verify 1"],
    ["an empty text", "yaawn-step: 51 verify 1 "],
    ["text with leading whitespace", "yaawn-step: 51 verify 1  npm test"],
    ["text with trailing whitespace", "yaawn-step: 51 verify 1 npm test "],
    ["text over 240 characters", `yaawn-step: 51 verify 1 ${"x".repeat(241)}`],
    ["another issue", "yaawn-step: 52 verify 1 npm test"],
    ["an issue that only starts with the lane's issue", "yaawn-step: 510 verify 1 npm test"],
    ["an issue with a leading zero", "yaawn-step: 051 verify 1 npm test"],
    ["leading text", "echo yaawn-step: 51 verify 1 npm test"],
    ["a stage marker", "yaawn-stage: 51 verify"],
  ])("rejects %s", (_case, line) => {
    expect(parseStepMarker(line, 51)).toBeUndefined();
  });

  it.each(hostileCharacters)("rejects text with %s", (_case, character) => {
    expect(parseStepMarker(`yaawn-step: 51 verify 1 npm${character}test`, 51)).toBeUndefined();
  });
});

describe("fixMarker", () => {
  it("names the issue, the findings, and the blocking findings", () => {
    expect(fixMarker(51, 8, 1)).toBe("yaawn-fix: 51 8 1");
  });
});

describe("parseFixMarker", () => {
  it("accepts the built marker of the lane's own issue", () => {
    expect(parseFixMarker("yaawn-fix: 51 8 1", 51)).toEqual({ findings: 8, blocking: 1 });
  });

  it("accepts findings without a blocking one", () => {
    expect(parseFixMarker("yaawn-fix: 51 3 0", 51)).toEqual({ findings: 3, blocking: 0 });
  });

  it("accepts counts of nine digits", () => {
    expect(parseFixMarker("yaawn-fix: 51 999999999 999999999", 51)).toEqual({
      findings: 999999999,
      blocking: 999999999,
    });
  });

  it.each([
    ["more blocking than findings", "yaawn-fix: 51 1 2"],
    ["findings with ten digits", "yaawn-fix: 51 1234567890 1"],
    ["findings with a leading zero", "yaawn-fix: 51 08 1"],
    ["blocking with a leading zero", "yaawn-fix: 51 8 01"],
    ["negative findings", "yaawn-fix: 51 -8 1"],
    ["findings that are not whole", "yaawn-fix: 51 8.5 1"],
    ["a missing count", "yaawn-fix: 51 8"],
    ["trailing text", "yaawn-fix: 51 8 1 now"],
    ["trailing whitespace", "yaawn-fix: 51 8 1 "],
    ["a control character", "yaawn-fix: 51 8 1\u001b[2J"],
    ["another issue", "yaawn-fix: 52 8 1"],
    ["an issue that only starts with the lane's issue", "yaawn-fix: 510 8 1"],
    ["leading text", "echo yaawn-fix: 51 8 1"],
  ])("rejects %s", (_case, line) => {
    expect(parseFixMarker(line, 51)).toBeUndefined();
  });
});

describe("findingMarker", () => {
  it("names the issue, the finding number, and the bullet text", () => {
    expect(findingMarker(51, 2, "Unbounded read — fix: cap the read at 1 MB")).toBe(
      "yaawn-finding: 51 2 Unbounded read — fix: cap the read at 1 MB",
    );
  });

  it("folds control characters into single spaces", () => {
    expect(findingMarker(51, 2, "Unbounded\u202eread\n— fix:\u001b cap")).toBe(
      "yaawn-finding: 51 2 Unbounded read — fix: cap",
    );
  });

  it("caps the bullet text at 400 characters with an ellipsis", () => {
    const marker = findingMarker(51, 2, "x".repeat(500));

    expect(marker).toBe(`yaawn-finding: 51 2 ${"x".repeat(399)}…`);
    expect(parseFindingMarker(marker, 51)?.text).toHaveLength(400);
  });
});

describe("parseFindingMarker", () => {
  it("accepts the built marker of the lane's own issue", () => {
    expect(parseFindingMarker("yaawn-finding: 51 2 Unbounded read — fix: cap the read", 51)).toEqual({
      finding: 2,
      text: "Unbounded read — fix: cap the read",
    });
  });

  it("accepts bullet text of exactly 400 characters", () => {
    const text = "x".repeat(400);

    expect(parseFindingMarker(`yaawn-finding: 51 2 ${text}`, 51)?.text).toBe(text);
  });

  it.each([
    ["finding 0", "yaawn-finding: 51 0 Unbounded read"],
    ["a finding with a leading zero", "yaawn-finding: 51 02 Unbounded read"],
    ["a finding with ten digits", "yaawn-finding: 51 1234567890 Unbounded read"],
    ["a missing text", "yaawn-finding: 51 2"],
    ["text with leading whitespace", "yaawn-finding: 51 2  Unbounded read"],
    ["text with trailing whitespace", "yaawn-finding: 51 2 Unbounded read "],
    ["text over 400 characters", `yaawn-finding: 51 2 ${"x".repeat(401)}`],
    ["another issue", "yaawn-finding: 52 2 Unbounded read"],
    ["an issue that only starts with the lane's issue", "yaawn-finding: 510 2 Unbounded read"],
    ["leading text", "echo yaawn-finding: 51 2 Unbounded read"],
  ])("rejects %s", (_case, line) => {
    expect(parseFindingMarker(line, 51)).toBeUndefined();
  });

  it.each(hostileCharacters)("rejects text with %s", (_case, character) => {
    expect(parseFindingMarker(`yaawn-finding: 51 2 Unbounded${character}read`, 51)).toBeUndefined();
  });
});

describe("unblockMarker", () => {
  const blocked = { cause: "plan step 3 cannot pass", hint: "rework the plan" };

  it("names the issue, the cause, and the hint", () => {
    expect(unblockMarker(51, blocked)).toBe(
      "yaawn-unblock: 51 plan step 3 cannot pass — rework the plan",
    );
  });

  it("folds control characters in each part into single spaces", () => {
    expect(unblockMarker(51, { cause: "plan step 3\u202ecannot\npass", hint: "\u001b rework" })).toBe(
      "yaawn-unblock: 51 plan step 3 cannot pass — rework",
    );
  });

  it("turns every em dash of the cause into a hyphen, so the first separator ends the cause", () => {
    expect(
      unblockMarker(51, { cause: "verification command 2 (npm test — --run) still fails", hint: "fix it — by hand" }),
    ).toBe("yaawn-unblock: 51 verification command 2 (npm test - --run) still fails — fix it — by hand");
  });

  it("caps the cause and the hint at 240 characters each with an ellipsis", () => {
    expect(unblockMarker(51, { cause: "c".repeat(300), hint: "h".repeat(300) })).toBe(
      `yaawn-unblock: 51 ${"c".repeat(239)}… — ${"h".repeat(239)}…`,
    );
  });
});

describe("parseUnblockMarker", () => {
  it("accepts the built marker of the lane's own issue", () => {
    expect(parseUnblockMarker("yaawn-unblock: 51 plan step 3 cannot pass — rework the plan", 51)).toEqual({
      cause: "plan step 3 cannot pass",
      hint: "rework the plan",
    });
  });

  it("splits at the first separator: a cause that held one gets back the whole cause and the whole hint", () => {
    const note = {
      cause: "verification command 2 (npm test — --run) still fails",
      hint: "fix it by hand — then relaunch the lane",
    };

    expect(parseUnblockMarker(unblockMarker(51, note), 51)).toEqual({
      cause: "verification command 2 (npm test - --run) still fails",
      hint: "fix it by hand — then relaunch the lane",
    });
  });

  it("accepts a cause and a hint of exactly 240 characters each", () => {
    const note = { cause: "c".repeat(240), hint: "h".repeat(240) };

    expect(parseUnblockMarker(`yaawn-unblock: 51 ${note.cause} — ${note.hint}`, 51)).toEqual(note);
  });

  it("round-trips a capped marker", () => {
    const line = unblockMarker(51, { cause: "c".repeat(300), hint: "h".repeat(300) });

    expect(parseUnblockMarker(line, 51)).toEqual({
      cause: `${"c".repeat(239)}…`,
      hint: `${"h".repeat(239)}…`,
    });
  });

  it.each([
    ["a missing text", "yaawn-unblock: 51"],
    ["a missing text after the issue", "yaawn-unblock: 51 "],
    ["a text without a separator", "yaawn-unblock: 51 plan step 3 cannot pass"],
    ["a missing cause", "yaawn-unblock: 51  — rework the plan"],
    ["a missing hint", "yaawn-unblock: 51 plan step 3 cannot pass — "],
    ["a cause with an em dash", "yaawn-unblock: 51 plan—step 3 cannot pass — rework the plan"],
    ["a cause with leading whitespace", "yaawn-unblock: 51  plan step 3 cannot pass — rework the plan"],
    ["a cause with trailing whitespace", "yaawn-unblock: 51 plan step 3 cannot pass  — rework the plan"],
    ["a hint with trailing whitespace", "yaawn-unblock: 51 plan step 3 cannot pass — rework the plan "],
    ["a cause with a double space", "yaawn-unblock: 51 plan step 3  cannot pass — rework the plan"],
    ["a hint with a double space", "yaawn-unblock: 51 plan step 3 cannot pass — rework  the plan"],
    ["a cause over 240 characters", `yaawn-unblock: 51 ${"c".repeat(241)} — rework the plan`],
    ["a hint over 240 characters", `yaawn-unblock: 51 plan step 3 cannot pass — ${"h".repeat(241)}`],
    ["another issue", "yaawn-unblock: 52 plan step 3 cannot pass — rework the plan"],
    ["an issue with a leading zero", "yaawn-unblock: 051 plan step 3 cannot pass — rework the plan"],
    ["an issue that only starts with the lane's issue", "yaawn-unblock: 510 plan step 3 cannot pass — rework the plan"],
    ["leading text", "echo yaawn-unblock: 51 plan step 3 cannot pass — rework the plan"],
    ["the To-unblock line of a result", "**To unblock:** plan step 3 cannot pass — rework the plan"],
  ])("rejects %s", (_case, line) => {
    expect(parseUnblockMarker(line, 51)).toBeUndefined();
  });

  it.each(hostileCharacters)("rejects a cause with %s", (_case, character) => {
    expect(
      parseUnblockMarker(`yaawn-unblock: 51 plan step 3${character}cannot pass — rework the plan`, 51),
    ).toBeUndefined();
  });

  it.each(hostileCharacters)("rejects a hint with %s", (_case, character) => {
    expect(
      parseUnblockMarker(`yaawn-unblock: 51 plan step 3 cannot pass — rework${character}the plan`, 51),
    ).toBeUndefined();
  });
});

describe("stepBullet", () => {
  it("renders the step number and text as a bullet two spaces under the stage line", () => {
    expect(stepBullet({ stage: "implement", step: 3, text: "Step bullets" })).toBe(
      "  * Step 3 — Step bullets",
    );
  });

  it("numbers a verify step like an implement step", () => {
    expect(stepBullet({ stage: "verify", step: 2, text: "npm test" })).toBe(
      "  * Step 2 — npm test",
    );
  });
});

describe("fixLine", () => {
  it("renders the counts and the agent tag with fix under the word review", () => {
    expect(fixLine(185, { findings: 8, blocking: 1 }, "[claude / sonnet / high]")).toBe(
      "     fix (8 finding(s), 1 blocking) [claude / sonnet / high]",
    );
  });

  it("leaves the tag out when none is known", () => {
    expect(fixLine(185, { findings: 3, blocking: 0 }, undefined)).toBe(
      "     fix (3 finding(s), 0 blocking)",
    );
  });

  it.each([
    [7, "#7 review — Security & privacy (cycle 1 of 1)"],
    [185, "#185 review — Security & privacy (cycle 1 of 1)"],
    [12345, "#12345 review — Security & privacy (cycle 1 of 1)"],
  ])("puts fix under the word review of issue #%i's review line", (issue, reviewLine) => {
    expect(fixLine(issue, { findings: 1, blocking: 0 }, undefined).indexOf("fix")).toBe(
      reviewLine.indexOf("review"),
    );
  });
});

describe("findingBullet", () => {
  it("renders the finding number and text as a bullet seven spaces in, one level under the fix line", () => {
    expect(findingBullet(185, { finding: 2, text: "Unbounded read — fix: cap the read" })).toBe(
      "       * Finding 2 — Unbounded read — fix: cap the read",
    );
  });

  it.each([
    [7, "     * Finding 1 — Missing guard"],
    [12345, "         * Finding 1 — Missing guard"],
  ])("indents issue #%i's bullet two spaces past its fix line", (issue, bullet) => {
    expect(findingBullet(issue, { finding: 1, text: "Missing guard" })).toBe(bullet);
  });
});

describe("withAgentTag", () => {
  it("appends the agent tag to the stage line", () => {
    expect(
      withAgentTag("review — Security & privacy (cycle 1 of 2)", "[claude / sonnet / high]"),
    ).toBe("review — Security & privacy (cycle 1 of 2) [claude / sonnet / high]");
  });

  it("leaves the stage line bare without a tag", () => {
    expect(withAgentTag("implement", undefined)).toBe("implement");
  });
});

describe("runningResult", () => {
  it("names the issue and the stage it runs", () => {
    expect(runningResult(51, "review")).toBe("#51 running — stage review");
  });

  it("names the perspective and the cycle of the running review turn", () => {
    const turn = parseReviewTurnMarker("yaawn-review-turn: 51 security 1 2", 51);

    expect(runningResult(51, "review", turn)).toBe(
      "#51 running — stage review — Security & privacy (cycle 1 of 2)",
    );
  });
});

describe("stoppedResult", () => {
  it("names the issue and the stage it stopped in", () => {
    expect(stoppedResult(51, "fix")).toBe("#51 stopped in fix");
  });

  it("names the started label when no stage marker arrived yet", () => {
    expect(stoppedResult(51, laneStartedLabel)).toBe("#51 stopped in started");
  });
});

describe("runResultLine", () => {
  it("reports all lanes done", () => {
    const lanes: LaneOutcome[] = [
      { issue: 51, state: "done" },
      { issue: 52, state: "done" },
    ];

    expect(runResultLine(lanes)).toBe("run result: all 2 lanes done");
  });

  it("reports done and failed lanes when nothing stopped", () => {
    const lanes: LaneOutcome[] = [
      { issue: 51, state: "done" },
      { issue: 52, state: "failed" },
    ];

    expect(runResultLine(lanes)).toBe("run result: 1 done, 1 failed (#52)");
  });

  it("counts a lane that never finished as failed", () => {
    const lanes: LaneOutcome[] = [{ issue: 51, state: "started" }];

    expect(runResultLine(lanes)).toBe("run result: 0 done, 1 failed (#51)");
  });

  it("reports stopped lanes with the stage they stopped in", () => {
    const lanes: LaneOutcome[] = [
      { issue: 50, state: "done" },
      { issue: 51, state: "stopped", stage: "review" },
    ];

    expect(runResultLine(lanes)).toBe(
      "run result: 1 done, 0 failed, 1 stopped (#51 in review)",
    );
  });

  it("reports failed and stopped lanes together", () => {
    const lanes: LaneOutcome[] = [
      { issue: 50, state: "failed" },
      { issue: 51, state: "stopped", stage: "implement" },
      { issue: 52, state: "stopped", stage: "fix" },
    ];

    expect(runResultLine(lanes)).toBe(
      "run result: 0 done, 1 failed (#50), 2 stopped (#51 in implement, #52 in fix)",
    );
  });

  it("reports a lane stopped before its first stage marker as stopped in started", () => {
    const lanes: LaneOutcome[] = [{ issue: 51, state: "stopped" }];

    expect(runResultLine(lanes)).toBe(
      "run result: 0 done, 0 failed, 1 stopped (#51 in started)",
    );
  });
});

describe("waitMarker", () => {
  it("builds the marker with the reset as epoch ms, 0 when none was stated", () => {
    expect(
      waitMarker(185, { tool: "claude", kind: "usage-limit", resetAt: 1_800_000_000_000, label: "review-security-c1-1 retry 1" }),
    ).toBe("yaawn-wait: 185 claude usage-limit 1800000000000 review-security-c1-1 retry 1");
    expect(
      waitMarker(185, { tool: "gh", kind: "outage", resetAt: null, label: "plan fetch" }),
    ).toBe("yaawn-wait: 185 gh outage 0 plan fetch");
  });

  it("folds and caps the label like any marker text", () => {
    expect(
      waitMarker(185, { tool: "claude", kind: "usage-limit", resetAt: null, label: "a\u202eb\nc" }),
    ).toBe("yaawn-wait: 185 claude usage-limit 0 a b c");
    expect(
      waitMarker(185, { tool: "claude", kind: "usage-limit", resetAt: null, label: "l".repeat(300) }),
    ).toBe(`yaawn-wait: 185 claude usage-limit 0 ${"l".repeat(119)}…`);
  });
});

describe("parseWaitMarker", () => {
  it("accepts the built marker of the lane's own issue", () => {
    expect(
      parseWaitMarker("yaawn-wait: 185 claude usage-limit 1800000000000 review-security-c1-1 retry 1", 185),
    ).toEqual({
      tool: "claude",
      kind: "usage-limit",
      resetAt: 1_800_000_000_000,
      label: "review-security-c1-1 retry 1",
    });
  });

  it("reads 0 as no stated reset", () => {
    expect(parseWaitMarker("yaawn-wait: 185 gh outage 0 plan fetch", 185)).toEqual({
      tool: "gh",
      kind: "outage",
      resetAt: null,
      label: "plan fetch",
    });
  });

  it("round-trips a capped label", () => {
    const line = waitMarker(185, { tool: "claude", kind: "usage-limit", resetAt: null, label: "l".repeat(300) });

    expect(parseWaitMarker(line, 185)).toEqual({
      tool: "claude",
      kind: "usage-limit",
      resetAt: null,
      label: `${"l".repeat(119)}…`,
    });
  });

  it.each([
    ["a missing label", "yaawn-wait: 185 claude usage-limit 0"],
    ["an unknown kind", "yaawn-wait: 185 claude rate-limit 0 plan fetch"],
    ["an unknown tool", "yaawn-wait: 185 nosuchagent usage-limit 0 plan fetch"],
    ["a negative reset", "yaawn-wait: 185 claude usage-limit -1 plan fetch"],
    ["a non-integer reset", "yaawn-wait: 185 claude usage-limit 1.5 plan fetch"],
    ["an over-long reset field", "yaawn-wait: 185 claude usage-limit 1234567890123456 plan fetch"],
    ["another issue", "yaawn-wait: 186 claude usage-limit 0 plan fetch"],
    ["an issue with a leading zero", "yaawn-wait: 0185 claude usage-limit 0 plan fetch"],
    ["leading text", "echo yaawn-wait: 185 claude usage-limit 0 plan fetch"],
    ["a label over 120 characters", `yaawn-wait: 185 claude usage-limit 0 ${"l".repeat(121)}`],
  ])("rejects %s", (_case, line) => {
    expect(parseWaitMarker(line, 185)).toBeUndefined();
  });

  it.each(hostileCharacters)("rejects a label with %s", (_case, character) => {
    expect(
      parseWaitMarker(`yaawn-wait: 185 claude usage-limit 0 plan${character}fetch`, 185),
    ).toBeUndefined();
  });
});

describe("waitLine", () => {
  const now = new Date("2026-06-11T12:00:00Z").getTime();
  // 2026-06-11T14:32:00Z
  const resetAt = new Date("2026-06-11T14:32:00Z").getTime();

  it("names the pause, the usage limit, and the resume time with the remaining wait", () => {
    expect(
      waitLine(185, { tool: "claude", kind: "usage-limit", resetAt, label: "review-security-c1-1" }, now),
    ).toBe(
      "#185 review-security-c1-1 paused — hit claude's usage limit, resumes at 2026-06-11T14:32:00.000Z (in 2h 32m), then runs again",
    );
  });

  it("rounds the remaining wait to minutes, hours, and seconds", () => {
    expect(waitLine(185, { tool: "claude", kind: "usage-limit", resetAt: now + 45 * 60_000, label: "s" }, now)).toContain("(in 45m)");
    expect(waitLine(185, { tool: "claude", kind: "usage-limit", resetAt: now + 2 * 60 * 60_000, label: "s" }, now)).toContain("(in 2h)");
    expect(waitLine(185, { tool: "claude", kind: "usage-limit", resetAt: now + 30_000, label: "s" }, now)).toContain("(in 30s)");
  });

  it("waits without a resume time when no reset was stated", () => {
    expect(waitLine(185, { tool: "claude", kind: "usage-limit", resetAt: null, label: "implement" }, now)).toBe(
      "#185 implement paused — hit claude's usage limit — waiting, then runs again",
    );
  });

  it("names an outage without a resume time", () => {
    expect(waitLine(185, { tool: "codex", kind: "outage", resetAt: null, label: "verify-fix-1" }, now)).toBe(
      "#185 verify-fix-1 paused — hit a codex outage — waiting, then runs again",
    );
  });
});
