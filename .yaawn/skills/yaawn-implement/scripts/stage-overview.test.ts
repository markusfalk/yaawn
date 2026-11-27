import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { tableCells } from "../../../lib/yaawn-markdown.js";
import { reviewPerspectives } from "../../../lib/yaawn-review-perspectives.js";
import {
  stepStatesPath,
  type VerifyOvernightRecord,
  verifyOvernightPath,
} from "../../../lib/yaawn-verification.js";
import { type ReviewState, type StoredTurn, writeReviewState } from "./review-state.js";
import {
  fixSessionLabel,
  implementSessionLabel,
  reviewSessionLabel,
  reviewStatePath,
  summaryPath,
  verifyFixSessionLabel,
} from "./session-files.js";
import {
  reviewPerspectivesSection,
  type StageSession,
  stageOverview,
  stageRows,
  tableCell,
} from "./stage-overview.js";
import { notRunReasons, type StageProgress, type StageStatus } from "./stage-progress.js";
import type { Stage } from "./stages.js";

const passed: StageStatus = { ran: true, outcome: "passed" };
const correctnessReview = (part: number): string =>
  reviewSessionLabel({ perspective: reviewPerspectives()[0], cycle: 1 }, part);
const failed: StageStatus = { ran: true, outcome: "failed" };

const progressOf = (
  overrides: Partial<Record<Stage, StageStatus>> = {},
): StageProgress =>
  new Map<Stage, StageStatus>(
    Object.entries({
      implement: passed,
      summarize: passed,
      review: passed,
      fix: passed,
      verify: passed,
      ...overrides,
    }) as [Stage, StageStatus][],
  );

const finding = (
  title: string,
  severity: string,
  action?: string,
): string[] => [
  `### ${title}`,
  "",
  "- **Perspective:** Correctness & robustness",
  "- **Cycle:** 1",
  `- **Severity:** ${severity}`,
  ...(action ? [`- **Action:** ${action}`] : []),
  "",
];

const isBlockingFinding = (finding: string[]): boolean =>
  finding.includes("- **Severity:** blocking");

const findingsSection = (heading: string, findings: string[][]): string[] => [
  heading,
  "",
  ...(findings.length > 0 ? findings.flat() : ["No findings.", ""]),
];

const reviewReport = (blocking: number, findings: string[][]): string =>
  [
    "# Review: #96",
    "",
    "## Verdict",
    "",
    `blocking: ${blocking}`,
    `findings: ${findings.length}`,
    "",
    ...findingsSection("## Blocking findings", findings.filter(isBlockingFinding)),
    ...findingsSection(
      "## Non-blocking findings",
      findings.filter((finding) => !isBlockingFinding(finding)),
    ),
  ].join("\n");

const writeReview = (report: string): void =>
  writeFileSync(".yaawn/plans/yaawn-96-review.md", report);

const writeVerify = (
  steps: string[],
  failure?: VerifyOvernightRecord["failure"],
): void => {
  const record: VerifyOvernightRecord = {
    outcome: failure ? "failed" : "passed",
    fingerprint: "abc123",
    commands: ["npm test", "npm run lint", "npm run build"],
    finishedAt: "2026-01-01T00:00:00.000Z",
    ...(failure && { failure }),
  };
  writeFileSync(verifyOvernightPath(96), JSON.stringify(record));
  writeFileSync(stepStatesPath(96), steps.map((step) => `${step}\n`).join(""));
};

const rowOf = (progress: StageProgress, stage: Stage): string =>
  stageRows(96, "done", progress).find((row) => row.stage === stage)?.state ??
  "";

const tokens = (input: number, cached: number, output: number) => ({
  inputTokens: input,
  cachedTokens: cached,
  outputTokens: output,
});

