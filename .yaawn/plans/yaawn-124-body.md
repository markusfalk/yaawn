## Summary

When `/yaawn-implement-plan` reviews an issue's changes, the review reports the issue's run-metrics log as an unplanned, out-of-scope change and raises a blocking finding, failing the run — even though that log is intended workflow output that is meant to be committed with the issue's branch.

## Steps to reproduce

1. Prepare and plan any work item so it gets an issue number and a saved plan.
2. Run `/yaawn-implement-plan` for that issue in its issue worktree.
3. Let the implementation finish so the review stage runs over the changed files.
4. Read the review report for the issue.

## What is the current behavior?

Every implement run that includes a review produces a blocking finding that the issue's run-metrics log is outside the plan scope and must be removed from the issue's change set. The suggested action stays unresolved, and the run fails because of it.

## What is the expected behavior?

The review ignores the metrics run logs entirely: the review report contains no finding about them — blocking or not — and the run is not failed because of them. Scope: all metrics run logs, not just one issue's file.

## Relevant logs and/or screenshots

Review output from an affected run, verbatim:

```
During implementation this will never be part of the plan: 

Blocking review finding:

1. Unplanned metrics run artifact included in the chunk

• Severity: blocking
• Location: .yaawn/metrics/runs/yaawn-122.jsonl:1
• What is wrong: This file change is outside the issue plan scope (.yaawn/plans/yaawn-122-llm-plan.md does not include .yaawn/metrics/runs/yaawn-122.jsonl in its files/steps). It is a transient run artifact rather than implementation code/docs for the fix, so it violates the plan axis rule to flag out-of-scope changes.
• Suggested change: In .yaawn/metrics/runs/yaawn-122.jsonl, remove this file from the #122 change set (do not include it in the issue's implementation diff) so the chunk contains only planned code/test/docs changes.
• Action: unresolved — not applied — the file is the issue's per-run metrics log, which the metrics README says is written in the issue's worktree and committed with the issue's branch; it is intended workflow output, and deleting it would destroy the run's metrics
```

## Environment

- System: yaawn workflow repository, run in an issue worktree; observed on all coding agents (Vibe, Copilot, Claude)
- App-Version: current main (fee010f)
- OS: platform-independent (observed on macOS)
- Browser:
- Browser-Version:
- Screen Resolution:

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

#### What changes

The review's file collector learns to skip the metrics folder. Today it already skips `.yaawn/plans/`; the change adds `.yaawn/metrics` to the same skip list, so run logs never reach the reviewer at all.

#### How the pieces fit together

All three ways the review looks at the working tree — the list of changed files, the before-and-after snapshot, and the hash of untracked files — read from one shared git path filter. Adding the metrics folder to that single filter covers all three at once.

```mermaid
flowchart LR
    A[Changed and untracked files in the worktree] --> B{Git path filter skips .yaawn/plans and .yaawn/metrics}
    B -->|kept| C[Review chunks]
    B -->|skipped| D[.yaawn/plans and .yaawn/metrics never reach the review]
    C --> E[Review report]
```

#### From today to the new state

Today, when an implement run writes its run log under `.yaawn/metrics/runs/`, the review sees that file as an unplanned change and fails the run with a blocking finding. After the change, the log is filtered out before chunking, so the review reports nothing about it and the run passes. If only metrics files changed, the review writes its empty report without starting a review session.

#### Verification

Tests build a temporary git repo and check that a change only under `.yaawn/metrics/runs/` yields no files for review while a changed source file is still collected, that nested metrics paths are all skipped, and that `.yaawn/plans/` stays skipped. Afterwards the payload copy under `.yaawn/` is synced from the package source and the full test suite runs green.

### Questions

