# Decisions: #55 — Save plan finds the plan file's worktree by itself when run from any worktree

## Facts (reconnaissance)

### Domain

- Skills are the bounded contexts. Plan-file lifecycle spans four skills: `yaawn-create-plan` (writes `.yaawn/plans/yaawn-<issue>-plan.md`), `yaawn-save-plan` (saves plan to GitHub issue), `yaawn-implement-plan` (executes plan in a worktree lane), `yaawn-verify-executed-plan` (verifies and opens PR).
- `yaawn-save-plan` is the owning domain for this change — it reads plan files and writes the issue body.
- Cross-skill script dependencies already exist: `save-plan.ts` imports `dependsOnLine` and `removeGroupLabels` from `../../yaawn-implement-plan/scripts/targets.js`; `verify-executed-plan/scripts/overnight.ts` imports `checkWorktree` from `../../yaawn-implement-plan/scripts/worktrees.js` and more from `targets.js`; `verify-executed-plan/scripts/pull-request.ts` imports `git` from `worktrees.js`.
- `worktrees.ts` (in `yaawn-implement-plan/scripts/`) is the shared worktree utility module — already imported by verify-executed-plan. It exports `registeredWorktrees()`, `currentToplevel()` (via `git rev-parse --show-toplevel`), `mainCopyFromPorcelain()`, `branchWorktreeFromPorcelain()`, `worktreesFromPorcelain()`, `entriesFromPorcelain()`, `git()`, `worktreePath()`, `laneWorktreePath()`, etc.
- The package mirror at `packages/agent-skills/agents/skills/` mirrors every skill file identically (verified with `diff`).
- 19 yaawn-* skills exist; non-yaawn skills (clean-code, instruction-review, skill-review, find-skills) are exempt from mirroring per AGENTS.md.

<!-- end Domain -->

### Seam

- `save-plan.ts` uses relative paths throughout: `plansDir = ".yaawn/plans"`, `planPath(issue)` returns `${plansDir}/yaawn-${issue}-plan.md`, `humanReadablePath()`, `currentBodyPath()`, `newBodyPath()` — all CWD-relative.
- All file I/O (`readFileSync`, `writeFileSync`, `existsSync`) operates on these relative paths — the script only looks in the current working directory.
- The seam is the path-resolution layer: `planPath()`, `humanReadablePath()`, `currentBodyPath()`, `newBodyPath()` and the `plansDir` constant. A worktree-aware resolution would replace these.
- SKILL.md step 1 ("Find the plan file") currently says: if `.yaawn/plans/yaawn-<issue>-plan.md` does not exist, stop and tell the user to run `/yaawn-create-plan` first. This text also needs updating.
- The script is invoked as `npx tsx .agents/skills/yaawn-save-plan/scripts/save-plan.ts <preview|save> <issue>` — the SKILL.md gives this command with a relative path, implying it runs from the repo/worktree root.
- `worktrees.ts` exports: `registeredWorktrees(): Set<string>` (all worktree paths), `currentToplevel(): string` (via `git rev-parse --show-toplevel`, but NOT exported — it's a private function), `mainCopyFromPorcelain()`, `branchWorktreeFromPorcelain()`, `worktreesFromPorcelain()`, `entriesFromPorcelain()`, `isBareLayout()`, `projectRootFromPorcelain()`, `usesBareLayout()`, `worktreePath()`, `laneWorktreePath()`, `git()`, `classifyWorktree()`, `checkWorktree()`, `titleSlug()`, `worktreeName()`, `branchName()`, `runsInOwnWorktree()`, `worktreePathFor()`.
- `currentToplevel()` is a private function in worktrees.ts — it would need to be exported or reimplemented in save-plan.ts.
- No feature-flag mechanism exists anywhere in this project (confirmed by grep — hits are unrelated uses of "flag" in checklists).
- No tests exist for `save-plan.ts`. Tests exist for `worktrees.ts` (`worktrees.test.ts`), `targets.ts`, `groups.ts`, `processes.ts`, `stages.ts`.
- Current worktrees: `/Users/markusfalk/Projekte/yaawn` (bare), `main`, `yaawn-45-...`, `yaawn-47-...`, `yaawn-48-...`, `yaawn-51-...`.
- `targets.ts` exports `plansDir = ".yaawn/plans"` as a shared constant — both save-plan.ts and targets.ts define their own `plansDir`.

<!-- end Seam -->

## Decisions
- Search location: in save-plan.ts script — the script resolves the plan file path by scanning registered git worktrees; SKILL.md just says "run the script".
- Search priority: current worktree first (AC 3), then the issue's own worktree (found by branch `yaawn/<issue>` via `branchWorktreeFromPorcelain()`), then the main copy — no blind traversal of all worktrees, because the worktree name matches the issue and usually exactly one holds the plan.
- Summary location: with the plan file — when the plan is found in another worktree, write `yaawn-<issue>-human-readable.md` into that same worktree's `.yaawn/plans/` (AC 6).
- Temp files: written to .yaawn/plans/ in the current worktree — they are working artifacts of the save operation, not plan artifacts.
- Git failure fallback: if `git worktree list` fails (not bare-repo layout, git unavailable), fall back to checking only `.yaawn/plans/` in the current directory — today's behavior, no regression.
- Tests: add unit tests for the new worktree-aware path resolution logic (save-plan currently has no test file; worktrees.ts has worktrees.test.ts as a pattern to follow).
- Issue inference: when no issue number is given, the script scans the same candidate worktrees (current, issue's own per branch, main copy) for `yaawn-*-plan.md` files — one match uses it, several asks, none asks for the number.
- Domain ownership: the plan-file-across-worktrees resolution logic lives in save-plan.ts, importing worktree helpers (registeredWorktrees, mainCopyFromPorcelain, branchWorktreeFromPorcelain, git) from worktrees.ts; currentToplevel() is exported from worktrees.ts (was private).
- Rollout strategy: ship directly (no flag) — CLI tooling change, no feature-flag mechanism exists; new behavior is strictly better with a fallback to the old behavior when git fails; rollback means reverting the commit.
- Verification: unit tests for path-resolution logic plus manual end-to-end testing from a different worktree.
- Scope: clean — every part traces back to the story or an AC.
- Rollout migration: n/a — no data migration needed for a CLI script change.
- Security (A05): all shell calls use execFileSync with argument arrays (no shell injection); issue numbers validated with /^\d+$/; worktree paths come from git's own porcelain output (trusted source).
- Security (A10): git failure falls back to current-directory behavior (fail-safe, not fail-open); file-not-found errors are handled with clear messages; no stack traces leaked to the user.
- Website: index.html and styles.css are in Files to Change — the /yaawn-save-plan skill card description and the Save stage's bullet list mention the new worktree-search behavior (AGENTS.md rule: keep the website in sync when a skill's tasks change).
