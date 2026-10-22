import { describe, it, expect } from "vitest";
import type { LaunchRequest } from "./parallel.js";
import { progressPath, resultPath } from "./targets.js";
import {
  type WaitDependencies,
  RunWaiter,
  countSteps,
  exitCodeRunEnded,
  exitCodeStillRunning,
  exitCodeWaitError,
  laneStatus,
  matchesRun,
  parseWaitRequest,
  progressLine,
  readyLanesFrom,
  waitBoundMs,
} from "./wait.js";

const script = "node /repo/.agents/skills/yaawn-implement-plan/scripts/overnight.ts";
const worktree = "/home/dev/repo/yaawn-57-some-issue";
const porcelain = [
  "worktree /home/dev/repo/main",
  "branch refs/heads/main",
  "",
  `worktree ${worktree}`,
  "branch refs/heads/yaawn/57",
  "",
].join("\n");
const progress = ["- [x] one", "- [x] two", "- [ ] three"].join("\n");

const request = (issues: number[]): LaunchRequest => ({
  issues,
  ready: false,
  maxParallel: null,
});

interface FakeOptions {
  processLists?: string[][];
  files?: Record<string, string>;
  failListing?: boolean;
  worktrees?: string;
}

interface Fake {
  dependencies: WaitDependencies;
  printed: string[];
  elapsed: () => number;
}

function fakeDependencies(options: FakeOptions = {}): Fake {
  const lists = [...(options.processLists ?? [[]])];
  const files = options.files ?? {};
  const printed: string[] = [];
  let clock = 0;
  const dependencies: WaitDependencies = {
    listProcesses: async () => {
      if (options.failListing) throw new Error("ps not found");
      return lists.length > 1 ? (lists.shift() ?? []) : (lists[0] ?? []);
    },
    listWorktrees: async () => options.worktrees ?? porcelain,
    listPlanFiles: () => Object.keys(files).map((file) => file.split("/").pop() ?? ""),
    readFile: (file) => files[file] ?? null,
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
    },
    print: (line) => printed.push(line),
  };
  return { dependencies, printed, elapsed: () => clock };
}

describe("matchesRun", () => {
  it("matches a run of the given issue", () => {
    expect(matchesRun(`${script} run 57`, [57])).toBe(true);
  });

  it("matches an issue that is not the first argument", () => {
    expect(matchesRun(`${script} run 12 57`, [57])).toBe(true);
  });

  it("does not treat the --max-parallel value as an issue", () => {
    expect(matchesRun(`${script} run 12 --max-parallel 57`, [57])).toBe(false);
  });

  it("matches a --ready run for any issue", () => {
    expect(matchesRun(`${script} run --ready`, [57])).toBe(true);
  });

  it("ignores a run of other issues", () => {
    expect(matchesRun(`${script} run 12`, [57])).toBe(false);
  });

  it("ignores unrelated processes naming the issue", () => {
    expect(matchesRun("vim notes-57.md 57", [57])).toBe(false);
  });

  it("ignores the wait command itself", () => {
    expect(matchesRun(`${script} wait 57`, [57])).toBe(false);
  });

  it("ignores a command that only starts with run", () => {
    expect(matchesRun(`${script} running 57`, [57])).toBe(false);
  });
});

describe("parseWaitRequest", () => {
  it("accepts issues like run", () => {
    expect(parseWaitRequest(["57", "--max-parallel", "2"])).toEqual({
      issues: [57],
      ready: false,
      maxParallel: 2,
    });
  });

  it("rejects a non-numeric issue", () => {
    expect(() => parseWaitRequest(["57;rm"])).toThrow("issue must be a positive integer");
  });

  it("rejects a non-numeric --max-parallel value", () => {
    expect(() => parseWaitRequest(["57", "--max-parallel", "x"])).toThrow(
      "--max-parallel must be a positive integer",
    );
  });
});

