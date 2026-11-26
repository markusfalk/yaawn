# Review: #165 — chunk 2 of 4

## Verdict

blocking: 1
findings: 1

The failure recording paths follow the planned handover, but two new tests replace a project module and bypass the settings lookup they are meant to exercise.

## Findings

### 1. Failure recording tests mock the agent module

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/lane-metric.test.ts:12`
- **What is wrong:** This test replaces `failedStageFields` from the project's own `agent.ts`; the new test in `parallel.test.ts:37` does the same. The clean-code testing rule explicitly permits mocks only at system boundaries, never for project modules. These mocks also let the dead-lane tests pass even if the real settings lookup fails or returns the wrong agent, leaving the handover unverified.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/lane-metric.test.ts` and `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`, remove the `agent.js` mocks and supply stage-agent settings through the filesystem boundary so the real `failedStageFields` runs.
