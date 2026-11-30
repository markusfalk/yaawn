# Review: #185 — Accessibility, part 1 of 3

## Verdict

blocking: 0
findings: 1
judged: yes
reviewed: all

The new terminal output reads well: plain words, a bounded printable agent tag, and a one-line failure note with its cause and hint. One non-blocking gap remains. When lanes run in parallel, the nested bullets and fix lines carry no issue number, and their place under a parent line is the only thing that ties them to a lane.

## Findings

### 1. In parallel runs, step bullets, fix lines, and finding bullets can land under another lane's line, with nothing to say which issue they belong to

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts:189`
- **What is wrong:** `showStep` (line 189), `showFinding` (line 196), and the fix branch of `stageLine` (line 154) print lines with no `#<issue>` prefix (`  * Step 3 — …`, `     fix (2 finding(s), 1 blocking) [tag]`, `       * #1 …`). Only their position under the parent stage or review line says which lane they belong to. `runPool` runs up to `maxParallel` lanes at once, and `watchStages` prints each lane's lines as they arrive. Example: lane #12 prints `#12 implement [...]`, then lane #14 prints `#14 implement [...]`, then #12's `  * Step 1 — …` appears under #14's stage line. A sighted reader is misled. A screen-reader user gets no indentation at all, and sees no number to tell the lanes apart. The issue says AC-2's bullet sits "under the stage line", for a single lane or parallel lanes, and Design Decision 11 says parallel lanes stay interleaved and carry the issue prefix. Design Decisions 6 and 15 and Question 2 left the prefix off the nested lines on purpose, so this stays non-blocking. In a parallel run, though, the attribution those decisions rely on ("comes from the parent review line") does not hold.
- **Suggested change:** in `parallel.ts`, keep the issue of the lane that printed the last progress line in module state. In `showStep`, `showFinding`, and the fix-line path, when that issue differs from `run.lane.issue`, first print the lane's own current parent line again (`#<issue> <stage…> [tag]`, and for a finding bullet also the nested fix line), then the bullet. A single-lane run keeps its exact layout, and every nested line then sits under its own lane's parent. Add a `watchStages` test in `parallel.test.ts` with two lanes whose output interleaves.

## Digest

- Part 1 holds the launcher side of the live progress output (`parallel.ts`), the agent tag (`agent.ts` `agentTag`), the implement step source (`progress-log.ts` `chunkStep`, `implement-stage.ts` `announceStep`), the split cause and hint of the To-unblock text (`failure-causes.ts` `unblockNote`), and the failure note picker (`lane-results.ts` `failureNote`).
- `LaneRun` now carries `agents` (every stage's agent) instead of `agent`. The metric record keeps the implement stage's agent (`lane-metric.ts`).
- `watchStages` parses the stage, review-turn, step, fix-count, finding, and unblock markers. It prints only lines rebuilt by part 2's renderers (`stepBullet`, `fixLine`, `findingBullet`, `failedLine`, `withAgentTag`) and never prints the lane's raw text.
- `agentTag` returns `[agent / model / effort]` from the main-copy settings. It never throws, leaves out effort for agents that have none (vibe), and drops the whole tag when a segment is not printable ASCII.
- A failed lane prints `#<n> failed — <cause> — to unblock: <hint>` when the run wrote the note, and the bare `#<n> failed` otherwise.
- From the rest of the change, part 1 expects: part 2's `stages.ts` marker grammar, the bullet renderers with their indents, and `announceStep` in `sessions.ts`; part 3's verify-stage step announcements and unblock markers (`unblock.ts` `unblockLineNote`).
- The glossary adds "Agent tag" and "Progress line".
