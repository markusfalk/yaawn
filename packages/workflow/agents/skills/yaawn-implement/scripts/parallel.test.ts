import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type LaneRun,
  closeLanes,
  commitLaneMetrics,
  finishLane,
  laneProcessArgs,
  laneScriptPath,
  moveLaneStateLabel,
  stopRun,
} from "./parallel.js";
import { saveLaneResult } from "./lane-results.js";
import { type RunMetric, issueMetricsLogPath } from "./metrics.js";
import { resultPath } from "./targets.js";
import {
  committedFiles,
  gitIn,
  head,
  initGitRepo,
  initRemote,
  lastMessage,
  pushedHead,
  rejectPushes,
  warnings,
} from "./temp-git.fixture.js";
import { fakeIssue } from "../../../lib/yaawn-gh.fixture.js";
import { stageAgentsProject } from "./stage-agents.fixture.js";

const { ghMock } = vi.hoisted(() => ({
  ghMock: vi.fn(),
}));

vi.mock("../../../lib/yaawn-gh.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../lib/yaawn-gh.js")>()),
  gh: ghMock,
}));

describe("laneScriptPath", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("resolves the lane's orchestrator script inside its own worktree", () => {
    expect(laneScriptPath("/repo/yaawn-96-lane")).toBe(
      "/repo/yaawn-96-lane/.yaawn/skills/yaawn-implement/scripts/overnight.ts",
    );
  });

  it("returns an absolute path even when the worktree path is relative", () => {
    vi.spyOn(process, "cwd").mockReturnValue("/repo");

    expect(laneScriptPath("yaawn-96-lane")).toBe(
      "/repo/yaawn-96-lane/.yaawn/skills/yaawn-implement/scripts/overnight.ts",
    );
  });
});

const laneRun = (
  issue: number,
  worktree: string,
  overrides: Partial<Pick<LaneRun, "debug" | "state" | "stage">> = {},
): LaneRun => ({
  lane: { issue, targets: [], title: `Issue ${issue}`, labels: [] },
  agent: "copilot",
  debug: false,
  worktree,
  branch: `yaawn/${issue}-issue-${issue}`,
  state: "done",
  stage: "verify",
  tail: [],
  result: "",
  startedAt: null,
  ...overrides,
});

const failedLane = (issue: number, worktree: string): LaneRun =>
  laneRun(issue, worktree, { state: "failed" });

describe("laneProcessArgs", () => {
  it("starts the lane without --agent: each stage reads its own saved agent", () => {
    const run = laneRun(115, "/repo/yaawn-115-lane", {
      debug: true,
      state: "started",
      stage: "started",
    });

    expect(laneProcessArgs(run)).toEqual([
      "tsx",
      "/repo/yaawn-115-lane/.yaawn/skills/yaawn-implement/scripts/overnight.ts",
      "lane",
      "115",
      "--debug",
    ]);
  });
});

