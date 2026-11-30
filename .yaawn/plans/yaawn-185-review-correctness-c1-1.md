# Review: #185 — Correctness & robustness, part 1 of 2

## Verdict

blocking: 1
findings: 2
judged: yes
reviewed: all

The agent tag, step and fix-line parsing, nesting, fallbacks, and their tests are correct and match the plan. One blocking gap: the failure note can pick up an agent-written line from the summary instead of the run's own To-unblock line.

## Findings

### 1. Failure note can print an agent-written "To unblock" line from the embedded summary

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/lane-results.ts:154`
- **What is wrong:** `failureNote` takes the *first* line of the whole lane result that starts with `**To unblock:** `. But `targetResult` (run-result.ts) puts the agent-written change summary verbatim right after the `#<n> <state>` line and before the run's own To-unblock line. So when a failed target's summary (or a done target's summary earlier in the lane) has a line starting with `**To unblock:** `, the terminal shows `#<n> failed — <agent text> — to unblock: <agent text>` instead of the real cause and hint. In the failed-after-all-done case, the parent appends its own line at the very end, after every agent-written summary, so it is always the last match and loses to any such summary line. This breaks Design Decision 8 ("both fields read from the run-authored lane result … Run-authored, not agent-written, so printing it is safe") and AC-5: the note can name the wrong cause and give a wrong hint. Folding and capping stop terminal injection but not wrong or misleading text. No test covers a result whose summary holds such a line. It is blocking because it breaks the trust premise the design states. In practice a summary seldom starts a line with that exact lead.
- **Suggested change:** in `lane-results.ts`, stop scanning free text for the first match. Either pass the run's own To-unblock text in (for example the blocker, or the `unblockLine(...)` that `laneResult`/`failedLaneCause` already build, when the parent added the line), or read only the line that a target block ends with: the To-unblock line `targetResult` always writes last in its block, after the summary. Add a test in `parallel.test.ts` or `lane-results` tests where the summary has a `**To unblock:** …` line before the real one, and assert that the real cause and hint are printed.

### 2. Finding bullets use the whole Suggested change, not "a few words" of the fix

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/review-report.ts:810`
- **What is wrong:** Plan step 4 and Design Decision 7 pair each finding with its planned `Fix N — …` step text. Instead, `findingNote` uses the first line of the report's `- **Suggested change:**`. The progress log records why: no Fix step exists yet when the fix starts, so the deviation has a reason. But a Suggested change is usually a full sentence or more, often hundreds of characters ("in `path`, change … to …"). Each bullet then fills the 400-character cap and wraps over several terminal lines. AC-4 asks for "in a few words what the fix changes". With the full uncapped list, a turn with many findings floods the terminal far more than the plan expected. Not blocking, because the bullet still names what the fix changes.
- **Suggested change:** in `review-report.ts` `findingNote`, shorten the change text before it goes into the marker. For example, keep only the first clause or sentence of the Suggested change and cap it much tighter (around 80–120 characters) with `…`, so the 400-character marker cap stays a safety bound and not the usual length. Add a case to the `turnFindingNotes` test with a long Suggested change.

## Digest

- `agent.ts`: `agentTag(agent, kind)` builds `[agent / model / effort]` from the main-copy settings. It leaves out effort for agents missing from the effort defaults (vibe) and prefers an agy slug's effort. It never throws: any bad or unprintable value gives `undefined`.
- `parallel.ts`: `LaneRun.agents` (from `readStageAgents`) tags every stage and turn line. `watchStages` also parses `yaawn-step:` (bullet only under the matching current stage), `yaawn-fix:` (kept as `nextFix`, used only by the very next stage if that stage is fix), and `yaawn-finding:` (only under a nested fix line, capped at the announced count). `finishLane` prints `failedLine(issue, failureNote(result, cause))`.
- `sessions.ts`: `announceStep` / `announceFix` / `announceFinding` print the new markers with the lane's issue.
- `implement-stage.ts`: announces each chunk's step via `chunkBulletText` (`progress-log.ts`). It keeps `Step N`/`Fix N` text as it is, adds a `Step <index> — ` prefix otherwise, and uses a fixed bullet for the first chunk.
- `review-report.ts`: `turnFindingNotes` gives `<title> — fix: <first unindented Suggested change>` per turn finding, in number order.
- `lane-results.ts`: `failureNote` splits the first To-unblock line at ` — ` into cause and hint.
- Expects from part 2: `stages.ts` emitters/parsers/renderers (`stepMarker`, `parseStepMarker`, `fixMarker`, `parseFixMarker`, `findingMarker`, `parseFindingMarker`, `stepBullet`, `fixLine`, `findingBullet`, `failedLine`, `withAgentTag`, `FailureNote`). Also `target-run.ts`, which must call `announceFix` before the fix stage marker and `announceFindings` after the turn marker, plus the summarize step; `verify-stage.ts` per-suite steps; `unblock.ts` exporting `unblockLead`.
- Glossary adds "Agent tag" and "Progress line".
