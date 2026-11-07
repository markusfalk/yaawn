import { describe, expect, it } from "vitest";
import {
  anyIssueWorktreeFromPorcelain,
  branchWorktreeFromPorcelain,
  entriesFromPorcelain,
  isBareLayout,
  issueWorktreeAndBranchFromPorcelain,
  issueWorktreeFromPorcelain,
  mainCopyFromPorcelain,
  projectRootFromPorcelain,
  worktreePathFor,
  worktreesFromPorcelain,
} from "./yaawn-porcelain.js";
import { prototypeLabel, worktreeName } from "./yaawn-worktree-names.js";

const projectRoot = "/home/dev/repo";

const mainCopy = "/home/dev/repo/main";

const title = "Move worktree creation inside project";

const ownWorktree = "/home/dev/repo/yaawn-25-move-worktree-creation-inside-project";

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

const classicPorcelain = [
  `worktree ${projectRoot}`,
  "HEAD 1111111111111111111111111111111111111111",
  "branch refs/heads/main",
  "",
].join("\n");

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
    expect(isBareLayout(classicPorcelain)).toBe(false);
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

describe("anyIssueWorktreeFromPorcelain", () => {
  const prototypeWorktree = `${projectRoot}/prototype/yaawn-31-old-title`;
  const withPrototype = [
    porcelain,
    "",
    `worktree ${prototypeWorktree}`,
    "HEAD 3333333333333333333333333333333333333333",
    "branch refs/heads/prototype/yaawn-31-old-title",
    "",
  ].join("\n");

  it("finds an issue's worktree and a prototype's without knowing its labels", () => {
    expect(anyIssueWorktreeFromPorcelain(withPrototype, 25)).toBe(ownWorktree);
    expect(anyIssueWorktreeFromPorcelain(withPrototype, 31)).toBe(prototypeWorktree);
  });

  it("does not match an issue with a longer number", () => {
    expect(anyIssueWorktreeFromPorcelain(withPrototype, 3)).toBeNull();
  });
});
