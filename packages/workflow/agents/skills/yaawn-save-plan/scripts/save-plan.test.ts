import { describe, it, expect } from "vitest";
import {
  type WorktreeSearch,
  groupingInputsChanged,
  inferIssue,
  inferenceCandidates,
  parseIssue,
  planCandidates,
  planPath,
  resolvePlanDir,
} from "./save-plan.js";

const projectRoot = "/home/dev/repo";
const mainCopy = "/home/dev/repo/main";
const ownWorktree = "/home/dev/repo/yaawn-55-save-plan";
const otherWorktree = "/home/dev/repo/yaawn-7-other-issue";

const porcelain = [
  `worktree ${projectRoot}`,
  "bare",
  "",
  `worktree ${mainCopy}`,
  "HEAD 1111111111111111111111111111111111111111",
  "branch refs/heads/main",
  "",
  `worktree ${ownWorktree}`,
  "HEAD 2222222222222222222222222222222222222222",
  "branch refs/heads/yaawn/55",
  "",
  `worktree ${otherWorktree}`,
  "HEAD 3333333333333333333333333333333333333333",
  "branch refs/heads/yaawn/7",
  "",
].join("\n");

const search = (currentToplevel: string): WorktreeSearch => ({
  porcelain,
  currentToplevel,
  defaultBranches: ["main"],
});

const holding =
  (...worktrees: string[]) =>
  (file: string): boolean =>
    worktrees.some((worktree) => file === planPath(worktree, 55));

const plansBy =
  (plans: Record<string, string[]>) =>
  (worktree: string): string[] =>
    plans[worktree] ?? [];

describe("parseIssue", () => {
  it("accepts a positive integer", () => {
    expect(parseIssue("55")).toBe(55);
  });

  it("rejects zero", () => {
    expect(parseIssue("0")).toBeNull();
  });

  it("rejects a path traversal attempt", () => {
    expect(parseIssue("../55")).toBeNull();
  });

  it("rejects a missing argument", () => {
    expect(parseIssue(undefined)).toBeNull();
  });
});

describe("planCandidates", () => {
  it("orders the issue's own worktree, the current one, then the main copy", () => {
    expect(planCandidates(55, search(otherWorktree))).toEqual([
      ownWorktree,
      otherWorktree,
      mainCopy,
    ]);
  });

  it("lists the current worktree once when it is the issue's own", () => {
    expect(planCandidates(55, search(ownWorktree))).toEqual([
      ownWorktree,
      mainCopy,
    ]);
  });

  it("skips the issue's own worktree when the issue has none", () => {
    expect(planCandidates(99, search(mainCopy))).toEqual([mainCopy]);
  });

  it("finds a prototype's worktree first", () => {
    const prototype = `${projectRoot}/prototype/yaawn-31-try-it`;
    const withPrototype = `${porcelain}\nworktree ${prototype}\nHEAD 4444444444444444444444444444444444444444\nbranch refs/heads/prototype/yaawn-31-try-it\n`;
    expect(
      planCandidates(31, { ...search(mainCopy), porcelain: withPrototype }),
    ).toEqual([prototype, mainCopy]);
  });
});

describe("resolvePlanDir", () => {
  const candidates = planCandidates(55, search(otherWorktree));

  it("uses the issue's own worktree when it holds the plan", () => {
    expect(
      resolvePlanDir(55, candidates, holding(otherWorktree, ownWorktree, mainCopy)),
    ).toEqual({ ok: true, value: ownWorktree });
  });

  it("finds the plan in the current worktree", () => {
    expect(resolvePlanDir(55, candidates, holding(otherWorktree))).toEqual({
      ok: true,
      value: otherWorktree,
    });
  });

  it("finds the plan in the main copy", () => {
    expect(resolvePlanDir(55, candidates, holding(mainCopy))).toEqual({
      ok: true,
      value: mainCopy,
    });
  });

  it("tells the user to run /yaawn-create-plan when no worktree holds the plan", () => {
    const resolution = resolvePlanDir(55, candidates, holding());
    expect(resolution.ok ? "" : resolution.reason).toContain(
      "run /yaawn-create-plan 55 first",
    );
  });

  it("names every holder when several worktrees hold the plan", () => {
    const resolution = resolvePlanDir(
      55,
      candidates,
      holding(otherWorktree, mainCopy),
    );
    expect(resolution.ok ? "" : resolution.reason).toMatch(
      new RegExp(`${otherWorktree}[\\s\\S]*${mainCopy}`),
    );
  });

  it("searches only the current directory when git is unavailable", () => {
    expect(resolvePlanDir(55, ["/work"], holding("/work"))).toEqual({
      ok: true,
      value: "/work",
    });
  });
});

