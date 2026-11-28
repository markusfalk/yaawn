# Review: #183 — Maintainability & clean code, part 1 of 2

## Verdict

blocking: 0
findings: 8
judged: yes
reviewed: all

Part 1 removes `--debug` cleanly and keeps the new timing data small and well named. What is left is minor: the session-label grammar is now written out twice, the lane's sessions are flattened twice, there are two clocks per session, one parameter list keeps growing, and a few comments and lines are badly wrapped. It is fine to ship.

## Findings

### 1. Perspective-label regexes repeat the review/fix label grammar already in `sessionStages`

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-files.ts:428`
- **What is wrong:** `perspectiveSessions` restates the `review-<id>-c<cycle>-<part|whole>` and `fix-<id>-c<cycle>-<pass|repair-review>` shapes. The same shapes are already in `sessionStages` (lines 398 and 400) and `stagePrefixedSessions`. One label format now lives in five regexes across three lists. A change to the label format must update all of them in step, or the Stages and Review perspectives tables will silently disagree about which sessions they count. This breaks DRY (clean-code functions.md, simple-design duplication).
- **Suggested change:** In `session-files.ts`, define the two perspective-turn patterns once, with the id as a capture group, e.g. `reviewTurnLabel` and `fixTurnLabel`. Use them in `perspectiveSessions` and in the `sessionStages`/`stagePrefixedSessions` entries, so `stageOfSession` and `perspectiveOfSession` read the same grammar.

### 2. `finalResult` and `runLines` each flatten `outcome.usage` themselves

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.ts:261`
- **What is wrong:** `finalResult` builds `laneSessions = [...outcome.usage.values()].flat()`, and its comment says these are "the same sessions runLines sums". `runLines` (line 252) repeats the same expression inline. The design promise that the `lane total` row matches `run tokens:` rests on two copies of one expression staying identical. That is duplication with a comment standing in for a shared name.
- **Suggested change:** In `run-result.ts`, add `const laneSessionsOf = (outcome: RunOutcome): StageSession[] => [...outcome.usage.values()].flat();`. Use it in both `runLines` and `finalResult`, and drop the "same sessions" comment.

