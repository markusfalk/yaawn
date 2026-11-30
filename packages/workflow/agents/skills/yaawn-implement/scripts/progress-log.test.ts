import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { progressPath } from "../../../lib/yaawn-paths.js";
import {
  type ImplementChunk,
  appendVerificationFixFiles,
  checkedStepCount,
  chunkStep,
  firstOpenFix,
  firstUncheckedBlockingFix,
  fixStepCounts,
  madeProgress,
  nextChunk,
  parseUncheckedSteps,
  sanitizeStepText,
} from "./progress-log.js";

const progressLog = [
  "# Progress: #96",
  "",
  "- [x] Step 1 — parse the log",
  "  - note: kept the regex simple",
  "- [ ] Step 2 — pack the diff",
  "  - [ ] Step 2a — nested sub-step",
  "- [ ]   ",
  "- [ ] Step 3 — merge the reports",
  "",
].join("\n");

describe("parseUncheckedSteps", () => {
  it("lists the unchecked steps in log order, nested ones included", () => {
    expect(parseUncheckedSteps(progressLog)).toEqual([
      "Step 2 — pack the diff",
      "Step 2a — nested sub-step",
      "Step 3 — merge the reports",
    ]);
  });

  it("reads a log with Windows line endings", () => {
    expect(parseUncheckedSteps("- [ ] Step 1\r\n- [ ] Step 2\r\n")).toEqual([
      "Step 1",
      "Step 2",
    ]);
  });

  it("returns nothing when every step is checked", () => {
    expect(parseUncheckedSteps("- [x] Step 1\n- [x] Step 2\n")).toEqual([]);
  });

  it("returns nothing for an empty log", () => {
    expect(parseUncheckedSteps("")).toEqual([]);
  });
});

describe("checkedStepCount", () => {
  it("counts the checked steps only", () => {
    expect(checkedStepCount(progressLog)).toBe(1);
  });

  it("counts nested checked steps", () => {
    expect(checkedStepCount("- [x] Step 1\n  - [x] Step 1a\n- [ ] Step 2")).toBe(
      2,
    );
  });

  it("is zero for an empty log", () => {
    expect(checkedStepCount("")).toBe(0);
  });
});

describe("sanitizeStepText", () => {
  it("keeps plain step text unchanged", () => {
    expect(sanitizeStepText("Step 2 — pack the diff")).toBe(
      "Step 2 — pack the diff",
    );
  });

  it("replaces control characters with single spaces", () => {
    expect(sanitizeStepText("Step\t2\u0000done\u009bnow")).toBe(
      "Step 2 done now",
    );
  });

  it("removes zero-width and bidi characters", () => {
    expect(sanitizeStepText("St\u200bep\u202e 2\u2066\ufeff")).toBe("Step 2");
  });

  it("replaces backticks so the step cannot close the prompt's fence", () => {
    expect(sanitizeStepText("run ```rm -rf``` now")).toBe(
      "run '''rm -rf''' now",
    );
  });

  it("collapses whitespace and trims", () => {
    expect(sanitizeStepText("  Step   2  ")).toBe("Step 2");
  });

  it("caps the step at 500 characters", () => {
    expect(sanitizeStepText("a".repeat(600))).toBe(`${"a".repeat(500)}…`);
  });

  it("keeps a step of exactly 500 characters whole", () => {
    expect(sanitizeStepText("a".repeat(500))).toBe("a".repeat(500));
  });
});

describe("nextChunk", () => {
  it("starts with chunk 1 when no progress log exists yet", () => {
    const chunk = nextChunk(null);

    expect(chunk?.index).toBe(1);
    expect(chunk?.step).toContain("No progress log exists yet");
  });

  it("works only the first unchecked step (K=1)", () => {
    expect(nextChunk(progressLog)).toEqual({
      index: 2,
      step: "Step 2 — pack the diff",
    });
  });

  it("numbers the chunk by the steps already checked, so a resumed run never reuses a number", () => {
    const resumed = "- [x] Step 1\n- [x] Step 2\n- [x] Step 3\n- [ ] Step 4\n";

    expect(nextChunk(resumed)?.index).toBe(4);
  });

  it("sanitizes the step before it reaches the prompt", () => {
    expect(nextChunk("- [ ] Step 1 `whoami`\u202e")?.step).toBe(
      "Step 1 'whoami'",
    );
  });

  it("is null when no unchecked step is left", () => {
    expect(nextChunk("- [x] Step 1\n- [x] Step 2\n")).toBeNull();
  });
});

