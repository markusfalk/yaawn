# Review: #183

## Verdict

blocking: 0
findings: 22

- Correctness & robustness, cycle 1, part 1 of 1: The change follows the plan steps and design decisions and meets AC-1 to AC-7. Stopped lanes stay on the untouched `stoppedResult` path, and malformed timing falls back to a dash. Two non-blocking gaps: the "lane total" row sums one target in a multi-target lane, and the session-side timing capture has no test. Good enough to ship.
- Security & privacy, cycle 1, part 1 of 2: No security or privacy problems in this part. The new `startedAt`/`endedAt` fields read from the lane-writable metrics file are strictly validated (exact ISO shape plus round trip) and dropped when malformed. The retired `--debug` flag is ignored safely. No secrets, paths, or agent text are newly exposed. Good enough to ship.
- Security & privacy, cycle 1, part 2 of 2: No security or privacy problems in this part. Every new Agent, Time, and Tokens cell goes through `tableCell`, which strips control characters and escapes pipes. Malformed agent names and timestamps show a dash instead of being trusted. No secrets, paths, or personal data are newly exposed. Good enough to ship.
- Security & privacy, cycle 1, whole-change pass: The parts fit together safely: metrics.ts (part 1) drops a malformed agent or timestamp from the lane-writable metrics, and stage-overview.ts (part 2) sends every new cell through tableCell. The legacy --debug flag is filtered, not passed on. Agent, time, and tokens leak no secrets or personal data. Good enough to ship.
- API & contract design, cycle 1, part 1 of 2: The interface changes in this part — CLI flag retirement, the additive run-metrics fields, the reworked result format, and the trimmed exported signatures — follow Design Decisions 2, 3 and 9 and stay backward compatible. Good enough to ship from this perspective.
- API & contract design, cycle 1, part 2 of 2: This part's interface changes follow Design Decisions 2, 5, 6, 8 and 9 and stay backward compatible: the reworked Stages and perspectives table formats, the trimmed `run(parent)` signature, and the additive run-metrics fields. One non-blocking gap: the README describes the timestamp format more loosely than the parser accepts. Good enough to ship.
- API & contract design, cycle 1, whole-change pass: The parts fit: `run(parent)` matches its `overnight.ts` caller, `stageOverview`/`reviewPerspectivesSection`/`stageTable` match `run-result.ts` and `lane-results.ts`, and SKILL.md, the metrics README and the code agree on the table columns, `lane total`, `—`, the Time cell, `startedAt`/`endedAt` and `debug: false`. Good enough to ship from this perspective.
- Performance & scalability, cycle 1, part 1 of 2: The per-session additions (two ISO timestamps per session, a timestamp check per metrics line, a perspective regex per session label, always-on usage summing) are constant or linear in a lane's few dozen sessions and run once per session or per result. Nothing on a hot path; good enough to ship from this perspective.
- Performance & scalability, cycle 1, part 2 of 2: The new per-stage and per-perspective usage cells filter and fold the lane's session list (a few dozen records at most) once per row — a fixed 5–6 rows — at result-write time only; no I/O, hot path, or growth concern. Good enough to ship from a performance view.
- Performance & scalability, cycle 1, whole-change pass: Across parts the contract holds cheaply: `finalResult` flattens the lane sessions once and each target's table filters that list per fixed row, with no new file reads — linear in a lane's few dozen sessions, run once at result time. Good enough to ship.
- Accessibility, cycle 1, part 1 of 2: The always-on result output is fine to ship. Three non-blocking readability issues remain: a long token list now comes before the summary, a Time figure has no label and can contradict its start and end, and the tables are now wider than common terminals.
- Accessibility, cycle 1, part 2 of 2: The renderer's new Agent/Time/Tokens columns are readable and can ship. Two non-blocking terminal-readability issues sit in `stage-overview.ts`: the summed time in the Time cell has no label, and the Tokens cell makes both tables wider than common terminals. Part 1 raised both against the tests, and this part holds the code that fixes them.
- Accessibility, cycle 1, whole-change pass: The parts fit together for terminal readers. Part 1's SKILL.md text and the parent-side dash table match the columns, dashes, and Time wording that part 2's renderer produces. Both parts already raised the cross-part issues, the unlabeled summed time and the table width, against test and renderer. Nothing new shows only across parts, and the change is fine to ship from this view.
- Maintainability & clean code, cycle 1, part 1 of 2: Part 1 removes `--debug` cleanly and keeps the new timing data small and well named. What is left is minor: the session-label grammar is now written out twice, the lane's sessions are flattened twice, there are two clocks per session, one parameter list keeps growing, and a few comments and lines are badly wrapped. It is fine to ship.
- Maintainability & clean code, cycle 1, part 2 of 2: The renderer is split into small, well-named pure helpers (`timeText`, `agentText`, `tokensCells`, `partialTokensNote`), and the README and `usage.ts` edits are clean. What remains is minor: a long positional parameter list, a grown `section()` method with a duplicated header, and two test-readability nits. Good enough to ship.
- Maintainability & clean code, cycle 1, whole-change pass: The two parts fit together: names, call signatures, and session data line up across the recorder, the parser, and the renderer. Two minor problems show only across the parts. The session record's timing fields are declared twice, and so is the rule for what counts as a valid timestamp. Good enough to ship.

