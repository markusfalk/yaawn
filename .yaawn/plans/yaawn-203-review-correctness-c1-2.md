# Review: #203 — Correctness & robustness, part 2 of 3

## Verdict

blocking: 2
findings: 2
judged: yes
reviewed: all

The resolver integration leaves a remote-only branch vulnerable to being opened from the wrong starting point, and the planned launch-level coverage is missing.

## Findings

### 1. Open a remote-only lane from the main copy's remote

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/lanes.ts:196`
- **What is wrong:** The resolved lane discards that its branch exists only on the main copy's upstream remote. At lane start, `ensureWorktree` resolves the start point using the launcher's current directory, which can be another worktree with no upstream or a different upstream. It can therefore create the discovered branch from that worktree's HEAD, or track a different remote, instead of continuing the existing branch. This violates design decisions 6 and 9 and LLM Plan step 4.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/lanes.ts`, preserve the resolved remote/start-point information and make lane creation use the main copy's upstream; fail if the found remote branch can no longer be opened, rather than starting it from HEAD.

### 2. Exercise skipped lanes through the actual launcher

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts:1479`
- **What is wrong:** LLM Plan step 4 requires launch tests for a two-branch issue and a taken worktree folder alongside another launching issue, including the skip line before the banner. The new tests stop at `checkedLanes`, while this file only adapts an existing helper. They do not verify that `runMany` prints and repeats the skip line or starts the remaining lane, leaving the new cross-module launch behavior untested.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`, add launcher-level cases for ambiguous and taken-folder lanes alongside a runnable lane, asserting the output order, final repeat, and actual launch.

## Digest

This part provides the shared issue-branch resolver and integrates it into worktree creation, document plan lookup, preflight, and overnight lane launch.
It batches remote branch discovery for preflight and carries skipped-issue messages through the launcher.
It relies on the branch naming, porcelain, and start-point helpers in part 1 and on verify and usage-recorder integration in part 3.
