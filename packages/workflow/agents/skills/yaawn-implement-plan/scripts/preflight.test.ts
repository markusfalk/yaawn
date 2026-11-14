import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LaunchRequest } from "./launch-request.js";
import { checkedLanes } from "./preflight.js";

interface FakeIssue {
  ready: boolean;
  state: "OPEN" | "CLOSED";
  blockedBy: number[];
  // "me" is the authenticated user; null means nobody is assigned.
  assignee: string | null;
}

// The issues of the fake repository, keyed by issue number.
const fakeRepository = vi.hoisted(() => ({
  issues: new Map<number, FakeIssue>(),
}));

vi.mock("../../../lib/yaawn-gh.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../lib/yaawn-gh.js")>();
  const plannedBody = (issue: number): string =>
    `### Files to Change\n\n- \`src/file-${issue}.ts\`\n\n### LLM Plan\n\n1. Do it.\n`;

  const gh = async (args: string[]): Promise<string> => {
    if (args[0] === "issue" && args[1] === "list") {
      // The assigned query carries --assignee @me; the unassigned one asks
      // for the assignees field instead.
      const assignedToMe = args.includes("--assignee");
      return [...fakeRepository.issues]
        .filter(([, issue]) => issue.ready && issue.state === "OPEN")
        .filter(([, issue]) =>
          assignedToMe ? issue.assignee === "me" : issue.assignee === null,
        )
        .map(([number]) => number)
        .join("\n");
    }
    if (args[0] === "issue" && args[1] === "view") {
      const number = Number(args[2]);
      return JSON.stringify({ number, title: `Issue ${number}`, body: plannedBody(number), labels: [] });
    }
    throw new Error(`unexpected gh call: gh ${args.join(" ")}`);
  };

  const aliasedIssue = (number: number) => {
    const issue = fakeRepository.issues.get(number);
    if (!issue) return null;
    return {
      number,
      state: issue.state,
      blockedBy: {
        pageInfo: { hasNextPage: false, endCursor: null },
        nodes: issue.blockedBy.map((blocker) => ({
          number: blocker,
          state: fakeRepository.issues.get(blocker)?.state,
          repository: { nameWithOwner: "owner/repo" },
        })),
      },
    };
  };

  const ghRepositoryGraphql = async (
    _query: string,
    variables: Record<string, number | string>,
  ): Promise<unknown> => ({
    data: {
      repository: {
        nameWithOwner: "owner/repo",
        ...Object.fromEntries(
          Object.entries(variables)
            .filter(([name]) => /^n\d+$/.test(name))
            .map(([name, number]) => [`i${name.slice(1)}`, aliasedIssue(Number(number))]),
        ),
      },
    },
  });

  return { ...actual, gh, ghRepositoryGraphql, succeeds: async () => true };
});

vi.mock("./agent.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./agent.js")>()),
  agentToolFailure: async () => null,
}));

vi.mock("./keep-awake.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./keep-awake.js")>()),
  detectKeepAwakeTool: () => ({ command: "caffeinate", args: [] }),
}));

vi.mock("./active-runs.js", () => ({
  output: async () => "",
  otherActiveRuns: async () => [],
  activeRunFailures: () => [],
}));

vi.mock("../../../lib/yaawn-porcelain.js", () => ({
  isBareLayout: () => true,
}));

vi.mock("../../../lib/yaawn-main-copy-sync.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../lib/yaawn-main-copy-sync.js")>()),
  fetchMainCopy: async () => ({ ok: true, state: { kind: "up-to-date" } }),
}));

vi.mock("../../../lib/yaawn-worktrees.js", () => ({
  uncommittedChanges: async () => "",
  registeredWorktrees: () => new Set<string>(),
  laneWorktreeAndBranch: (issue: number) => ({
    path: `/nonexistent/yaawn-${issue}`,
    branch: `yaawn-${issue}`,
  }),
}));

vi.mock("./leftover-sessions.js", () => ({
  leftoverSessionsCleared: async () => true,
}));

vi.mock("./group-labels.js", () => ({
  implementationGroups: async () => null,
}));

const readyLaunch: LaunchRequest = { issues: [], ready: true, maxParallel: null, debug: false };
const explicitLaunch = (...issues: number[]): LaunchRequest => ({ ...readyLaunch, issues, ready: false });
const agent = { ok: true, agent: "copilot" } as const;

let printed: string[] = [];