## Blocking findings

No findings.

## Non-blocking findings

### 1. "lane total" row sums only the target's sessions, not the lane's, in a multi-target lane

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts:388`
- **What is wrong:** `stageOverview` builds the `lane total` row from `usageCells(sessions)`. `finalResult` in `run-result.ts` passes it `outcome.usage.get(issue)`, the sessions of one target only. `runLines` sums every target of the lane for `run tokens:`. A lane runs several targets one after another (`runInOrder`). In that case each target's table shows a row labelled `lane total` whose tokens differ from the lane's `run tokens:` line. Design Decision 5 says "the lane-total row matches the run-tokens total line". The README documents the per-target sum, and single-target lanes match, so the impact is a misleading label rather than wrong per-stage data. That is why this is non-blocking.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts`, either rename `laneTotalLabel` to something like `target total` (and update the README/SKILL.md wording and the tests), or pass the lane's full session list to `stageOverview` for the total row so it matches `runLines`. Add a two-target `run-result.test.ts` case that pins the chosen behaviour.
- **Action:** fixed — kept the `lane total` label per Design Decision 5 and made the row sum every session of the lane: `stageOverview` (stage-overview.ts) and `targetResult` (run-result.ts) take an optional `laneSessions`, `finalResult` passes all lane sessions (the set `run tokens:` sums); two-target case in run-result.test.ts; SKILL.md wording updated

### 2. No test covers the timing capture in `sessions.ts` (finished and stopped in-flight sessions)

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.ts:491`
- **What is wrong:** Plan step 2 adds `startSessionWindow()` and wires it into two places: `runSessionOnce`, which passes `ranFor` to `recordUsage`, and `recordStoppedLane`, which spreads `sessionWindow()` into the in-flight session's record. The tests check that `recordUsage` stores a window it is handed (`session-usage.test.ts`) and that the parser keeps it (`metrics.test.ts`). Nothing checks that a real session attempt or a stopped lane's in-flight session records `startedAt`/`endedAt`, or that `startedAt` is not after `endedAt`. If either wiring regressed, every Time cell would silently fall back to the summed duration alone, and no test would fail.
- **Suggested change:** Add a test for `startSessionWindow` in a `sessions` test file: `startedAt` is fixed at creation, `endedAt` is read on call, and both are valid ISO strings with start ≤ end. Also add a `recordStoppedLane`/stop-path assertion that the in-flight session record carries both fields.
- **Action:** fixed — sessions.test.ts covers `startSessionWindow` (fixed start, end read on call, start ≤ end) and asserts `startedAt`/`endedAt` on a finished session's record and on the stopped lane's in-flight session record

### 3. Metrics README states a looser timestamp format than the parser accepts

- **Perspective:** API & contract design
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/yaawn/metrics/README.md:41`
- **What is wrong:** The README is the documented contract of the run-metrics JSONL format, and it says a `startedAt`/`endedAt` value "that is not a valid ISO timestamp is dropped on its own". The parser (`isIsoTimestamp` in `metrics.ts`) accepts only the exact `Date#toISOString` shape: UTC `Z`, milliseconds, and a round trip. Values like `2026-11-06T02:14:05Z` (no milliseconds) or `2026-11-06T03:14:05.000+01:00` (an offset) are valid ISO 8601, yet they are silently dropped. A reader or tool that writes or checks the log from the README would expect them to be kept. Design Decision 3 says ISO timestamps are "strictly parsed", so the strictness is intended — only the documentation of it is imprecise.
- **Suggested change:** In `packages/workflow/yaawn/metrics/README.md`, state the exact format: for example, "as UTC ISO timestamps in the exact `Date#toISOString` form (`2026-11-06T02:14:05.000Z`, milliseconds and `Z` required); any other value, even other valid ISO 8601 forms, is dropped on its own."
- **Action:** fixed — the `startedAt`/`endedAt` bullet names the exact UTC `Date#toISOString` form (milliseconds and `Z` required) and says other valid ISO 8601 forms are dropped, `packages/workflow/yaawn/metrics/README.md`