### 3. `recordUsage` grows to seven positional parameters

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-usage.ts:59`
- **What is wrong:** `recordUsage(spec, resultEvent, claudePeak, durationMs, tail, handle, sessionWindow)` now takes seven positional arguments, and the call site at `sessions.ts:436` no longer fits one line. The instruction file `yaawn-clean-code.typescript.instructions.md` sets "3 or fewer is ideal". `durationMs` and `sessionWindow` both describe when the session ran and travel as two separate arguments. The function was already over the limit before this change, but the change makes it worse.
- **Suggested change:** In `session-usage.ts`, group the per-attempt timing into one argument, e.g. `timing: { durationMs: number } & SessionWindow`, or group `resultEvent`/`claudePeak`/`timing` into one `SessionOutcome` object. Update the call in `sessions.ts` to match.

### 4. Two clocks per session: `startStopwatch` and `startSessionWindow`

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.ts:397`
- **What is wrong:** `runSessionOnce` starts a stopwatch (`elapsed`) and then a window (`sessionWindow`) right after it. Each reads `Date.now()` on its own, and both are read separately on exit and again on the stop path. `InFlightSession` (`session-specs.ts`) now carries both `elapsed` and `sessionWindow`. One fact — when the session ran — is held twice, and the two readings can differ by a few milliseconds. That is needless duplication (simple-design duplication).
- **Suggested change:** In `sessions.ts`, return the duration from the window as well, e.g. `startSessionWindow(): () => SessionWindow & { durationMs: number }` (keeping `durationMs`'s `Math.max(0, …)` guard), or derive one from the other. Then `runSessionOnce` and `recordStoppedLane` read one clock and `InFlightSession` keeps one field.

### 5. The legacy `--debug` is ignored in two different ways

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/launch-request.ts:38`
- **What is wrong:** `parseLaunchRequest` skips the flag with an `else if (arg === legacyDebugFlag) continue;` branch inside its parse loop, and `dropDebugFlag` filters it out with `isNotDebugFlag`. These are two separate implementations of "ignore the legacy flag" in one small module. They can drift apart, and the `continue` adds a branch to a loop that has nothing else to do with it.
- **Suggested change:** In `launch-request.ts`, have `parseLaunchRequest` loop over `dropDebugFlag(args)` and delete the `legacyDebugFlag` branch, so one function owns the legacy-flag rule.

### 6. The test reimplements the ISO check and asserts through a boolean triple

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.test.ts:181`
- **What is wrong:** `isIsoTime` restates the round-trip logic of `isIsoTimestamp` in `metrics.ts`. `windowOf` then reduces a recorded session to `{ startedAt: boolean, endedAt: boolean, inOrder: boolean }`. A failing test reports only `inOrder: false`, not the timestamps that caused it, so a reader has to replay two helpers to learn what is checked. That hurts test readability (unit-tests.md), and the instruction file says never to recompute a check the way the implementation does.
- **Suggested change:** In `sessions.test.ts`, assert the recorded values directly: `expect(record).toEqual(expect.objectContaining({ startedAt: expect.stringMatching(isoPattern), endedAt: expect.stringMatching(isoPattern) }))`, plus one plain `expect(Date.parse(startedAt)).toBeLessThanOrEqual(Date.parse(endedAt))`, with bounds against `from`/`to`. Then drop `isIsoTime`, `windowOf`, and `readableWindow`.

### 7. Ragged comment wraps and lines past the 80-column print width

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-usage.ts:31`
- **What is wrong:** The edited comments were not re-wrapped. Line 32 runs well past 80 columns ("…A Codex session's usage and peak come from its own"), and line 296 breaks after "Only a failed lane records its". Several new code lines also exceed `.prettierrc`'s `printWidth: 80`: `sessions.ts:436` (the `recordUsage` call), `metrics.ts:59` (`interface LaneSession extends …`), `metrics.ts:450`, and `metrics.ts:457` (`function sessionWindowOf(…)`). The touched files no longer match the project's formatting (formatting.md).
- **Suggested change:** Run the project's Prettier configuration over `session-usage.ts`, `sessions.ts`, and `metrics.ts` in `packages/workflow/agents/skills/yaawn-implement/scripts/`. Then re-wrap the two comment blocks in `session-usage.ts` (lines 31–35 and 294–297) to even lines.

### 8. SKILL.md: a doubled dash, and the result bullet grows further

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/SKILL.md:36`
- **What is wrong:** The new text reads "later ones not run — — its Agent, Time, and Tokens cells all `—`". The two dashes next to each other look like an editing slip and break the sentence. The same bullet, already one very long paragraph, now also describes every column, the Time format, the partial-tokens line, and the perspectives columns. That makes the skill's main reference for the result harder to scan and edit.
- **Suggested change:** In `SKILL.md`, change "later ones not run — — its Agent" to "later ones not run; its Agent". Consider moving the Agent/Time/Tokens column description into its own sub-bullet under **Result per lane**.

## Digest

- Part 1 removes the `--debug` launch option end to end. `LaunchRequest`, `LaneRun`, and `laneProcessArgs` drop it. `parseLaunchRequest` and `dropDebugFlag` silently accept a legacy `--debug`. `overnight.ts lane` no longer forwards it, and `run(parent)` takes no debug argument.
- `lane-metric.ts` always writes `debug: false`. `RunMetric.debug` stays, so older log lines keep their meaning.
- It records each session's wall-clock window. `startSessionWindow()` in `sessions.ts` feeds `recordUsage`, and the stop path writes it for the in-flight session. `SessionWindow` (`startedAt`/`endedAt`, exact `toISOString` form) is added to `LaneSession` and parsed strictly by `metrics.ts`.
- `session-files.ts` gains `perspectiveOfSession(label)`, which maps a `review-<id>-…`/`fix-<id>-…` label to its perspective id.
- `run-result.ts` now always reports usage for done and failed targets. The `tokens:` list comes after the tables and repairs, and `run tokens:` is always shown. It passes the target's sessions and every lane session to `stageOverview`, and the target's sessions to `reviewPerspectivesSection`.
- `lane-results.ts` types the dash-only fallback rows as `StageRow[]`.
- SKILL.md documents the always-on columns (Agent, Time, Tokens), the `lane total` row, and the partial-tokens line, and drops every `--debug` mention.
- Part 1 expects part 2 to provide the following. `stage-overview.ts` must accept `(issue, state, progress, sessions, laneSessions)` and render the Agent/Time/Tokens columns, the `lane total` row, and the partial line. `reviewPerspectivesSection(issue, sessions)` must group sessions by `perspectiveOfSession`. `target-run.ts` must call `reportFinalResult` without `debug`, and `usage.ts` must keep `sessionUsageBlock`/`usageBlock`. The metrics README must describe `startedAt`/`endedAt`.