describe("chunkStep", () => {
  it("takes the number from a step that names its own and sends the text after it", () => {
    expect(chunkStep({ index: 4, step: "Step 3 — Step bullets" })).toEqual({
      step: 3,
      text: "Step bullets",
    });
  });

  it("keeps a fix step's text whole under the chunk's number", () => {
    expect(chunkStep({ index: 4, step: "Fix 2 — blocking — Missing guard" })).toEqual({
      step: 4,
      text: "Fix 2 — blocking — Missing guard",
    });
  });

  it("gives a step without a number the chunk's number", () => {
    expect(chunkStep({ index: 2, step: "pack the diff" })).toEqual({
      step: 2,
      text: "pack the diff",
    });
  });

  it("keeps a step that names a number without any text after it whole", () => {
    expect(chunkStep({ index: 2, step: "Step 2" })).toEqual({ step: 2, text: "Step 2" });
  });

  it("keeps a step numbered 0 whole under the chunk's number", () => {
    expect(chunkStep({ index: 2, step: "Step 0 — setup" })).toEqual({
      step: 2,
      text: "Step 0 — setup",
    });
  });

  it("names the progress log's creation when no progress log exists yet", () => {
    const firstChunk = nextChunk(null) as ImplementChunk;

    expect(chunkStep(firstChunk)).toEqual({ step: 1, text: "creating the progress log" });
  });
});

describe("madeProgress", () => {
  const oneChecked = "- [x] Step 1\n- [ ] Step 2\n";
  const twoChecked = "- [x] Step 1\n- [x] Step 2\n";

  it("is true when the chunk created the log with a checked step", () => {
    expect(madeProgress(null, oneChecked)).toBe(true);
  });

  it("is true when the chunk checked a new step", () => {
    expect(madeProgress(oneChecked, twoChecked)).toBe(true);
  });

  it("is false when the chunk checked no new step", () => {
    expect(madeProgress(oneChecked, oneChecked)).toBe(false);
  });

  it("is false when the chunk only created an unchecked log", () => {
    expect(madeProgress(null, "- [ ] Step 1\n")).toBe(false);
  });

  it("is false when the progress log is missing after the chunk", () => {
    expect(madeProgress(oneChecked, null)).toBe(false);
    expect(madeProgress(null, null)).toBe(false);
  });

  it("is false when the chunk unchecked steps", () => {
    expect(madeProgress(twoChecked, oneChecked)).toBe(false);
  });
});