### 4. Always-on `tokens:` list now precedes the ELI5 summary in every result

- **Perspective:** Accessibility
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.ts:192`
- **What is wrong:** Before, only a `--debug` run printed the per-session `tokens:` list, so the noise was opt-in. Now every done or failed target pushes it right after the `#<n> <state>` line, before the summary. A lane with six perspectives, several parts, and two cycles has dozens of sessions at two or three lines each. That puts 50–100 lines of numbers between the state line and the summary the Developer reads first. A screen-reader user reading line by line, or anyone scanning the terminal, has to get through all of it. The same totals also appear in the Stages table's Tokens column, its `lane total` row, and `run tokens:`. AC-4 only requires that the list is included, not where it goes.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.ts` `targetResult`, push the `tokens` block after the summary and the `## Stages` / `## Review perspectives` sections, just before the out-of-issue lines. Update the order in `SKILL.md`'s "Result per lane" paragraph and the `run-result.test.ts` expectations to match.
- **Action:** fixed — `tokens:` list moved after the summary, Stages and Review perspectives sections and the out-of-issue lines; SKILL.md order and tests updated, run-result.ts

### 5. Time cell's figure in parentheses has no label and can contradict its own start and end

- **Perspective:** Accessibility
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.test.ts:426`
- **What is wrong:** The pinned output `03:30:00 → 03:32:00 (1h 2m)` shows a two-minute window next to a figure of over an hour. The `lane total` row has the same problem: `01:00:00 → 03:32:00 (1h 4m)`. The figure in parentheses is summed session time, which includes sessions logged without start and end. The column header (`Time`) and the cell give no hint of that, so a reader sees two numbers that seem to contradict each other and has no way to tell which one to trust. Design decision 6 fixes the start → end (total) shape, but not an unlabeled total.
- **Suggested change:** Label the summed figure. In the renderer (`stage-overview.ts`, part 2), write the cell as e.g. `03:30:00 → 03:32:00 (1h 2m summed)`, or name it in the header, e.g. `Time (summed)`. Update the expectations in `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.test.ts` and the Time-cell description in `SKILL.md` line 32 to match.
- **Action:** fixed — summed figure labeled `(… summed)` in the Time cell, expectations and SKILL.md updated, stage-overview.test.ts

### 6. Stages and perspectives tables now overflow common terminal widths

- **Perspective:** Accessibility
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.test.ts:420`
- **What is wrong:** The pinned Stages table is 186–194 characters per row even with short states. Every row is padded to the widest cell, and the Tokens cell alone takes 72 characters once `(2 of 7 sessions reported no usage)` is added. A review row with unresolved findings, or a perspectives table with two cycles plus Agent/Time/Tokens, gets wider still. In an 80–120 column terminal, every row wraps and the alignment breaks. `SKILL.md:32` promises the opposite: the raw source "already reads as an aligned table in the terminal". Users of large fonts or screen magnifiers are hit first. Design decision 6 chose one Time column to keep the table narrow, so width was a stated goal.
- **Suggested change:** In the renderer (`stage-overview.ts`, part 2), keep the Tokens cell compact: move the `N of M sessions reported no usage` note to a line under the table instead of the cell. Also consider not padding the cells when a row would exceed about 120 characters. Then update the expectations in `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.test.ts`. If the width is accepted as is, soften the "aligned table in the terminal" claim in `packages/workflow/agents/skills/yaawn-implement/SKILL.md:32`.
- **Action:** fixed — Tokens cell compact (counts plus `(partial)`), missing-usage note moved to a line under each table; SKILL.md alignment claim softened since rows can still pass 120 columns, stage-overview.ts

