# Review: #203 — Maintainability & clean code, part 2 of 3

## Verdict

blocking: 1
findings: 1
judged: yes
reviewed: all

The shared resolver and its callers are generally clear. The new launcher tests duplicate and replace project pre-flight logic, contrary to the repository's testing rule.

## Findings

### 1. Exercise the real pre-flight in launcher tests

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts:61`
- **What is wrong:** The new tests mock the project's `checkedLanes` and reconstruct its worktree selection in `worktreePreflight`. The TypeScript clean-code instructions require mocks only at system boundaries, never for project modules. The duplicate selection also has to track pre-flight changes independently and can keep passing if the real pre-flight stops passing skipped lanes to the launcher.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`, run the real pre-flight for these launcher cases and arrange its external dependencies at their system boundaries, removing the `checkedLanes` mock and duplicated `worktreePreflight`.

## Digest

This part adds shared issue-branch resolution across local checkouts, local branches, and the main copy's upstream remote.
Design and document use the resolved worktree; plan discovery searches the issue checkout by number.
Implement pre-flight resolves lanes, skips unusable worktrees, and passes branch origins to lane startup.
The shared resolver relies on branch matching, porcelain parsing, and start-point helpers supplied by part 1.
Pre-flight, usage recording, verification, and shared worktree documentation integrate the resolution in part 3.
