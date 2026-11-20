import { describe, expect, it } from "vitest";
import {
  branchName,
  isPrototype,
  prototypeLabel,
  titleSlug,
  worktreeName,
} from "./yaawn-worktree-names.js";

const title = "Move worktree creation inside project";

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

describe("branchName", () => {
  it("names the issue branch yaawn/<n>-<slug>", () => {
    expect(branchName(25, ["Yaawn: Ready To Implement"], title)).toBe(
      "yaawn/25-move-worktree-creation-inside-project",
    );
  });

  it("shares the worktree folder's name, with a slash instead of the first dash", () => {
    expect(branchName(25, [], title).replace("/", "-")).toBe(worktreeName(25, title));
  });

  it("falls back to yaawn/<n> when the title has no slug", () => {
    expect(branchName(25)).toBe("yaawn/25");
  });

  it("keeps a traversal title out of the issue branch", () => {
    expect(branchName(25, [], "../../-escape..")).toBe("yaawn/25-escape");
  });

  it("rejects an invalid issue number", () => {
    expect(() => branchName(0, [], title)).toThrow();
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
