import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { once } from "node:events";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type LaneRun,
  closeLanes,
  commitLaneMetrics,
  finishLane,
  laneProcessArgs,
  laneScriptPath,
  moveLaneStateLabel,
  runLane,
  runPool,
  stopRun,
  updateBeforeLaunch,
  watchStages,
} from "./parallel.js";
import { saveLaneResult } from "./lane-results.js";
import { type LaneUpdate, laneUpdateArgs, laneUpdateLines } from "./lane-update.js";
import { type ConflictSettler, type IssueFacts, ensureIssueWorktree, runIssueWorktree } from "./issue-worktree.js";
import { type RunMetric, issueMetricsLogPath } from "./metrics.js";
import { laneResultPath, resultPath } from "./targets.js";
import * as bare from "../../../lib/yaawn-bare-layout.fixture.js";
import type { ConflictResolver } from "../../../lib/yaawn-worktree-update.js";
import { laneWorktreeAndBranch } from "../../../lib/yaawn-worktrees.js";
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
  mainLines: [],
  ...overrides,
});

const failedLane = (issue: number, worktree: string): LaneRun =>
  laneRun(issue, worktree, { state: "failed" });

describe("watchStages: the progress line of a lane's stage and review turn", () => {
  const missingWorktree = "/nonexistent/yaawn-51-lane";
  let log: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    log = vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const startedLane = (): LaneRun =>
    laneRun(51, missingWorktree, { state: "started", stage: "started" });

  // Feeds <lines> as the lane's output and waits until all are read.
  async function laneOutput(run: LaneRun, lines: string[]): Promise<void> {
    const stream = new PassThrough();
    watchStages(run, stream);
    const ended = once(stream, "end");
    stream.end(lines.map((line) => `${line}\n`).join(""));
    await ended;
  }

  it("names the perspective and the cycle of the review turn", async () => {
    await laneOutput(startedLane(), [
      "yaawn-stage: 51 review",
      "yaawn-review-turn: 51 security 1 2",
    ]);

    expect(log).toHaveBeenLastCalledWith("#51 review — Security & privacy (cycle 1 of 2)");
  });

  it("names the perspective and the cycle of the fix turn", async () => {
    await laneOutput(startedLane(), [
      "yaawn-stage: 51 fix",
      "yaawn-review-turn: 51 correctness 2 3",
    ]);

    expect(log).toHaveBeenLastCalledWith("#51 fix — Correctness & robustness (cycle 2 of 3)");
  });

  it("shows the plain stage for a lane that prints no turn marker", async () => {
    await laneOutput(startedLane(), ["yaawn-stage: 51 review"]);

    expect(log).toHaveBeenLastCalledWith("#51 review");
  });

  it("shows the turn in the live result", async () => {
    const run = startedLane();

    await laneOutput(run, ["yaawn-stage: 51 review", "yaawn-review-turn: 51 security 1 2"]);

    expect(run.result.split("\n")[0]).toBe(
      "#51 running — stage review — Security & privacy (cycle 1 of 2)",
    );
  });

  it("drops the turn when the next stage starts", async () => {
    const run = startedLane();

    await laneOutput(run, [
      "yaawn-stage: 51 review",
      "yaawn-review-turn: 51 security 1 2",
      "yaawn-stage: 51 verify",
    ]);

    expect(run.result.split("\n")[0]).toBe("#51 running — stage verify");
  });

  it("ignores a turn marker outside the review and fix stages", async () => {
    await laneOutput(startedLane(), [
      "yaawn-stage: 51 implement",
      "yaawn-review-turn: 51 security 1 2",
    ]);

    expect(log.mock.calls).toEqual([["#51 implement"]]);
  });

  it("ignores a turn marker of another issue", async () => {
    await laneOutput(startedLane(), [
      "yaawn-stage: 51 review",
      "yaawn-review-turn: 52 security 1 2",
    ]);

    expect(log.mock.calls).toEqual([["#51 review"]]);
  });
});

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

  it("never commits the metrics of a lane whose killed update left its worktree not restored", () => {
    const lane = path.join(dir, "yaawn-115-lane");
    initLane(lane);
    writeRunLine(lane, 115);
    const before = head(lane);

    commitLaneMetrics([{ ...failedLane(115, lane), worktreeNotRestored: true }], () => mainCopy);

    expect(head(lane)).toBe(before);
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

describe("laneUpdateArgs", () => {
  it("runs the main copy's issue-worktree.ts unattended for the lane's issue", () => {
    expect(laneUpdateArgs(170, "/repo/main")).toEqual([
      "tsx",
      "/repo/main/.yaawn/skills/yaawn-implement/scripts/issue-worktree.ts",
      "170",
      "--update",
      "--step",
      "implement",
      "--unattended",
    ]);
  });
});

const behind = "the run brings main in again before verification";

describe("laneUpdateLines", () => {
  it("keeps only the main lines of the lane-start update", () => {
    const update: LaneUpdate = {
      code: 0,
      stdout: "worktree: /repo/yaawn-170-lane\nmain: README.md — kept both lines\nnoise\n",
      stderr: "",
    };

    expect(laneUpdateLines(update)).toEqual(["main: README.md — kept both lines"]);
  });

  it("strips control characters from a main line", () => {
    const update: LaneUpdate = { code: 0, stdout: "main: README.md — kept\u0007both\n", stderr: "" };

    expect(laneUpdateLines(update)).toEqual(["main: README.md — kept both"]);
  });

  it("caps a long main line at 500 characters", () => {
    const update: LaneUpdate = { code: 0, stdout: `main: ${"x".repeat(2000)}\n`, stderr: "" };

    expect(laneUpdateLines(update)[0]).toHaveLength(500);
  });

  it("adds a still-behind line with the FAIL reason when the update failed without one", () => {
    const update: LaneUpdate = {
      code: 1,
      stdout: "FAIL gh: not logged in\n",
      stderr: "",
    };

    expect(laneUpdateLines(update)).toEqual([
      `main: still behind main — gh: not logged in; ${behind}`,
    ]);
  });

  it("adds a still-behind line naming why the update could not start", () => {
    const update: LaneUpdate = { code: null, stdout: "", stderr: "", failure: "spawn npx ENOENT" };

    expect(laneUpdateLines(update)).toEqual([
      `main: still behind main — spawn npx ENOENT; ${behind}`,
    ]);
  });

  const settledLines = (count: number): string =>
    Array.from({ length: count }, (_, index) => `main: file-${index}.md — kept both lines\n`).join("");

  it("lists at most 50 settled files and one line for the rest", () => {
    const update: LaneUpdate = { code: 0, stdout: settledLines(60), stderr: "" };

    expect(laneUpdateLines(update)).toHaveLength(51);
  });

  it("counts the settled files past the cap in a line of their own", () => {
    const update: LaneUpdate = { code: 0, stdout: settledLines(60), stderr: "" };

    expect(laneUpdateLines(update).at(-1)).toBe(
      "main: … 10 more settled files not listed — the merge commit lists every settled file",
    );
  });

  it("adds no count line when every settled file is listed", () => {
    const update: LaneUpdate = { code: 0, stdout: settledLines(50), stderr: "" };

    expect(laneUpdateLines(update)).toHaveLength(50);
  });

  it("says so when the update's output was cut", () => {
    const update: LaneUpdate = { code: 0, stdout: settledLines(2), stderr: "", stdoutCut: true };

    expect(laneUpdateLines(update).at(-1)).toBe(
      "main: … more settled files not listed — the update's output passed 64 KiB; the merge commit lists every settled file",
    );
  });

  it("counts the settled files past the cap as a lower bound when the output was cut too", () => {
    const update: LaneUpdate = { code: 0, stdout: settledLines(55), stderr: "", stdoutCut: true };

    expect(laneUpdateLines(update).at(-1)).toBe(
      "main: … at least 5 more settled files not listed — the update's output passed 64 KiB; the merge commit lists every settled file",
    );
  });

  it("adds no second still-behind line when the update printed one", () => {
    const line = `main: still behind origin/main — clash in README.md: conflict markers left in README.md; ${behind}`;
    const update: LaneUpdate = { code: 2, stdout: `worktree: /w\n${line}\n`, stderr: "" };

    expect(laneUpdateLines(update)).toEqual([line]);
  });
});

// Each test builds a bare remote, lane worktrees and merges with real git:
// seconds per test alone, more under the load of the whole suite.
describe("lane start", { timeout: 30_000 }, () => {
  const titles: Record<number, string> = { 170: "Update the worktree", 171: "Second lane" };
  const factsOf = async (issue: number): Promise<IssueFacts> => ({
    title: titles[issue] ?? `Issue ${issue}`,
    labels: [],
  });

  // A settler whose session does nothing, so a clash stays unsettled.
  const idleSettler: ConflictSettler = () => ({
    resolve: async () => {},
    isRunFile: () => false,
  });

  const settlerWith =
    (resolve: ConflictResolver): ConflictSettler =>
    () => ({ resolve, isRunFile: () => false });

  let scratch: string;
  let previousCwd: string;
  let layout: bare.BareLayoutProject;

  beforeEach(() => {
    scratch = realpathSync(mkdtempSync(path.join(tmpdir(), "yaawn-parallel-start-")));
    previousCwd = process.cwd();
    layout = bare.bareLayoutProject(scratch);
    process.chdir(layout.mainCopy);
    fakeIssue(ghMock, ["Yaawn: Story", "Yaawn: To Be Implemented"]);
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    ghMock.mockReset();
    process.chdir(previousCwd);
    rmSync(scratch, { recursive: true, force: true });
  });

  const logged = (): string[] => vi.mocked(console.log).mock.calls.map((call) => String(call[0]));
  const errored = (): string[] => vi.mocked(console.error).mock.calls.map((call) => String(call[0]));

  const contains = (repo: string, commit: string): boolean => {
    try {
      bare.gitIn(repo, ["merge-base", "--is-ancestor", commit, "HEAD"]);
      return true;
    } catch {
      return false;
    }
  };

  // The real unattended update, run in-process; what it prints is its output.
  const inProcessUpdate =
    (settlerOf: ConflictSettler) =>
    async (run: LaneRun): Promise<LaneUpdate> => {
      const [logsBefore, errorsBefore] = [logged().length, errored().length];
      const code = await runIssueWorktree([String(run.lane.issue), "--update", "--step", "implement", "--unattended"], {
        factsOf,
        settlerOf,
      });
      return {
        code,
        stdout: logged().slice(logsBefore).join("\n"),
        stderr: errored().slice(errorsBefore).join("\n"),
      };
    };

  // Records what the worktree holds when the lane starts, then ends done.
  const fakeSession =
    (onStart: (run: LaneRun) => void) =>
    async (run: LaneRun): Promise<number> => {
      onStart(run);
      const file = path.join(run.worktree, laneResultPath(run.lane.issue));
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, "run result: all 1 targets done\n");
      return 0;
    };

  const startingLane = (issue: number): LaneRun => {
    const { path: worktree, branch } = laneWorktreeAndBranch(issue, titles[issue] ?? "", []);
    return {
      ...laneRun(issue, worktree, { state: "started", stage: "started" }),
      lane: { issue, targets: [], title: titles[issue] ?? "", labels: [] },
      branch,
    };
  };

  const launch = (runs: LaneRun[], settlerOf: ConflictSettler, onStart: (run: LaneRun) => void): Promise<void> =>
    runPool(runs, 1, (run) =>
      runLane(run, new Set(), { stopping: false }, {
        updateLane: inProcessUpdate(settlerOf),
        startLane: fakeSession(onStart),
      }),
    );

  // The issue branch and the remote main both change README.md.
  const clashWithMain = (worktree: string): void => {
    bare.commitFile(worktree, "README.md", "own\n");
    bare.commitFile(layout.publisher, "README.md", "main\n");
    bare.gitIn(layout.publisher, ["push", "-q", "origin", "main"]);
  };

  const settling =
    (worktree: string, report: string): ConflictResolver =>
    async (_files, reportPath) => {
      writeFileSync(path.join(worktree, "README.md"), "own\nmain\n");
      writeFileSync(reportPath, report);
    };

  const unsettledLine = `main: still behind origin/main — clash in README.md: conflict markers left in README.md; ${behind}`;

  it("lets a waiting lane's first session see a main that moved after launch", async () => {
    await ensureIssueWorktree(170, factsOf);
    await ensureIssueWorktree(171, factsOf);
    const runs = [startingLane(170), startingLane(171)];
    let latestMain = "";
    const seen: boolean[] = [];

    await launch(runs, idleSettler, (run) => {
      if (run.lane.issue === 170) {
        bare.publishCommit(layout.publisher, "news.md");
        latestMain = bare.head(layout.publisher);
        return;
      }
      seen.push(contains(run.worktree, latestMain));
    });

    expect(seen).toEqual([true]);
  });

  it("starts the lane on its own base when a lane-start clash stays unsettled", async () => {
    const worktree = await ensureIssueWorktree(170, factsOf);
    clashWithMain(worktree);
    const before = bare.head(worktree);
    const startedOn: string[] = [];

    await launch([startingLane(170)], idleSettler, (run) => startedOn.push(bare.head(run.worktree)));

    expect(startedOn).toEqual([before]);
  });

  it("ends the result of a lane whose lane-start clash stayed unsettled with the still-behind line", async () => {
    const worktree = await ensureIssueWorktree(170, factsOf);
    clashWithMain(worktree);
    const run = startingLane(170);

    await launch([run], idleSettler, () => {});

    expect(run.result).toBe(`run result: all 1 targets done\n\n${unsettledLine}`);
  });

  it("ends the result of a lane whose lane-start clash was settled with the settled file's line", async () => {
    const worktree = await ensureIssueWorktree(170, factsOf);
    clashWithMain(worktree);
    const run = startingLane(170);

    await launch([run], settlerWith(settling(worktree, "README.md: kept both lines\n")), () => {});

    expect(run.result).toBe("run result: all 1 targets done\n\nmain: README.md — kept both lines");
  });

  it("never asks to merge main by hand in what it prints or saves", async () => {
    const worktree = await ensureIssueWorktree(170, factsOf);
    clashWithMain(worktree);
    const run = startingLane(170);

    await launch([run], idleSettler, () => {});

    const said = [...logged(), ...errored(), run.result, readFileSync(path.join(worktree, resultPath(170)), "utf-8")];
    expect(said.filter((text) => text.includes("by hand"))).toEqual([]);
  });

  it("keeps the progress log of an earlier run when the lane start merges a moved main", async () => {
    const worktree = await ensureIssueWorktree(170, factsOf);
    const progress = path.join(worktree, ".yaawn", "plans", "yaawn-170-progress.md");
    mkdirSync(path.dirname(progress), { recursive: true });
    writeFileSync(progress, "- [x] Step 1 — done\n- [ ] Step 2 —\n");
    bare.publishCommit(layout.publisher, "news.md");
    const latestMain = bare.head(layout.publisher);
    const atStart: Array<[boolean, string]> = [];

    await launch([startingLane(170)], idleSettler, (run) =>
      atStart.push([contains(run.worktree, latestMain), readFileSync(progress, "utf-8")]),
    );

    expect(atStart).toEqual([[true, "- [x] Step 1 — done\n- [ ] Step 2 —\n"]]);
  });

  describe("pre-launch update", () => {
    const preLaunch = (runs: LaneRun[], settlerOf: ConflictSettler) =>
      updateBeforeLaunch(runs, new Set(), { stopping: false }, inProcessUpdate(settlerOf));

    // Both lanes exist before main moves; only lane 170 changed README.md too.
    const clashInOneOfTwoLanes = async (): Promise<LaneRun[]> => {
      const worktree = await ensureIssueWorktree(170, factsOf);
      await ensureIssueWorktree(171, factsOf);
      clashWithMain(worktree);
      return [startingLane(170), startingLane(171)];
    };

    it("launches only the lane whose update brought main in", async () => {
      const runs = await clashInOneOfTwoLanes();

      const { launched } = await preLaunch(runs, idleSettler);

      expect(launched.map((run) => run.lane.issue)).toEqual([171]);
    });

    it("names the lane it does not launch with its clashing file", async () => {
      const runs = await clashInOneOfTwoLanes();

      const { notLaunched } = await preLaunch(runs, idleSettler);

      expect(notLaunched).toEqual([
        "#170 not launched — clash in README.md: conflict markers left in README.md",
      ]);
    });

    it("keeps the line of a clash it settled for the lane's result", async () => {
      const worktree = await ensureIssueWorktree(170, factsOf);
      clashWithMain(worktree);
      const run = startingLane(170);

      await preLaunch([run], settlerWith(settling(worktree, "README.md: kept both lines\n")));

      expect(run.mainLines).toEqual(["main: README.md — kept both lines"]);
    });

    it("launches a lane without a worktree without updating it first", async () => {
      const update = vi.fn(async (): Promise<LaneUpdate> => ({ code: 0, stdout: "", stderr: "" }));

      const { launched } = await updateBeforeLaunch([startingLane(170)], new Set(), { stopping: false }, update);

      expect({ launched: launched.map((run) => run.lane.issue), updates: update.mock.calls.length }).toEqual({
        launched: [170],
        updates: 0,
      });
    });

    it("starts no further update once a shutdown signal arrived during one", async () => {
      await ensureIssueWorktree(170, factsOf);
      await ensureIssueWorktree(171, factsOf);
      const shutdown = { stopping: false };
      const update = vi.fn(async (): Promise<LaneUpdate> => {
        shutdown.stopping = true;
        return { code: null, stdout: "", stderr: "" };
      });

      await updateBeforeLaunch([startingLane(170), startingLane(171)], new Set(), shutdown, update);

      expect(update.mock.calls.length).toBe(1);
    });

    it("starts no update once the run is already stopping", async () => {
      await ensureIssueWorktree(170, factsOf);
      const update = vi.fn(async (): Promise<LaneUpdate> => ({ code: 0, stdout: "", stderr: "" }));

      await updateBeforeLaunch([startingLane(170)], new Set(), { stopping: true }, update);

      expect(update.mock.calls.length).toBe(0);
    });
  });
});