describe("commitLaneMetrics", () => {
  let dir: string;
  let mainCopy: string;

  const initRepo = (repo: string): void => initGitRepo(repo, { "notes.md": "notes\n" });

  const initLane = (repo: string): void => {
    initRepo(repo);
    initRemote(repo);
  };

  const writeRunLine = (repo: string, issue: number): void => {
    const runs = path.join(repo, ".yaawn", "metrics", "runs");
    mkdirSync(runs, { recursive: true });
    writeFileSync(path.join(runs, `yaawn-${issue}.jsonl`), `{"step":"implement"}\n`);
  };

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

  it("commits each lane's run line as an implement commit in the lane's own worktree and pushes it", () => {
    const first = path.join(dir, "yaawn-115-lane");
    const second = path.join(dir, "yaawn-116-lane");
    initLane(first);
    initLane(second);
    writeRunLine(first, 115);
    writeRunLine(second, 116);

    commitLaneMetrics([failedLane(115, first), failedLane(116, second)], () => mainCopy);

    expect(lastMessage(first)).toBe("chore(yaawn): record implement usage for #115\n\nrefs #115");
    expect(committedFiles(first)).toBe(".yaawn/metrics/runs/yaawn-115.jsonl");
    expect(lastMessage(second)).toBe("chore(yaawn): record implement usage for #116\n\nrefs #116");
    expect(committedFiles(second)).toBe(".yaawn/metrics/runs/yaawn-116.jsonl");
    expect(pushedHead(first)).toBe(head(first));
    expect(pushedHead(second)).toBe(head(second));
    expect(warnings()).toEqual([]);
  });

  it("keeps a failed lane's metrics local and warns once when its agent committed its code", () => {
    const lane = path.join(dir, "yaawn-115-lane");
    initLane(lane);
    const remoteBefore = pushedHead(lane);
    writeFileSync(path.join(lane, "notes.md"), "the failed lane's code\n");
    gitIn(lane, ["commit", "-q", "-am", "the failed lane's code"]);
    writeRunLine(lane, 115);

    commitLaneMetrics([failedLane(115, lane)], () => mainCopy);

    expect(lastMessage(lane)).toBe("chore(yaawn): record implement usage for #115\n\nrefs #115");
    expect(pushedHead(lane)).toBe(remoteBefore);
    expect(warnings()).toEqual([
      "metrics-commit: auto-push skipped (unpushed commits outside the metrics folder; metrics kept locally)",
    ]);
  });

  it("skips a lane without a worktree quietly and still commits the other lanes", () => {
    const lane = path.join(dir, "yaawn-115-lane");
    initLane(lane);
    writeRunLine(lane, 115);

    commitLaneMetrics(
      [failedLane(114, path.join(dir, "yaawn-114-missing")), failedLane(115, lane)],
      () => mainCopy,
    );

    expect(lastMessage(lane)).toBe("chore(yaawn): record implement usage for #115\n\nrefs #115");
    expect(warnings()).toEqual([]);
  });

  it("never commits in the main copy", () => {
    writeRunLine(mainCopy, 115);
    const before = head(mainCopy);

    commitLaneMetrics([failedLane(115, mainCopy)], () => mainCopy);

    expect(head(mainCopy)).toBe(before);
    expect(warnings()).toEqual([]);
  });
});

