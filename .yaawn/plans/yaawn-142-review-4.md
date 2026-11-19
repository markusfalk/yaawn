# Review: #142 — chunk 4 of 4

## Verdict

blocking: 3
findings: 4

Reviewed all six assigned files against the implementation plan, applicable project instructions, and matching OWASP references. The single-agent path departs from the explicit per-stage selection decision, and the changed tests retain clean-code rule violations; no additional security findings were identified.

## Findings

### 1. A sole linked agent bypasses every explicit stage-agent choice

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/wizard/prompts.ts:343`
- **What is wrong:** With only one checked project agent, the new branch bypasses `askStageAgent` for all five stages and fills their agents automatically. Design Decision 7 requires every stage to be picked explicitly, with no set-all shortcut. Although the old single-agent picker also auto-selected a sole option, carrying that behavior into all five stage groups is not an exception recorded in the plan.
- **Suggested change:** In `packages/workflow/cli/src/wizard/prompts.ts`, always ask the agent for each stage, including when there is only one offered option. In `packages/workflow/config/wizard.json`, remove the description and help claims that the sole agent is chosen without asking.

### 2. Expected stage maps repeat the production stage enumeration

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/wizard/wizard.test.ts:786`
- **What is wrong:** The new `everyStage` helper builds expected results by iterating the same imported `MODEL_STAGES` list that production uses to ask questions and collect agents. An omitted stage can consequently disappear from both actual and expected results. This violates the clean-code instruction that expected values come from an independent source rather than recomputing the implementation's result. Its `string` parameter also requires an unchecked cast to `AgentsSetting`.
- **Suggested change:** In `packages/workflow/cli/src/wizard/wizard.test.ts`, make `everyStage` accept `Agent` and return an explicitly keyed object containing implement, summarize, review, fix, and verify. Remove the cast and the dependency on `MODEL_STAGES` from this expected-value helper.

### 3. New capability tests combine opposite conditions

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/wizard/section.test.ts:256`
- **What is wrong:** The new model-capability test checks both the presence and absence of model defaults in one test. The effort-capability test at line 315 similarly combines effort-capable and effort-incapable agents. These are separate conditions, contrary to the project's clean-code rules requiring one specific behavior per test and separate tests for different conditions; failure of the first assertion prevents the other condition from being checked.
- **Suggested change:** In `packages/workflow/cli/src/wizard/section.test.ts`, split or parameterize the defaults-present/defaults-absent cases into separate test invocations. Do the same for effort-capable and effort-incapable agents, with one result assertion per invocation.

### 4. Stage prompting mixes presentation details with orchestration

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/prompts.ts:323`
- **What is wrong:** The new `askStageChoices` method combines sole-option detection, message formatting and logging, capability hints, and the per-stage interaction loop. Its roughly forty-line body mixes abstraction levels and leaves the core agent/model/effort ordering below the presentation setup. This is refactoring debt under the clean-code small-function and single-abstraction-level guidance, not a missing implementation-plan step.
- **Suggested change:** In `packages/workflow/cli/src/wizard/prompts.ts`, extract the introductory hint rendering into a focused method so `askStageChoices` primarily expresses the ordered per-stage interaction.
