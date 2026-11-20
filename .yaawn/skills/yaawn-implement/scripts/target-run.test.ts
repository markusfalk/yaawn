import { type ChildProcess, execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Issue } from "../../../lib/yaawn-issues.js";
import {
  readStepStates,
  suitesPath,
} from "../../../lib/yaawn-verification.js";
import { laneResult as failedLaneResult } from "./lane-results.js";
import type { LaneRun } from "./parallel.js";
import { emptyReviewReport } from "./review-report.js";
import { summaryPath } from "./session-files.js";
import type { SessionHandle } from "./session-specs.js";
import { alreadyDone, run, runInOrder } from "./target-run.js";
import { laneResultPath } from "./targets.js";

// Only the run's system boundaries are faked, at node:child_process: the
// agent CLIs, `which`, the gh CLI and the keep-awake tool. The project's
// modules, git and the verification commands all run for real.
const boundary = vi.hoisted(() => {
  // Acts out one agent session from its prompt; returns its exit code.
  const actOut: (prompt: string) => number = () => 0;
  return {
    actOut,
    issueLabels: [] as string[],
    agentPrompts: [] as string[],
    // The agent binaries `which` finds.
    installed: ["copilot"] as string[],
  };
});

vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  const { EventEmitter } = await import("node:events");
  const { PassThrough } = await import("node:stream");
  const { promisify } = await import("node:util");

  const startedProcess = () =>
    Object.assign(new EventEmitter(), {
      pid: undefined,
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      unref: () => undefined,
    });

  // Stays up for the whole run, like caffeinate -w.
  const keepAwakeProcess = (): ChildProcess => {
    const child = startedProcess();
    setImmediate(() => child.emit("spawn"));
    return child as unknown as ChildProcess;
  };

  const agentProcess = (prompt: string): ChildProcess => {
    const child = startedProcess();
    setImmediate(() => {
      child.emit("spawn");
      const code = boundary.actOut(prompt);
      child.stdout.end();
      child.stderr.end();
      child.emit("exit", code, null);
    });
    return child as unknown as ChildProcess;
  };

  // Fails loudly on any gh call the run is not expected to make.
  const ghIssueView = (args: readonly string[]): string => {
    if (args[0] !== "issue" || args[1] !== "view") {
      throw new Error(`unexpected gh call: gh ${args.join(" ")}`);
    }
    return JSON.stringify({
      number: Number(args[2]),
      title: "t",
      body: "",
      labels: boundary.issueLabels.map((name) => ({ name })),
    });
  };

  const which = (args: readonly string[]): { stdout: string; stderr: string } => {
    if (!boundary.installed.includes(String(args[0]))) {
      throw new Error(`which: ${args[0]} not found`);
    }
    return { stdout: `/usr/bin/${args[0]}\n`, stderr: "" };
  };

  const execFileAsync = promisify(actual.execFile);
  const fakeExecFileAsync = async (
    file: string,
    args: readonly string[],
    options?: object,
  ): Promise<unknown> => {
    if (file === "gh") return { stdout: ghIssueView(args), stderr: "" };
    if (file === "which") return which(args);
    return Reflect.apply(execFileAsync, undefined, [file, args, options]);
  };

  // No real agent CLI ever starts, whichever stage agent is saved.
  const agentBinaries = ["copilot", "claude", "vibe", "codex"];

  return {
    ...actual,
    execFile: Object.assign(actual.execFile.bind(undefined), {
      [promisify.custom]: fakeExecFileAsync,
    }),
    spawn: (command: string, ...rest: unknown[]): ChildProcess => {
      if (command === "caffeinate") return keepAwakeProcess();
      if (!agentBinaries.includes(command)) {
        return Reflect.apply(actual.spawn, undefined, [command, ...rest]);
      }
      const args = rest[0] as string[];
      const prompt = args[args.indexOf("-p") + 1] ?? "";
      boundary.agentPrompts.push(prompt);
      return agentProcess(prompt);
    },
    spawnSync: (command: string, ...rest: unknown[]): unknown =>
      command === "which"
        ? { status: 0 }
        : Reflect.apply(actual.spawnSync, undefined, [command, ...rest]),
  };
});