describe("closing the lanes at the end of a run", () => {
  let dir: string;
  let mainCopy: string;

  const branchOf = (issue: number): string => `yaawn/${issue}-issue-${issue}`;

  // An issue worktree of the main copy whose branch was never pushed.
  const laneWorktree = (issue: number): string => {
    const worktree = path.join(dir, `yaawn-${issue}-lane`);
    gitIn(mainCopy, ["worktree", "add", "-q", "-b", branchOf(issue), worktree]);
    return worktree;
  };

  const writeLaneWork = (worktree: string, issue: number): void => {
    writeFileSync(path.join(worktree, "code.ts"), "export const work = 1;\n");
    const runs = path.join(worktree, ".yaawn", "metrics", "runs");
    mkdirSync(runs, { recursive: true });
    writeFileSync(path.join(runs, `yaawn-${issue}.jsonl`), `{"step":"implement"}\n`);
  };

  const remoteHead = (issue: number): string =>
    gitIn(`${mainCopy}.git`, ["for-each-ref", "--format=%(objectname)", `refs/heads/${branchOf(issue)}`]).trim();

  const shortHead = (worktree: string): string =>
    gitIn(worktree, ["rev-parse", "--short", "HEAD"]).trim();

  const uncommitted = (worktree: string): string[] =>
    gitIn(worktree, ["status", "--porcelain", "--untracked-files=all"])
      .split("\n")
      .filter(Boolean);

  const untracked = (worktree: string): string[] =>
    uncommitted(worktree)
      .filter((line) => line.startsWith("??"))
      .map((line) => line.slice(3));

  const readResult = (worktree: string, issue: number): string =>
    readFileSync(path.join(worktree, resultPath(issue)), "utf-8");

  const pushedResult = (issue: number): string =>
    gitIn(`${mainCopy}.git`, ["show", `refs/heads/${branchOf(issue)}:${resultPath(issue)}`]);

  // A done lane as the run leaves it before closing: its work and its result
  // file written, nothing committed yet.
  const savedDoneLane = (issue: number, worktree: string): LaneRun => {
    writeLaneWork(worktree, issue);
    const run = { ...laneRun(issue, worktree), result: `lane ${issue} result` };
    saveLaneResult(run);
    return run;
  };

  // The worktree's hooks live in the main copy (core.hooksPath).
  const failingPreCommitHook = (message: string): void => {
    const hook = path.join(mainCopy, ".git", "hooks", "pre-commit");
    writeFileSync(hook, `#!/bin/sh\necho '${message}' >&2\nexit 1\n`);
    chmodSync(hook, 0o755);
  };

  beforeEach(() => {
    dir = realpathSync(mkdtempSync(path.join(tmpdir(), "yaawn-parallel-close-")));
    mainCopy = path.join(dir, "main");
    initGitRepo(mainCopy, { "notes.md": "notes\n" });
    initRemote(mainCopy);
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });

  it("commits a done lane's code as its implement step and pushes the issue branch", () => {
    const worktree = laneWorktree(115);
    writeLaneWork(worktree, 115);

    closeLanes([laneRun(115, worktree)], () => mainCopy);

    expect(remoteHead(115)).toBe(head(worktree));
    expect(gitIn(worktree, ["log", "-1", "--format=%s"]).trim()).toBe("chore(yaawn): implement step for #115");
    expect(committedFiles(worktree).split("\n").sort()).toEqual([
      ".yaawn/metrics/runs/yaawn-115.jsonl",
      ".yaawn/plans/yaawn-115-overnight-result.md",
      "code.ts",
    ]);
  });

  it("appends the step-push line to the done lane's saved result and its printed block", () => {
    const worktree = laneWorktree(115);
    writeLaneWork(worktree, 115);
    const run = { ...laneRun(115, worktree), result: "lane 115 result" };

    closeLanes([run], () => mainCopy);

    const line = `step-push: pushed implement for #115 to ${branchOf(115)}`;
    expect([run.result, readResult(worktree, 115)]).toEqual([
      `lane 115 result\n\n${line}`,
      `lane 115 result\n\n${line}\n`,
    ]);
  });

  it("leaves no uncommitted change in a done lane's worktree once it is pushed", () => {
    const worktree = laneWorktree(115);
    const run = savedDoneLane(115, worktree);

    closeLanes([run], () => mainCopy);

    expect(uncommitted(worktree)).toEqual([]);
  });

  it("pushes the done lane's result with the line that names where it was pushed", () => {
    const worktree = laneWorktree(115);
    const run = savedDoneLane(115, worktree);

    closeLanes([run], () => mainCopy);

    expect(pushedResult(115)).toBe(
      `lane 115 result\n\nstep-push: pushed implement for #115 to ${branchOf(115)}\n`,
    );
  });

  it("rewrites the push line of a done lane whose push failed to its cause", () => {
    const worktree = laneWorktree(115);
    const run = savedDoneLane(115, worktree);
    rejectPushes(mainCopy, "remote says no");

    closeLanes([run], () => mainCopy);

    expect(run.result).toBe(
      `lane 115 result\n\nstep-push: not pushed — push failed: remote: remote says no (commit ${shortHead(worktree)} kept locally); changes kept in ${worktree}`,
    );
  });

  it("leaves only the rewritten result uncommitted when a done lane's push failed", () => {
    const worktree = laneWorktree(115);
    const run = savedDoneLane(115, worktree);
    rejectPushes(mainCopy, "remote says no");

    closeLanes([run], () => mainCopy);

    expect(uncommitted(worktree)).toEqual([` M ${resultPath(115)}`]);
  });

  it("names the failed commit of a done lane in its result and leaves all its changes uncommitted", () => {
    const worktree = laneWorktree(115);
    const run = savedDoneLane(115, worktree);
    failingPreCommitHook("the hook says no");

    closeLanes([run], () => mainCopy);

    expect([run.result, readResult(worktree, 115), uncommitted(worktree)]).toEqual([
      `lane 115 result\n\nstep-push: not pushed — commit failed: the hook says no; changes kept in ${worktree}`,
      `lane 115 result\n\nstep-push: not pushed — commit failed: the hook says no; changes kept in ${worktree}\n`,
      ["A  .yaawn/metrics/runs/yaawn-115.jsonl", `AM ${resultPath(115)}`, "A  code.ts"],
    ]);
  });

  it("adds one failure line to a done lane whose push a guard refused before any commit", () => {
    const worktree = path.join(dir, "yaawn-115-lane");
    gitIn(mainCopy, ["worktree", "add", "-q", "--detach", worktree]);
    const run = savedDoneLane(115, worktree);

    closeLanes([run], () => mainCopy);

    expect(readResult(worktree, 115)).toBe(
      `lane 115 result\n\nstep-push: not pushed — HEAD is detached; changes kept in ${worktree}\n`,
    );
  });

  it("keeps the push line and a clean worktree when the branch already holds the lane's result", () => {
    const worktree = laneWorktree(115);
    const run = savedDoneLane(115, worktree);
    closeLanes([run], () => mainCopy);
    const pushed = head(worktree);
    run.result = "lane 115 result";

    closeLanes([run], () => mainCopy);

    expect([run.result, remoteHead(115), uncommitted(worktree)]).toEqual([
      `lane 115 result\n\nstep-push: pushed implement for #115 to ${branchOf(115)}`,
      pushed,
      [],
    ]);
  });

  it("keeps a failed lane's code uncommitted and commits only its metrics", () => {
    const worktree = laneWorktree(116);
    writeLaneWork(worktree, 116);

    closeLanes([failedLane(116, worktree)], () => mainCopy);

    expect(lastMessage(worktree)).toBe("chore(yaawn): record implement usage for #116\n\nrefs #116");
    expect(committedFiles(worktree)).toBe(".yaawn/metrics/runs/yaawn-116.jsonl");
    expect(untracked(worktree)).toEqual(["code.ts"]);
  });

  it("pushes the done lanes on the stop path", () => {
    const done = laneWorktree(115);
    const running = laneWorktree(116);
    writeLaneWork(done, 115);
    writeLaneWork(running, 116);

    stopRun([laneRun(115, done), laneRun(116, running, { state: "started", stage: "implement" })], () => mainCopy);

    expect(remoteHead(115)).toBe(head(done));
    expect(gitIn(done, ["log", "-1", "--format=%s"]).trim()).toBe("chore(yaawn): implement step for #115");
  });

  it("commits only the metrics of a lane the stop path stops", () => {
    const running = laneWorktree(116);
    writeLaneWork(running, 116);
    const run = laneRun(116, running, { state: "started", stage: "implement" });

    stopRun([run], () => mainCopy);

    expect(run.state).toBe("stopped");
    expect(committedFiles(running)).toBe(".yaawn/metrics/runs/yaawn-116.jsonl");
    expect(untracked(running)).toEqual([resultPath(116), "code.ts"]);
  });
});

