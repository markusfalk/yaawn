### Open Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
|     |           |       |        |

### Design Decisions

| #   | Decision         | Choice                                                                                                                               | Rationale                                                                                                                                                          |
| --- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Rollout strategy | Ship directly (no flag)                                                                                                              | CLI tooling change; the project has no feature-flag mechanism; new behavior is strictly better with a fallback to the old behavior when git fails; rollback is a revert |
| 2   | Domain access    | `save-plan.ts` owns plan-file resolution; imports worktree helpers (`registeredWorktrees`, `mainCopyFromPorcelain`, `branchWorktreeFromPorcelain`, `git`, `currentToplevel`) from `yaawn-implement-plan/scripts/worktrees.ts` | save-plan is the skill that reads plan files; worktrees.ts is the existing shared worktree utility already imported by verify-executed-plan                      |
| 3   | Search algorithm | Current worktree → issue's own worktree (branch `yaawn/<issue>`) → main copy                                                        | The worktree name matches the issue; usually exactly one holds the plan; no blind traversal of all worktrees needed                                               |
| 4   | Summary location | Next to the plan file in the same worktree                                                                                           | AC 6: "the step stores the summary with the plan file"                                                                                                             |
| 5   | Temp files       | Current worktree's `.yaawn/plans/`                                                                                                   | Working artifacts of the save operation, not plan artifacts                                                                                                        |
| 6   | Git failure      | Fall back to current-directory-only behavior                                                                                         | Today's behavior; no regression for projects that haven't converted to the bare-repo layout                                                                       |
| 7   | Issue inference  | Worktree-aware scan of candidate worktrees for `yaawn-*-plan.md`                                                                    | Same candidates as the plan-file search; one match uses it, several asks, none asks for the number                                                               |
| 8   | Tests            | Unit tests for path resolution + manual end-to-end from a different worktree                                                         | vitest pattern from `worktrees.test.ts`; end-to-end proves the AC behavior                                                                                        |

### Files to Change

- `.agents/skills/yaawn-save-plan/scripts/save-plan.ts`
- `.agents/skills/yaawn-save-plan/SKILL.md`
- `.agents/skills/yaawn-implement-plan/scripts/worktrees.ts`
- `.agents/skills/yaawn-save-plan/scripts/save-plan.test.ts`
- `packages/agent-skills/agents/skills/yaawn-save-plan/scripts/save-plan.ts`
- `packages/agent-skills/agents/skills/yaawn-save-plan/SKILL.md`
- `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/worktrees.ts`
- `packages/agent-skills/agents/skills/yaawn-save-plan/scripts/save-plan.test.ts`
- `index.html`
- `styles.css`

### LLM Plan

1. **[save-plan]** Export `currentToplevel()` from `.agents/skills/yaawn-implement-plan/scripts/worktrees.ts` — make the private function public so save-plan.ts can import it.
2. **[save-plan]** In `.agents/skills/yaawn-save-plan/scripts/save-plan.ts`, add worktree-aware plan-file resolution: import `registeredWorktrees`, `mainCopyFromPorcelain`, `branchWorktreeFromPorcelain`, `git`, and `currentToplevel` from `../../yaawn-implement-plan/scripts/worktrees.js`; add a `resolvePlanDir(issue)` function that checks the current worktree, the issue's own worktree (branch `yaawn/<issue>`), and the main copy in order; update `planPath()` and `humanReadablePath()` to use the resolved directory; keep `currentBodyPath()` and `newBodyPath()` relative to the current worktree.
3. **[save-plan]** In save-plan.ts, handle the edge cases: multiple candidate worktrees hold the plan and the user is in none of them → stop and name the worktree paths (AC 4); no candidate has the plan → stop with a clear message telling the user to run `/yaawn-create-plan` first, never rebuild a plan from a conversation (AC 5); `git worktree list` fails → fall back to current-directory-only behavior.
4. **[save-plan]** In save-plan.ts, make issue inference worktree-aware: when no issue number is given, scan the same candidate worktrees (current, issue's own per branch, main copy) for `yaawn-*-plan.md` files — one match uses it, several asks which one, none asks for the issue number.
5. **[save-plan]** Update `.agents/skills/yaawn-save-plan/SKILL.md` — step 1 describes the worktree search (current → issue's own → main copy, fallback, multiple/none cases); step 2 says the summary is written next to the plan file in the same worktree.
6. **[save-plan]** Add unit tests in `.agents/skills/yaawn-save-plan/scripts/save-plan.test.ts` — cover path resolution for all cases: plan found in current worktree, plan found in issue's own worktree, plan found in main copy, no plan anywhere, multiple candidates, git failure fallback. Follow the vitest pattern from `worktrees.test.ts`.
7. **[save-plan]** Mirror all changed and new files to `packages/agent-skills/agents/skills/` — identical copies of `save-plan.ts`, `SKILL.md`, `worktrees.ts`, and the new `save-plan.test.ts`.
8. **[save-plan]** Update `index.html` — add the worktree-search behavior to the `/yaawn-save-plan` skill card description and the Save stage's bullet list.