describe("progress", () => {
  it("counts done and total steps", () => {
    expect(countSteps(progress)).toEqual({ done: 2, total: 3 });
  });

  it("finds no steps in a log without checkboxes", () => {
    expect(countSteps("# log")).toBeNull();
  });

  it("reads the live stage from a running result", () => {
    expect(laneStatus(57, "#57 running — stage review")).toBe("stage review");
  });

  it("reads the stopped stage from a stopped result", () => {
    expect(laneStatus(57, "#57 stopped in fix")).toBe("stopped in fix");
  });

  it("reports a lane without a result as not started", () => {
    expect(laneStatus(57, null)).toBe("not started");
  });

  it("formats a line with steps", () => {
    expect(progressLine(57, "stage implement", { done: 3, total: 7 })).toBe(
      "#57 — stage implement, 3/7 steps done",
    );
  });

  it("formats a line without steps", () => {
    expect(progressLine(57, "stage implement", null)).toBe("#57 — stage implement");
  });
});

describe("readyLanesFrom", () => {
  it("takes the lanes whose result is still running", () => {
    const files: Record<string, string> = {
      [resultPath(57)]: "#57 running — stage implement",
      [resultPath(12)]: "#12 done",
    };

    const lanes = readyLanesFrom(
      ["yaawn-57-overnight-result.md", "yaawn-12-overnight-result.md", "other.md"],
      (file) => files[file] ?? null,
    );

    expect(lanes).toEqual([57]);
  });
});

describe("RunWaiter", () => {
  const running = [`${script} run 57`];
  const liveFiles = {
    [resultPath(57)]: "#57 running — stage implement",
    [`${worktree}/${progressPath(57)}`]: progress,
  };

  it("exits 0 once the run process is gone", async () => {
    const { dependencies } = fakeDependencies({ processLists: [running, []] });

    expect(await new RunWaiter(dependencies).wait(request([57]))).toBe(exitCodeRunEnded);
  });

  it("exits 2 at the 9-minute bound while the run is still alive", async () => {
    const { dependencies } = fakeDependencies({ processLists: [running] });

    expect(await new RunWaiter(dependencies).wait(request([57]))).toBe(
      exitCodeStillRunning,
    );
  });

  it("waits no longer than the 9-minute bound", async () => {
    const fake = fakeDependencies({ processLists: [running] });

    await new RunWaiter(fake.dependencies).wait(request([57]));

    expect(fake.elapsed()).toBe(waitBoundMs);
  });

  it("exits 1 on a listing error instead of reporting the run as ended", async () => {
    const { dependencies } = fakeDependencies({ failListing: true });

    expect(await new RunWaiter(dependencies).wait(request([57]))).toBe(exitCodeWaitError);
  });

  it("prints the reason of a listing error", async () => {
    const fake = fakeDependencies({ failListing: true });

    await new RunWaiter(fake.dependencies).wait(request([57]));

    expect(fake.printed).toEqual(["wait failed: ps not found"]);
  });

  it("prints the stage and steps when the progress log exists", async () => {
    const fake = fakeDependencies({ processLists: [running], files: liveFiles });

    await new RunWaiter(fake.dependencies).wait(request([57]));

    expect(fake.printed).toEqual(["#57 — stage implement, 2/3 steps done"]);
  });

  it("prints the stage only when the progress log is missing", async () => {
    const fake = fakeDependencies({
      processLists: [running],
      files: { [resultPath(57)]: "#57 running — stage implement" },
    });

    await new RunWaiter(fake.dependencies).wait(request([57]));

    expect(fake.printed).toEqual(["#57 — stage implement"]);
  });

  it("prints the stage only when the worktree is missing", async () => {
    const fake = fakeDependencies({
      processLists: [running],
      files: liveFiles,
      worktrees: "worktree /home/dev/repo/main\nbranch refs/heads/main\n",
    });

    await new RunWaiter(fake.dependencies).wait(request([57]));

    expect(fake.printed).toEqual(["#57 — stage implement"]);
  });

  it("resolves --ready lanes from the running result files", async () => {
    const fake = fakeDependencies({
      processLists: [[`${script} run --ready`], []],
      files: liveFiles,
    });

    await new RunWaiter(fake.dependencies).wait({
      issues: [],
      ready: true,
      maxParallel: null,
    });

    expect(fake.printed).toEqual(["#57 — stage implement, 2/3 steps done"]);
  });
});
