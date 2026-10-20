import { describe, it, expect } from "vitest";
import {
  type WorktreeLayout,
  branchName,
  branchWorktreeFromPorcelain,
  classifyWorktree,
  entriesFromPorcelain,
  isBareLayout,
  mainCopyFromPorcelain,
  projectRootFromPorcelain,
  titleSlug,
  worktreeName,
  worktreePathFor,
  worktreesFromPorcelain,
} from "./worktrees.js";

const projectRoot = "/home/dev/repo";
const mainCopy = "/home/dev/repo/main";
const title = "Move worktree creation inside project";
const ownWorktree = "/home/dev/repo/yaawn-25-move-worktree-creation-inside-project";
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
  "branch refs/heads/yaawn/25",
  "",
].join("\n");

const legacyPorcelain = [
  `worktree ${projectRoot}`,
  "HEAD 1111111111111111111111111111111111111111",
  "branch refs/heads/main",
  "",
].join("\n");

const layout = (overrides: Partial<WorktreeLayout>): WorktreeLayout => ({
  issue: 25,
  mainCopy,
  registered: [projectRoot, mainCopy, ownWorktree, otherWorktree],
  currentToplevel: ownWorktree,
  ownWorktree,
  ...overrides,
});

describe("worktreesFromPorcelain", () => {
  it("lists every registered worktree path", () => {
    expect(worktreesFromPorcelain(porcelain)).toEqual([
      projectRoot,
      mainCopy,
      ownWorktree,
    ]);
  });
});

describe("entriesFromPorcelain", () => {
  it("marks the bare repository", () => {
    expect(entriesFromPorcelain(porcelain)[0].bare).toBe(true);
  });

  it("reads the branch of a worktree", () => {
    expect(entriesFromPorcelain(porcelain)[2].branch).toBe("yaawn/25");
  });

  it("has no branch for the bare repository", () => {
    expect(entriesFromPorcelain(porcelain)[0].branch).toBeNull();
  });
});

describe("isBareLayout", () => {
  it("is true when git lists a bare repository first", () => {
    expect(isBareLayout(porcelain)).toBe(true);
  });

  it("is false for a classic checkout", () => {
    expect(isBareLayout(legacyPorcelain)).toBe(false);
  });

  it("is false when git lists no worktree", () => {
    expect(isBareLayout("")).toBe(false);
  });
});

describe("projectRootFromPorcelain", () => {
  it("returns the first worktree entry", () => {
    expect(projectRootFromPorcelain(porcelain)).toBe(projectRoot);
  });

  it("strips a .git suffix from the bare repository", () => {
    expect(projectRootFromPorcelain(`worktree ${projectRoot}/.git\nbare\n`)).toBe(projectRoot);
  });

  it("throws when git lists no worktree", () => {
    expect(() => projectRootFromPorcelain("")).toThrow();
  });
});

describe("mainCopyFromPorcelain", () => {
  it("returns the worktree on the default branch", () => {
    expect(mainCopyFromPorcelain(porcelain)).toBe(mainCopy);
  });

  it("prefers the given default branch", () => {
    const withTrunk = porcelain.replace("refs/heads/yaawn/25", "refs/heads/trunk");
    expect(mainCopyFromPorcelain(withTrunk, ["trunk", "main"])).toBe(ownWorktree);
  });

  it("falls back to master", () => {
    const onMaster = porcelain.replace("refs/heads/main", "refs/heads/master");
    expect(mainCopyFromPorcelain(onMaster)).toBe(mainCopy);
  });

  it("falls back to <project>/main without a default-branch worktree", () => {
    expect(mainCopyFromPorcelain(`worktree ${projectRoot}\nbare\n`)).toBe(mainCopy);
  });
});

