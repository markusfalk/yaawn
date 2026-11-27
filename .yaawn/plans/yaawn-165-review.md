# Review: #165

## Verdict

blocking: 7
findings: 9

Reviewed in 4 chunk(s), split by diff size.

- Chunk 1 of 4: The failure-cause paths use bounded identifiers, but the new metric tests replace a project module and leave the integration with real settings untested. A separate verdict-cause mapping is also tested without being used by the production path.
- Chunk 2 of 4: The failure recording paths follow the planned handover, but two new tests replace a project module and bypass the settings lookup they are meant to exercise.
- Chunk 3 of 4: The failure handoff is largely consistent with the plan, but a new test replaces a project module and misses the real settings-to-metric integration. The review covered the specified chunk only; tests were not run under the review contract.
- Chunk 4 of 4: The new report can omit recorded agent activity and failure counts, and it does not consistently apply the planned ordering and stage-counting rules.

## Findings

### 1. Metric tests mock the project's own agent module

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/lane-metric.test.ts:12`
- **What is wrong:** The new tests replace `failedStageFields` in the project's `agent.js`; the same mock appears in `parallel.test.ts` and `run-result.test.ts`. This violates the TypeScript clean-code rule to mock only system boundaries and masks integration errors between failure recording and the real settings lookup. The separate helper tests do not exercise that connection.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/lane-metric.test.ts`, `.yaawn/skills/yaawn-implement/scripts/parallel.test.ts`, and `.yaawn/skills/yaawn-implement/scripts/run-result.test.ts`, use the real `failedStageFields` and supply settings through a filesystem or other external boundary fixture.
- **Action:** fixed — removed the `./agent.js` mock from the payload copies of lane-metric.test.ts, parallel.test.ts and run-result.test.ts. The real `failedStageFields` now reads stage agents from a real git/settings fixture (new `stage-agents.fixture.ts`), and `npm run sync:self` brought the edits into `.yaawn/skills/yaawn-implement/scripts/`.

### 2. Failure recording tests mock the agent module

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/lane-metric.test.ts:12`
- **What is wrong:** This test replaces `failedStageFields` from the project's own `agent.ts`; the new test in `parallel.test.ts:37` does the same. The clean-code testing rule explicitly permits mocks only at system boundaries, never for project modules. These mocks also let the dead-lane tests pass even if the real settings lookup fails or returns the wrong agent, leaving the handover unverified.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/lane-metric.test.ts` and `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`, remove the `agent.js` mocks and supply stage-agent settings through the filesystem boundary so the real `failedStageFields` runs.
- **Action:** fixed — removed the `agent.js` mocks from `packages/workflow/agents/skills/yaawn-implement/scripts/lane-metric.test.ts` and `parallel.test.ts`; the stage agents now come from a real `.yaawn/yaawn-settings.json` in a bare-layout git fixture (`stage-agents.fixture.ts`).

### 3. The lane result tests replace the settings integration

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.test.ts:28`
- **What is wrong:** The new tests mock the project's own `agent.js` module and supply a fabricated `failedStageFields` result. A defect in connecting the configured stage agent to the final lane metric can therefore pass these tests. This breaks the TypeScript clean-code instruction to mock only at system boundaries and not the project's own modules.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.test.ts`, configure stage agents through the existing settings boundary and exercise the real `failedStageFields` implementation when checking the lane metric.
- **Action:** fixed — `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.test.ts` drops the `agent.js` mock and runs in the fixture's lane worktree, so the real `failedStageFields` reads the real settings.

