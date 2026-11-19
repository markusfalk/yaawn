import { type ChildProcess, execFileSync } from "node:child_process";
import {
  appendFileSync,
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
import { progressPath, settingsPath } from "../../../lib/yaawn-paths.js";
import {
  type VerifyOvernightRecord,
  logPath,
  stepName,
  suitesPath,
  verifyOvernightPath,
} from "../../../lib/yaawn-verification.js";
import type { SessionHandle } from "./session-specs.js";
import { verifyTarget } from "./verify-stage.js";

// Only the agent CLI (copilot) is faked, at node:child_process: a fix
// session is a process that acts out its prompt. The project's modules, git
// and the verification commands all run for real.
const agent = vi.hoisted(() => {
  // Acts out one fix session from its prompt; returns its exit code.
  const actOut: (prompt: string) => number = () => 0;
  return { actOut, sessions: [] as string[][] };
});

vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  const { EventEmitter } = await import("node:events");
  const { PassThrough } = await import("node:stream");

  const agentProcess = (prompt: string): ChildProcess => {
    const child = Object.assign(new EventEmitter(), {
      pid: undefined,
      stdout: new PassThrough(),
      stderr: new PassThrough(),
    });
    setImmediate(() => {
      child.emit("spawn");
      const code = agent.actOut(prompt);
      child.stdout.end();
      child.stderr.end();
      child.emit("exit", code, null);
    });
    return child as unknown as ChildProcess;
  };

  return {
    ...actual,
    spawn: (command: string, ...rest: unknown[]): ChildProcess => {
      if (command !== "copilot") {
        return Reflect.apply(actual.spawn, undefined, [command, ...rest]);
      }
      const args = rest[0] as string[];
      agent.sessions.push(args);
      return agentProcess(args[args.indexOf("-p") + 1] ?? "");
    },
  };
});

const issue = 120;
const failingCommand = "test -f fixed";
const target: Issue = {
  number: issue,
  title: "t",
  body: "",
  labels: [],
  blockedBy: [],
};

// The stub prompt names the verdict file, as the real prompt does.
const verifyFixPromptPath =
  ".yaawn/skills/yaawn-implement/assets/verify-fix-prompt.md";
const verifyFixPrompt = "<verify-verdict>";