describe("titleSlug", () => {
  it("lowercases words and joins them with dashes", () => {
    expect(titleSlug("Fix The Bug")).toBe("fix-the-bug");
  });

  it("replaces special characters", () => {
    expect(titleSlug("Add `foo()` & <bar>!")).toBe("add-foo-bar");
  });

  it("strips diacritics", () => {
    expect(titleSlug("Café déjà vu")).toBe("cafe-deja-vu");
  });

  it("collapses repeated dashes", () => {
    expect(titleSlug("a -- b")).toBe("a-b");
  });

  it("removes path traversal", () => {
    expect(titleSlug("../../etc/passwd")).toBe("etc-passwd");
  });

  it("removes whitespace and slashes", () => {
    expect(titleSlug(" a\tb/c\\d ")).toBe("a-b-c-d");
  });

  it("caps the length at 40 characters", () => {
    expect(titleSlug("a".repeat(60))).toHaveLength(40);
  });

  it("leaves no trailing dash after truncation", () => {
    expect(titleSlug(`${"a".repeat(39)} bbb`)).toBe("a".repeat(39));
  });
});

describe("worktreeName", () => {
  it("names the worktree yaawn-<issue>-<slug>", () => {
    expect(worktreeName(25, "Fix The Bug")).toBe("yaawn-25-fix-the-bug");
  });

  it("falls back to yaawn-<issue> for an empty title", () => {
    expect(worktreeName(25, "")).toBe("yaawn-25");
  });

  it("falls back to yaawn-<issue> when nothing of the title survives", () => {
    expect(worktreeName(25, "../ /")).toBe("yaawn-25");
  });

  it("rejects a non-positive issue", () => {
    expect(() => worktreeName(0, title)).toThrow();
  });

  it("rejects a fractional issue", () => {
    expect(() => worktreeName(2.5, title)).toThrow();
  });
});

describe("branchWorktreeFromPorcelain", () => {
  it("returns the worktree that has the branch checked out", () => {
    expect(branchWorktreeFromPorcelain(porcelain, "yaawn/25")).toBe(ownWorktree);
  });

  it("returns null when no worktree has the branch checked out", () => {
    expect(branchWorktreeFromPorcelain(porcelain, "yaawn/99")).toBeNull();
  });
});

describe("worktreePathFor", () => {
  it("places the issue worktree inside the project", () => {
    expect(worktreePathFor(projectRoot, 25, title)).toBe(ownWorktree);
  });

  it("ignores a trailing slash on the project root", () => {
    expect(worktreePathFor(`${projectRoot}/`, 25, title)).toBe(ownWorktree);
  });

  it("keeps a traversal title inside the project", () => {
    expect(worktreePathFor(projectRoot, 25, "../../escape")).toBe(`${projectRoot}/yaawn-25-escape`);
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
    expect(classifyWorktree(layout({ currentToplevel: mainCopy })).status).toBe("fail");
  });

  it("names the issue's worktree path when failing in the main copy", () => {
    expect(classifyWorktree(layout({ currentToplevel: mainCopy })).message).toContain(ownWorktree);
  });

  it("fails in another issue's worktree", () => {
    expect(classifyWorktree(layout({ currentToplevel: otherWorktree })).status).toBe("fail");
  });
});

describe("classifyWorktree without an own worktree", () => {
  const withoutOwn = (currentToplevel: string): WorktreeLayout =>
    layout({ registered: [projectRoot, mainCopy, otherWorktree], currentToplevel, ownWorktree: null });

  it("warns in the main copy", () => {
    expect(classifyWorktree(withoutOwn(mainCopy)).status).toBe("warn");
  });

  it("explains that the main copy is verified", () => {
    expect(classifyWorktree(withoutOwn(mainCopy)).message).toBe(
      "#25 has no git worktree of its own — verifying the main copy",
    );
  });

  it("fails in the bare project root", () => {
    expect(classifyWorktree(withoutOwn(projectRoot)).status).toBe("fail");
  });

  it("fails in another issue's worktree", () => {
    expect(classifyWorktree(withoutOwn(otherWorktree)).status).toBe("fail");
  });

  it("points to the main copy when failing in another issue's worktree", () => {
    expect(classifyWorktree(withoutOwn(otherWorktree)).message).toContain(mainCopy);
  });
});
