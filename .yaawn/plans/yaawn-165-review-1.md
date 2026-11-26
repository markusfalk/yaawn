# Review: #165 — chunk 1 of 4

## Verdict

blocking: 1
findings: 2

The failure-cause paths use bounded identifiers, but the new metric tests replace a project module and leave the integration with real settings untested. A separate verdict-cause mapping is also tested without being used by the production path.

## Findings

### 1. Metric tests mock the project's own agent module

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/lane-metric.test.ts:12`
- **What is wrong:** The new tests replace `failedStageFields` in the project's `agent.js`; the same mock appears in `parallel.test.ts` and `run-result.test.ts`. This violates the TypeScript clean-code rule to mock only system boundaries and masks integration errors between failure recording and the real settings lookup. The separate helper tests do not exercise that connection.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/lane-metric.test.ts`, `.yaawn/skills/yaawn-implement/scripts/parallel.test.ts`, and `.yaawn/skills/yaawn-implement/scripts/run-result.test.ts`, use the real `failedStageFields` and supply settings through a filesystem or other external boundary fixture.

### 2. Verdict cause mapping is duplicated outside the production path

- **Severity:** non-blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/session-files.ts:479`
- **What is wrong:** `verdictCauses` and `verdictCauseId` duplicate the mapping used by the actual `outsideVerdictCall` path, but are called only from a test. The clean-code rules discourage dead code and duplication: the test can continue passing if the mapping used for real results changes or becomes incorrect.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/session-files.ts`, remove the unused mapping and test the cause produced by the actual verdict-to-blocker path in `.yaawn/skills/yaawn-implement/scripts/session-files.test.ts`.
