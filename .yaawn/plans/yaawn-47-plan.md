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
