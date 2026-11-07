# Review: #115

## Verdict

blocking: 1
findings: 1

Reviewed in 3 chunk(s), split by diff size.

- Chunk 1 of 3: The reviewed chunk aligns with the #115 LLM plan for the scoped files, including the step-usage model, docs updates, and mirrored agent-file updates in this chunk. No clean-code or OWASP issues were found in the reviewed changes.
- Chunk 2 of 3: The chunk mostly follows the plan and the clean/security constraints, but one blocking correctness bug in metrics grouping can undercount issue totals. All listed chunk files were reviewed.
- Chunk 3 of 3: The changes in `packages/workflow/yaawn/metrics/README.md` are consistent with the #115 LLM plan (docs step), the documented design decisions (five-step logging, `step` field semantics, marker behavior, and issue-details presentation), and do not introduce clean-code or OWASP-relevant problems in this chunk.

## Findings

### 1. Non-transitive issue grouping drops runs from older branches

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/report.ts:133`
- **What is wrong:** The new `isSameIssue` relation allows branchless step lines to match any branch, but `issueRunsOf` still builds groups via pairwise comparisons to the latest run. That relation is not transitive (`branch A` matches `branchless`, `branchless` matches `branch B`, but `branch A` does not match `branch B`), so older branch runs can be filtered out and never included in any group. This violates the plan axis (Design Decision 12: step lines must match same-issue runs across branches) and produces wrong trend totals.
- **Suggested change:** In `packages/workflow/cli/src/metrics/report.ts`, replace the pairwise-latest grouping with an issue-level grouping that cannot drop runs (for example, group by `issue` first, pick latest by time inside each group, then apply trend eligibility), or otherwise compute groups via transitive closure so branch-bridged runs are retained.
- **Action:** fixed — `issueRunsOf` groups by issue first, then per branch with branchless step lines joining every branch group, so every run lands in a group; `isSameIssue` removed; regression test added, `packages/workflow/cli/src/metrics/report.ts`, `packages/workflow/cli/src/metrics/index.test.ts`