| #   | Questions                                                                                              | Owner              | Answer                                                                                                                                                                                              |
| --- | ------------------------------------------------------------------------------------------------------ | ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | By what mechanism does the review come to ignore the metrics run logs?                                 | /yaawn-grill-design | Orchestrator-side exclusion: `changedFiles()` in `review-diff.ts` extends its git pathspec with `:!.yaawn/metrics` (via `metricsDir` from the sibling metrics script), so run logs never reach a review chunk |

### Design Decisions

| #   | Decision          | Choice                                                                                                                                                          | Rationale                                                                                                                                                                                                                              |
| --- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy  | Ship directly (no flag)                                                                                                                                         | Bug fix in yaawn's own workflow tooling — no runtime switch-off and no flag mechanism for the orchestrator scripts; rollback is a revert                                                                                              |
| 2   | Domain access     | Payload-only: edit `packages/workflow/agents/skills/yaawn-implement-plan/scripts/`, mirror with `npm run sync:self`                                            | ADR yaawn-0001 — `packages/workflow/agents/` is the edited source; `review-diff.ts` imports `metricsDir` from the sibling metrics script (same skill, no import cycle); no change to the shared paths lib                              |
| 3   | Mechanism         | One shared git pathspec in `review-diff.ts`: the exclusion list gains `:!${metricsDir}` alongside `:!${plansDir}` (constant renamed, e.g. `outsidePlansAndMetrics`) | Deterministic — run logs never reach the reviewer's prompt, so no finding is possible; immune to prompt injection via log content; `changedFiles()`, `treeSnapshot()` and `untrackedFilesHash()` all use it |
| 4   | Ignored file scope | All of `.yaawn/metrics`                                                                                                                                        | Matches the exclusion `verify-stage.ts` already uses (`:(exclude).yaawn/metrics`) — review and verify treat metrics the same way                                                                                                     |
| 5   | Tamper snapshot   | `.yaawn/metrics` excluded from the snapshot too                                                                                                                  | Consistent with verify-stage; accepted trade-off: review-session tampering with run logs is no longer snapshot-detected                                                                                                              |
| 6   | Subject is one problem | Review stage's blocking finding on the run-metrics log only (from issue)                                                                                   | Other stages are unaffected — verify already excludes `.yaawn/metrics`                                                                                                                                                                |
| 7   | Expected behavior | Review ignores all metrics run logs — no finding, run not failed; scope: all metrics run logs (from issue)                                                         | User-approved in grilling; with only run logs changed, `chunks.length === 0` and the review stage already writes the empty report without a session                                                                                  |

### Files to Change

- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/review-diff.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/review-diff.test.ts`

### LLM Plan

1. **[agents scripts — vertical slice]** In `review-diff.ts`, import `metricsDir` from the sibling metrics script and extend the pathspec exclusion list with `:!${metricsDir}` next to `:!${plansDir}` (rename the constant, e.g. `outsidePlansAndMetrics`), so `changedFiles()`, `treeSnapshot()` and `untrackedFilesHash()` all exclude `.yaawn/metrics`. Prove with one green test in `review-diff.test.ts` using a temp git repo (existing `mkdtemp` fixture pattern): a worktree where only `.yaawn/metrics/runs/yaawn-9.jsonl` changed yields zero files from the public `changedFiles()`, while a changed source file is still collected — `review-diff.ts`, `review-diff.test.ts`. Run `npx vitest run packages/workflow/agents/skills/yaawn-implement-plan/scripts/review-diff.test.ts`.
2. **[agents scripts]** Extend the tests: nested metrics paths (`runs/yaawn-*.jsonl`, `README.md`) are all excluded, `.yaawn/plans/` stays excluded, other `.yaawn/` files (e.g. settings) and regular source files are still collected, and the snapshot pathspec carries both exclusions — `review-diff.test.ts`.
3. **[payload sync]** Run `npm run sync:self` so `.yaawn/` matches `packages/workflow/agents/`, then `npm test` (vitest over `packages/workflow/agents` plus the `scripts/sync-self` drift guard) — all green.
