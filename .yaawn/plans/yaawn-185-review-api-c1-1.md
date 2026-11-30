# Review: #185 — API & contract design, part 1 of 2

## Verdict

blocking: 0
findings: 2
judged: yes
reviewed: all

The new terminal lines, the lane→launcher announce functions, and the agent tag are clearly named, keep old lines working, and match the glossary. They are good enough to ship. Two non-blocking contract points remain: the unblock marker sends a flattened string that the launcher has to split again, and `LaneRun` keeps two sources for the implement agent.

## Findings

### 1. The unblock marker sends cause and hint as one string, and the launcher splits it on an unreserved " — "

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/lane-results.ts:168`
- **What is wrong:** `announceUnblock` (`sessions.ts:584`) flattens the blocker into one string with `unblockLineText`. `failureNote` then gets the cause and the hint back by splitting at the first `" — "`. That separator is a convention in the templates, not a reserved delimiter. Some cause parts hold sanitized command or file text, for example `verification command 2 (<command>)` or the conflict file list, and that text can contain `" — "` itself. When it does, the failed line splits in the wrong place and names part of the cause as the hint (AC-5). The branch for text without a separator also fills `FailureNote.cause` with a machine cause id (`failedLaneCause(...) ?? UNKNOWN_CAUSE`, which is `"unknown"` for a lane-announced text). The same field holds human-readable cause text everywhere else, so one field carries two kinds of value.
- **Suggested change:** make the marker carry the two parts as separate fields. In `sessions.ts` `announceUnblock`, emit the cause text and the hint text separately. This needs a small helper next to `unblockLineText` in `unblock.ts` that returns `{ cause, hint }` from `blockerCall`. Then let `parseUnblockMarker` return a `FailureNote`. In `lane-results.ts`, have `runUnblockText`/`failureNote` use that structured note, and the same helper for the parent-added blocker. Drop `causeSeparator` and the `UNKNOWN_CAUSE` fallback.

### 2. `LaneRun` keeps the implement agent twice, and `agents` is optional even though every run sets it

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts:90`
- **What is wrong:** The exported `LaneRun` now has both `agent: AgentName` (the implement stage's agent) and `agents?: StageAgents`, and `newLaneRun` sets `agent` to `agents.implement`. These are two sources for the same value, so they can drift apart. `agents` is optional only so the tests can leave it out: `newLaneRun` is the only constructor in production and always sets it. As a result, the type no longer promises that a launched lane's stage lines carry the agent tag (AC-1), and if a future constructor forgets the field, the tag disappears without a compile error.
- **Suggested change:** in `parallel.ts`, make `agents: StageAgents` required on `LaneRun`. Then either derive the metric agent from `run.agents.implement` and remove `agent`, or keep `agent` with a comment that it must equal `agents.implement`. Update the test fixtures in `parallel.test.ts` to pass `agents`. For the untagged fallback, use a settings read that fails rather than an unset field.

## Digest

- Part 1 holds the launcher side of the live progress output (`parallel.ts` `watchStages`, `showFinish`) and the lane-side announce functions (`sessions.ts`: `announceStep`, `announceFix`, `announceFinding`, `announceUnblock`).
- `agent.ts` adds `agentTag(agent, kind)`. It reads the main-copy settings and returns `[agent / model / effort]`, or undefined when a setting is unreadable or unprintable. Vibe gets no effort segment. An antigravity model slug supplies its own effort.
- `progress-log.ts` adds `chunkBulletText` for implement step bullets. `review-report.ts` adds `turnFindingNotes` (finding title plus the first sentence of its suggested change, capped at 100 characters).
- `lane-results.ts` adds `failureNote`, which splits the run-authored To-unblock text into a cause and a hint for the failed line.
- `implement-stage.ts` announces each chunk as a step. The glossary adds the terms "Agent tag" and "Progress line".
- It expects from part 2 (`stages.ts`): the marker emitters and strict parsers (`stepMarker`, `fixMarker`, `findingMarker`, `unblockMarker`, plus their `parse*` functions), the renderers (`stepBullet`, `fixLine`, `findingBullet`, `failedLine`, `withAgentTag`), and the `FailureNote`/`StepMark`/`FixMark`/`FindingMark` types.
- It expects from part 2 (`target-run.ts`, `verify-stage.ts`, `unblock.ts`): the remaining announce calls (summarize and verify steps, fix counts and findings, the first blocker), and `unblockLineText`.
- Launcher ordering contract: the fix-count marker comes before the fix stage marker, then the review turn, then the finding markers. The first unblock marker wins, and it must come before the lane prints its final result.
