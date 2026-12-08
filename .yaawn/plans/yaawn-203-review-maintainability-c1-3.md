# Review: #203 — Maintainability & clean code, part 3 of 3

## Verdict

blocking: 1
findings: 1
judged: yes
reviewed: all

The worktree handling is generally readable, but the new preflight tests replace the project's resolver in violation of the test isolation rule.

## Findings

### 1. Exercise the worktree resolver through its system boundaries

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.test.ts:247`
- **What is wrong:** The new tests replace `listRemoteIssueBranches` and `resolveIssueWorktree` from the project's own worktree module with scripted results. The TypeScript clean-code instructions require mocking only system boundaries, never project modules. These tests are coupled to the resolver's internal result shapes and cannot exercise its integration with preflight.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.test.ts`, use the real worktree resolver with a temporary repository and remote, or fake its external git boundary, to set up the branch and failure cases.

## Digest

Preflight resolves each lane's worktree, skips unusable issues, and preserves remote branch information for launch.
The usage recorder resolves by issue number across branch prefixes and shares the remote listing with worktree creation.
Verification opens a discovered branch before switching into its checkout; tests cover renamed and ambiguous branches.
The verify skill and worktree guide describe the resolution outcomes and verification exceptions.
These paths rely on the shared resolver and branch-opening helpers supplied by the other parts.