describe("finishLane: the run line of a lane that died", () => {
  let scratch: string;
  let worktree: string;
  let previousCwd: string;

  // The parent runs in the main copy, whose settings assign codex to every stage.
  beforeEach(() => {
    previousCwd = process.cwd();
    scratch = realpathSync(mkdtempSync(path.join(tmpdir(), "yaawn-parallel-finish-")));
    const project = stageAgentsProject(scratch, "codex");
    worktree = project.laneWorktree;
    process.chdir(project.mainCopy);
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.chdir(previousCwd);
    rmSync(scratch, { recursive: true, force: true });
  });

  it("writes the cause of the To-unblock line the parent added, the last stage and its settings agent", () => {
    const run = laneRun(171, worktree, { state: "started", stage: "fix" });

    finishLane(run, 1);

    const line = JSON.parse(
      readFileSync(path.join(worktree, issueMetricsLogPath(171)), "utf-8").trim(),
    ) as RunMetric;
    expect(run.result.split("\n").at(-1)).toMatch(/^\*\*To unblock:\*\*/);
    expect({ state: line.state, cause: line.cause, stage: line.stage, stageAgent: line.stageAgent }).toEqual({
      state: "failed",
      cause: "unknown",
      stage: "fix",
      stageAgent: "codex",
    });
  });
});

