import { describe, it, expect } from "vitest";
import {
  type WorktreeLayout,
  branchName,
  blockedUpdateReason,
  branchWorktreeFromPorcelain,
  classifyMainCopyState,
  classifyWorktree,
  describeMainCopyState,
  entriesFromPorcelain,
  isBareLayout,
  isPrototype,
  issueWorktreeAndBranchFromPorcelain,
  issueWorktreeFromPorcelain,
  mainCopyFromPorcelain,
  parseAheadBehind,
  projectRootFromPorcelain,
  prototypeLabel,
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

  it("marks a locked worktree", () => {
    expect(entriesFromPorcelain(`${porcelain}\nworktree /x\nbranch refs/heads/x\nlocked busy\n`)[3].locked).toBe(true);
  });

  it("marks a prunable worktree", () => {
    expect(
      entriesFromPorcelain(`${porcelain}\nworktree /x\nprunable gitdir file points to non-existent location\n`)[3].prunable,
    ).toBe(true);
  });

  it("leaves an ordinary worktree unlocked", () => {
    expect(entriesFromPorcelain(porcelain)[2].locked).toBe(false);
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

  it("keeps yaawn/<n> for an issue without the prototype label", () => {
    expect(branchName(25, ["Yaawn: Ready To Implement"], title)).toBe("yaawn/25");
  });

  it("names a prototype branch prototype/yaawn-<n>-<slug>", () => {
    expect(branchName(25, [prototypeLabel], title)).toBe(
      "prototype/yaawn-25-move-worktree-creation-inside-project",
    );
  });

  it("falls back to a fixed slug when the prototype title has none", () => {
    expect(branchName(25, [prototypeLabel], "../ /")).toBe("prototype/yaawn-25-prototype");
  });

  it("keeps a traversal title out of the prototype branch", () => {
    expect(branchName(25, [prototypeLabel], "../../-escape..")).toBe("prototype/yaawn-25-escape");
  });

  it("rejects an invalid issue number for a prototype", () => {
    expect(() => branchName(0, [prototypeLabel], title)).toThrow();
  });
});

describe("isPrototype", () => {
  it("matches the exact prototype label", () => {
    expect(isPrototype(["bug", prototypeLabel])).toBe(true);
  });

  it("ignores look-alike labels", () => {
    expect(isPrototype(["yaawn: prototype", "Yaawn: Prototype ", "Prototype"])).toBe(false);
  });
});

describe("worktreePathFor a prototype", () => {
  it("places the prototype worktree under <project>/prototype", () => {
    expect(worktreePathFor(projectRoot, 25, title, [prototypeLabel])).toBe(
      `${projectRoot}/prototype/yaawn-25-move-worktree-creation-inside-project`,
    );
  });

  it("keeps a traversal title inside the prototype directory", () => {
    expect(worktreePathFor(projectRoot, 25, "../../escape", [prototypeLabel])).toBe(
      `${projectRoot}/prototype/yaawn-25-escape`,
    );
  });

  it("names the prototype worktree like its branch when the title has no slug", () => {
    expect(worktreeName(25, "", [prototypeLabel])).toBe("yaawn-25-prototype");
  });
});

describe("issueWorktreeFromPorcelain", () => {
  const prototypeWorktree = `${projectRoot}/prototype/yaawn-31-old-title`;
  const prototypePorcelain = [
    porcelain,
    "",
    `worktree ${prototypeWorktree}`,
    "HEAD 3333333333333333333333333333333333333333",
    "branch refs/heads/prototype/yaawn-31-old-title",
    "",
  ].join("\n");

  it("finds a non-prototype issue's worktree by yaawn/<n>", () => {
    expect(issueWorktreeFromPorcelain(prototypePorcelain, 25)).toBe(ownWorktree);
  });

  it("finds a prototype's worktree on a branch from an earlier title", () => {
    expect(
      issueWorktreeFromPorcelain(prototypePorcelain, 31, [prototypeLabel], "New title"),
    ).toBe(prototypeWorktree);
  });

  it("does not match a prototype branch of an issue with a longer number", () => {
    expect(
      issueWorktreeFromPorcelain(prototypePorcelain, 3, [prototypeLabel], "Old title"),
    ).toBeNull();
  });

  it("ignores a prototype branch when the issue is not a prototype", () => {
    expect(issueWorktreeFromPorcelain(prototypePorcelain, 31)).toBeNull();
  });
});

describe("issueWorktreeAndBranchFromPorcelain", () => {
  const prototypeWorktree = `${projectRoot}/prototype/yaawn-31-old-title`;
  const prototypePorcelain = [
    porcelain,
    "",
    `worktree ${prototypeWorktree}`,
    "HEAD 3333333333333333333333333333333333333333",
    "branch refs/heads/prototype/yaawn-31-old-title",
    "",
  ].join("\n");

  it("returns both path and branch for a non-prototype issue", () => {
    expect(issueWorktreeAndBranchFromPorcelain(prototypePorcelain, 25)).toEqual({
      path: ownWorktree,
      branch: "yaawn/25",
    });
  });

  it("returns the actual branch for a renamed prototype", () => {
    expect(
      issueWorktreeAndBranchFromPorcelain(
        prototypePorcelain,
        31,
        [prototypeLabel],
        "New title",
      ),
    ).toEqual({
      path: prototypeWorktree,
      branch: "prototype/yaawn-31-old-title",
    });
  });

  it("returns null when no worktree matches", () => {
    expect(issueWorktreeAndBranchFromPorcelain(prototypePorcelain, 99)).toBeNull();
  });

  it("does not match a prototype branch of an issue with a longer number", () => {
    expect(
      issueWorktreeAndBranchFromPorcelain(
        prototypePorcelain,
        3,
        [prototypeLabel],
        "Old title",
      ),
    ).toBeNull();
  });

  it("ignores a prototype branch when the issue is not a prototype", () => {
    expect(
      issueWorktreeAndBranchFromPorcelain(prototypePorcelain, 31),
    ).toBeNull();
  });
});

describe("classifyWorktree with an own worktree", () => {
  it("is ok wherever the session runs", () => {
    expect(classifyWorktree(layout({})).status).toBe("ok");
  });

  it("resolves the issue's worktree as the path", () => {
    expect(classifyWorktree(layout({})).path).toBe(ownWorktree);
  });

  it("names the issue's worktree in the message", () => {
    expect(classifyWorktree(layout({})).message).toBe(
      `verifying in the issue's worktree ${ownWorktree}`,
    );
  });

  it("matches the registered worktree despite a trailing slash", () => {
    expect(classifyWorktree(layout({ ownWorktree: `${ownWorktree}/` })).status).toBe("ok");
  });

  it("fails when the issue's worktree is locked", () => {
    expect(classifyWorktree(layout({ locked: [ownWorktree] })).status).toBe("fail");
  });

  it("explains that the issue's worktree is locked", () => {
    expect(classifyWorktree(layout({ locked: [ownWorktree] })).message).toContain("is locked");
  });

  it("fails when the issue's worktree is stale", () => {
    expect(classifyWorktree(layout({ stale: [ownWorktree] })).status).toBe("fail");
  });

  it("explains that the issue's worktree is stale", () => {
    expect(classifyWorktree(layout({ stale: [ownWorktree] })).message).toContain("is stale");
  });

  it("resolves no path when it fails", () => {
    expect(classifyWorktree(layout({ stale: [ownWorktree] })).path).toBeNull();
  });

  it("ignores another worktree being locked", () => {
    expect(classifyWorktree(layout({ locked: [otherWorktree] })).status).toBe("ok");
  });
});

describe("classifyWorktree without an own worktree", () => {
  const withoutOwn = (overrides: Partial<WorktreeLayout> = {}): WorktreeLayout =>
    layout({ registered: [projectRoot, mainCopy, otherWorktree], ownWorktree: null, ...overrides });

  it("warns", () => {
    expect(classifyWorktree(withoutOwn()).status).toBe("warn");
  });

  it("resolves the main copy as the path", () => {
    expect(classifyWorktree(withoutOwn()).path).toBe(mainCopy);
  });

  it("explains that the main copy is verified", () => {
    expect(classifyWorktree(withoutOwn()).message).toBe(
      "#25 has no git worktree of its own — verifying the main copy",
    );
  });

  it("falls back to the main copy when the own worktree is not registered", () => {
    expect(classifyWorktree(withoutOwn({ ownWorktree })).path).toBe(mainCopy);
  });

  it("fails when the main copy is not a registered worktree", () => {
    expect(classifyWorktree(withoutOwn({ registered: [projectRoot, otherWorktree] })).status).toBe("fail");
  });

  it("fails when the main copy is stale", () => {
    expect(classifyWorktree(withoutOwn({ stale: [mainCopy] })).status).toBe("fail");
  });

  it("names the missing main copy when failing", () => {
    expect(classifyWorktree(withoutOwn({ stale: [mainCopy] })).message).toContain(mainCopy);
  });
});

describe("parseAheadBehind", () => {
  it("reads git's tab-separated ahead and behind counts", () => {
    expect(parseAheadBehind("2\t3")).toEqual({ ahead: 2, behind: 3 });
  });

  it("ignores the trailing newline git prints", () => {
    expect(parseAheadBehind("0\t5\n")).toEqual({ ahead: 0, behind: 5 });
  });

  it("reads zero counts", () => {
    expect(parseAheadBehind("0\t0\n")).toEqual({ ahead: 0, behind: 0 });
  });

  it.each(["", "\n", "3", "a\tb", "1\t2\t3", "-1\t2", "1.5\t2"])(
    "rejects malformed output %j",
    (output) => {
      expect(parseAheadBehind(output)).toBeNull();
    },
  );
});

describe("classifyMainCopyState", () => {
  it("is up to date with no commits on either side", () => {
    expect(classifyMainCopyState({ ahead: 0, behind: 0 })).toEqual({
      kind: "up-to-date",
    });
  });

  it("is behind when only the upstream has new commits", () => {
    expect(classifyMainCopyState({ ahead: 0, behind: 3 })).toEqual({
      kind: "behind",
      behind: 3,
    });
  });

  it("is ahead when only the main copy has new commits", () => {
    expect(classifyMainCopyState({ ahead: 2, behind: 0 })).toEqual({
      kind: "ahead",
      ahead: 2,
    });
  });

  it("has diverged when both sides have new commits", () => {
    expect(classifyMainCopyState({ ahead: 2, behind: 3 })).toEqual({
      kind: "diverged",
      ahead: 2,
      behind: 3,
    });
  });
});

describe("describeMainCopyState", () => {
  it("reports an up-to-date main copy", () => {
    expect(describeMainCopyState({ kind: "up-to-date" })).toBe(
      "main copy is up to date",
    );
  });

  it("says the launch brings a behind main copy up to date", () => {
    expect(describeMainCopyState({ kind: "behind", behind: 3 })).toBe(
      "main copy is 3 commits behind — the launch will bring it up to date",
    );
  });

  it("says lanes start from a main copy that is ahead", () => {
    expect(describeMainCopyState({ kind: "ahead", ahead: 2 })).toBe(
      "main copy is 2 commits ahead — lanes start from it",
    );
  });

  it("uses the singular for one commit", () => {
    expect(describeMainCopyState({ kind: "behind", behind: 1 })).toBe(
      "main copy is 1 commit behind — the launch will bring it up to date",
    );
  });

  it("asks to reconcile a diverged main copy by hand", () => {
    expect(
      describeMainCopyState({ kind: "diverged", ahead: 2, behind: 3 }),
    ).toBe(
      "main copy has diverged (2 ahead, 3 behind) — reconcile it by hand before launching",
    );
  });
});

describe("blockedUpdateReason", () => {
  it("names uncommitted changes as what blocks the update", () => {
    expect(blockedUpdateReason(3)).toBe(
      "main copy is 3 commits behind and uncommitted changes block the update — commit or stash them first",
    );
  });
});