### 7. Time cell's summed figure is unlabeled and can contradict the start → end range beside it

- **Perspective:** Accessibility
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts:339`
- **What is wrong:** `timeText` builds the range from the sessions that carry `startedAt`/`endedAt`, then appends `(total)`, the summed `durationMs` of every session. That includes older records that have no start or end. Session durations also add up even when sessions overlap or leave gaps. So a cell can read `03:30:00 → 03:32:00 (1h 2m)`: a two-minute window next to a total of over an hour. Neither the `Time` header nor the cell says which figure is wall-clock time and which is summed session time, and a reader scanning the terminal or listening with a screen reader can't tell which one to trust. Design decision 6 fixes the `start → end (total)` shape, but it doesn't require the total to go unlabeled. Part 1 raised the same problem against the pinned test output (`stage-overview.test.ts:426`). The fix belongs here.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts` `timeText`, label the summed figure, e.g. `` `${range} (${total} summed)` `` and `` `${total} summed` `` when there is no range. Or rename the header in `stageTable` and `PerspectivesTable.section` to `Time (sum)`. Update the expectations in `stage-overview.test.ts` and the Time-cell wording in `SKILL.md` to match.
- **Action:** fixed — `timeText` writes `start → end (total summed)` / `total summed`, stage-overview.ts

### 8. Tokens cell pushes the Stages and perspectives tables past common terminal widths

- **Perspective:** Accessibility
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts:356`
- **What is wrong:** `usageCells` puts the full `usageLine` text into one cell, e.g. `12.4K input (1.5K cached), 46 output (2 of 7 sessions reported no usage)`, which is 72 characters. `alignTable` pads every row of the column to its widest cell. With the Time cell (~28 characters) and the Agent cell, every Stages row becomes about 190 characters wide. The perspectives table also has one column per cycle in front of these, so it reaches about 210 characters with two cycles. In an 80–120 column terminal, every row wraps and the alignment that `stageTable`'s comment promises ("aligned in a terminal") breaks. Users with large fonts or screen magnifiers are hit first. Design decision 6 chose one Time column "to keep the table narrow", so width was a stated goal. Part 1 raised the same problem against `stage-overview.test.ts:420`.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts`, keep the Tokens cell compact. Render only the token counts in the cell, and move the `N of M sessions reported no usage` note to one line under the table, or to a footnote marker such as `*` in the cell. Then update the expectations in `stage-overview.test.ts`.
- **Action:** fixed — `usageCells` shows token counts only with a `(partial)` marker and a plain-text note line under the table; `usageLine` drops the inline note, stage-overview.ts

### 9. Perspective-label regexes repeat the review/fix label grammar already in `sessionStages`

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-files.ts:428`
- **What is wrong:** `perspectiveSessions` restates the `review-<id>-c<cycle>-<part|whole>` and `fix-<id>-c<cycle>-<pass|repair-review>` shapes. The same shapes are already in `sessionStages` (lines 398 and 400) and `stagePrefixedSessions`. One label format now lives in five regexes across three lists. A change to the label format must update all of them in step, or the Stages and Review perspectives tables will silently disagree about which sessions they count. This breaks DRY (clean-code functions.md, simple-design duplication).
- **Suggested change:** In `session-files.ts`, define the two perspective-turn patterns once, with the id as a capture group, e.g. `reviewTurnLabel` and `fixTurnLabel`. Use them in `perspectiveSessions` and in the `sessionStages`/`stagePrefixedSessions` entries, so `stageOfSession` and `perspectiveOfSession` read the same grammar.
- **Action:** fixed — `reviewTurnLabel`/`fixTurnLabel` (id captured) defined once and used by `sessionStages` and `perspectiveSessions`; the fix-turn repair-review entry left `stagePrefixedSessions`, behaviour unchanged, session-files.ts

### 10. `finalResult` and `runLines` each flatten `outcome.usage` themselves

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.ts:261`
- **What is wrong:** `finalResult` builds `laneSessions = [...outcome.usage.values()].flat()`, and its comment says these are "the same sessions runLines sums". `runLines` (line 252) repeats the same expression inline. The design promise that the `lane total` row matches `run tokens:` rests on two copies of one expression staying identical. That is duplication with a comment standing in for a shared name.
- **Suggested change:** In `run-result.ts`, add `const laneSessionsOf = (outcome: RunOutcome): StageSession[] => [...outcome.usage.values()].flat();`. Use it in both `runLines` and `finalResult`, and drop the "same sessions" comment.
- **Action:** fixed — `laneSessionsOf(outcome)` shared by `runLines` and `finalResult`, "same sessions" comment dropped, run-result.ts

