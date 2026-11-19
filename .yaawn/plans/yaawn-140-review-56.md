# Review: #140 — chunk 56 of 66

## Verdict

blocking: 1
findings: 1

Reviewed all eight files against the implementation plan, applicable clean-code rules, and security references. The rename is consistent with the plan, but the updated relative-path test retains an expected-value calculation prohibited by the clean-code rules.

## Findings

### 1. Give the relative-path test an independent expected value

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts:20`
- **What is wrong:** The expected path is computed with `path.resolve`, the same operation used by `laneScriptPath`. Although the separate absolute-path assertion remains useful, this equality assertion repeats the resolution operation instead of supplying an independent oracle. This violates the clean-code instruction “Never recompute an expected value the way the implementation computes it”; it is retained test debt, not a plan deviation.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`, stub `process.cwd()` to a fixed absolute directory such as `/repo` for this test and compare the result with the literal `/repo/yaawn-96-lane/.yaawn/skills/yaawn-implement/scripts/overnight.ts`. Restore the stub after the test.
