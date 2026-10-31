import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  laneScriptPath,
  parseLaunchRequest,
  splitDebugFlag,
} from "./parallel.js";

describe("laneScriptPath", () => {
  it("resolves the lane's orchestrator script inside its own worktree", () => {
    expect(laneScriptPath("/repo/yaawn-96-lane")).toBe(
      "/repo/yaawn-96-lane/.agents/skills/yaawn-implement-plan/scripts/overnight.ts",
    );
  });

  it("returns an absolute path even when the worktree path is relative", () => {
    const resolved = laneScriptPath("yaawn-96-lane");

    expect(path.isAbsolute(resolved)).toBe(true);
    expect(resolved).toBe(
      path.resolve(
        "yaawn-96-lane/.agents/skills/yaawn-implement-plan/scripts/overnight.ts",
      ),
    );
  });
});

describe("parseLaunchRequest", () => {
  it("defaults --debug to false", () => {
    expect(parseLaunchRequest(["96"])).toEqual({
      issues: [96],
      ready: false,
      maxParallel: null,
      debug: false,
    });
  });

  it("parses --debug alongside issue numbers", () => {
    expect(parseLaunchRequest(["96", "--debug", "97"])).toEqual({
      issues: [96, 97],
      ready: false,
      maxParallel: null,
      debug: true,
    });
  });

  it("parses --debug with --ready and --max-parallel", () => {
    expect(
      parseLaunchRequest(["--ready", "--debug", "--max-parallel", "2"]),
    ).toEqual({
      issues: [],
      ready: true,
      maxParallel: 2,
      debug: true,
    });
  });

  it("still rejects an unknown flag", () => {
    expect(() => parseLaunchRequest(["96", "--verbose"])).toThrow(
      'unexpected flag "--verbose"',
    );
  });
});

describe("splitDebugFlag", () => {
  it("extracts --debug and keeps the remaining arguments", () => {
    expect(splitDebugFlag(["96", "--debug"])).toEqual({
      debug: true,
      rest: ["96"],
    });
  });

  it("passes arguments through when --debug is absent", () => {
    expect(splitDebugFlag(["96"])).toEqual({ debug: false, rest: ["96"] });
  });

  it("rejects a second --debug", () => {
    expect(() => splitDebugFlag(["--debug", "96", "--debug"])).toThrow(
      "--debug given more than once",
    );
  });
});