### 11. `recordUsage` grows to seven positional parameters

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-usage.ts:59`
- **What is wrong:** `recordUsage(spec, resultEvent, claudePeak, durationMs, tail, handle, sessionWindow)` now takes seven positional arguments, and the call site at `sessions.ts:436` no longer fits one line. The instruction file `yaawn-clean-code.typescript.instructions.md` sets "3 or fewer is ideal". `durationMs` and `sessionWindow` both describe when the session ran and travel as two separate arguments. The function was already over the limit before this change, but the change makes it worse.
- **Suggested change:** In `session-usage.ts`, group the per-attempt timing into one argument, e.g. `timing: { durationMs: number } & SessionWindow`, or group `resultEvent`/`claudePeak`/`timing` into one `SessionOutcome` object. Update the call in `sessions.ts` to match.
- **Action:** fixed — `recordUsage(spec, outcome, tail, handle)` with a `SessionOutcome { resultEvent, claudePeak, timing }` (7 → 4 params), call in sessions.ts and session-usage.test.ts updated, session-usage.ts

### 12. Two clocks per session: `startStopwatch` and `startSessionWindow`

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.ts:397`
- **What is wrong:** `runSessionOnce` starts a stopwatch (`elapsed`) and then a window (`sessionWindow`) right after it. Each reads `Date.now()` on its own, and both are read separately on exit and again on the stop path. `InFlightSession` (`session-specs.ts`) now carries both `elapsed` and `sessionWindow`. One fact — when the session ran — is held twice, and the two readings can differ by a few milliseconds. That is needless duplication (simple-design duplication).
- **Suggested change:** In `sessions.ts`, return the duration from the window as well, e.g. `startSessionWindow(): () => SessionWindow & { durationMs: number }` (keeping `durationMs`'s `Math.max(0, …)` guard), or derive one from the other. Then `runSessionOnce` and `recordStoppedLane` read one clock and `InFlightSession` keeps one field.
- **Action:** fixed — one `startSessionClock()` returns `SessionTiming` (`durationMs` with its `Math.max(0, …)` guard, `startedAt`, `endedAt`) from one start/end reading; `startStopwatch`/`startSessionWindow` removed, `InFlightSession` keeps one `sessionClock`, sessions.ts

### 13. The legacy `--debug` is ignored in two different ways

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/launch-request.ts:38`
- **What is wrong:** `parseLaunchRequest` skips the flag with an `else if (arg === legacyDebugFlag) continue;` branch inside its parse loop, and `dropDebugFlag` filters it out with `isNotDebugFlag`. These are two separate implementations of "ignore the legacy flag" in one small module. They can drift apart, and the `continue` adds a branch to a loop that has nothing else to do with it.
- **Suggested change:** In `launch-request.ts`, have `parseLaunchRequest` loop over `dropDebugFlag(args)` and delete the `legacyDebugFlag` branch, so one function owns the legacy-flag rule.
- **Action:** fixed — `parseLaunchRequest` loops over `dropDebugFlag(args)`; the in-loop `--debug` branch is gone, launch-request.ts

### 14. The test reimplements the ISO check and asserts through a boolean triple

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.test.ts:181`
- **What is wrong:** `isIsoTime` restates the round-trip logic of `isIsoTimestamp` in `metrics.ts`. `windowOf` then reduces a recorded session to `{ startedAt: boolean, endedAt: boolean, inOrder: boolean }`. A failing test reports only `inOrder: false`, not the timestamps that caused it, so a reader has to replay two helpers to learn what is checked. That hurts test readability (unit-tests.md), and the instruction file says never to recompute a check the way the implementation does.
- **Suggested change:** In `sessions.test.ts`, assert the recorded values directly: `expect(record).toEqual(expect.objectContaining({ startedAt: expect.stringMatching(isoPattern), endedAt: expect.stringMatching(isoPattern) }))`, plus one plain `expect(Date.parse(startedAt)).toBeLessThanOrEqual(Date.parse(endedAt))`, with bounds against `from`/`to`. Then drop `isIsoTime`, `windowOf`, and `readableWindow`.
- **Action:** fixed — `isIsoTime`/`windowOf`/`readableWindow` dropped; the window tests assert the recorded strings against a literal ISO regex and plain `from ≤ startedAt ≤ endedAt ≤ to` bounds, sessions.test.ts

### 15. Ragged comment wraps and lines past the 80-column print width

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-usage.ts:31`
- **What is wrong:** The edited comments were not re-wrapped. Line 32 runs well past 80 columns ("…A Codex session's usage and peak come from its own"), and line 296 breaks after "Only a failed lane records its". Several new code lines also exceed `.prettierrc`'s `printWidth: 80`: `sessions.ts:436` (the `recordUsage` call), `metrics.ts:59` (`interface LaneSession extends …`), `metrics.ts:450`, and `metrics.ts:457` (`function sessionWindowOf(…)`). The touched files no longer match the project's formatting (formatting.md).
- **Suggested change:** Run the project's Prettier configuration over `session-usage.ts`, `sessions.ts`, and `metrics.ts` in `packages/workflow/agents/skills/yaawn-implement/scripts/`. Then re-wrap the two comment blocks in `session-usage.ts` (lines 31–35 and 294–297) to even lines.
- **Action:** fixed — re-wrapped by hand the comment blocks in session-usage.ts and metrics.ts and the new over-long code lines in metrics.ts (`isIsoTimestamp`, `sessionWindowOf`); no whole-file Prettier run, since the files hold older long lines this change did not add

### 16. SKILL.md: a doubled dash, and the result bullet grows further

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/SKILL.md:36`
- **What is wrong:** The new text reads "later ones not run — — its Agent, Time, and Tokens cells all `—`". The two dashes next to each other look like an editing slip and break the sentence. The same bullet, already one very long paragraph, now also describes every column, the Time format, the partial-tokens line, and the perspectives columns. That makes the skill's main reference for the result harder to scan and edit.
- **Suggested change:** In `SKILL.md`, change "later ones not run — — its Agent" to "later ones not run; its Agent". Consider moving the Agent/Time/Tokens column description into its own sub-bullet under **Result per lane**.
- **Action:** fixed — "later ones not run; its Agent …"; the Agent/Time/Tokens cell description moved into its own sub-bullet under **Result per lane**, SKILL.md

### 17. `stageOverview` takes five positional parameters, two of them interchangeable session arrays

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts:425`
- **What is wrong:** `stageOverview(issue, state, progress?, sessions = [], laneSessions = sessions)` now has five positional parameters. The last two have the same type, so a caller that swaps them still type-checks and quietly fills the stage rows from the lane and the total from the target. The project's clean-code instructions (Function Rules: "Minimize the number of arguments (3 or fewer is ideal)") and the `functions.md` arguments guidance both advise against this. The caller in `run-result.ts` already has an options object holding `sessions` and `laneSessions`.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts`, change the signature to `stageOverview(issue, state, { progress, sessions = [], laneSessions = sessions }: StageOverviewOptions = {})` and update the callers and tests to match. That way each session list is named where it is passed.
- **Action:** fixed — `stageOverview(issue, state, { progress, sessions, laneSessions }: StageOverviewOptions = {})`; run-result.ts and tests updated, stage-overview.ts

### 18. `PerspectivesTable.section()` grew to 37 lines and repeats the Agent/Time/Tokens header from `stageTable`

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts:496`
- **What is wrong:** `section()` now does four jobs in one method: it builds the header, computes the usage cells for each row, maps the body, and assembles the note, the ending line, and the parts line. That breaks the clean-code rule "Functions should do one thing … preferably under 20 lines". The usage column names `"Agent", "Time", "Tokens"` are also written twice, here and in `stageTable` (line 298). The two tables are meant to show the same three columns, but nothing keeps their names in sync (DRY).
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts`, add a module constant `const usageHeader = ["Agent", "Time", "Tokens"]` and spread it into both headers. Then split `section()` into private `header(cycles)` and `body(cycles)` methods (the body returning rows plus their note), so `section()` only puts the parts together.
- **Action:** fixed — shared `usageHeader` constant in both headers; `section()` split into private `header(cycles)` and `body(cycles)`, stage-overview.ts

### 19. Test hard-codes the repair-review session label instead of using `repairReviewSessionLabel`

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.test.ts:747`
- **What is wrong:** Every other session in `perspectiveSessions()` is labelled through the helpers in `session-files.ts` (`reviewSessionLabel`, `fixSessionLabel`, `implementSessionLabel`, `verifyFixSessionLabel`). The fix turn's repair review is the exception: it uses the literal `"fix-correctness-c1-repair-review"`, although `repairReviewSessionLabel({ perspective: correctness, cycle: 1 })` exists for exactly this. The mix makes a reader wonder whether the literal is deliberate. It also ties the fixture to the label format in one place but not in the others.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.test.ts`, import `repairReviewSessionLabel` from `./session-files.js` and replace the literal with `repairReviewSessionLabel({ perspective: correctness, cycle: 1 })`.
- **Action:** fixed — fixture uses `repairReviewSessionLabel({ perspective: correctness, cycle: 1 })`, stage-overview.test.ts

### 20. Blank line between the two top-level `describe` blocks was removed

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.test.ts:559`
- **What is wrong:** The diff drops the blank line between the closing `});` of `describe("stage rows from the stage artifacts")` and `describe("review perspectives section")`. Every other top-level block in the file is separated by a blank line (vertical openness, `formatting.md`). The change looks accidental and makes the boundary between the two suites harder to spot.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.test.ts`, put back one blank line before `describe("review perspectives section", …)`.
- **Action:** fixed — blank line restored before `describe("review perspectives section", …)`, stage-overview.test.ts