// The lane's per-session usage records of a --debug run: sessions of several
// stages, one without a duration, some without usage, and one unknown label.
const debugRunSessions = (): StageSession[] => [
  {
    session: implementSessionLabel(1),
    usage: { mainAgent: tokens(1000, 500, 10), subagents: tokens(200, 0, 5) },
    durationMs: 60_000,
  },
  {
    session: implementSessionLabel(2),
    usage: { allAgents: tokens(2000, 1000, 20) },
    durationMs: 65_000,
  },
  { session: correctnessReview(1), usage: null, durationMs: 5_000 },
  {
    session: fixSessionLabel({ perspective: reviewPerspectives()[0], cycle: 1 }, "blocking"),
    usage: { allAgents: tokens(100, 0, 1) },
  },
  {
    session: verifyFixSessionLabel(1),
    usage: { allAgents: tokens(100, 0, 1) },
    durationMs: 3_600_000,
  },
  { session: verifyFixSessionLabel(2), usage: null, durationMs: 120_000 },
  {
    session: "unknown-session",
    usage: { allAgents: tokens(9000, 0, 9) },
    durationMs: 1,
  },
];

const debugRunProgress = (): StageProgress =>
  progressOf({
    summarize: { ran: false, reason: "stage agent not ready" },
    review: failed,
    fix: failed,
    verify: failed,
  });

