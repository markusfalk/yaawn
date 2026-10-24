import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Issue } from "../../yaawn-implement-plan/scripts/targets.js";
import type { WorktreeCheck } from "../../yaawn-implement-plan/scripts/worktrees.js";
import { type WorktreeSwitch, preflight, worktreeCheckPasses } from "./overnight.js";

const { unresolvedMessage } = vi.hoisted(() => ({
  unresolvedMessage: "could not resolve the worktree for #80",
}));

vi.mock("../../yaawn-implement-plan/scripts/targets.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  succeeds: vi.fn((command: string) => command !== "pgrep"),
  resolveTargets: vi.fn(() => [issue]),
}));

vi.mock("../../yaawn-implement-plan/scripts/worktrees.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  checkWorktree: vi.fn(() => ({ status: "fail", path: null, message: unresolvedMessage })),
}));

const issue: Issue = {
  number: 80,
  title: "Verify executed plan works from any worktree",
  body: "",
  labels: [],
  dependsOn: [],
  externalDependsOn: [],
};

const worktreePath = "/home/dev/repo/yaawn-80-verify-executed-plan-works-from-any-worktree";

const switchReturning = (result: WorktreeCheck): WorktreeSwitch => ({
  check: vi.fn(() => result),
  chdir: vi.fn(),
});

const printed = (log: ReturnType<typeof vi.spyOn>): string =>
  log.mock.calls.map((call: unknown[]) => call.join(" ")).join("\n");

let log: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  log = vi.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("worktreeCheckPasses", () => {
  it("moves into the resolved worktree when the check is ok", () => {
    const worktreeSwitch = switchReturning({ status: "ok", path: worktreePath, message: `using ${worktreePath}` });

    expect(worktreeCheckPasses(issue, worktreeSwitch)).toBe(true);
    expect(worktreeSwitch.check).toHaveBeenCalledWith(issue.number, issue.labels, issue.title);
    expect(worktreeSwitch.chdir).toHaveBeenCalledWith(worktreePath);
    expect(printed(log)).toContain(`worktree: using ${worktreePath}`);
  });

  it("moves into the resolved worktree and prints the warning when the check warns", () => {
    const worktreeSwitch = switchReturning({ status: "warn", path: worktreePath, message: "main copy is behind" });

    expect(worktreeCheckPasses(issue, worktreeSwitch)).toBe(true);
    expect(worktreeSwitch.chdir).toHaveBeenCalledWith(worktreePath);
    expect(printed(log)).toContain("WARN main copy is behind");
  });

  it("fails without moving when the check fails", () => {
    const worktreeSwitch = switchReturning({ status: "fail", path: worktreePath, message: unresolvedMessage });

    expect(worktreeCheckPasses(issue, worktreeSwitch)).toBe(false);
    expect(worktreeSwitch.chdir).not.toHaveBeenCalled();
    expect(printed(log)).toContain(`FAIL ${unresolvedMessage}`);
  });

  it("fails without moving when no worktree path is resolved", () => {
    const worktreeSwitch = switchReturning({ status: "ok", path: null, message: unresolvedMessage });

    expect(worktreeCheckPasses(issue, worktreeSwitch)).toBe(false);
    expect(worktreeSwitch.chdir).not.toHaveBeenCalled();
    expect(printed(log)).toContain(`FAIL ${unresolvedMessage}`);
  });
});

describe("preflight", () => {
  it("fails with a clear message when the issue's worktree cannot be resolved", () => {
    const cwd = process.cwd();

    expect(preflight(issue.number)).toBe(false);
    expect(printed(log)).toContain(`FAIL ${unresolvedMessage}`);
    expect(process.cwd()).toBe(cwd);
  });
});
