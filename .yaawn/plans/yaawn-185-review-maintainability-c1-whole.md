# Review: #185 — Maintainability & clean code, whole-change pass

## Verdict

blocking: 0
findings: 4
judged: yes
reviewed: all

The parts fit together cleanly: the marker grammar in stages.ts, the announce helpers in sessions.ts, and the launcher in parallel.ts agree on names and types. Four non-blocking points only show across parts: a cap-and-ellipsis rule written twice, two types for one finding bullet, a misplaced and misnamed `FailureNote`, and a test helper that never reached the shared fixture. Good enough to ship.

## Findings

### 1. The code-point cap with an ellipsis is written twice, in review-report.ts and in stages.ts

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/review-report.ts:814`
- **What is wrong:** `shortChange` (part 2) caps text with `[...text]`, `characters.slice(0, max - 1).join("").trimEnd()` and a trailing `…`. `markerText` in `stages.ts:132` (part 3) applies the same rule to step, finding and unblock texts, and `failedLine` uses it too. Both copies are new in this change. A later change to how the run shortens text (for example the ellipsis, or counting code points rather than UTF-16 units) has to find both (DRY; simple-design: duplication).
- **Suggested change:** in `stages.ts`, move the cap out of `markerText` into an exported `capCodePoints(text: string, max: number): string`, and have `markerText` call it. In `review-report.ts`, build `shortChange` on `capCodePoints(first?.segment.trim() ?? "", findingChangeMax)` and delete its own slice-and-ellipsis lines.

### 2. One finding bullet has two types with different field names: `FindingNote.number` and `FindingMark.finding`

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/review-report.ts:800`
- **What is wrong:** `review-report.ts` (part 2) adds `FindingNote { number; text }` for a finding's bullet text. `stages.ts:116` (part 3) adds `FindingMark { finding; text }` for the same number and text after the marker round trip. Two names for one concept make a reader check that `number` and `finding` mean the same thing. The suffix `Note` also means something else in this change: `FailureNote` is a cause/hint pair (meaningful names: one word per concept).
- **Suggested change:** in `review-report.ts`, drop `FindingNote` and return `FindingMark` from `stages.ts` (`{ finding, text }`) from `turnFindingNotes`. Rename the function to `turnFindingMarks`, and in `target-run.ts` destructure `({ finding, text })` when calling `announceFinding`.

### 3. `FailureNote` is the To-unblock catalogue's type, but it lives in stages.ts with a comment about the failed line, and the glossary uses the name for the line

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stages.ts:216`
- **What is wrong:** every template in `failure-causes.ts` (part 1) returns `FailureNote`, and so do `unblockNote` and `unblockLineNote` in `unblock.ts`. So the type is the split of every To-unblock text, including those written to result files. Its definition in `stages.ts` (part 3) is commented only as "A failed lane's run line names the cause and the unblock hint…", which describes one consumer. The glossary entry "Progress line" (part 1) then calls the failed terminal line itself "a failure note", while the code calls that line `failedLine` and uses `FailureNote` for its data. That is three meanings for one name across the parts (clean code: accurate comments, one name per concept).
- **Suggested change:** in `stages.ts`, reword the comment above `FailureNote` to "The two parts of a To-unblock text: what went wrong (cause) and what to do (hint)", or move the interface next to `note` in `failure-causes.ts` and import it from there. In `.yaawn/yaawn-project-glossary.md`, change "or a failure note" in **Progress line** to "or a failed line naming the cause and the unblock hint".

### 4. The `everyStage` helper stays in parallel.test.ts while target-run.test.ts spells the five-stage literal out

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts:2764`
- **What is wrong:** `LaneRun.agents` became a `StageAgents` record in every part's tests. Part 1 added `everyStage(agent)` in `parallel.test.ts:75` only. Part 3's `target-run.test.ts:2764` writes `{ implement: "vibe", summarize: "vibe", review: "vibe", fix: "vibe", verify: "vibe" }` by hand, as `lane-metric.test.ts` does. The shared `stage-agents.fixture.ts` already builds the same record inline for its settings file. A new stage means editing every copy (DRY in tests; keep tests clean).
- **Suggested change:** in `stage-agents.fixture.ts`, export `everyStage(agent: AgentName): StageAgents` and use it inside `stageAgentsProject`. In `parallel.test.ts`, import it instead of declaring it locally. In `target-run.test.ts:2764`, replace the literal with `agents: everyStage("vibe")`.