describe("stage rows from the stage artifacts", () => {
  let dir: string;
  let previousCwd: string;

  beforeEach(() => {
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), "yaawn-stage-overview-"));
    process.chdir(dir);
    mkdirSync(".yaawn/plans", { recursive: true });
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  it("marks summarize unreadable when it left no summary file", () => {
    expect(rowOf(progressOf(), "summarize")).toBe(
      "unreadable — summary file missing or malformed",
    );
  });

  it("shows summarize passed when it left a summary file", () => {
    writeFileSync(summaryPath(96), "# Summary: #96 — t\n");
    expect(rowOf(progressOf(), "summarize")).toBe("passed");
  });

  it("lists only the unresolved findings with their final note in the review row", () => {
    writeReview(
      reviewReport(1, [
        finding(
          "1. Missing guard",
          "blocking",
          "unresolved — not applied — out of scope",
        ),
        finding("2. Naming", "non-blocking", "fixed — renamed the variable"),
        finding("3. Comment", "non-blocking"),
      ]),
    );
    expect(rowOf(progressOf(), "review")).toBe(
      "failed — 3 finding(s), 1 blocking; unresolved: Missing guard (not applied — out of scope); Comment (not fixed)",
    );
  });

  it("shows a review whose findings were all fixed as passed", () => {
    writeReview(
      reviewReport(0, [
        finding("1. Naming", "non-blocking", "fixed — renamed"),
      ]),
    );
    expect(rowOf(progressOf(), "review")).toBe(
      "passed — 1 finding(s), 0 blocking; all fixed",
    );
  });

  it("shows a clean review as passed with no findings", () => {
    writeReview(reviewReport(0, []));
    expect(rowOf(progressOf(), "review")).toBe("passed — no findings");
  });

  it("shows the fix row as all fixed when every finding was fixed", () => {
    writeReview(
      reviewReport(1, [
        finding("1. Missing guard", "blocking", "fixed — guarded"),
      ]),
    );
    expect(rowOf(progressOf(), "fix")).toBe("passed — all fixed");
  });

  it("shows the fix row as failed with the count still unresolved", () => {
    writeReview(
      reviewReport(1, [
        finding("1. Missing guard", "blocking", "unresolved — out of scope"),
        finding("2. Comment", "non-blocking"),
      ]),
    );
    expect(rowOf(progressOf(), "fix")).toBe("failed — 2 unresolved");
  });

  it("marks only the review rows unreadable for a malformed report", () => {
    writeFileSync(summaryPath(96), "# Summary: #96 — t\n");
    writeReview("# Review: #96\n\nno verdict here\n");
    writeVerify(["step-1 passed", "step-2 passed", "step-3 passed"]);
    expect(stageRows(96, "done", progressOf())).toEqual([
      { stage: "implement", state: "passed" },
      { stage: "summarize", state: "passed" },
      {
        stage: "review",
        state: "unreadable — review report missing or malformed",
      },
      {
        stage: "fix",
        state: "unreadable — review report missing or malformed",
      },
      { stage: "verify", state: "passed — 3/3 commands passed" },
    ]);
  });

  it.each<[string, string]>([
    [
      "a findings count that disagrees with the listed findings",
      reviewReport(1, []).replace("findings: 0", "findings: 1"),
    ],
    [
      "a blocking count that disagrees with the listed findings",
      reviewReport(0, [finding("1. Guard", "blocking", "fixed — guarded")]),
    ],
    [
      "no findings section",
      reviewReport(0, []).replace(/## Blocking findings[\s\S]*/, ""),
    ],
  ])("marks the review rows unreadable for %s", (_case, report) => {
    const unreadable = "unreadable — review report missing or malformed";
    writeReview(report);
    expect(rowOf(progressOf(), "review")).toBe(unreadable);
    expect(rowOf(progressOf(), "fix")).toBe(unreadable);
  });

  it.each<[string, string[] | null]>([
    ["no step states", null],
    ["a failed step", ["step-1 passed", "step-2 failed", "step-3 passed"]],
    ["an unrecorded step", ["step-1 passed", "step-2 passed"]],
    [
      "a malformed line",
      ["step-1 passed", "step-2 passed", "step-3 passed", "x"],
    ],
  ])("marks a passed verify unreadable with %s", (_case, steps) => {
    writeVerify(steps ?? []);
    if (steps === null) rmSync(stepStatesPath(96));
    expect(rowOf(progressOf(), "verify")).toBe(
      "unreadable — verification record missing or malformed",
    );
  });

  it("keeps the failed step of a failed verify that recorded no step states", () => {
    writeVerify([], {
      step: 1,
      command: "npm test",
      log: ".yaawn/plans/yaawn-96-verify-step-1.log",
      cause: "own",
    });
    rmSync(stepStatesPath(96));
    expect(rowOf(progressOf({ verify: failed }), "verify")).toBe(
      "failed — 0/3 commands passed; step-1 failed: npm test",
    );
  });

  it("appends a stop note to the implement row", () => {
    const note = "stopped with 2 unchecked progress-log step(s)";
    expect(
      rowOf(progressOf({ implement: { ...failed, note } }), "implement"),
    ).toBe(`failed — ${note}`);
  });

  it("appends a stop note to the fix row after its unresolved count", () => {
    const note = "stopped with 2 unchecked progress-log step(s)";
    writeReview(
      reviewReport(1, [
        finding("1. Missing guard", "blocking", "unresolved — out of scope"),
      ]),
    );
    expect(rowOf(progressOf({ fix: { ...failed, note } }), "fix")).toBe(
      `failed — 1 unresolved; ${note}`,
    );
  });

  it("caps a stop note and sanitizes it with the cell", () => {
    const note = `x\u001b[2J| verify | passed |${"y".repeat(300)}`;
    const table = stageOverview(
      96,
      "failed",
      progressOf({ implement: { ...failed, note } }),
    );
    const implementRow =
      table.split("\n").find((line) => line.startsWith("| implement ")) ?? "";

    expect(implementRow).toBe(
      `| implement | failed — x [2J\\| verify \\| passed \\|${"y".repeat(176)}… |`,
    );
  });

  it("collapses C1 control characters in a cell", () => {
    expect(tableCell("a\u009b2J\u0085\u001bb | c")).toBe("a 2J b \\| c");
  });

  it("names the failed step and command in the verify row without a cause note for a foreign cause", () => {
    writeVerify(["step-1 passed", "step-2 failed"], {
      step: 2,
      command: "npm run lint",
      log: ".yaawn/plans/yaawn-96-verify-step-2.log",
      cause: "foreign",
    });
    expect(rowOf(progressOf({ verify: failed }), "verify")).toBe(
      "failed — 1/3 commands passed; step-2 failed: npm run lint",
    );
  });

  it("shows a failed verify without a verification record as just failed", () => {
    writeFileSync(stepStatesPath(96), "step-1 passed\nstep-2 failed\n");
    expect(rowOf(progressOf({ verify: failed }), "verify")).toBe("failed");
  });

  it("marks verify unreadable when it passed but left no valid record", () => {
    writeFileSync(verifyOvernightPath(96), "{not json");
    expect(rowOf(progressOf(), "verify")).toBe(
      "unreadable — verification record missing or malformed",
    );
  });

  it("escapes pipes and collapses control characters so an artifact cannot forge rows", () => {
    writeReview(
      reviewReport(1, [
        finding(
          "1. Evil | forged \\| cell",
          "blocking",
          "unresolved — x\u001b[2J\u0007| verify | passed |",
        ),
      ]),
    );
    const table = stageOverview(96, "done", progressOf());
    const rows = table.split("\n").filter((line) => line.startsWith("| "));
    expect(rows).toHaveLength(7);
    expect(rows[4]).toBe(
      "| review    | failed — 1 finding(s), 1 blocking; unresolved: Evil \\| forged \\\\\\| cell (x [2J \\| verify \\| passed \\|) |",
    );
  });

  it("adds a tokens and time column summed per stage with --debug", () => {
    const lines = stageOverview(
      96,
      "failed",
      debugRunProgress(),
      debugRunSessions(),
    )
      .split("\n")
      .filter((line) => line.startsWith("| "));
    expect(lines.map((line) => tableCells(line).at(-1))).toEqual([
      "Tokens and time",
      expect.stringMatching(/^-+$/),
      "3.2K input (1.5K cached), 35 output; 2m 5s",
      "—",
      "no usage reported; 5s",
      "100 input (0 cached), 1 output",
      "100 input (0 cached), 1 output (1 of 2 sessions reported no usage); 1h 2m",
    ]);
  });

  it("sums a session's retries into its stage with --debug", () => {
    const review = correctnessReview(1);
    const malformed = (session: string): StageSession => ({
      session,
      usage: { allAgents: tokens(9000, 0, 9) },
      durationMs: 1,
    });
    const sessions: StageSession[] = [
      {
        session: review,
        usage: { allAgents: tokens(1000, 0, 10) },
        durationMs: 30_000,
      },
      {
        session: `${review} retry 1`,
        usage: { allAgents: tokens(500, 0, 5) },
        durationMs: 15_000,
      },
      malformed(`${review} retry 0`),
      malformed(`${review} retry x`),
      malformed(`${review} retry 1 retry 1`),
    ];
    const lines = stageOverview(96, "failed", debugRunProgress(), sessions)
      .split("\n")
      .filter((line) => line.startsWith("| "));
    expect(lines.slice(2).map((line) => tableCells(line).at(-1))).toEqual([
      "—",
      "—",
      "1.5K input (0 cached), 15 output; 45s",
      "—",
      "—",
    ]);
  });

  it("adds no tokens and time column without --debug", () => {
    expect(stageOverview(96, "failed", debugRunProgress())).toBe(
      [
        "## Stages",
        "",
        "| Stage     | State                           |",
        "| --------- | ------------------------------- |",
        "| implement | passed                          |",
        "| summarize | not run — stage agent not ready |",
        "| review    | failed                          |",
        "| fix       | failed                          |",
        "| verify    | failed                          |",
      ].join("\n"),
    );
  });

  it("pads every table line to the same width so the source stays aligned", () => {
    const table = stageOverview(
      96,
      "failed",
      debugRunProgress(),
      debugRunSessions(),
    );
    const lines = table.split("\n").filter((line) => line.startsWith("| "));
    expect(new Set(lines.map((line) => line.length)).size).toBe(1);
  });
});

