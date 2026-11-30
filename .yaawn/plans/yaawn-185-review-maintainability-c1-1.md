# Review: #185 — Maintainability & clean code, part 1 of 3

## Verdict

blocking: 0
findings: 4
judged: yes
reviewed: all

The part is clean overall: the settings-reading split in agent.ts, the cause/hint split in failure-causes.ts, and failureNote in lane-results.ts read well. Four non-blocking points remain: duplicated effort resolution in agentTag, and repeated setup in the tests. Good enough to ship.

## Findings

### 1. tagEffort re-implements the effort chain of sessionEffort, and its comment says sessionEffort checks the slug

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:475`
- **What is wrong:** `tagEffort` repeats the fallback chain `configuredEffortIn(...) ?? defaultIn(effortDefaults, ...)` that `sessionEffort` (line 461) already encodes, and adds the antigravity slug rule that lives in `antigravityEffortArgs`. The effort chain now exists twice, so a later change to how a session picks its effort can update one copy and leave the tag showing a different effort than the session runs with (DRY, simple-design-and-code-smells: duplication). The comment "as sessionEffort picks it: an agy slug's own effort wins" is also misleading: `sessionEffort` does not look at the slug at all — `antigravityEffortArgs` does, by leaving `--effort` out.
- **Suggested change:** in `agent.ts`, extract one function, e.g. `effortFrom(settings, effortDefaults, agent, kind, model)`, that returns `configuredEffortIn(settings, model, kind) ?? defaultIn(effortDefaults, "effort", agent, kind)`; have `sessionEffort` and `tagEffort` both call it (tagEffort keeps only the `takesEffort` check and the slug override on top). Reword the comment to "The effort the session runs with: an agy slug's own effort wins, as antigravityEffortArgs leaves --effort out for it."

### 2. Three new watchStages describe blocks copy the same setup boilerplate

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts:340`
- **What is wrong:** the blocks at lines 340, 423, and 551 each repeat what the block at line 133 already holds: `const missingWorktree = "/nonexistent/yaawn-51-lane"`, `inMainCopyWithUnreadableSettings()`, the `log` spy `beforeEach`/`afterEach` pair, and a `startedLane` helper. Four copies of the same arrange code make the tests longer to read and to change (unit-tests: keep tests clean; DRY).
- **Suggested change:** in `parallel.test.ts`, lift `missingWorktree` and a `startedLane(issue = 51)` helper to module level next to `laneOutput`, and fold the spy setup into one helper (e.g. `spyOnLog()` returning a getter, or extend `inMainCopyWithUnreadableSettings` into a `watchStagesSetup()` that also installs the spy); call it once per block.

### 3. A hand-written StageAgents literal next to the everyStage helper

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts:1014`
- **What is wrong:** the test spells out `{ implement: "codex", summarize: "codex", review: "codex", fix: "codex", verify: "codex" }` although the file's own `everyStage` helper (line 75) builds exactly that; the long literal hides that every stage gets the same agent.
- **Suggested change:** in `parallel.test.ts`, replace the literal with `const agents = everyStage("codex");`.

### 4. The same five-stage agents literal repeated in two test fixtures

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/lane-metric.test.ts:46`
- **What is wrong:** lines 46 and 217 repeat the identical `agents: { implement: "vibe", summarize: "vibe", review: "vibe", fix: "vibe", verify: "vibe" }` literal; a new stage would need both edited (duplication in tests).
- **Suggested change:** in `lane-metric.test.ts`, add one module-level `const vibeEverywhere: StageAgents = { ... }` (or an `everyStage` helper like the one in `parallel.test.ts`) and use it in both `laneRun` and `doneRun`.

## Digest

- agent.ts: splits settings and defaults reading into pure helpers (`configuredModel(settings, …)`, `readDefaults`, `defaultIn`, `modelFrom`, `configuredEffortIn`) so one settings read serves a whole tag; adds exported `agentTag(agent, kind)` returning `[agent / model / effort]` or undefined (never throws, drops the tag on any unprintable segment, omits effort for agents without effort defaults, uses the agy slug's effort).
- failure-causes.ts: every To-unblock template now returns a `FailureNote { cause, hint }` (type from stages.ts); adds `unblockNote`; `unblockText` joins them as "<cause> — <hint>" so existing callers keep their text.
- lane-results.ts: adds `failureNote(run, worktreeResult)` — the parent-added blocker's note, else `run.unblock` (the note the lane announced); factors `addedBlocker` out of `failedLaneCause`.
- implement-stage.ts: announces each implement chunk as a step via `chunkStep` + `announceStep` before running it.
- lane-metric.ts: `LaneRun.agent` is gone; the metric's `agent` field now reads `run.agents.implement`.
- glossary: adds "Agent tag" and "Progress line".
- parallel.test.ts / lane-metric.test.ts: cover tagged stage lines, step and finding bullets, nested fix lines, interleaved lanes, and the failed line's cause/hint.
- Expects from other parts: `FailureNote`, `unblockMarker`, `laneStartedLabel` in stages.ts; `chunkStep` in progress-log.ts; `announceStep` in sessions.ts; `unblockLineNote` in unblock.ts; `LaneRun.agents`/`unblock`, `watchStages`, `finishLane`, `withAgentTag` in parallel.ts; `stageAgentsProject` fixture.
