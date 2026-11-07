# Review: #120

## Verdict

blocking: 1
findings: 2

Reviewed in 4 chunk(s), split by diff size.

- Chunk 1 of 4: The chunk implements the planned verify-stage additions and related docs/tests overall, but it introduces one blocking clean-code rule violation in tests and one non-blocking scope hygiene issue. I reviewed only the files listed for chunk 1.
- Chunk 2 of 4: Reviewed all listed chunk files against the implementation plan, applicable clean-code/instruction rules, and the OWASP security lens; the changes in this chunk are consistent with the planned verify-stage design and guardrails.
- Chunk 3 of 4: Reviewed all listed chunk-3 files against the implementation plan (LLM Plan, design decisions, and questions), matching clean-code instructions, and the OWASP security lens; the changes are in scope and consistent with the specified behavior.
- Chunk 4 of 4: The reviewed changes in this chunk align with the LLM plan scope for overnight verification skip/metrics/doc updates, and I found no blocking or non-blocking issues against the plan, clean-code instructions, or OWASP security lens.

## Findings

### 1. Test mocks internal project modules

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement-plan/scripts/target-run.test.ts:39`
- **What is wrong:** The new tests mock internal project modules (`./implement-stage.js`, `./review-stage.js`, `./sessions.js`, etc.), which violates the clean-code instruction for TypeScript tests to mock only system boundaries and never the project's own modules.
- **Suggested change:** In `.yaawn/skills/yaawn-implement-plan/scripts/target-run.test.ts`, replace internal-module mocks with integration-style seams that exercise real project modules and mock only external boundaries (process, filesystem, git/shell side effects). Apply the same pattern to `.yaawn/skills/yaawn-implement-plan/scripts/verify-stage.test.ts`.
- **Action:** fixed — internal-module mocks replaced by a `node:child_process` boundary mock (fake agent CLI, `gh`, `caffeinate`) so the real project modules run, target-run.test.ts and verify-stage.test.ts (both copies)

### 2. Run-specific metrics artifact is outside the planned source change set

- **Severity:** non-blocking
- **Location:** `.yaawn/metrics/runs/yaawn-120.jsonl:1`
- **What is wrong:** This file is a run artifact with timestamped/tokenized session output, not part of the implementation plan’s listed source/docs updates for #120 in this chunk, and it is likely to add noisy, machine-local churn if included in the final patch.
- **Suggested change:** In `.yaawn/metrics/runs/yaawn-120.jsonl`, keep the file out of the issue changeset (do not include it with code/docs changes) unless the team explicitly intends to version this specific run artifact.
- **Action:** unresolved — not applied — per-run metrics files are versioned on purpose (earlier `.yaawn/metrics/runs/yaawn-*.jsonl` are tracked), the run still appends to this file, and whether to stage it is the human's decision