describe("review perspectives section", () => {
  let dir: string;
  let previousCwd: string;

  beforeEach(() => {
    previousCwd = process.cwd();
    dir = mkdtempSync(path.join(tmpdir(), "yaawn-review-perspectives-"));
    process.chdir(dir);
    // The main copy on main: the review settings are read from it.
    execFileSync("git", ["init", "-q", "-b", "main"], { stdio: "ignore" });
    mkdirSync(".yaawn/plans", { recursive: true });
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  });

  const fingerprint = "a".repeat(64);

  const turn = (
    perspective: string,
    cycle: number,
    overrides: Partial<StoredTurn> = {},
  ): StoredTurn => ({
    perspective,
    cycle,
    state: "reviewed",
    parts: 1,
    blocking: 0,
    nonBlocking: 0,
    applied: 0,
    rejected: 0,
    numbers: [],
    blockingNumbers: [],
    fixLinesBefore: (overrides.numbers ?? []).map(() => 0),
    snapshot: fingerprint,
    finished: true,
    ...overrides,
  });

  const sitOut = (perspective: string, cycle: number): StoredTurn =>
    turn(perspective, cycle, { state: "sat out", parts: 0 });

  const nothingToJudge = (perspective: string, cycle: number): StoredTurn =>
    turn(perspective, cycle, { state: "nothing to judge" });

  // Finding 1 is blocking and was applied, finding 2 was rejected.
  const correctnessWithFindings = turn("correctness", 1, {
    blocking: 1,
    nonBlocking: 1,
    applied: 1,
    rejected: 1,
    numbers: [1, 2],
    blockingNumbers: [1],
  });

  const writeFindingsReport = (): void =>
    writeReview(
      reviewReport(1, [
        finding("1. Missing guard", "blocking", "fixed — guarded"),
        finding("2. Naming", "non-blocking", "unresolved — out of scope"),
        finding("3. Comment", "non-blocking", "fixed — reworded"),
      ]),
    );

  const writeState = (state: Partial<ReviewState>): void =>
    writeReviewState(96, {
      version: 1,
      cycles: 1,
      cycle: 1,
      turns: [],
      end: { ending: { kind: "clean" }, cyclesRun: 1, findingsRaised: false },
      ...state,
    });

  const switchOff = (perspectives: Record<string, false>): void =>
    writeFileSync(
      ".yaawn/yaawn-settings.json",
      JSON.stringify({ reviewPerspectives: perspectives }),
    );

  // Accessibility is switched off, so it takes no turn in either cycle.
  const twoCycles = (): void => {
    switchOff({ accessibility: false });
    writeFindingsReport();
    writeState({
      cycles: 3,
      cycle: 2,
      end: { ending: { kind: "clean" }, cyclesRun: 2, findingsRaised: true },
      turns: [
        correctnessWithFindings,
        turn("security", 1),
        nothingToJudge("api", 1),
        nothingToJudge("performance", 1),
        turn("maintainability", 1, {
          nonBlocking: 1,
          applied: 1,
          numbers: [3],
        }),
        turn("correctness", 2),
        sitOut("security", 2),
        nothingToJudge("api", 2),
        nothingToJudge("performance", 2),
        turn("maintainability", 2),
      ],
    });
  };

  // The cell of the perspective's row in the cycle's column.
  const cellOf = (name: string, cycle: number): string => {
    const row = (reviewPerspectivesSection(96) ?? "")
      .split("\n")
      .find((line) => line.startsWith(`| ${name} `));
    return row === undefined ? "" : tableCells(row)[cycle];
  };

  it("names a reviewed turn's findings with the applied and rejected ones", () => {
    twoCycles();
    expect(cellOf("Correctness & robustness", 1)).toBe(
      "2 findings (1 blocking); 1 applied, 1 rejected",
    );
  });

  it("names a reviewed turn that raised nothing as no findings", () => {
    twoCycles();
    expect(cellOf("Security & privacy", 1)).toBe("no findings");
  });

  it("names an on-demand perspective's turn with nothing to judge", () => {
    twoCycles();
    expect(cellOf("API & contract design", 1)).toBe("nothing to judge");
  });

  it("names a turn that sat out", () => {
    twoCycles();
    expect(cellOf("Security & privacy", 2)).toBe("sat out");
  });

  it("names a perspective without a turn in a cycle that ran as switched off", () => {
    twoCycles();
    expect(cellOf("Accessibility", 2)).toBe("switched off");
  });

  it("shows one row per perspective and one column per cycle run, then the ending line", () => {
    twoCycles();
    expect(reviewPerspectivesSection(96)).toBe(
      [
        "## Review perspectives",
        "",
        "| Perspective                  | Cycle 1                                        | Cycle 2          |",
        "| ---------------------------- | ---------------------------------------------- | ---------------- |",
        "| Correctness & robustness     | 2 findings (1 blocking); 1 applied, 1 rejected | no findings      |",
        "| Security & privacy           | no findings                                    | sat out          |",
        "| API & contract design        | nothing to judge                               | nothing to judge |",
        "| Performance & scalability    | nothing to judge                               | nothing to judge |",
        "| Accessibility                | switched off                                   | switched off     |",
        "| Maintainability & clean code | 1 finding (0 blocking); 1 applied, 0 rejected  | no findings      |",
        "",
        "Review ended: clean (2 of 3 cycle(s) run)",
      ].join("\n"),
    );
  });

  it("names the turns a stopped review did not reach as not run and says where it stopped", () => {
    writeState({
      cycles: 2,
      end: null,
      turns: [
        turn("correctness", 1),
        turn("security", 1, { state: "started", parts: 0, finished: false }),
      ],
    });
    expect(reviewPerspectivesSection(96)?.split("\n").slice(4)).toEqual([
      "| Correctness & robustness     | no findings         |",
      "| Security & privacy           | review not finished |",
      "| API & contract design        | not run             |",
      "| Performance & scalability    | not run             |",
      "| Accessibility                | not run             |",
      "| Maintainability & clean code | not run             |",
      "",
      "Review stopped in cycle 1 of 2",
    ]);
  });

  it("names a switched-on perspective the review ended before reaching as not run", () => {
    // Stopped in cycle 2, then relaunched with reviewCycles lowered to 1.
    writeState({
      cycles: 1,
      cycle: 2,
      end: { ending: { kind: "configured" }, cyclesRun: 2, findingsRaised: false },
      turns: [
        ...["correctness", "security", "maintainability"].map((id) => turn(id, 1)),
        ...["api", "performance", "accessibility"].map((id) => nothingToJudge(id, 1)),
        turn("correctness", 2),
      ],
    });
    expect(cellOf("Security & privacy", 2)).toBe("not run");
  });

  it("names a perspective without a turn as switched off when the review ended with every perspective switched off", () => {
    writeState({
      cycle: 1,
      end: { ending: { kind: "switched off" }, cyclesRun: 1, findingsRaised: false },
      turns: [turn("correctness", 1)],
    });
    expect(cellOf("Security & privacy", 1)).toBe("switched off");
  });

  it("names a perspective the settings switch off as switched off in a stopped review", () => {
    switchOff({ maintainability: false });
    writeState({ end: null, turns: [turn("correctness", 1)] });
    expect(cellOf("Maintainability & clean code", 1)).toBe("switched off");
  });

  it("shows only the ending line when there was nothing to review", () => {
    writeState({
      end: { ending: { kind: "nothing to review" }, cyclesRun: 0, findingsRaised: false },
    });
    expect(reviewPerspectivesSection(96)).toBe(
      [
        "## Review perspectives",
        "",
        "Review ended: nothing to review (0 of 1 cycle(s) run)",
      ].join("\n"),
    );
  });

  it("reads the review and fix rows as not run when there was nothing to review", () => {
    const nothing: StageStatus = { ran: false, reason: notRunReasons.nothingToReview };
    const progress = progressOf({ review: nothing, fix: nothing });
    expect([rowOf(progress, "review"), rowOf(progress, "fix")]).toEqual([
      "not run — nothing to review",
      "not run — nothing to review",
    ]);
  });

  it("names a reviewed turn whose fix did not finish", () => {
    writeFindingsReport();
    writeState({
      end: null,
      turns: [{ ...correctnessWithFindings, applied: 0, rejected: 0, finished: false }],
    });
    expect(cellOf("Correctness & robustness", 1)).toBe(
      "2 findings (1 blocking); fix not finished",
    );
  });

  it("adds the parts line when a turn was reviewed in parts", () => {
    writeState({ turns: [turn("correctness", 1, { parts: 3 })] });
    expect(reviewPerspectivesSection(96)?.split("\n").at(-1)).toBe(
      "Reviewed in 3 parts plus a whole-change pass",
    );
  });

  it("adds no section without a stored review position", () => {
    expect(reviewPerspectivesSection(96)).toBeNull();
  });

  it("adds no section when every perspective is switched off and no turn ran", () => {
    writeState({
      end: { ending: { kind: "switched off" }, cyclesRun: 0, findingsRaised: false },
    });
    expect(reviewPerspectivesSection(96)).toBeNull();
  });

  it("shows a fixed line without the file's text for an invalid stored review position", () => {
    writeFileSync(reviewStatePath(96), '{"version": "| forged | row |"}');
    expect(reviewPerspectivesSection(96)).toBe(
      ["## Review perspectives", "", "unreadable — stored review position malformed"].join("\n"),
    );
  });

  it("reads the review row as not run when every perspective is switched off", () => {
    const off: StageStatus = { ran: false, reason: notRunReasons.switchedOff };
    expect(rowOf(progressOf({ review: off, fix: off }), "review")).toBe(
      "not run — every perspective is switched off",
    );
  });
});
