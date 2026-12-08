# Review: #203 — API & contract design, part 3 of 3

## Verdict

blocking: 0
findings: 1
judged: yes
reviewed: all

The branch-resolution interfaces are generally coherent; the shared worktree documentation overstates what verification and its recorder create.

## Findings

### 1. Document the verification exceptions to worktree creation

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/yaawn-worktrees.md:29`
- **What is wrong:** The section includes verify and the usage recorder among its steps, then promises that each opens a missing checkout and creates a branch when none exists. The verify recorder only uses an existing checkout, and verify falls back to the main copy when there is no branch. This contradicts the verify skill's documented contract and can mislead readers about where verification and metrics run.
- **Suggested change:** In `packages/workflow/agents/yaawn-worktrees.md`, qualify the one-branch and no-branch outcomes with the verify recorder and verification exceptions.

## Digest

This part resolves launch lanes before preflight and reports skipped issues.
Verification can open a discovered branch and reports lookup or opening failures.
The usage recorder resolves issue branches by number before recording.
The worktree guide describes discovery and the outcomes exposed to users.
These paths rely on the shared resolver and branch-opening interfaces from the other parts.
