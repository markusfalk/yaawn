import { describe, it, expect } from "vitest";
import {
  type GitRunner,
  anyIssueWorktreeFromPorcelain,
  fastForwardWorktree,
  type RemovalFacts,
  type StartPointFacts,
  type WorktreeLayout,
  type WorktreeState,
  branchName,
  blockedUpdateReason,
  branchWorktreeFromPorcelain,
  classifyMainCopyState,
  classifyRemoval,
  classifyWorktree,
  decideStartPoint,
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
  readStartPointFacts,
  readWorktreeState,
  removeIssueWorktree,
  titleSlug,
  worktreeAddArgs,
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

const gitFailure = (status: number, stderr = ""): Error =>
  Object.assign(new Error("Command failed"), { status, stderr });

// Answers each git call by its subcommand; an Error answer is thrown.
const fakeGit = (
  answers: Record<string, string | Error>,
  calls: string[][] = [],
): GitRunner => (args) => {
  calls.push(args);
  const subcommand = args[0] === "-C" ? args[2] : args[0];
  const answer = answers[subcommand] ?? "";
  if (answer instanceof Error) throw answer;
  return answer;
};

const cleanState: WorktreeState = {
  untracked: [],
  uncommitted: [],
  hasUpstream: true,
  unpushed: 0,
};

const removalFacts = (overrides: Partial<RemovalFacts>): RemovalFacts => ({
  issue: 25,
  check: { status: "ok", path: ownWorktree, message: "" },
  mainCopy,
  toplevel: mainCopy,
  state: cleanState,
  ...overrides,
});

const removalWith = (state: Partial<WorktreeState>) =>
  classifyRemoval(removalFacts({ state: { ...cleanState, ...state } }));

describe("classifyRemoval", () => {
  it("offers a clean, pushed worktree for removal", () => {
    expect(classifyRemoval(removalFacts({}))).toEqual({
      kind: "removable",
      worktree: { path: ownWorktree, branch: "yaawn/25", mainCopy },
    });
  });

  it("keeps the main copy", () => {
    const result = classifyRemoval(
      removalFacts({ check: { status: "warn", path: mainCopy, message: "" }, state: null }),
    );
    expect(result).toEqual({
      kind: "stays",
      reason: `#25 has no worktree of its own — the main copy ${mainCopy} stays`,
    });
  });

  it("keeps the worktree when the check failed", () => {
    const result = classifyRemoval(
      removalFacts({ check: { status: "fail", path: null, message: "is locked" }, state: null }),
    );
    expect(result).toEqual({ kind: "stays", reason: "is locked" });
  });

  it("keeps the worktree the session runs in and points to the main copy", () => {
    const result = classifyRemoval(removalFacts({ toplevel: ownWorktree }));
    expect(result).toEqual({
      kind: "stays",
      reason: `this session runs inside #25's worktree ${ownWorktree} — run from the main copy ${mainCopy} to be offered its removal`,
    });
  });

  it("keeps the worktree when the session runs in a subdirectory of it", () => {
    const result = classifyRemoval(removalFacts({ toplevel: `${ownWorktree}/packages` }));
    expect(result.kind).toBe("stays");
  });

  it("names every blocking untracked file", () => {
    expect(removalWith({ untracked: ["notes.md", "draft/idea.ts"] })).toEqual({
      kind: "stays",
      reason: `worktree ${ownWorktree} stays — untracked files would be lost: notes.md, draft/idea.ts`,
    });
  });

  it("keeps a worktree with uncommitted changes", () => {
    expect(removalWith({ uncommitted: ["src/app.ts"] })).toEqual({
      kind: "stays",
      reason: `worktree ${ownWorktree} stays — it has uncommitted changes: src/app.ts`,
    });
  });

  it("keeps a worktree whose branch has no upstream", () => {
    expect(removalWith({ hasUpstream: false })).toEqual({
      kind: "stays",
      reason: `worktree ${ownWorktree} stays — branch yaawn/25 has no upstream, so its commits exist only here`,
    });
  });

  it("keeps a worktree with unpushed commits", () => {
    expect(removalWith({ unpushed: 2 })).toEqual({
      kind: "stays",
      reason: `worktree ${ownWorktree} stays — branch yaawn/25 has 2 commits not pushed yet`,
    });
  });

  it("keeps the worktree when its state could not be read", () => {
    expect(classifyRemoval(removalFacts({ state: null })).kind).toBe("stays");
  });
});

describe("readWorktreeState", () => {
  it("lists untracked files and uncommitted changes", () => {
    const run = fakeGit({
      "ls-files": "notes.md\0draft/idea.ts\0",
      status: " M src/app.ts\nA  src/new.ts\n",
      "rev-list": "0\n",
    });
    expect(readWorktreeState(ownWorktree, run)).toEqual({
      untracked: ["notes.md", "draft/idea.ts"],
      uncommitted: ["src/app.ts", "src/new.ts"],
      hasUpstream: true,
      unpushed: 0,
    });
  });

  it("asks git only for files that are not ignored", () => {
    const calls: string[][] = [];
    readWorktreeState(ownWorktree, fakeGit({ "rev-list": "0" }, calls));
    expect(calls).toContainEqual([
      "-C", ownWorktree, "ls-files", "--others", "--exclude-standard", "-z",
    ]);
  });

  it("counts unpushed commits", () => {
    expect(readWorktreeState(ownWorktree, fakeGit({ "rev-list": "3\n" })).unpushed).toBe(3);
  });

  it("notices a missing upstream without counting commits", () => {
    const calls: string[][] = [];
    const state = readWorktreeState(
      ownWorktree,
      fakeGit({ "rev-parse": gitFailure(128) }, calls),
    );
    expect(state.hasUpstream).toBe(false);
    expect(calls.some((args) => args.includes("rev-list"))).toBe(false);
  });
});

describe("removeIssueWorktree", () => {
  const target = { path: ownWorktree, mainCopy };

  it("removes the worktree and its branch from the main copy", () => {
    const calls: string[][] = [];
    expect(removeIssueWorktree(25, target, fakeGit({}, calls))).toEqual({
      kind: "removed",
      worktree: ownWorktree,
      branch: "yaawn/25",
    });
    expect(calls).toEqual([
      ["-C", mainCopy, "worktree", "remove", ownWorktree],
      ["-C", mainCopy, "branch", "-d", "yaawn/25"],
    ]);
  });

  it("never forces the removal", () => {
    const calls: string[][] = [];
    removeIssueWorktree(25, target, fakeGit({}, calls));
    const flags = calls.flat();
    expect(flags).not.toContain("--force");
    expect(flags).not.toContain("-f");
    expect(flags).not.toContain("-D");
  });

  it("removes nothing when git refuses to remove the worktree", () => {
    const calls: string[][] = [];
    const run = fakeGit(
      { worktree: gitFailure(128, "fatal: contains modified or untracked files") },
      calls,
    );
    expect(removeIssueWorktree(25, target, run)).toEqual({
      kind: "worktree-kept",
      worktree: ownWorktree,
      branch: "yaawn/25",
      reason: "fatal: contains modified or untracked files",
    });
    expect(calls.some((args) => args.includes("branch"))).toBe(false);
  });

  it("reports the kept branch when git refuses to delete it", () => {
    const run = fakeGit({ branch: gitFailure(1, "error: the branch is not fully merged") });
    expect(removeIssueWorktree(25, target, run)).toEqual({
      kind: "branch-kept",
      worktree: ownWorktree,
      branch: "yaawn/25",
      reason: "error: the branch is not fully merged",
    });
  });

  it("refuses to remove the main copy", () => {
    const calls: string[][] = [];
    const result = removeIssueWorktree(25, { path: mainCopy, mainCopy }, fakeGit({}, calls));
    expect(result.kind).toBe("worktree-kept");
    expect(calls).toEqual([]);
  });

  it("refuses a relative worktree path", () => {
    const calls: string[][] = [];
    const result = removeIssueWorktree(25, { path: "yaawn-25", mainCopy }, fakeGit({}, calls));
    expect(result.kind).toBe("worktree-kept");
    expect(calls).toEqual([]);
  });

  it("rejects an issue that is not a positive integer", () => {
    expect(() => removeIssueWorktree(0, target, fakeGit({}))).toThrow();
  });
});

const startFacts = (overrides: Partial<StartPointFacts>): StartPointFacts => ({
  branch: "yaawn/25",
  localBranchExists: false,
  remote: "origin",
  lookup: { exitCode: 0, reason: "" },
  ...overrides,
});

describe("decideStartPoint", () => {
  it("reuses an existing local branch", () => {
    expect(decideStartPoint(startFacts({ localBranchExists: true }))).toEqual({ kind: "reuse" });
  });

  it("tracks the branch the remote has", () => {
    expect(decideStartPoint(startFacts({}))).toEqual({
      kind: "track",
      remote: "origin",
      upstream: "origin/yaawn/25",
    });
  });

  it("starts from HEAD when the remote lacks the branch", () => {
    const facts = startFacts({ lookup: { exitCode: 2, reason: "" } });
    expect(decideStartPoint(facts)).toEqual({ kind: "head" });
  });

  it("starts from HEAD when no remote is configured", () => {
    expect(decideStartPoint(startFacts({ remote: null, lookup: null }))).toEqual({ kind: "head" });
  });

  it("fails when the remote cannot be reached", () => {
    const facts = startFacts({ lookup: { exitCode: 128, reason: "fatal: could not read from remote" } });
    expect(decideStartPoint(facts)).toEqual({
      kind: "fail",
      reason: "could not reach origin to look up yaawn/25 — remote unreachable: fatal: could not read from remote",
    });
  });

  it("fails when a remote was not looked up", () => {
    expect(decideStartPoint(startFacts({ lookup: null })).kind).toBe("fail");
  });
});

describe("worktreeAddArgs", () => {
  it("checks out an existing branch", () => {
    expect(worktreeAddArgs(ownWorktree, "yaawn/25", { kind: "reuse" })).toEqual([
      "worktree", "add", ownWorktree, "yaawn/25",
    ]);
  });

  it("creates the branch tracking the remote one", () => {
    const start = { kind: "track", remote: "origin", upstream: "origin/yaawn/25" } as const;
    expect(worktreeAddArgs(ownWorktree, "yaawn/25", start)).toEqual([
      "worktree", "add", "--track", "-b", "yaawn/25", ownWorktree, "origin/yaawn/25",
    ]);
  });

  it("creates the branch from HEAD", () => {
    expect(worktreeAddArgs(ownWorktree, "yaawn/25", { kind: "head" })).toEqual([
      "worktree", "add", "-b", "yaawn/25", ownWorktree, "HEAD",
    ]);
  });
});

describe("readStartPointFacts", () => {
  const missingLocally = { "show-ref": gitFailure(1) };

  it("skips the remote when the local branch exists", () => {
    const calls: string[][] = [];
    expect(readStartPointFacts("yaawn/25", fakeGit({}, calls)).localBranchExists).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it("looks the branch up on the main copy's upstream remote", () => {
    const calls: string[][] = [];
    const run = fakeGit({ ...missingLocally, "symbolic-ref": "main\n", config: "origin\n" }, calls);
    expect(readStartPointFacts("yaawn/25", run)).toEqual(
      startFacts({ lookup: { exitCode: 0, reason: "" } }),
    );
    expect(calls).toContainEqual(["ls-remote", "--exit-code", "origin", "refs/heads/yaawn/25"]);
  });

  it("records the exit code of a failed lookup", () => {
    const run = fakeGit({
      ...missingLocally,
      "symbolic-ref": "main",
      config: "origin",
      "ls-remote": gitFailure(2),
    });
    expect(readStartPointFacts("yaawn/25", run).lookup?.exitCode).toBe(2);
  });

  it("looks up no remote when the main copy has no upstream", () => {
    const run = fakeGit({ ...missingLocally, "symbolic-ref": "main", config: gitFailure(1) });
    expect(readStartPointFacts("yaawn/25", run).remote).toBeNull();
  });

  it("refuses a remote name that could pass for an option", () => {
    const run = fakeGit({ ...missingLocally, "symbolic-ref": "main", config: "--upload-pack=x" });
    expect(() => readStartPointFacts("yaawn/25", run)).toThrow();
  });

  it("refuses an unexpected branch name", () => {
    expect(() => readStartPointFacts("--force", fakeGit({}))).toThrow();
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

describe("fastForwardWorktree", () => {
  const notAncestor = Object.assign(new Error("not ancestor"), { status: 1 });
  const fakeGit = (facts: {
    head: string;
    ancestors: string[];
    changes?: string;
  }): { run: GitRunner; calls: string[][] } => {
    const calls: string[][] = [];
    const run: GitRunner = (args) => {
      calls.push(args);
      if (args[0] === "rev-parse") return "main\n";
      if (args[2] === "rev-parse") return `${facts.head}\n`;
      if (args[0] === "merge-base") {
        if (facts.ancestors.includes(`${args[2]}..${args[3]}`)) return "";
        throw notAncestor;
      }
      if (args[2] === "status") return facts.changes ?? "";
      return "";
    };
    return { run, calls };
  };
  const merged = (calls: string[][]): boolean =>
    calls.some((args) => args.includes("--ff-only"));

  it("fast-forwards a clean worktree that lags the main copy", () => {
    const { run, calls } = fakeGit({ head: "old", ancestors: ["old..main"] });
    expect(fastForwardWorktree("/wt", run)).toBeNull();
    expect(merged(calls)).toBe(true);
  });

  it("leaves an up-to-date worktree alone", () => {
    const { run, calls } = fakeGit({ head: "main", ancestors: [] });
    expect(fastForwardWorktree("/wt", run)).toBeNull();
    expect(merged(calls)).toBe(false);
  });

  it("keeps a branch with commits of its own on its base", () => {
    const { run, calls } = fakeGit({ head: "own", ancestors: [] });
    expect(fastForwardWorktree("/wt", run)).toMatch(/commits of its own/);
    expect(merged(calls)).toBe(false);
  });

  it("keeps a worktree with changes outside the plans on its base", () => {
    const { run, calls } = fakeGit({
      head: "old",
      ancestors: ["old..main"],
      changes: " M src/index.ts",
    });
    expect(fastForwardWorktree("/wt", run)).toMatch(/uncommitted changes/);
    expect(merged(calls)).toBe(false);
  });
});