### 21. `StageSession` restates the agent and timing fields that `LaneSession` already declares

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts:63`
- **What is wrong:** Part 1 adds the session window to `LaneSession` in `metrics.ts` as `extends NamedSessionUsage, Partial<SessionWindow>` with `agent?: AgentName` and `durationMs?: number`. Part 2 redeclares `StageSession` by hand as `NamedSessionUsage & { agent?; durationMs?; startedAt?; endedAt? }`. That is `LaneSession` without `peakContext`, written out a second time. `run-result.ts` passes the lane's `LaneSession[]` straight into `StageSession[]`, so the two types describe one record. If a field is renamed or added in `SessionWindow`, only one of them changes, and the compiler still accepts the other through structural typing. This breaks DRY (clean-code simple design: no duplication).
- **Suggested change:** In `stage-overview.ts`, derive the type from the source of truth: `export type StageSession = Omit<LaneSession, "peakContext">;` (import `LaneSession` as a type from `./metrics.js`). Then drop the hand-written field list and its comment about older records, since `LaneSession`'s comment already covers that.
- **Action:** fixed — `StageSession = Omit<LaneSession, "peakContext">`, hand-written fields dropped, stage-overview.ts

### 22. A valid session timestamp is defined twice: strictly in the parser, loosely in the renderer, under a name already in use

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts:337`
- **What is wrong:** Part 1's `metrics.ts` accepts `startedAt`/`endedAt` only in the exact `toISOString` form (`isIsoTimestamp`, used by `sessionWindowOf`). Part 1's `startSessionWindow` writes only that form. Part 2's `stage-overview.ts` checks the same fields again with its own `timestampOf`, which accepts any string that `Date.parse` reads. That gives two different rules for one value in two modules, and a reader cannot tell which one governs. `metrics.ts:254` also already has a `timestampOf(value, label)` with different semantics (it throws, and allows any length up to the limit). The same name now means two different things in two files.
- **Suggested change:** In `stage-overview.ts`, keep only the check that belongs to rendering, `start <= end`. Do the parsing through one shared helper: export `isIsoTimestamp` from `metrics.ts` and use it in `spanOf`, or rename the renderer's helper to `parsedTime`. Then each name has one meaning and the strict format rule lives in one place.
- **Action:** fixed — `isIsoTimestamp` exported from metrics.ts and used in `spanOf`; the renderer keeps only `start <= end`, its `timestampOf` is gone, stage-overview.ts
