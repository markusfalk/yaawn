# Review: #203 — Performance & scalability, part 3 of 3

## Verdict

blocking: 0
findings: 1
judged: yes
reviewed: all

The changes are generally good enough to ship from a performance perspective, with one avoidable repeated remote lookup in the step recorder.

## Findings

### 1. Reuse the recorder's branch lookup

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.ts:810`
- **What is wrong:** For every non-verify step, the number-only resolution lists the remote branches and then `ensureIssueWorktree` resolves the same issue again, including another synchronous remote listing. This adds an extra network round trip to recording each step, even when the first lookup already found its checkout; slow remotes delay the step's completion twice.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.ts`, reuse the number-only resolution or its remote listing when opening the worktree, while retaining the check across both branch prefixes.

## Digest

This part resolves issue worktrees during launch preflight, step usage recording, and verification.
It skips unusable launch lanes and opens a found branch for verification when needed.
It documents branch lookup and supplies tests for renamed and ambiguous issues.
It relies on the shared resolver and worktree opening helpers for branch discovery and checkout.