describe("firstOpenFix", () => {
  const twoFixes =
    "- [x] Step 1\n- [x] Fix 1 — Missing guard — guard added\n- [x] Fix 2 — Typo — fixed\n";

  it("is null when every fix step of the numbers is checked", () => {
    expect(firstOpenFix(twoFixes, [1, 2])).toBeNull();
  });

  it("is null when no number is given", () => {
    expect(firstOpenFix("- [x] Step 1\n", [])).toBeNull();
  });

  it("names a fix step the log never wrote as missing", () => {
    expect(firstOpenFix("- [x] Step 1\n", [1])).toBe(
      "Fix 1 — missing from the progress log",
    );
  });

  it("names the first given number missing after the checked ones", () => {
    expect(firstOpenFix(twoFixes, [1, 3])).toBe(
      "Fix 3 — missing from the progress log",
    );
  });

  it("returns the open line of a fix step left unchecked", () => {
    expect(
      firstOpenFix(
        "- [x] Fix 1 — A — done\n- [ ] Fix 2 — blocking — B (`b.ts:1`)\n",
        [1, 2],
      ),
    ).toBe("Fix 2 — blocking — B (`b.ts:1`)");
  });

  it("does not take a checked Fix 10 for Fix 1", () => {
    expect(firstOpenFix("- [x] Fix 10 — A — done\n", [1])).toBe(
      "Fix 1 — missing from the progress log",
    );
  });

  it("checks only the given numbers", () => {
    expect(
      firstOpenFix("- [ ] Fix 1 — blocking — A\n- [x] Fix 2 — B — done\n", [2]),
    ).toBeNull();
  });

  it("reads the latest fix step of a number: a new open line wins over an older checked one", () => {
    expect(
      firstOpenFix("- [x] Fix 1 — A — done\n- [ ] Fix 1 — blocking — A again\n", [1]),
    ).toBe("Fix 1 — blocking — A again");
  });

  it("reads the latest fix step of a number: a new checked line wins over an older open one", () => {
    expect(
      firstOpenFix("- [ ] Fix 1 — blocking — A\n- [x] Fix 1 — A — done\n", [1]),
    ).toBeNull();
  });

  it("names a reopened number missing until the turn wrote a new fix step for it", () => {
    const earlierTurn = "- [x] Fix 1 — A — done\n";

    expect(firstOpenFix(earlierTurn, [1], fixStepCounts(earlierTurn))).toBe(
      "Fix 1 — missing from the progress log",
    );
  });

  it("takes the turn's new checked fix step for a reopened number", () => {
    const earlierTurn = "- [x] Fix 1 — A — done\n";

    expect(
      firstOpenFix(
        `${earlierTurn}- [x] Fix 1 — A — done again\n`,
        [1],
        fixStepCounts(earlierTurn),
      ),
    ).toBeNull();
  });
});

describe("fix-step lines tagged with their turn", () => {
  // An earlier turn's untagged line and the security turn's tagged lines.
  const tagged = [
    "- [x] Fix 1 — Missing guard — guard added",
    "- [x] Fix 1 — Missing guard — guard added again [security c1]",
    "- [ ] Fix 2 — blocking — Unchecked input (`b.ts:1`) [security c1]",
  ].join("\n");

  it("counts tagged and untagged fix-step lines alike", () => {
    expect([...fixStepCounts(tagged)]).toEqual([
      [1, 2],
      [2, 1],
    ]);
  });

  it("takes a tagged checked line past the earlier turn's lines as the turn's own", () => {
    expect(
      firstOpenFix(tagged, [1], fixStepCounts("- [x] Fix 1 — Missing guard — guard added\n")),
    ).toBeNull();
  });

  it("returns a tagged open line with its tag", () => {
    expect(firstOpenFix(tagged, [1, 2])).toBe(
      "Fix 2 — blocking — Unchecked input (`b.ts:1`) [security c1]",
    );
  });

  it("reads a tagged open blocking line as blocking", () => {
    expect(firstUncheckedBlockingFix(tagged, [2])).toBe(
      "Fix 2 — blocking — Unchecked input (`b.ts:1`) [security c1]",
    );
  });
});

describe("fixStepCounts", () => {
  it("counts the fix-step lines of every number, checked and open", () => {
    expect([
      ...fixStepCounts(
        "- [x] Fix 1 — A — done\n- [ ] Fix 2 — blocking — B\n- [ ] Fix 1 — blocking — A again\n- [x] Step 1\n",
      ),
    ]).toEqual([
      [1, 2],
      [2, 1],
    ]);
  });
});

describe("firstUncheckedBlockingFix", () => {
  it("returns the open line when a given number's latest fix step is open and blocking", () => {
    expect(
      firstUncheckedBlockingFix(
        "- [x] Fix 1 — A — done\n- [ ] Fix 1 — blocking — A again\n",
        [1],
      ),
    ).toBe("Fix 1 — blocking — A again");
  });

  it("is null when the latest fix step is checked though an older one is open and blocking", () => {
    expect(
      firstUncheckedBlockingFix("- [ ] Fix 1 — blocking — A\n- [x] Fix 1 — A — done\n", [1]),
    ).toBeNull();
  });

  it("is null for an open blocking fix step of a number not given", () => {
    expect(firstUncheckedBlockingFix("- [ ] Fix 2 — blocking — B\n", [1])).toBeNull();
  });

  it("is null for an open non-blocking fix step", () => {
    expect(firstUncheckedBlockingFix("- [ ] Fix 1 — non-blocking — A\n", [1])).toBeNull();
  });
});

