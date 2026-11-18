import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type LaneRun, commitLaneMetrics, laneScriptPath } from "./parallel.js";
import { committedFiles, head, initGitRepo, lastMessage, warnings } from "./temp-git.fixture.js";

describe("laneScriptPath", () => {
  it("resolves the lane's orchestrator script inside its own worktree", () => {
    expect(laneScriptPath("/repo/yaawn-96-lane")).toBe(
      "/repo/yaawn-96-lane/.yaawn/skills/yaawn-implement-plan/scripts/overnight.ts",
    );
  });

  it("returns an absolute path even when the worktree path is relative", () => {
    const resolved = laneScriptPath("yaawn-96-lane");

    expect(path.isAbsolute(resolved)).toBe(true);
    expect(resolved).toBe(
      path.resolve(
        "yaawn-96-lane/.yaawn/skills/yaawn-implement-plan/scripts/overnight.ts",
      ),
    );
  });
});

describe("commitLaneMetrics", () => {
  let dir: string;
  let mainCopy: string;

  const initRepo = (repo: string): void => initGitRepo(repo, { "notes.md": "notes\n" });

  const writeRunLine = (repo: string, issue: number): void => {
    const runs = path.join(repo, ".yaawn", "metrics", "runs");
    mkdirSync(runs, { recursive: true });
    writeFileSync(path.join(runs, `yaawn-${issue}.jsonl`), `{"step":"implement"}\n`);
  };

  const laneRun = (issue: number, worktree: string): LaneRun => ({
    lane: { issue, targets: [], title: `Issue ${issue}`, labels: [] },
    agent: "copilot",
    debug: false,
    worktree,
    branch: `yaawn/${issue}`,
    state: "done",
    stage: "verify",
    tail: [],
    result: "",
    startedAt: null,
  });

  beforeEach(() => {
    dir = realpathSync(mkdtempSync(path.join(tmpdir(), "yaawn-parallel-")));
    mainCopy = path.join(dir, "main");
    initRepo(mainCopy);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });

  it("commits each lane's run line as an implement commit in the lane's own worktree", () => {
    const first = path.join(dir, "yaawn-115-lane");
    const second = path.join(dir, "yaawn-116-lane");
    initRepo(first);
    initRepo(second);
    writeRunLine(first, 115);
    writeRunLine(second, 116);

    commitLaneMetrics([laneRun(115, first), laneRun(116, second)], () => mainCopy);

    expect(lastMessage(first)).toBe("chore(yaawn): record implement usage for #115\n\nrefs #115");
    expect(committedFiles(first)).toBe(".yaawn/metrics/runs/yaawn-115.jsonl");
    expect(lastMessage(second)).toBe("chore(yaawn): record implement usage for #116\n\nrefs #116");
    expect(committedFiles(second)).toBe(".yaawn/metrics/runs/yaawn-116.jsonl");
    expect(warnings()).toEqual([]);
  });

  it("skips a lane without a worktree quietly and still commits the other lanes", () => {
    const lane = path.join(dir, "yaawn-115-lane");
    initRepo(lane);
    writeRunLine(lane, 115);

    commitLaneMetrics(
      [laneRun(114, path.join(dir, "yaawn-114-missing")), laneRun(115, lane)],
      () => mainCopy,
    );

    expect(lastMessage(lane)).toBe("chore(yaawn): record implement usage for #115\n\nrefs #115");
    expect(warnings()).toEqual([]);
  });

  it("never commits in the main copy", () => {
    writeRunLine(mainCopy, 115);
    const before = head(mainCopy);

    commitLaneMetrics([laneRun(115, mainCopy)], () => mainCopy);

    expect(head(mainCopy)).toBe(before);
    expect(warnings()).toEqual([]);
  });
});