describe("alreadyDone", () => {
  let dir: string;
  let previousCwd: string;

  const issue = (labels: string[] = []): Issue => ({
    number: 96,
    title: "t",
    body: "",
    labels,
    blockedBy: [],
  });

  const writeProgress = (checked: boolean): void => {
    mkdirSync(".yaawn/plans", { recursive: true });
    writeFileSync(
      ".yaawn/plans/yaawn-96-progress.md",
      checked ? "- [x] Step 1\n" : "- [ ] Step 1\n",
    );
  };

  const writeReviewReport = (report: string): void => {
    mkdirSync(".yaawn/plans", { recursive: true });
    writeFileSync(".yaawn/plans/yaawn-96-review.md", report);
  };

  beforeEach(() => {
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), "yaawn-launch-"));
    process.chdir(dir);
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  it("is false when steps are checked but the review never completed", () => {
    writeProgress(true);

    expect(alreadyDone(issue())).toBe(false);
  });

  it("is true when steps are checked and a valid review report exists", () => {
    writeProgress(true);
    writeReviewReport(emptyReviewReport(96));

    expect(alreadyDone(issue())).toBe(true);
  });

  it("is false when the review report is unparseable", () => {
    writeProgress(true);
    writeReviewReport("no verdict section");

    expect(alreadyDone(issue())).toBe(false);
  });

  it("is true for prototypes with steps checked and no review report", () => {
    writeProgress(true);

    expect(alreadyDone(issue(["Yaawn: Prototype"]))).toBe(true);
  });

  it("is false while a step is unchecked", () => {
    writeProgress(false);

    expect(alreadyDone(issue())).toBe(false);
  });
});

// Every stage runs on the copilot the boundary acts out.
const copilotStages = {
  agents: {
    implement: "copilot",
    summarize: "copilot",
    review: "copilot",
    fix: "copilot",
    verify: "copilot",
  },
};

