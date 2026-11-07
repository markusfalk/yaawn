import { describe, expect, it } from "vitest";
import {
  blockedUpdateReason,
  classifyMainCopyState,
  describeMainCopyState,
  parseAheadBehind,
} from "./yaawn-main-copy-sync.js";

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
