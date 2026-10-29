import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Issue } from "../../yaawn-implement-plan/scripts/targets.js";
import type { LeftoverSession } from "../../yaawn-implement-plan/scripts/processes.js";
import type {
  RemovalFacts,
  WorktreeCheck,
  WorktreeRemoval,
} from "../../yaawn-implement-plan/scripts/worktrees.js";
import {
  type RemovalProbe,
  type WorktreeRemover,
  type WorktreeSwitch,
  finish,
  preflight,
  removeWorktree,
  worktreeCheckPasses,
} from "./overnight.js";
import { createPullRequest, defaultBranchFailure } from "./pull-request.js";

const { unresolvedMessage } = vi.hoisted(() => ({
  unresolvedMessage: "could not resolve the worktree for #80",
}));

vi.mock("../../yaawn-implement-plan/scripts/targets.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  succeeds: vi.fn((command: string) => command !== "pgrep"),
  resolveTargets: vi.fn(() => [issue]),
  removeGroupLabels: vi.fn(),
  uncommittedChanges: vi.fn(() => ""),
}));

vi.mock("./pull-request.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  currentBranch: vi.fn(() => "yaawn/80"),
  defaultBranch: vi.fn(() => "main"),
  defaultBranchFailure: vi.fn(() => null),
  readPushedState: vi.fn(() => ({})),
  pushedStateFailures: vi.fn(() => []),
  readVerifyResult: vi.fn(() => "passed"),
  openPullRequestUrl: vi.fn(() => null),
  createPullRequest: vi.fn(() => "https://github.com/owner/repo/pull/81"),
  removeReadyLabel: vi.fn(),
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

const mainCopy = "/home/dev/repo/main";
const branch = "yaawn/80";

const cleanFacts: RemovalFacts = {
  issue: issue.number,
  check: { status: "ok", path: worktreePath, message: `using ${worktreePath}` },
  mainCopy,
  toplevel: worktreePath,
  state: { untracked: [], uncommitted: [], hasUpstream: true, unpushed: 0 },
};

const probeWith = (overrides: Partial<RemovalProbe> = {}): RemovalProbe => ({
  toplevel: vi.fn(() => mainCopy),
  facts: vi.fn(() => cleanFacts),
  ...overrides,
});

const removerWith = (overrides: Partial<WorktreeRemover> = {}): WorktreeRemover => ({
  ...probeWith(),
  isRunActive: vi.fn(() => false),
  agentSessions: vi.fn(async () => []),
  remove: vi.fn((): WorktreeRemoval => ({ kind: "removed", worktree: worktreePath, branch })),
  ...overrides,
});

const okSwitch = (): WorktreeSwitch =>
  switchReturning({ status: "ok", path: worktreePath, message: `using ${worktreePath}` });

const agentSession: LeftoverSession = { pid: 4242, agent: "copilot", cwd: worktreePath, worktree: worktreePath };

describe("finish", () => {
  it("offers the removal after the pull request is opened", () => {
    finish(issue.number, okSwitch(), probeWith());

    expect(printed(log)).toContain(
      `worktree removal: removable — ${worktreePath} (local branch ${branch})`,
    );
  });

  it("classifies with the session folder read before moving into the worktree", () => {
    const order: string[] = [];
    const worktreeSwitch: WorktreeSwitch = {
      check: vi.fn(() => ({ status: "ok" as const, path: worktreePath, message: "" })),
      chdir: vi.fn(() => order.push("chdir")),
    };
    const toplevel = vi.fn(() => {
      order.push("toplevel");
      return mainCopy;
    });
    const probe = probeWith({ toplevel });

    finish(issue.number, worktreeSwitch, probe);

    expect(order).toEqual(["toplevel", "chdir"]);
  });

  it("names the untracked files that keep the worktree", () => {
    const facts: RemovalFacts = {
      ...cleanFacts,
      state: { untracked: ["notes.txt"], uncommitted: [], hasUpstream: true, unpushed: 0 },
    };

    finish(issue.number, okSwitch(), probeWith({ facts: vi.fn(() => facts) }));

    expect(printed(log)).toContain(
      `worktree removal: stays — worktree ${worktreePath} stays — untracked files would be lost: notes.txt`,
    );
  });

  it("tells a session inside the worktree to run from the main copy", () => {
    finish(issue.number, okSwitch(), probeWith({ toplevel: vi.fn(() => worktreePath) }));

    expect(printed(log)).toContain(`run from the main copy ${mainCopy} to be offered its removal`);
  });

  it("keeps the main copy when the issue has no worktree of its own", () => {
    const facts: RemovalFacts = {
      ...cleanFacts,
      check: { status: "warn", path: mainCopy, message: "no worktree" },
      state: null,
    };

    finish(issue.number, okSwitch(), probeWith({ facts: vi.fn(() => facts) }));

    expect(printed(log)).toContain(`worktree removal: stays — #80 has no worktree of its own — the main copy ${mainCopy} stays`);
  });

  it("keeps the worktree when git cannot inspect it", () => {
    const facts = vi.fn((): RemovalFacts => {
      throw new Error("git exploded");
    });

    finish(issue.number, okSwitch(), probeWith({ facts }));

    expect(printed(log)).toContain("worktree removal: stays — could not inspect #80's worktree: git exploded");
  });

  it("prints nothing about removal when the branch blocks the pull request", () => {
    vi.mocked(defaultBranchFailure).mockReturnValueOnce("on the default branch");

    finish(issue.number, okSwitch(), probeWith());

    expect(printed(log)).not.toContain("worktree removal:");
  });

  it("prints nothing about removal when the pull request cannot be opened", () => {
    vi.mocked(createPullRequest).mockImplementationOnce(() => {
      throw new Error("gh pr create failed");
    });

    expect(() => finish(issue.number, okSwitch(), probeWith())).toThrow("gh pr create failed");
    expect(printed(log)).not.toContain("worktree removal:");
  });
});

describe("removeWorktree", () => {
  it("prints the removed folder, the deleted branch, and the restore command", async () => {
    await removeWorktree(issue.number, removerWith());

    expect(printed(log)).toBe(
      [
        `removed worktree: ${worktreePath}`,
        `deleted local branch: ${branch}`,
        `restore with: git worktree add ${worktreePath} ${branch}`,
      ].join("\n"),
    );
  });

  it("succeeds when the worktree and the branch are removed", async () => {
    expect(await removeWorktree(issue.number, removerWith())).toBe(true);
  });

  it("removes the classified worktree from the main copy", async () => {
    const remover = removerWith();

    await removeWorktree(issue.number, remover);

    expect(remover.remove).toHaveBeenCalledWith(issue.number, { path: worktreePath, branch, mainCopy });
  });

  it("quotes a worktree path the shell would split in the restore command", async () => {
    const spaced = "/home/dev/my repo/yaawn-80";
    const remove = vi.fn((): WorktreeRemoval => ({ kind: "removed", worktree: spaced, branch }));

    await removeWorktree(issue.number, removerWith({ remove }));

    expect(printed(log)).toContain(`restore with: git worktree add '${spaced}' ${branch}`);
  });

  it("refuses with the classifier's reason when the worktree stays", async () => {
    const remover = removerWith({ toplevel: vi.fn(() => worktreePath) });

    expect(await removeWorktree(issue.number, remover)).toBe(false);
    expect(remover.remove).not.toHaveBeenCalled();
    expect(printed(log)).toMatch(/^FAIL this session runs inside #80's worktree/);
  });

  it("refuses while a verification run is active for the issue", async () => {
    const remover = removerWith({ isRunActive: vi.fn(() => true) });

    expect(await removeWorktree(issue.number, remover)).toBe(false);
    expect(remover.remove).not.toHaveBeenCalled();
    expect(printed(log)).toBe(`FAIL a verification run is still active for #80 — the worktree ${worktreePath} stays`);
  });

  it("refuses while an agent session runs in the worktree", async () => {
    const remover = removerWith({ agentSessions: vi.fn(async () => [agentSession]) });

    expect(await removeWorktree(issue.number, remover)).toBe(false);
    expect(remover.remove).not.toHaveBeenCalled();
    expect(printed(log)).toBe(
      `FAIL an agent session still runs in ${worktreePath} (pid 4242 copilot) — the worktree stays`,
    );
  });

  it("refuses when the agent session scan cannot run", async () => {
    const agentSessions = vi.fn(async (): Promise<LeftoverSession[]> => {
      throw new Error("ps failed");
    });
    const remover = removerWith({ agentSessions });

    expect(await removeWorktree(issue.number, remover)).toBe(false);
    expect(remover.remove).not.toHaveBeenCalled();
  });

  it("scans only the issue's worktree for agent sessions", async () => {
    const remover = removerWith();

    await removeWorktree(issue.number, remover);

    expect(remover.agentSessions).toHaveBeenCalledWith(worktreePath);
  });

  it("fails with git's reason when the worktree is kept", async () => {
    const remove = vi.fn((): WorktreeRemoval => ({
      kind: "worktree-kept", worktree: worktreePath, branch, reason: "contains modified files",
    }));

    expect(await removeWorktree(issue.number, removerWith({ remove }))).toBe(false);
    expect(printed(log)).toBe(`FAIL the worktree ${worktreePath} stays — contains modified files`);
  });

  it("fails when the worktree is removed but the local branch stays", async () => {
    const remove = vi.fn((): WorktreeRemoval => ({
      kind: "branch-kept", worktree: worktreePath, branch, reason: "the branch 'yaawn/80' is not fully merged",
    }));

    expect(await removeWorktree(issue.number, removerWith({ remove }))).toBe(false);
    expect(printed(log)).toBe(
      `FAIL the worktree ${worktreePath} was removed, but the local branch ${branch} stays — the branch 'yaawn/80' is not fully merged`,
    );
  });
});
