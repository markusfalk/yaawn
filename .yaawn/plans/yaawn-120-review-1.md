# Review: #120 — chunk 1 of 4

## Verdict

blocking: 1
findings: 2

The chunk implements the planned verify-stage additions and related docs/tests overall, but it introduces one blocking clean-code rule violation in tests and one non-blocking scope hygiene issue. I reviewed only the files listed for chunk 1.

## Findings

### 1. Test mocks internal project modules

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement-plan/scripts/target-run.test.ts:39`
- **What is wrong:** The new tests mock internal project modules (`./implement-stage.js`, `./review-stage.js`, `./sessions.js`, etc.), which violates the clean-code instruction for TypeScript tests to mock only system boundaries and never the project's own modules.
- **Suggested change:** In `.yaawn/skills/yaawn-implement-plan/scripts/target-run.test.ts`, replace internal-module mocks with integration-style seams that exercise real project modules and mock only external boundaries (process, filesystem, git/shell side effects). Apply the same pattern to `.yaawn/skills/yaawn-implement-plan/scripts/verify-stage.test.ts`.

### 2. Run-specific metrics artifact is outside the planned source change set

- **Severity:** non-blocking
- **Location:** `.yaawn/metrics/runs/yaawn-120.jsonl:1`
- **What is wrong:** This file is a run artifact with timestamped/tokenized session output, not part of the implementation plan’s listed source/docs updates for #120 in this chunk, and it is likely to add noisy, machine-local churn if included in the final patch.
- **Suggested change:** In `.yaawn/metrics/runs/yaawn-120.jsonl`, keep the file out of the issue changeset (do not include it with code/docs changes) unless the team explicitly intends to version this specific run artifact.
