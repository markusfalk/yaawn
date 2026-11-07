import { describe, it, expect } from "vitest";
import {
  type LaneOutcome,
  STAGES,
  laneStartedLabel,
  parseStageMarker,
  runResultLine,
  runningResult,
  stageMarker,
  stoppedResult,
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

describe("runningResult", () => {
  it("names the issue and the stage it runs", () => {
    expect(runningResult(51, "review")).toBe("#51 running — stage review");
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
