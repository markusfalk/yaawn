# Review: #185 — Performance & scalability, part 1 of 3

## Verdict

blocking: 0
findings: 1
judged: yes
reviewed: all

Part 1 is good enough to ship from a performance view. The per-line marker parsing, the finding-note building, and the step parsing are bounded and linear. The only cost worth noting is that the agent tag runs synchronous git processes on the launcher's shared event loop for every stage line.

## Findings

### 1. Each tagged stage line runs about nine synchronous git processes on the launcher's shared event loop

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:49`
- **What is wrong:** `agentTag` is called from `stageTag` in `parallel.ts:146` each time a lane enters a stage or a review turn. It calls `sessionModel` and then `sessionEffort`, which calls `sessionModel` again and then `configuredEffort`. That is three `readSettings()` calls, and each one resolves `mainCopy()`. `mainCopy()` runs `git worktree list --porcelain` plus two `git rev-parse`/`symbolic-ref` calls through `execFileSync`. So one stage line costs about nine blocking git spawns, plus up to three re-reads and re-parses of the defaults JSON (`takesEffort` reads the effort defaults again on its own). All of this runs in the launcher process inside the `readline` `line` handler. That process serves every parallel lane's output, the keep-awake timer, and the signal handlers, so each stage line stalls every lane's watcher for tens to hundreds of milliseconds. `git worktree list` also gets slower as the project gathers worktrees. The total stays small because stage lines are infrequent, which is why this is non-blocking. Still, it is needless blocking work on a shared loop, and it grows with the number of lanes and worktrees.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`, make `agentTag` read the settings and resolve the main copy once per call. For example, add an internal helper that takes the already-parsed settings object, derives the model and then the effort from it, and computes the model only once instead of calling `sessionModel` twice. Parse the effort defaults once (or once per module load) and use that for both `takesEffort` and the effort fallback. Leave `sessionModel`/`sessionEffort` as they are for session starts, so the tag still matches the settings each stage session starts with (Design Decision 5).

## Digest

- `agent.ts`: adds `agentTag(agent, kind)`, which builds the `[agent / model / effort]` tag from main-copy settings. It never throws, gives undefined when a value is unprintable, and omits effort for agents with no effort defaults (vibe).
- `failure-causes.ts`: To-unblock templates now return `FailureNote { cause, hint }`. Adds `unblockNote`, and `unblockText` joins the two parts as "cause — hint".
- `lane-results.ts`: adds `failureNote(run, worktreeResult)`. It returns the parent-added blocker's note, else the lane-announced `run.unblock`.
- `lane-metric.ts`: the metric agent is now `run.agents.implement`.
- `parallel.ts`: `LaneRun` carries `agents: StageAgents`, `nextFix`, `fix`, and `unblock`. `watchStages` also parses step, finding, fix-count, and unblock markers. Stage lines get the agent tag, a fix stage with counts prints a nested fix line, finding bullets are capped at the announced count, and a failed lane prints `failedLine` with its note.
- `progress-log.ts`: adds `chunkStep(chunk)` (step number and text for the step marker). `implement-stage.ts` announces each chunk's step through `announceStep`.
- `review-report.ts`: adds `turnFindingNotes(report, numbers)`. Each note is the title plus the first sentence of the Suggested change, capped at 100 code points.
- Expects from the other parts: `stages.ts` (the marker parsers and builders, `FailureNote`, `fixLine`, `findingBullet`, `stepBullet`, `failedLine`, `withAgentTag`), `sessions.ts` (`announceStep`, the emission of fix, finding, and unblock markers), `unblock.ts` (`unblockLineNote`), and `target-run.ts`/`verify-stage.ts` (calls to `turnFindingNotes` and the verify step bullets).