// Mirrors the orchestrator's chunk loop: logsAfterChunk[i] is the progress
// log a chunk session leaves behind, starting from no log at all.
function runChunkLoop(logsAfterChunk: (string | null)[]): {
  launched: ImplementChunk[];
  outcome: "finished" | "stuck";
} {
  const launched: ImplementChunk[] = [];
  let before: string | null = null;
  for (;;) {
    const chunk = nextChunk(before);
    if (chunk === null) return { launched, outcome: "finished" };
    const after = logsAfterChunk[launched.length] ?? null;
    launched.push(chunk);
    if (!madeProgress(before, after)) return { launched, outcome: "stuck" };
    before = after;
  }
}

describe("implement chunk loop", () => {
  it("launches one session per step until no unchecked step is left", () => {
    const { launched, outcome } = runChunkLoop([
      "- [x] Step 1\n- [ ] Step 2\n- [ ] Step 3\n",
      "- [x] Step 1\n- [x] Step 2\n- [ ] Step 3\n",
      "- [x] Step 1\n- [x] Step 2\n- [x] Step 3\n",
    ]);

    expect(outcome).toBe("finished");
    expect(launched.map((chunk) => chunk.index)).toEqual([1, 2, 3]);
    expect(launched.slice(1).map((chunk) => chunk.step)).toEqual([
      "Step 2",
      "Step 3",
    ]);
  });

  it("fails closed when a chunk checks no new step", () => {
    const stuckLog = "- [x] Step 1\n- [ ] Step 2\n";
    const { launched, outcome } = runChunkLoop([stuckLog, stuckLog]);

    expect(outcome).toBe("stuck");
    expect(launched.map((chunk) => chunk.index)).toEqual([1, 2]);
  });

  it("fails closed when the first chunk writes no progress log", () => {
    const { launched, outcome } = runChunkLoop([null]);

    expect(outcome).toBe("stuck");
    expect(launched).toHaveLength(1);
  });

  it("moves on when a chunk checks more than its own step", () => {
    const { launched, outcome } = runChunkLoop([
      "- [x] Step 1\n- [x] Step 2\n- [ ] Step 3\n",
      "- [x] Step 1\n- [x] Step 2\n- [x] Step 3\n",
    ]);

    expect(outcome).toBe("finished");
    expect(launched.map((chunk) => chunk.index)).toEqual([1, 3]);
  });
});

describe("appendVerificationFixFiles", () => {
  let dir: string;
  let previousCwd: string;

  const readLog = (): string => readFileSync(progressPath(96), "utf-8");

  beforeEach(() => {
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), "yaawn-progress-log-"));
    process.chdir(dir);
    mkdirSync(".yaawn/plans", { recursive: true });
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  it("creates the section at the end of the log", () => {
    writeFileSync(progressPath(96), "- [x] Step 1\n");

    appendVerificationFixFiles(96, 1, ["src/a.ts", "src/b.ts"]);

    expect(readLog()).toBe(
      "- [x] Step 1\n\n## Verification fixes\n\n" +
        "- verify-fix-1 — changed files (recorded by the run): `src/a.ts`, `src/b.ts`\n",
    );
  });

  it("inserts at the end of the section, before the next heading", () => {
    writeFileSync(
      progressPath(96),
      "## Verification fixes\n\n- verify-fix-1 — note\n\n## Later\n\ntext\n",
    );

    appendVerificationFixFiles(96, 2, ["a.ts"]);

    const log = readLog();
    expect(log.indexOf("- verify-fix-2 — changed files")).toBeGreaterThan(
      log.indexOf("- verify-fix-1 — note"),
    );
    expect(log.indexOf("- verify-fix-2 — changed files")).toBeLessThan(
      log.indexOf("## Later"),
    );
  });

  it("writes none for a session that changed no file", () => {
    appendVerificationFixFiles(96, 1, []);

    expect(readLog()).toContain(
      "- verify-fix-1 — changed files (recorded by the run): none",
    );
  });

  it("sanitizes the file names", () => {
    appendVerificationFixFiles(96, 1, ["a`b\nc.ts"]);

    expect(readLog()).toContain("`a'b c.ts`");
  });
});
