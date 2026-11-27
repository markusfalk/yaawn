# Parallel plan steps inside one lane: feasibility analysis

Date: 2026-11-27
Method: conversation plus a look at the repository (implement stage in `packages/workflow/agents/skills/yaawn-implement/SKILL.md`, session prompt in `assets/session-prompt.md`, plan template and review checklist in `packages/workflow/agents/skills/yaawn-design/references/plan-template.md` and `plan-review.md`).
Status: analysis only. Nothing has been built yet. Not grilled — the proposal came from the user and was discussed, not stress-tested in rounds.

## Goal

Question raised: the implement stage runs one session per plan step, strictly sequential within a lane ("one after another — never two at once, so they never edit the same files at the same time", SKILL.md). Could steps instead be grouped by the files they edit and run in parallel when they touch different files?

Answer: mechanically yes — the machinery exists — but file-disjointness alone is not a sufficient grouping key. The workable shape is dependency-aware waves.

## Why steps are sequential today

- `SKILL.md` ("Inside a lane"): within a lane, sessions run one after another, never two at once. Parallelism exists one level up: one lane per issue, each in its own worktree on branch `yaawn/<issue>-<slug>`, up to `--max-parallel N` lanes at once (default: all).
- Even inside a single session, a large step split across subagents runs them "one after another, never in parallel" (`assets/session-prompt.md`).
- Pre-flight refuses lanes whose `### Files to Change` overlap and prints conflict-free groups — grouping by files is already done, but across issues, not across steps of one issue.

## What already exists that a parallel-steps mechanism could reuse

- The lane model is the template: one worktree + one branch per unit of parallelism, headless conflict sessions for merge clashes, a repair-guard snapshot per session, `--max-parallel`.
- Conflict detection on declared file lists (`### Files to Change` per issue, parsed by pre-flight; `plan-review.md` requires every path named in a step to appear there).
- The review stage packs files greedily into ~100 KB chunks by path — the same "group by files" idea for a different purpose.
- Plan steps name their file: `1. **[<bounded context>]** <step> — `<file or module>`` (`plan-template.md`). Per-step file lists are therefore mostly already in the plan; today only the issue-level `### Files to Change` is machine-checked.

## Why "different files" is not sufficient

- Plans are ordered by construction, not just by file overlap. `plan-template.md`: step 1 is the **vertical slice** — "one working happy-path behavior end to end, proven by a single test at an existing public boundary, green before any further test is written. Later steps build on it."
- Cross-file dependencies: a step in a different file can still depend on step 1's behavior via imports, call sites, barrels, route registries, i18n, config, manifests. Such a step fails to compile or fails red-first for exactly the reason the session prompt forbids ("a missing behavior, never a syntax, import, or setup error"). Implement sessions never verify, so a parallel step could mark itself `- [x]` on a tree that does not build.
- Shared files are the norm (index/barrel files, route registries, manifests), so file-grouping often collapses into one group — little parallelism gained on typical plans.
- The progress log is the only memory handed to the next sessions, and the session working the last unchecked step owns the AC→tests completeness check (`assets/session-prompt.md`). Parallel steps need per-step logs plus a merge, and a designated final step.

## Proposed mechanism: dependency-aware waves

- Extend the existing lane/grouping machinery from issue level to step level: compute conflict-free groups from per-step declared files (extend the plan template so each step lists its files, not just one module name).
- A step joins wave *n* only if all its predecessors are in waves *< n*. Dependencies come either from explicit `depends on: step k` lines in the plan or fall out of step order.
- Run each wave's groups in parallel, each group in its own worktree branched off the lane base; merge the wave back into the lane branch (existing conflict-session machinery), then start the next wave from the merged base so later steps see earlier code and the vertical-slice guarantee holds.
- Wave 1 is in practice step 1 alone (vertical slice), so the expected win is on later steps touching independent modules — modest on typical plans, larger on many-module plans.
- `--max-parallel` would govern within-lane groups too; quota/rate-limit handling (codex quota pre-flight warning, usage-limit waits) already exists per session and would just see more concurrent sessions.
- Verify and review already run on the final merged tree against the merge base with main, so they need no change; the AC-mapping duty moves to a designated final step after the last wave merges.

## Open questions (not settled)

- Whether the plan should declare dependencies explicitly or waves should be inferred from step order plus file disjointness.
- How a step session should react when its wave's tree does not compile because a same-wave sibling is mid-flight (sessions are isolated worktrees, so each group sees only its own base — this may be fine, but red-first tests that span groups would not be).
- Whether the added orchestration complexity (per-group worktrees, wave merges, per-step logs) is worth the expected speedup given the vertical slice serializes the front of every plan.
