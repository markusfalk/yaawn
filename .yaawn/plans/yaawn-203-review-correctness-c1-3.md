# Review: #203 — Correctness & robustness, part 3 of 3

## Verdict

blocking: 2
findings: 2
judged: yes
reviewed: all

The recorder can select the wrong branch when both issue prefixes exist, and verification lacks the planned end-to-end coverage for opening a remote-only branch.

## Findings

### 1. Earlier step recorders do not check both branch prefixes

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.ts:809`
- **What is wrong:** The non-verify recorder delegates directly to `ensureIssueWorktree`, whose lookup uses the issue's current labels and searches only the corresponding prefix. If both a normal and a prototype branch exist for the issue, it can record, commit and push to one instead of stopping. This violates design decisions 15 and 16, which require number-only recorders to search both prefixes and record nothing on ambiguity.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.ts`, resolve both prefixes before creating or reusing an earlier step's worktree, and stop on ambiguity or failure; add a regression test with one branch under each prefix.

### 2. Verify does not test opening a remote-only branch end to end

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-verify/scripts/verify.test.ts:225`
- **What is wrong:** The new tests stub both the lookup and the open operation, so they cannot detect failures in wiring the real resolver to `ensureWorktree`, fetching the remote-only branch, or switching to the resulting checkout. LLM Plan step 5 explicitly requires a renamed remote-only branch to be opened and verified there, as well as a two-branch failure test.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-verify/scripts/verify.test.ts`, exercise the real verification worktree switch against a temporary bare layout with a renamed remote-only branch and assert the checked-out branch and verification directory; add the two-branch stop scenario.

## Digest

This part routes the verify recorder through number-based lookup and earlier recorders through issue worktree creation.
Verification can open a found branch before changing into its checkout.
The skill and worktree documentation describe the lookup and its failure cases.
It depends on the shared resolver and worktree creation helpers to identify and open branches safely.
