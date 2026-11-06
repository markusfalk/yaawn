<!-- Who and Why. Talk about this during Refinement. -->

As a Developer using the yaawn workflow, I want to see the first question quickly when I start a yaawn skill, so that I don't sit idle waiting for the workflow to finish its setup before I can engage.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** I start preparing a new story
  - [ ] **When** the story path begins
    - [ ] **then** I am asked whether the story fits in one sprint before any split assessment runs
    - [ ] **then** when I say it fits, the split assessment is skipped and I go straight to the story grill
    - [ ] **then** when I say it is too big or I am not sure, the split assessment runs as before

- [ ] **Given** I start an overnight implementation for an issue
  - [ ] **When** the skill starts
    - [ ] **then** I see the issue's unanswered open questions within a few seconds
    - [ ] **then** the full readiness checks (environment, conflicts, worktrees) run only after I have answered the questions

- [ ] **Given** I start an overnight implementation for multiple issues
  - [ ] **When** the full readiness checks run
    - [ ] **then** independent lookups happen at the same time rather than one after another
    - [ ] **then** the checks complete noticeably faster than before

- [ ] **Given** any of these changes are in place
  - [ ] **When** a skill runs to launch
    - [ ] **then** every safety check that ran before still runs before launch
    - [ ] **then** no quality gate is skipped or weakened

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

Think of yaawn skills as a receptionist that greets you, then does a bunch of paperwork before you can talk to anyone. This plan makes the receptionist ask you the first real question right away, instead of making you wait while the paperwork piles up.

**What changes**

#### 1. A quick question before the paperwork (`/yaawn-prepare-plan`)

When you start preparing a story, the skill currently sends the story to a helper that reads it carefully and suggests how to split it — that takes time. The plan adds one quick question first: **"Does this story fit in one sprint?"**

- You say **"fits"** → the helper is skipped. You go straight to the story conversation.
- You say **"too big"** or **"not sure"** → the helper runs, exactly as before.

It's like a triage nurse asking "Is this a quick fix or something bigger?" before sending you to a specialist.

#### 2. Open questions show up first (`/yaawn-implement-plan`)

When you start an overnight run, the skill currently runs every safety check first — checking tools, reading issues, looking for conflicts — and only then shows you any unanswered questions. That can take a while.

The plan adds a fast `questions` command that does only one thing: fetches the issues and prints the unanswered questions. It runs in seconds. You answer them, then the full safety checks run exactly as before — nothing is skipped.

It's like a waiter taking your drink order before checking if the kitchen is open, instead of making you wait at the door.

#### 3. Safety checks run side by side (`/yaawn-implement-plan`)

The full safety checks are like a checklist where each item waits for the previous one to finish — even when they have nothing to do with each other. The plan runs the independent checks at the same time, like opening several browser tabs instead of loading pages one after another.

The order of the results stays the same. If a check goes wrong, you still see every problem at once. Nothing launches until every check passes.

#### How it ships

The change goes directly into the skill files and helper scripts. There is no on/off switch — it's a workflow improvement, not a new feature that needs a kill switch. If something goes wrong, you revert the change.

Every edit is made twice: once in the working copy (`.agents/skills/`) and once in the published package (`packages/agent-skills/agents/skills/`), so they never drift apart.

```mermaid
flowchart TD
    subgraph prepare["/yaawn-prepare-plan — Story path"]
        A[Draft the story] --> B{Fits in one sprint?}
        B -->|Yes| D[Grill the story]
        B -->|No / Not sure| C[Split assessment]
        C --> D
    end

    subgraph implement["/yaawn-implement-plan"]
        E[questions command<br/>fetch + print fast] --> F[You answer]
        F --> G[Preflight — all checks in parallel]
        G --> H{All checks pass?}
        H -->|Yes| I[Launch overnight]
        H -->|No| J[Show every failure]
    end
```

### Open Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
|     |           |       |        |

### Design Decisions

| #   | Decision         | Choice                                                                                                                            | Rationale                                                                                                                                                                                                                                          |
| --- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy | Ship directly (no flag)                                                                                                           | This is a workflow/tooling change to skill files and orchestrator scripts published as @yaawn/agent-skills. No feature-flag mechanism exists in this repo and no runtime old/new code path needs switching. Rollback means a revert. Safety is preserved: pre-flight still gates launch, and `run` re-runs every check before any session starts. |
| 2   | Domain access    | AC1 owned by yaawn-prepare-plan; AC2+AC3 owned by yaawn-implement-plan (SKILL.md + scripts). No cross-domain calls. Dual-copy mirror in lockstep. | Each change stays in its owning skill — no business rules cross a domain boundary. The dual-copy mirror under packages/agent-skills/agents/skills/ is edited identically per AGENTS.md.                                                                  |

### Files to Change