beforeEach(() => {
  printed = [];
  vi.spyOn(console, "log").mockImplementation((line: unknown) => {
    printed.push(String(line));
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

const laneIssues = (checked: Awaited<ReturnType<typeof checkedLanes>>): number[] | null =>
  checked?.lanes.map((lane) => lane.issue) ?? null;

describe("pre-flight with native blocking links", () => {
  it("skips blocked ready issues, names their blockers and the chain, and launches the rest", async () => {
    fakeRepository.issues = new Map<number, FakeIssue>([
      [5, { ready: true, state: "OPEN", blockedBy: [], assignee: "me" }],
      [10, { ready: true, state: "OPEN", blockedBy: [5], assignee: "me" }],
      [12, { ready: true, state: "OPEN", blockedBy: [10], assignee: "me" }],
    ]);

    const checked = await checkedLanes(readyLaunch, agent);

    expect(laneIssues(checked)).toEqual([5]);
    expect(printed).toContain("#10 — blocked by open #5 (picked up once #5 closes)");
    expect(printed).toContain("#12 — blocked by open #10 (picked up once #10 closes)");
    expect(printed).toContain("  #5 → #10 → #12");
    expect(printed.join("\n")).not.toMatch(/FAIL/);
  });

  it("launches the unblocked issues of an explicit run with one blocked issue", async () => {
    fakeRepository.issues = new Map<number, FakeIssue>([
      [5, { ready: false, state: "OPEN", blockedBy: [], assignee: null }],
      [7, { ready: false, state: "OPEN", blockedBy: [], assignee: null }],
      [10, { ready: false, state: "OPEN", blockedBy: [5], assignee: null }],
    ]);

    const checked = await checkedLanes(explicitLaunch(7, 10), agent);

    expect(laneIssues(checked)).toEqual([7]);
    expect(printed).toContain("#10 — blocked by open #5 (picked up once #5 closes)");
  });

  it("reports nothing to launch when every ready issue is blocked", async () => {
    fakeRepository.issues = new Map<number, FakeIssue>([
      [5, { ready: false, state: "OPEN", blockedBy: [], assignee: null }],
      [10, { ready: true, state: "OPEN", blockedBy: [5], assignee: "me" }],
      [12, { ready: true, state: "OPEN", blockedBy: [5], assignee: "me" }],
    ]);

    const checked = await checkedLanes(readyLaunch, agent);

    expect(checked).toBeNull();
    expect(printed).toContain("#10 — blocked by open #5 (picked up once #5 closes)");
    expect(printed).toContain("#12 — blocked by open #5 (picked up once #5 closes)");
    expect(printed).toContain("FAIL nothing to launch: every issue is blocked by an open issue");
  });

  it("reports nothing to launch when the single named issue is blocked", async () => {
    fakeRepository.issues = new Map<number, FakeIssue>([
      [5, { ready: false, state: "OPEN", blockedBy: [], assignee: null }],
      [10, { ready: false, state: "OPEN", blockedBy: [5], assignee: null }],
    ]);

    const checked = await checkedLanes(explicitLaunch(10), agent);

    expect(checked).toBeNull();
    expect(printed).toEqual([
      "#10 — blocked by open #5 (picked up once #5 closes)",
      "blocking chains:",
      "  #5 → #10",
      "FAIL nothing to launch: every issue is blocked by an open issue",
    ]);
  });

  it("picks up a ready issue once its blocker is closed", async () => {
    fakeRepository.issues = new Map<number, FakeIssue>([
      [5, { ready: false, state: "CLOSED", blockedBy: [], assignee: null }],
      [10, { ready: true, state: "OPEN", blockedBy: [5], assignee: "me" }],
    ]);

    const checked = await checkedLanes(readyLaunch, agent);

    expect(laneIssues(checked)).toEqual([10]);
    expect(printed.join("\n")).not.toMatch(/blocked/);
  });

  it("stops the launch with a failure naming a blocking cycle", async () => {
    fakeRepository.issues = new Map<number, FakeIssue>([
      [10, { ready: true, state: "OPEN", blockedBy: [12], assignee: "me" }],
      [12, { ready: true, state: "OPEN", blockedBy: [10], assignee: "me" }],
    ]);

    const checked = await checkedLanes(readyLaunch, agent);

    expect(checked).toBeNull();
    expect(printed).toHaveLength(1);
    expect(printed[0]).toMatch(/^FAIL blocking cycle #(10 → #12 → #10|12 → #10 → #12)$/);
  });

  it("stops a --ready launch when a ready issue has no assignee, naming it", async () => {
    fakeRepository.issues = new Map<number, FakeIssue>([
      [5, { ready: true, state: "OPEN", blockedBy: [], assignee: "me" }],
      [10, { ready: true, state: "OPEN", blockedBy: [], assignee: null }],
      [12, { ready: true, state: "OPEN", blockedBy: [], assignee: null }],
    ]);

    const checked = await checkedLanes(readyLaunch, agent);

    expect(checked).toBeNull();
    expect(printed).toContain(
      'FAIL nothing to launch: open issues labelled "Yaawn: Ready To Implement" with no assignee: #10, #12 — assign each one first',
    );
  });

  it("skips ready issues assigned to someone else without failing", async () => {
    fakeRepository.issues = new Map<number, FakeIssue>([
      [5, { ready: true, state: "OPEN", blockedBy: [], assignee: "me" }],
      [10, { ready: true, state: "OPEN", blockedBy: [], assignee: "teammate" }],
    ]);

    const checked = await checkedLanes(readyLaunch, agent);

    expect(laneIssues(checked)).toEqual([5]);
    expect(printed.join("\n")).not.toMatch(/FAIL/);
  });

  it("never looks at assignees for an explicit run", async () => {
    fakeRepository.issues = new Map<number, FakeIssue>([
      [7, { ready: false, state: "OPEN", blockedBy: [], assignee: null }],
    ]);

    const checked = await checkedLanes(explicitLaunch(7), agent);

    expect(laneIssues(checked)).toEqual([7]);
    expect(printed.join("\n")).not.toMatch(/FAIL/);
  });
});