describe("run", () => {
  const commands = ["true", "echo passing", "exit 0"];
  const recordPath = ".yaawn/plans/yaawn-97-verify-overnight.json";
  const marker = ".yaawn/plans/command-ran";
  const assetsDir = ".yaawn/skills/yaawn-implement/assets";
  // Each stub prompt names its session kind and the file the session writes.
  const promptStubs: Record<string, string> = {
    "session-prompt.md": "implement <target>",
    "summarize-prompt.md": "summarize <target>",
    "review-prompt.md": "review <chunk-report>",
    "fix-prompt.md": "fix <fix-pass>",
    "verify-fix-prompt.md": "verify-fix <verify-verdict>",
  };
  let dir: string;
  let previousCwd: string;

  const git = (args: string[]): void => {
    execFileSync("git", args, { stdio: "ignore" });
  };

  // No hooks and no signing: the user's git config never runs in the test.
  const commitAll = (): void => {
    git(["add", "-A"]);
    git([
      "-c",
      "user.name=yaawn test",
      "-c",
      "user.email=test@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-q",
      "--no-verify",
      "-m",
      "base",
    ]);
  };

  const writeCommands = (list: string[]): void => {
    writeFileSync(
      suitesPath,
      `# Verification commands\n\n${list.map((command) => `- \`${command}\``).join("\n")}\n`,
    );
  };

  const readRecord = (): { outcome: string } =>
    JSON.parse(readFileSync(recordPath, "utf-8")) as { outcome: string };

  // A summary and a clean review: the summarize session writes its summary,
  // the review session an empty report where its prompt says.
  const actLikeAgent = (prompt: string): number => {
    const [kind, file] = prompt.trim().split(" ");
    if (kind === "summarize") writeFileSync(summaryPath(97), "# Summary\n");
    if (kind === "review") writeFileSync(file, emptyReviewReport(97));
    return 0;
  };

  const sessionsOf = (kind: string): string[] =>
    boundary.agentPrompts.filter((prompt) => prompt.startsWith(`${kind} `));

  const saveAgents = (agents: Record<string, string>): void => {
    writeFileSync(".yaawn/yaawn-settings.json", JSON.stringify({ agents }));
  };

  const printedLines = (): string[] =>
    vi.mocked(console.log).mock.calls.map(([line]) => String(line));

  beforeEach(() => {
    boundary.issueLabels = [];
    boundary.agentPrompts = [];
    boundary.actOut = actLikeAgent;
    boundary.installed = ["copilot"];
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), "yaawn-run-"));
    process.chdir(dir);
    // Peak context is read from here, never from the user's own sessions.
    vi.stubEnv("COPILOT_HOME", dir);
    // Signed in through the environment, so no sign-in probe reaches the system.
    vi.stubEnv("COPILOT_GITHUB_TOKEN", "test-token");
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    git(["init", "-q"]);
    mkdirSync(assetsDir, { recursive: true });
    Object.entries(promptStubs).forEach(([name, prompt]) =>
      writeFileSync(`${assetsDir}/${name}`, prompt),
    );
    mkdirSync(".yaawn/plans", { recursive: true });
    writeFileSync(".yaawn/plans/yaawn-97-progress.md", "- [x] Step 1\n");
    writeFileSync(".yaawn/yaawn-settings.json", JSON.stringify(copilotStages));
    commitAll();
    // The implemented change the review covers.
    writeFileSync("feature.txt", "implemented\n");
    writeCommands(commands);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    // stdin is the parent's pipe: the lane must not watch, drain, or close
    // the test runner's own.
    vi.spyOn(process.stdin, "on").mockReturnThis();
    vi.spyOn(process.stdin, "off").mockReturnThis();
    vi.spyOn(process.stdin, "resume").mockReturnThis();
    vi.spyOn(process.stdin, "destroy").mockReturnThis();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  it("runs every verification command after review and records each as passed", async () => {
    const succeeded = await run(97, false);

    const record = JSON.parse(
      readFileSync(".yaawn/plans/yaawn-97-verify-overnight.json", "utf-8"),
    ) as { outcome: string; fingerprint: string; commands: string[] };
    expect(record.outcome).toBe("passed");
    expect(record.fingerprint).toMatch(/^[0-9a-f]{40,64}$/);
    expect(record.commands).toEqual(commands);
    expect([...readStepStates(97).entries()]).toEqual([
      [1, "passed"],
      [2, "passed"],
      [3, "passed"],
    ]);
    expect(succeeded).toBe(true);
  });

  it("relaunches a failed verification without implementing or reviewing again", async () => {
    writeCommands([`touch ${marker}`]);
    expect(await run(97, false)).toBe(true);
    writeFileSync(
      recordPath,
      JSON.stringify({ ...readRecord(), outcome: "failed" }),
    );
    rmSync(marker);
    boundary.agentPrompts = [];

    const succeeded = await run(97, false);

    expect(boundary.agentPrompts).toEqual([]);
    expect(existsSync(marker)).toBe(true);
    expect(readRecord().outcome).toBe("passed");
    expect(succeeded).toBe(true);
  });

  it("relaunches no stage when a passed record still matches the code", async () => {
    writeCommands([`touch ${marker}`]);
    await run(97, false);
    rmSync(marker);

    const succeeded = await run(97, false);

    expect(existsSync(marker)).toBe(false);
    expect(succeeded).toBe(true);
  });

  it("verifies again on relaunch when the code changed after a pass", async () => {
    writeCommands([`touch ${marker}`]);
    await run(97, false);
    rmSync(marker);
    writeFileSync("changed.txt", "edited after the pass\n");
    boundary.agentPrompts = [];

    await run(97, false);

    expect(boundary.agentPrompts).toEqual([]);
    expect(existsSync(marker)).toBe(true);
  });

  it("runs no command and writes no record for a prototype", async () => {
    boundary.issueLabels = ["Yaawn: Prototype"];
    writeCommands([`touch ${marker}`]);

    const succeeded = await run(97, false);

    expect(existsSync(marker)).toBe(false);
    expect(existsSync(recordPath)).toBe(false);
    expect(succeeded).toBe(true);
  });

  it("runs as before without the commands file", async () => {
    rmSync(suitesPath);

    const succeeded = await run(97, false);

    expect(sessionsOf("review")).toHaveLength(1);
    expect(existsSync(recordPath)).toBe(false);
    expect(succeeded).toBe(true);
  });

  it("stops at run start with a re-run-setup hint when a stage has no saved agent", async () => {
    const { review: _unsaved, ...agents } = copilotStages.agents;
    saveAgents(agents);

    const succeeded = await run(97, false);

    expect(succeeded).toBe(false);
    expect(boundary.agentPrompts).toEqual([]);
    expect(printedLines()).toContainEqual(
      expect.stringMatching(/^FAIL .*review stage.*re-run the setup/),
    );
  });

  it("stops before the review stage naming the stage and its agent when that agent is not installed", async () => {
    saveAgents({ ...copilotStages.agents, review: "claude" });

    const succeeded = await run(97, false);

    const failure = "review stage not started: agent claude not ready — claude not installed";
    expect(succeeded).toBe(false);
    expect(sessionsOf("summarize")).toHaveLength(1);
    expect(sessionsOf("review")).toEqual([]);
    expect(printedLines()).not.toContain("yaawn-stage: 97 review");
    expect(printedLines()).toContain(`FAIL ${failure}`);
    expect(readFileSync(laneResultPath(97), "utf-8")).toContain(failure);
  });

  describe("stage progress", () => {
    const laneResult = (): string => readFileSync(laneResultPath(97), "utf-8");
    const progressPath = ".yaawn/plans/yaawn-97-progress.md";

    const target = (number: number, blockedBy: number[] = []): Issue => ({
      number,
      title: "t",
      body: "",
      labels: [],
      blockedBy,
    });

    const laneHandle = (): SessionHandle => ({
      laneAgent: "copilot",
      laneIssue: 97,
      usage: new Map(),
      current: null,
      inFlight: null,
    });

    const allStagesNotRun = (reason: string): object[] =>
      Array(5).fill({ ran: false, reason });

    it("records why a prototype's review, fix, and verify did not run", async () => {
      boundary.issueLabels = ["Yaawn: Prototype"];
      // A checked prototype counts as done at launch: implement checks the step.
      writeFileSync(progressPath, "- [ ] Step 1\n");
      boundary.actOut = (prompt) => {
        if (prompt.startsWith("implement "))
          writeFileSync(progressPath, "- [x] Step 1\n");
        return actLikeAgent(prompt);
      };

      await run(97, false);

      expect(laneResult()).toContain(
        [
          "| review    | not run — prototypes skip review, fix, and verify |",
          "| fix       | not run — prototypes skip review, fix, and verify |",
          "| verify    | not run — prototypes skip review, fix, and verify |",
        ].join("\n"),
      );
    });

    it("records that verify did not run without verification commands", async () => {
      rmSync(suitesPath);

      await run(97, false);

      expect(laneResult()).toContain(
        "| verify    | not run — no verification commands configured |",
      );
    });

    it("records that fix did not run when the review found nothing", async () => {
      await run(97, false);

      expect(laneResult()).toContain(
        "| fix       | not run — no findings        |",
      );
    });

    it("records the stages done at launch as not run when only verify reruns", async () => {
      await run(97, false);
      writeFileSync(
        recordPath,
        JSON.stringify({ ...readRecord(), outcome: "failed" }),
      );

      await run(97, false);

      expect(laneResult()).toContain(
        [
          "| implement | not run — already done at launch |",
          "| summarize | not run — already done at launch |",
          "| review    | not run — already done at launch |",
          "| fix       | not run — already done at launch |",
          "| verify    | passed — 3/3 commands passed     |",
        ].join("\n"),
      );
    });

    it("marks the stage a failed target stopped in as failed and the later stages as not run", async () => {
      writeFileSync(progressPath, "- [ ] Step 1\n");

      await run(97, false);

      expect(laneResult()).toContain(
        [
          "| implement | failed — stopped with 1 unchecked progress-log step(s) |",
          "| summarize | not run — lane failed in implement                     |",
          "| review    | not run — lane failed in implement                     |",
          "| fix       | not run — lane failed in implement                     |",
          "| verify    | not run — lane failed in implement                     |",
        ].join("\n"),
      );
    });

    it("notes on the review row that a stopped review wrote no valid report", async () => {
      boundary.actOut = () => 0;

      await run(97, false);

      expect(laneResult()).toContain(
        "| review    | failed — stopped: the review wrote no valid report |",
      );
    });

    it("records a stage whose agent was not ready as not run", async () => {
      saveAgents({ ...copilotStages.agents, review: "claude" });

      await run(97, false);

      expect(laneResult()).toContain(
        [
          "| implement | passed                          |",
          "| summarize | passed                          |",
          "| review    | not run — stage agent not ready |",
          "| fix       | not run — lane failed in review |",
          "| verify    | not run — lane failed in review |",
        ].join("\n"),
      );
    });

    it("records every stage of a target blocked by a failed target as skipped", async () => {
      const outcome = await runInOrder(
        [target(98), target(99, [98])],
        laneHandle(),
      );

      expect([...(outcome.progress.get(99)?.values() ?? [])]).toEqual(
        allStagesNotRun("target skipped: blocked by #98"),
      );
    });

    it("records every stage of a target after a stopped run as skipped", async () => {
      saveAgents({ ...copilotStages.agents, review: "claude" });

      const outcome = await runInOrder([target(97), target(98)], laneHandle());

      expect([...(outcome.progress.get(98)?.values() ?? [])]).toEqual(
        allStagesNotRun("target skipped: run stopped"),
      );
    });
  });
});

describe("laneResult without a lane result file", () => {
  const failedLane = (stage: LaneRun["stage"]): LaneRun => ({
    lane: { issue: 97, targets: [], title: "Issue 97", labels: [] },
    agent: "copilot",
    debug: false,
    worktree: "/nonexistent",
    branch: "yaawn/97-slug",
    state: "failed",
    stage,
    tail: ["review crashed"],
    result: "",
    startedAt: null,
  });

  it("marks the stage the lane died in unresolved, next to its failure tail", () => {
    const result = failedLaneResult(failedLane("review"), null);

    expect(result).toBe(
      [
        "#97 failed",
        "",
        "## Stages",
        "",
        "| Stage     | State                           |",
        "| --------- | ------------------------------- |",
        "| implement | passed                          |",
        "| summarize | passed                          |",
        "| review    | unresolved                      |",
        "| fix       | not run — lane failed in review |",
        "| verify    | not run — lane failed in review |",
        "",
        "last 1 output lines:",
        "```",
        "review crashed",
        "```",
      ].join("\n"),
    );
  });

  it("shows every stage as not run when the lane died before its first stage", () => {
    const result = failedLaneResult(failedLane("started"), null);

    expect(result).toContain(
      [
        "| implement | not run — lane failed before its first stage |",
        "| summarize | not run — lane failed before its first stage |",
        "| review    | not run — lane failed before its first stage |",
        "| fix       | not run — lane failed before its first stage |",
        "| verify    | not run — lane failed before its first stage |",
      ].join("\n"),
    );
  });
});
