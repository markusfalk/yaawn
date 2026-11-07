# Review: #115 — chunk 2 of 3

## Verdict

blocking: 1
findings: 1

The chunk mostly follows the plan and the clean/security constraints, but one blocking correctness bug in metrics grouping can undercount issue totals. All listed chunk files were reviewed.

## Findings

### 1. Non-transitive issue grouping drops runs from older branches

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/report.ts:133`
- **What is wrong:** The new `isSameIssue` relation allows branchless step lines to match any branch, but `issueRunsOf` still builds groups via pairwise comparisons to the latest run. That relation is not transitive (`branch A` matches `branchless`, `branchless` matches `branch B`, but `branch A` does not match `branch B`), so older branch runs can be filtered out and never included in any group. This violates the plan axis (Design Decision 12: step lines must match same-issue runs across branches) and produces wrong trend totals.
- **Suggested change:** In `packages/workflow/cli/src/metrics/report.ts`, replace the pairwise-latest grouping with an issue-level grouping that cannot drop runs (for example, group by `issue` first, pick latest by time inside each group, then apply trend eligibility), or otherwise compute groups via transitive closure so branch-bridged runs are retained.
