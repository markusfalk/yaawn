import { describe, it, expect } from "vitest";
import {
  type WorktreeLayout,
  branchName,
  classifyWorktree,
  mainRootFromPorcelain,
  worktreePathFor,
  worktreesFromPorcelain,
} from "./worktrees.js";

const mainRoot = "/home/dev/repo";
const ownWorktree = "/home/dev/repo-yaawn-25";
const otherWorktree = "/home/dev/repo-yaawn-7";

const porcelain = [
  `worktree ${mainRoot}`,
  "HEAD 1111111111111111111111111111111111111111",
  "branch refs/heads/main",
  "",
  `worktree ${ownWorktree}`,
  "HEAD 2222222222222222222222222222222222222222",
  "branch refs/heads/yaawn/25",
  "",
].join("\n");

const layout = (overrides: Partial<WorktreeLayout>): WorktreeLayout => ({
  issue: 25,
  mainRoot,
  registered: [mainRoot, ownWorktree, otherWorktree],
  currentToplevel: ownWorktree,
  ...overrides,
});

describe("worktreesFromPorcelain", () => {
  it("lists every registered worktree path", () => {
    expect(worktreesFromPorcelain(porcelain)).toEqual([mainRoot, ownWorktree]);
  });
});

describe("mainRootFromPorcelain", () => {
  it("returns the first worktree entry", () => {
    expect(mainRootFromPorcelain(porcelain)).toBe(mainRoot);
  });

  it("throws when git lists no worktree", () => {
    expect(() => mainRootFromPorcelain("")).toThrow();
  });
});

describe("worktreePathFor", () => {
  it("places the issue worktree next to the main copy", () => {
    expect(worktreePathFor(mainRoot, 25)).toBe(ownWorktree);
  });

  it("ignores a trailing slash on the main root", () => {
    expect(worktreePathFor(`${mainRoot}/`, 25)).toBe(ownWorktree);
  });
});

describe("branchName", () => {
  it("names the issue branch yaawn/<n>", () => {
    expect(branchName(25)).toBe("yaawn/25");
  });
});

describe("classifyWorktree with an own worktree", () => {
  it("is ok inside the issue's worktree", () => {
    expect(classifyWorktree(layout({})).status).toBe("ok");
  });

  it("is ok when the toplevel has a trailing slash", () => {
    expect(classifyWorktree(layout({ currentToplevel: `${ownWorktree}/` })).status).toBe("ok");
  });

  it("fails in the main copy", () => {
    expect(classifyWorktree(layout({ currentToplevel: mainRoot })).status).toBe("fail");
  });

  it("names the issue's worktree path when failing in the main copy", () => {
    expect(classifyWorktree(layout({ currentToplevel: mainRoot })).message).toContain(ownWorktree);
  });

  it("fails in another issue's worktree", () => {
    expect(classifyWorktree(layout({ currentToplevel: otherWorktree })).status).toBe("fail");
  });
});

describe("classifyWorktree without an own worktree", () => {
  const withoutOwn = (currentToplevel: string): WorktreeLayout =>
    layout({ registered: [mainRoot, otherWorktree], currentToplevel });

  it("warns in the main copy", () => {
    expect(classifyWorktree(withoutOwn(mainRoot)).status).toBe("warn");
  });

  it("explains that the main copy is verified", () => {
    expect(classifyWorktree(withoutOwn(mainRoot)).message).toBe(
      "#25 has no git worktree of its own — verifying the main copy",
    );
  });

  it("fails in another issue's worktree", () => {
    expect(classifyWorktree(withoutOwn(otherWorktree)).status).toBe("fail");
  });

  it("points to the main copy when failing in another issue's worktree", () => {
    expect(classifyWorktree(withoutOwn(otherWorktree)).message).toContain(mainRoot);
  });
});
