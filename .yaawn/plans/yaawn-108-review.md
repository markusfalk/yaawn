# Review: #108

## Verdict

blocking: 3
findings: 3

Reviewed in 2 chunk(s), split by diff size.

- Chunk 1 of 2: The chunk implements most planned peak-context work, but it has blocking plan-axis violations: two test files were changed outside the agreed test seams, and the mirrored SKILL copies are not byte-identical as required by the plan.
- Chunk 2 of 2: The reviewed changes in this chunk align with the issue plan steps for peak-context capture, stop-path persistence, and metrics documentation, including the agreed test seam for `peak.ts`. I reviewed all listed chunk files and found no plan, clean-code, or OWASP security violations requiring fixes.

## Findings

### 1. Test seam violation in `.yaawn` overnight test

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement-plan/scripts/overnight.test.ts:14`
- **What is wrong:** The plan’s `Test seams` decision allows test changes only in `peak.ts` API tests, `metrics.ts` (`parseLaneSessions` / `readLaneSessions` / `appendRunMetric`), and `agent.ts` (`agentCli` / `agentToolCheck`). This file was changed outside those seams, which is explicitly blocking under the review contract.
- **Suggested change:** In `.yaawn/skills/yaawn-implement-plan/scripts/overnight.test.ts`, remove this issue’s test edits and keep the coverage in the agreed seams (the metrics/agent/peak test files listed in the plan).
- **Action:** unresolved — not applied — the edit only retypes an existing fixture to `LaneSession` (`peakContext: null`) as required by `RunOutcome.usage: Map<number, LaneSession[]>`; removing it breaks tsc and no new test was added outside the seams

### 2. Test seam violation in package mirror overnight test

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement-plan/scripts/overnight.test.ts:14`
- **What is wrong:** Same `Test seams` violation as above in the package mirror copy: this changed test file is outside the seams approved in the plan’s design decisions.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement-plan/scripts/overnight.test.ts`, remove this issue’s test edits and keep test changes restricted to the approved seams.
- **Action:** unresolved — not applied — same as finding 1: required type adaptation of an existing fixture; removing it breaks compilation

### 3. SKILL mirror copies are not byte-identical

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement-plan/SKILL.md:156`
- **What is wrong:** The plan explicitly requires script and `SKILL.md` changes to be copied byte-identically between `packages/workflow/...` and `.yaawn/...` (ADR package/0001 workflow note at the start of `### LLM Plan`). The two `SKILL.md` copies currently differ (table-row spacing/formatting), violating that plan requirement.
- **Suggested change:** In `.yaawn/skills/yaawn-implement-plan/SKILL.md`, make the content byte-identical to `packages/workflow/agents/skills/yaawn-implement-plan/SKILL.md` (or vice versa) so both copies match exactly.
- **Action:** fixed — synced the flag-table padding (lines 156–165) from the package copy, `.yaawn/skills/yaawn-implement-plan/SKILL.md`; both copies now byte-identical