- `.agents/skills/yaawn-prepare-plan/SKILL.md`
- `.agents/skills/yaawn-implement-plan/SKILL.md`
- `.agents/skills/yaawn-implement-plan/scripts/overnight.ts`
- `.agents/skills/yaawn-implement-plan/scripts/targets.ts`
- `.agents/skills/yaawn-implement-plan/scripts/parallel.ts`
- `.agents/skills/yaawn-implement-plan/scripts/targets.test.ts`
- `packages/agent-skills/agents/skills/yaawn-prepare-plan/SKILL.md`
- `packages/agent-skills/agents/skills/yaawn-implement-plan/SKILL.md`
- `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/overnight.ts`
- `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/targets.ts`
- `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/parallel.ts`
- `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/targets.test.ts`

### LLM Plan

1. **[yaawn-prepare-plan]** AC1: Insert a new step 2 "Sprint-fit check" in the Story path of `yaawn-prepare-plan/SKILL.md`, between step 1 (Draft or reconsider the story) and the split assessment (old step 2). Use the ask tool with three options: "Fits in one sprint" → skip the split assessment, go straight to the grill (old step 3, now step 4); "Too big" or "Not sure" → run the split assessment as before. Renumber steps: old 2→3, 3→4, 4→5, 5→6. Reword the grill's scope-check skip in the new step 4: instead of "step 2 already assessed the split", say the sprint-fit question or the split assessment already covered scope. Apply identically to `.agents/skills/yaawn-prepare-plan/SKILL.md` and `packages/agent-skills/agents/skills/yaawn-prepare-plan/SKILL.md`.
2. **[yaawn-implement-plan]** AC2: Export `unansweredQuestions` from `targets.ts` (currently private). Change only the visibility — the function's logic is unchanged. Apply identically to `.agents/skills/yaawn-implement-plan/scripts/targets.ts` and `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/targets.ts`.
3. **[yaawn-implement-plan]** AC2: Add a `questions` subcommand to `overnight.ts` `main()`. It resolves targets per lane (via `resolveTargets` from targets.ts), calls `unansweredQuestions` on each target's body, and prints each unanswered question prefixed with `#<target>`. Read-only — no writes. Apply identically to `.agents/skills/yaawn-implement-plan/scripts/overnight.ts` and `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/overnight.ts`.
4. **[yaawn-implement-plan]** AC2: Reorder `yaawn-implement-plan/SKILL.md` — run `npx tsx .../overnight.ts questions <args>` first (new step 1), ask the user every unanswered question in one ask tool call (all targets, each prefixed with `#<target>`), write answers into the issues' Answer cells. Then run `preflight` (old step 1, now step 3) unchanged as the launch gate. Renumber: old step 1→3, 2→(merged into new step 1-2), 3→4, 4→5, 5→6. The "Rerun preflight until it exits without FAIL. Do not launch before" rule stays. Apply identically to `.agents/skills/yaawn-implement-plan/SKILL.md` and `packages/agent-skills/agents/skills/yaawn-implement-plan/SKILL.md`.
5. **[yaawn-implement-plan]** AC3: Add async helpers to `targets.ts` alongside the existing sync ones: `ghAsync` (promisified `execFile` for gh), `succeedsAsync`, `fetchIssueAsync`, `resolveTargetsAsync`. Keep all existing sync exports unchanged — yaawn-save-plan and yaawn-verify-executed-plan import from this module. Apply identically to both trees.
6. **[yaawn-implement-plan]** AC3: Make `checkedLanes()` async in `parallel.ts` with two-phase parallel execution. Phase 1 (parallel): `toolFailures` (4 checks) + `bareLayoutFailures` + `activeRunFailures` + `uncommittedChanges` — all independent, run with `Promise.all`. Preserve the early-exit: if tool or layout checks fail, return null before Phase 2. Phase 2 (parallel): `resolveLanes` with all lanes' gh fetches in parallel (use `fetchIssueAsync`/`resolveTargetsAsync`). Phase 3 (sequential, depends on Phase 2): `crossLaneConflicts` + `laneFailures` (parallelize `isOpen` checks per external dependency). Phase 4: `implementationGroups` unchanged (wipe→label is sequential by design). Fail closed: a failed lookup produces a FAIL line naming the lane/issue; all parallel lookups run to completion so the user sees every failure at once. Apply identically to `.agents/skills/yaawn-implement-plan/scripts/parallel.ts` and `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/parallel.ts`.
7. **[yaawn-implement-plan]** AC3: Update `launch()` in `overnight.ts` to `await preflightMany()` — the return type changes from `boolean` to `Promise<boolean>`. This is the only caller of `preflightMany`. Apply identically to both trees.
8. **[yaawn-implement-plan]** Add `targets.test.ts` unit tests for `unansweredQuestions()` table parsing: empty Answer cells detected, escaped pipes (`\|`) handled, fence-aware section extraction, HTML comments stripped. Create `.agents/skills/yaawn-implement-plan/scripts/targets.test.ts` and `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/targets.test.ts`.
9. **[yaawn-implement-plan]** Run `npm test` (vitest against `packages/agent-skills/agents`) — verify existing `groups.test.ts` and `worktrees.test.ts` pass, and the new `targets.test.ts` passes.