### 4. Repair and conflict sessions do not count toward agent stages

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/failures.ts:134`
- **What is wrong:** Plan step 3 counts sessions by their stage prefix, including retries. The shared session-name parser classifies labels such as `implement-conflict-1`, `fix-repair-review`, and `verify-conflict-1 retry 1` as `other`, which this mapping discards. An agent that only ran one of those sessions in a stage gets no credit for that stage, skewing its failure rate or omitting it from the comparison.
- **Suggested change:** In `packages/workflow/cli/src/metrics/failures.ts`, recognize the recorded conflict and repair-review label patterns and their retries when mapping sessions to stages.
- **Action:** fixed — `packages/workflow/cli/src/metrics/failures.ts` maps `<stage>-conflict-N` and `<stage>-repair-review` labels, retries included, to their stage (`sessionStageOf`); test added in run-metrics-report.test.ts.

### 5. Per-agent failure counts are cut off on narrow terminals

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/failures-render.ts:68`
- **What is wrong:** The entire per-agent line is shortened as one string. At 40 columns a long agent name, or several agents on one cause, can hide a count or whole agent entries. This violates Design Decision 10 and the plan's requirement to retain per-agent counts while fitting the terminal.
- **Suggested change:** In `packages/workflow/cli/src/metrics/failures-render.ts`, lay out the agent entries so every count remains visible, shortening names and wrapping entries across indented lines when necessary.
- **Action:** fixed — `packages/workflow/cli/src/metrics/failures-render.ts` wraps the per-agent entries onto indented lines and shortens only a name, never a count (`agentCountLines`); 40-column test added.

### 6. Failed stages are credited to an agent that did not run them

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/failures.ts:124`
- **What is wrong:** The failed stage is always added for `stageAgent`, even when a session in that same stage names a different agent, and even when the stage is missing. Plan step 3 counts the configured agent as a fallback when the failed stage ran no session; otherwise the sessions identify who ran it. For example, a review session by Claude with `stageAgent: codex` adds a review stage to both agents, inflating Codex's denominator and changing its failure rate.
- **Suggested change:** In `packages/workflow/cli/src/metrics/failures.ts`, add the failed-stage fallback only for a known failed stage with no session in that stage, and count session agents for stages that did run sessions.
- **Action:** fixed — `packages/workflow/cli/src/metrics/failures.ts` credits a failed stage to `stageAgent` only when the stage is known and none of the lane's sessions in that stage names an agent; it blames only an agent that ran the failed stage. Tests and the metrics README are updated.

### 7. Tied causes are sorted by internal ID instead of displayed name

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/failures.ts:75`
- **What is wrong:** Design Decision 12 and plan step 2 require ties in count and latest failure to sort by cause name, but the comparator sorts the IDs. For example, `disk-full` precedes `gh-login`, placing “full disk” before “expired gh login” when both have the same count and latest timestamp.
- **Suggested change:** In `packages/workflow/cli/src/metrics/failures.ts`, sort tied causes by their displayed names, passing the report texts into the ordering where needed.
- **Action:** fixed — `packages/workflow/cli/src/metrics/failures-render.ts` breaks ties in count and latest failure by the displayed cause name; tie test added.

### 8. Verdict cause mapping is duplicated outside the production path

- **Severity:** non-blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/session-files.ts:479`
- **What is wrong:** `verdictCauses` and `verdictCauseId` duplicate the mapping used by the actual `outsideVerdictCall` path, but are called only from a test. The clean-code rules discourage dead code and duplication: the test can continue passing if the mapping used for real results changes or becomes incorrect.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/session-files.ts`, remove the unused mapping and test the cause produced by the actual verdict-to-blocker path in `.yaawn/skills/yaawn-implement/scripts/session-files.test.ts`.
- **Action:** fixed — removed `verdictCauses`/`verdictCauseId` from the payload `session-files.ts`; `session-files.test.ts` now checks the cause through the real `verdictBlocker` → `blockerCause` path in `unblock.ts`; `npm run sync:self` updated this `.yaawn/` copy.

### 9. The verdict cause mapping is duplicated in an unused helper

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-files.ts:479`
- **What is wrong:** `verdictCauses` and `verdictCauseId` are used only by their test; the real outside-verdict path separately maps the same three cases in `unblock.ts`. This duplicates the mapping and lets the verdict-reader test pass even if the production handoff changes independently, contrary to the clean-code DRY guidance.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/session-files.ts`, remove the unused mapping and helper, and update `packages/workflow/agents/skills/yaawn-implement/scripts/session-files.test.ts` to check the production handoff instead.
- **Action:** fixed — `packages/workflow/agents/skills/yaawn-implement/scripts/session-files.ts` drops the unused mapping and helper; `session-files.test.ts` tests the production handoff (`verdictBlocker` + `blockerCause` from `unblock.ts`).