describe("inferenceCandidates", () => {
  it("lists the current worktree, every issue worktree, then the main copy", () => {
    expect(inferenceCandidates(search(mainCopy))).toEqual([
      mainCopy,
      ownWorktree,
      otherWorktree,
    ]);
  });
});

describe("inferIssue", () => {
  const candidates = inferenceCandidates(search(otherWorktree));

  it("uses the only plan file found", () => {
    expect(
      inferIssue(candidates, plansBy({ [ownWorktree]: ["yaawn-55-plan.md"] })),
    ).toEqual({ ok: true, value: 55 });
  });

  it("asks which issue when the current worktree and another one hold different plans", () => {
    const resolution = inferIssue(
      candidates,
      plansBy({
        [otherWorktree]: ["yaawn-7-plan.md"],
        [ownWorktree]: ["yaawn-55-plan.md"],
      }),
    );
    expect(resolution.ok ? "" : resolution.reason).toContain("several plan files found");
  });

  it("counts the same issue in several worktrees as one match", () => {
    expect(
      inferIssue(
        candidates,
        plansBy({
          [otherWorktree]: ["yaawn-55-plan.md"],
          [ownWorktree]: ["yaawn-55-plan.md"],
        }),
      ),
    ).toEqual({ ok: true, value: 55 });
  });

  it("ignores files that are not plan files", () => {
    expect(
      inferIssue(
        candidates,
        plansBy({
          [ownWorktree]: ["yaawn-55-plan.md", "yaawn-55-human-readable.md"],
        }),
      ),
    ).toEqual({ ok: true, value: 55 });
  });

  it("asks which issue when several plan files are found", () => {
    const resolution = inferIssue(
      candidates,
      plansBy({
        [ownWorktree]: ["yaawn-55-plan.md"],
        [mainCopy]: ["yaawn-12-plan.md"],
      }),
    );
    expect(resolution.ok ? "" : resolution.reason).toContain("#12 in");
  });

  it("asks for the issue number when no plan file is found", () => {
    expect(inferIssue(candidates, plansBy({})).ok).toBe(false);
  });
});

describe("groupingInputsChanged", () => {
  const body = "## Implementation Plan\n\n### Files to Change\n\n- `a.ts`\n";

  it("reports a change of the native blockedBy set, but not a new order of the same blockers", () => {
    expect(groupingInputsChanged({ body, blockedBy: [3, 4] }, { body, blockedBy: [3, 5] })).toBe(true);
    expect(groupingInputsChanged({ body, blockedBy: [3, 4] }, { body, blockedBy: [4, 3] })).toBe(false);
  });

  it("reports a change when either blockedBy set could not be read", () => {
    expect(groupingInputsChanged({ body, blockedBy: null }, { body, blockedBy: [3] })).toBe(true);
    expect(groupingInputsChanged({ body, blockedBy: [3] }, { body, blockedBy: null })).toBe(true);
  });

  it("ignores a Depends-on line in the body", () => {
    const withLine = `**Depends on:** #9\n\n${body}`;
    expect(groupingInputsChanged({ body, blockedBy: [] }, { body: withLine, blockedBy: [] })).toBe(false);
  });
});
