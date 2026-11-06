# Review: #108 — chunk 1 of 2

## Verdict

blocking: 3
findings: 3

The chunk implements most planned peak-context work, but it has blocking plan-axis violations: two test files were changed outside the agreed test seams, and the mirrored SKILL copies are not byte-identical as required by the plan.

## Findings

### 1. Test seam violation in `.yaawn` overnight test

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement-plan/scripts/overnight.test.ts:14`
- **What is wrong:** The plan’s `Test seams` decision allows test changes only in `peak.ts` API tests, `metrics.ts` (`parseLaneSessions` / `readLaneSessions` / `appendRunMetric`), and `agent.ts` (`agentCli` / `agentToolCheck`). This file was changed outside those seams, which is explicitly blocking under the review contract.
- **Suggested change:** In `.yaawn/skills/yaawn-implement-plan/scripts/overnight.test.ts`, remove this issue’s test edits and keep the coverage in the agreed seams (the metrics/agent/peak test files listed in the plan).

### 2. Test seam violation in package mirror overnight test

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement-plan/scripts/overnight.test.ts:14`
- **What is wrong:** Same `Test seams` violation as above in the package mirror copy: this changed test file is outside the seams approved in the plan’s design decisions.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement-plan/scripts/overnight.test.ts`, remove this issue’s test edits and keep test changes restricted to the approved seams.

### 3. SKILL mirror copies are not byte-identical

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement-plan/SKILL.md:156`
- **What is wrong:** The plan explicitly requires script and `SKILL.md` changes to be copied byte-identically between `packages/workflow/...` and `.yaawn/...` (ADR package/0001 workflow note at the start of `### LLM Plan`). The two `SKILL.md` copies currently differ (table-row spacing/formatting), violating that plan requirement.
- **Suggested change:** In `.yaawn/skills/yaawn-implement-plan/SKILL.md`, make the content byte-identical to `packages/workflow/agents/skills/yaawn-implement-plan/SKILL.md` (or vice versa) so both copies match exactly.
