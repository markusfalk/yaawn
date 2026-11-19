# Review: #142 — chunk 3 of 4

## Verdict

blocking: 1
findings: 1

Reviewed all 13 chunk files against the implementation plan, applicable clean-code rules, and security axis. The implementation generally follows the plan; one enforced test-quality rule needs addressing, and no security vulnerabilities were identified.

## Findings

### 1. Expected stage maps depend on the production stage list

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/cli/run-install.test.ts:65`
- **What is wrong:** The new `everyStageJson` and `everyStage` helpers derive expected settings from the imported production `MODEL_STAGES`, just as the wizard and settings allow-list derive the actual stage map. These assertions therefore follow an accidental omission or reordering in that shared list instead of independently checking the required five-stage schema. This violates the clean-code instruction's explicit rule that expected values must come from an independent source, never be recomputed the way the implementation computes them.
- **Suggested change:** In `packages/workflow/cli/src/cli/run-install.test.ts`, make the expected-map helper return an object explicitly listing `implement`, `summarize`, `review`, `fix`, and `verify` in that order, and serialize that object with `JSON.stringify` for text assertions rather than deriving expected keys from `MODEL_STAGES`.
