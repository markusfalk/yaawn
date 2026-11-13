# Native blocking relationships in `/yaawn-implement-plan`: grilling report

Date: 2026-11-13
Method: grilling session (19 decisions, 5 rounds) plus a look at the repository (issue fetching in `agents/lib/yaawn-issues.ts`, lane resolution in `scripts/lanes.ts`, pre-flight in `scripts/preflight.ts`, dependency handling in `scripts/targets.ts` / `lane-conflicts.ts` / `groups.ts` / `target-run.ts`, write side in split-story's `scripts/create-issue.ts` and `save-plan.ts`) and live checks against the GitHub API (GraphQL introspection).
Status: shared understanding reached, confirmed by the user. Nothing has been built yet. Next step: `/yaawn-prepare-plan`.

## Goal

The implementation step should be aware of blocking relationships provided in GitHub issues. When `--ready` (or any launch) hits a blocking chain, yaawn reports the relationship and does not implement the blocked issues — instead of today's whole-launch FAIL.

## Facts established

- Today blocking relationships come only from the `**Depends on:** #n` body line, parsed in `agents/lib/yaawn-issues.ts` (`parseDependsOn`). An open dependency outside the run FAILs pre-flight (`targets.ts` `openExternalDependencyFailures`); a dependency on another lane's issue is a cross-lane conflict (`lane-conflicts.ts`). So a ready chain #5 ← #10 ← #12 makes today's `--ready` fail entirely.
- GitHub's GraphQL `Issue` type has `blockedBy: IssueConnection!` and `blocking: IssueConnection!`; mutations `addBlockedBy` / `removeBlockedBy` exist. REST exposes only `issue_dependencies_summary` (counts), so reading blockers requires `gh api graphql`, not `gh issue view --json`.
- `run` re-runs the same pre-flight internally (`parallel.ts` calls `checkedLanes`), so any check added there is re-evaluated at launch time.
- The body-line parser has five consumers beyond reading: `groups.ts:115`, `target-run.ts:134`, `lane-conflicts.ts:43`, `targets.ts`, plus the write side (`create-issue.ts` in split-story writes the line, `save-plan.ts` preserves it).

## Decisions

### Source of relationships

- Native GitHub `blockedBy` only, read via GraphQL. The `**Depends on:**` body line is ignored from now on; existing body lines are not migrated.
- Write side: split-story's `create-issue` sets edges via the `addBlockedBy` mutation (node IDs from `gh issue view --json id`); save-plan stops preserving the body line.

### Blocking semantics

- An issue is blocked iff any `blockedBy` node is open — regardless of the blocker's labels or assignee. A closed blocker counts as satisfied.
- A blocker whose state cannot be looked up (gh error, network, auth) fails closed: FAIL naming the dependency.
- A dependency cycle (including self-blocking) FAILs naming the cycle.

### Behavior (replaces today's whole-launch FAIL on dependencies)

- Per-lane failure everywhere: `--ready`, multi-issue runs, and single explicit issues.
- A blocked issue is skipped at pre-flight: no worktree, no lane, one printed line. Pre-flight exits 0 and launches the unblocked lanes; if no lanes remain, it reports nothing to launch and exits non-zero (like today's empty `--ready`).
- Blocked lines are a distinct non-blocking kind — never the word `FAIL`, which stays reserved for checks that stop the launch.
- A mixed explicit run (`yaawn-implement-plan 5 10`, #10 blocked) launches #5, prints #10 as blocked, exits 0.
- `run` re-checks automatically at launch because it calls the same `checkedLanes`.
- The ready label stays on skipped issues: once the blocker's issue is closed, the next `--ready` picks the issue up automatically.

### Reporting

- Terminal launch output and the step-5 start message: blocked lines `#10 — blocked by open #5 (picked up once #5 closes)` plus the chain view `#5 → #10 → #12` over the ready set plus all transitive blockers. Wording is a wait instruction, not a command suggestion (the roots launch anyway).
- The read-only `questions` command (step 1) also lists blocked targets.
- The end-of-run summary is unchanged — it covers only lanes that actually ran.

### Ripples (follow from the decisions, not separately debated)

- `Issue` gains `blockedBy` from GraphQL; `targets.ts` external-dep FAIL, `lane-conflicts.ts` dep conflicts, `groups.ts` dep edges, and `target-run.ts` dep gating all switch from the body line to `blockedBy`; `executionOrder` becomes moot (lanes have a single target).
- The glossary entry for the `## Dependencies` section and the SKILL.md files of `yaawn-implement-plan`, `yaawn-save-plan`, and `yaawn-split-story` that document `**Depends on:**` get rewritten.