describe("moveLaneStateLabel", () => {
  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    ghMock.mockReset();
    vi.restoreAllMocks();
  });

  it("moves the issue of a done lane to To Be Verified", async () => {
    const labels = fakeIssue(ghMock, ["Yaawn: Story", "Yaawn: To Be Implemented"]);

    await moveLaneStateLabel(laneRun(115, "/repo/yaawn-115-lane", { state: "done" }));

    expect(labels).toEqual(["Yaawn: Story", "Yaawn: To Be Verified"]);
  });

  it("moves the prototype issue of a done lane to To Be Extracted", async () => {
    const labels = fakeIssue(ghMock, ["Yaawn: Prototype", "Yaawn: To Be Implemented"]);

    await moveLaneStateLabel(laneRun(115, "/repo/yaawn-115-lane", { state: "done" }));

    expect(labels).toEqual(["Yaawn: Prototype", "Yaawn: To Be Extracted"]);
  });

  it("keeps To Be Implemented on the issue of a failed lane", async () => {
    const labels = fakeIssue(ghMock, ["Yaawn: Story", "Yaawn: To Be Implemented"]);

    await moveLaneStateLabel(laneRun(115, "/repo/yaawn-115-lane", { state: "failed" }));

    expect(labels).toEqual(["Yaawn: Story", "Yaawn: To Be Implemented"]);
  });

  it("never calls GitHub for a stopped lane", async () => {
    fakeIssue(ghMock, ["Yaawn: Story", "Yaawn: To Be Implemented"]);

    await moveLaneStateLabel(laneRun(115, "/repo/yaawn-115-lane", { state: "stopped" }));

    expect(ghMock).not.toHaveBeenCalled();
  });

  it("warns and keeps going when the label cannot be moved", async () => {
    const printed: string[] = [];
    vi.spyOn(console, "log").mockImplementation((line: string) => void printed.push(line));
    ghMock.mockRejectedValue(new Error("gh: HTTP 502\nretry later"));

    await moveLaneStateLabel(laneRun(115, "/repo/yaawn-115-lane", { state: "done" }));

    expect(printed).toContain(
      "WARN state label not moved — gh: HTTP 502; rerun: npx tsx .yaawn/skills/yaawn-implement/scripts/state-label.ts 115 implement",
    );
  });

  it("adds a failed move's warning and rerun command to the done lane's result", async () => {
    ghMock.mockRejectedValue(new Error("gh: HTTP 502\nretry later"));
    const run = { ...laneRun(115, "/repo/yaawn-115-lane", { state: "done" }), result: "#115 done" };

    await moveLaneStateLabel(run);

    expect(run.result).toBe(
      "#115 done\n\nWARN state label not moved — gh: HTTP 502; rerun: npx tsx .yaawn/skills/yaawn-implement/scripts/state-label.ts 115 implement",
    );
    expect(run.state).toBe("done");
  });

  it("leaves the result of a done lane unchanged once the label moved", async () => {
    fakeIssue(ghMock, ["Yaawn: Story", "Yaawn: To Be Implemented"]);
    const run = { ...laneRun(115, "/repo/yaawn-115-lane", { state: "done" }), result: "#115 done" };

    await moveLaneStateLabel(run);

    expect(run.result).toBe("#115 done");
  });
});