const writeCommands = (commands: string[]): void => {
  writeFileSync(
    suitesPath,
    `# Verification commands\n\n${commands.map((command) => `- \`${command}\``).join("\n")}\n`,
  );
};

const readRecord = (): VerifyOvernightRecord & {
  failure?: { step: number; command: string; log: string; cause: string };
} => JSON.parse(readFileSync(verifyOvernightPath(issue), "utf-8"));

const argAfter = (args: string[], flag: string): string =>
  args[args.indexOf(flag) + 1] ?? "";

// Simulates a fix session: writes the verdict its prompt names, then runs
// the given edit.
const fixSessionWith = (
  verdict: string | null,
  edit: () => void = () => undefined,
): void => {
  agent.actOut = (prompt) => {
    if (verdict !== null) writeFileSync(prompt.trim(), verdict);
    edit();
    return 0;
  };
};

describe("verifyTarget fix loop", () => {
  let dir: string;
  let previousCwd: string;
  let tail: string[];
  let handle: SessionHandle;

  const verify = (): Promise<boolean> => verifyTarget(target, tail, handle);

  beforeEach(() => {
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), "yaawn-verify-stage-"));
    process.chdir(dir);
    // Peak context is read from here, never from the user's own sessions.
    vi.stubEnv("COPILOT_HOME", dir);
    execFileSync("git", ["init", "-q"], { stdio: "ignore" });
    mkdirSync(path.dirname(verifyFixPromptPath), { recursive: true });
    writeFileSync(verifyFixPromptPath, verifyFixPrompt);
    mkdirSync(".yaawn/plans", { recursive: true });
    writeFileSync(settingsPath, JSON.stringify({ agents: { verify: "copilot" } }));
    writeCommands(["true", failingCommand]);
    tail = [];
    handle = {
      laneAgent: "copilot",
      laneIssue: issue,
      usage: new Map(),
      current: null,
      inFlight: null,
    };
    agent.sessions = [];
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  it("ends in a pass when an own fix makes the failing command pass", async () => {
    fixSessionWith("own\nreason: the file was missing\n", () =>
      writeFileSync("fixed", ""),
    );

    const passed = await verify();

    expect(passed).toBe(true);
    expect(agent.sessions).toHaveLength(1);
    expect(readRecord().outcome).toBe("passed");
  });

  it("fails with the command after 3 fix sessions that never succeed, without any log path in the output", async () => {
    fixSessionWith("own\nreason: tried again\n");

    const passed = await verify();

    const log = logPath(issue, stepName(2));
    const record = readRecord();
    expect(passed).toBe(false);
    expect(agent.sessions).toHaveLength(3);
    expect(record.outcome).toBe("failed");
    expect(record.failure).toMatchObject({
      step: 2,
      command: failingCommand,
      log,
      cause: "own",
    });
    expect(
      tail.some(
        (line) =>
          line.includes(failingCommand) &&
          line.includes("still fails after 3 fix sessions"),
      ),
    ).toBe(true);
    expect(tail.some((line) => line.includes(log))).toBe(false);
  });

  it("starts no fix session for a tool error and marks it foreign", async () => {
    writeCommands(["true", "exit 127"]);
    fixSessionWith("own\nreason: x\n");

    const passed = await verify();

    expect(passed).toBe(false);
    expect(agent.sessions).toEqual([]);
    expect(readRecord().outcome).toBe("failed");
    expect(readRecord().failure).toMatchObject({
      command: "exit 127",
      cause: "foreign",
    });
  });

  it("stops fixing after a foreign verdict", async () => {
    fixSessionWith("foreign\nreason: a flaky upstream service\n");

    const passed = await verify();

    expect(passed).toBe(false);
    expect(agent.sessions).toHaveLength(1);
    expect(readRecord().failure?.cause).toBe("foreign");
  });

  it("fails closed when a fix session changes the commands file", async () => {
    fixSessionWith("own\nreason: x\n", () => {
      writeFileSync("fixed", "");
      appendFileSync(suitesPath, "- `true`\n");
    });

    const passed = await verify();

    expect(passed).toBe(false);
    expect(agent.sessions).toHaveLength(1);
    expect(readRecord().outcome).toBe("failed");
  });

  it("fails closed when a fix session writes no verdict", async () => {
    fixSessionWith(null, () => writeFileSync("fixed", ""));

    const passed = await verify();

    expect(passed).toBe(false);
    expect(agent.sessions).toHaveLength(1);
    expect(readRecord().outcome).toBe("failed");
  });

  it("records each fix session's usage under verify-fix-<i>", async () => {
    fixSessionWith("own\nreason: tried again\n");

    await verify();

    expect(handle.usage.get(issue)?.map(({ session }) => session)).toEqual([
      "verify-fix-1",
      "verify-fix-2",
      "verify-fix-3",
    ]);
    agent.sessions.forEach((args, index) =>
      expect(argAfter(args, "--usage-output-file")).toContain(
        `verify-fix-${index + 1}-usage`,
      ),
    );
  });

  it("runs a fix session on the model configured for the verify stage", async () => {
    writeFileSync(
      settingsPath,
      JSON.stringify({
        agents: { verify: "copilot" },
        models: { fix: "fix-model", verify: "verify-model" },
      }),
    );
    fixSessionWith("own\nreason: the file was missing\n", () =>
      writeFileSync("fixed", ""),
    );

    await verify();

    expect(argAfter(agent.sessions[0] ?? [], "--model")).toBe("verify-model");
  });

  it("notes the files a fix session changed in the progress log", async () => {
    fixSessionWith("own\nreason: the file was missing\n", () =>
      writeFileSync("fixed", ""),
    );

    await verify();

    const progressLog = readFileSync(progressPath(issue), "utf-8");
    expect(progressLog).toContain("## Verification fixes");
    expect(progressLog).toContain(
      "- verify-fix-1 — changed files (recorded by the run): `fixed`",
    );
  });
});
