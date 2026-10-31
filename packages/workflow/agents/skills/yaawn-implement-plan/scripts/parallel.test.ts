import path from "node:path";
import { describe, expect, it } from "vitest";
import { laneScriptPath } from "./parallel.js";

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
