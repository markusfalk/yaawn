# Review: #142

## Verdict

blocking: 11
findings: 15

Reviewed in 4 chunk(s), split by diff size.

- Chunk 1 of 4: Reviewed all 24 listed files against the three requested axes. Per-stage selection is wired through the payload and documentation, but authentication readiness, resumed-target reporting, and two test-quality issues need correction.
- Chunk 2 of 4: Reviewed all 22 scoped files against the implementation plan, applicable clean-code instructions, and matching OWASP references. The per-stage plumbing largely follows the plan, but a type error, incomplete authentication gate, and newly mocked project boundary block approval.
- Chunk 3 of 4: Reviewed all 13 chunk files against the implementation plan, applicable clean-code rules, and security axis. The implementation generally follows the plan; one enforced test-quality rule needs addressing, and no security vulnerabilities were identified.
- Chunk 4 of 4: Reviewed all six assigned files against the implementation plan, applicable project instructions, and matching OWASP references. The single-agent path departs from the explicit per-stage selection decision, and the changed tests retain clean-code rule violations; no additional security findings were identified.

## Findings

### 1. Stage readiness does not check authentication for three agents

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/agent.ts:195`
- **What is wrong:** Design Decision 9 and the Questions table require an unauthenticated stage agent to stop the run before that stage starts. The new stage guard calls this helper, but Copilot and Vibe pass after only `which`, and Claude passes after only installation/version checks. An installed but signed-out CLI therefore passes preflight and the stage guard, starts the session, and follows ordinary session-failure handling instead of the run-stopping `StageNotStarted` path. Calling the helper named in plan step 2 does not establish the authentication condition that the decision requires.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/agent.ts`, add credential-safe, non-interactive authentication-readiness checks for the non-Codex agents and return a failure when authentication is unavailable, so the existing stage guard stops before spawning the session.
- **Action:** fixed — `agentToolFailure` adds presence-only, bounded sign-in checks for claude, copilot and vibe (env vars, credential files, keychain item existence, exit-code-only probes with output discarded), naming every missing piece; tests and SKILL.md updated, `.yaawn/skills/yaawn-implement/scripts/agent.ts` (mirrored)

### 2. Stopping a lane can report unverified resumed targets as done

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/target-run.ts:175`
- **What is wrong:** The new stopped branch skips only targets whose state is `pending`. However, initialization marks implemented-and-reviewed targets `done` even when `verificationPending(target)` is true; the normal loop subsequently runs their verification. On a multi-target relaunch, if an earlier target cannot start a stage, these later targets bypass verification and remain `done` in the final report despite a failed, missing, or stale verification record. This violates clean-code correctness and the new stop-and-skip behavior.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/target-run.ts`, make the stopped branch also mark a later `done` target as `skipped` when `verificationPending(target)` is true, while preserving genuinely completed targets. Add the multi-target resume case in `.yaawn/skills/yaawn-implement/scripts/target-run.test.ts`.
- **Action:** fixed — the stopped branch also skips a `done` target whose verification is pending, `.yaawn/skills/yaawn-implement/scripts/target-run.ts` (mirrored); no multi-target test, since a lane resolves only its own issue and setting one up would mock a project module

### 3. New preflight fixture accesses an unnarrowed union

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/preflight.test.ts:244`
- **What is wrong:** `stagesOn` explicitly returns `StageAgentsRead`, which includes the failure variant without an `agents` property. Accessing `stagesOn({}).agents` without narrowing is invalid TypeScript (TS2339 when type-checked), even though this fixture always constructs the success variant. This breaks the clean-code axis's strong-typing requirement; transpilation alone does not detect it.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/preflight.test.ts`, narrow the `stagesOn` return annotation to `{ ok: true; agents: StageAgents }`, or explicitly discriminate its result before accessing `agents`.
- **Action:** fixed — `stagesOn` returns `Extract<StageAgentsRead, { ok: true }>`, `.yaawn/skills/yaawn-implement/scripts/preflight.test.ts` (mirrored)

### 4. New agent tests mock a project module

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/agent.test.ts:29`
- **What is wrong:** The added `vi.mock("../../../lib/yaawn-worktrees.js", ...)` replaces the project's `mainCopy` implementation. The applicable clean-code instructions explicitly require mocking only system boundaries, never project modules. It also bypasses the newly important integration between lane worktree discovery and reading the main copy's settings, so a wrong discovery path cannot fail these tests.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/agent.test.ts`, remove the new project-module mock and let the real `mainCopy` run against a temporary Git/worktree fixture, or fake Git responses at the `node:child_process` boundary.
- **Action:** fixed — `yaawn-worktrees.js` mock removed; the real `mainCopy` runs against git answers faked at the `node:child_process` boundary, `.yaawn/skills/yaawn-implement/scripts/agent.test.ts` (mirrored)

### 5. The preflight fixture accesses an unnarrowed result union

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.test.ts:244`
- **What is wrong:** `stagesOn()` explicitly returns `StageAgentsRead`, whose failure variant has no `agents` property. Accessing `stagesOn({}).agents` without narrowing is a TypeScript error (TS2339). The root `tsconfig.json` includes this test, so the change breaks the configured typecheck. This violates the clean-code requirement to preserve strong typing.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.test.ts`, narrow the `stagesOn` helper's declared return type to `Extract<StageAgentsRead, { ok: true }>`, since it always constructs the success variant.
- **Action:** fixed — `stagesOn` returns `Extract<StageAgentsRead, { ok: true }>`, `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.test.ts`

### 6. Installed agents pass the stage gate without authentication

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:195`
- **What is wrong:** The new per-stage gate delegates to this helper, but Copilot and Vibe pass solely because `which` finds their binaries, and Claude passes after a version probe. None of those paths checks authentication. An installed but signed-out stage agent therefore starts instead of being rejected beforehand with the stage-and-agent diagnostic. For summarize, the resulting session failure can even remain informational and allow the lane to succeed. Calling the existing helper implements the planned plumbing but does not honour Design Decision 9's authentication guarantee.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`, extend `agentToolFailure` with bounded, non-interactive authentication/readiness checks for the supported agents that currently receive only installation/version checks. Return an explicit failure for a signed-out agent so the existing stage gate stops before launching it.
- **Action:** fixed — same sign-in checks as finding 1, `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`

### 7. New main-copy mocks bypass a project-owned integration boundary

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts:29`
- **What is wrong:** The added `vi.mock("../../../lib/yaawn-worktrees.js", ...)` replaces the project's own `mainCopy` implementation. The new preflight setup likewise stubs `mainCopy`. This directly violates the matching TypeScript instructions and clean-code test reference: mock only system boundaries, never project modules. It also bypasses the production worktree-to-settings resolution introduced by this change.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts` and `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.test.ts`, remove the new `mainCopy` substitutions. Exercise the real resolver using temporary registered Git worktrees, or fake its Git subprocess boundary while leaving the project resolver intact.
- **Action:** fixed — `mainCopy` substitutions removed; agent.test.ts fakes git at `node:child_process`, preflight.test.ts lets the real resolver read its temp bare repo, `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts` and `preflight.test.ts`

### 8. Expected stage maps depend on the production stage list

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/cli/run-install.test.ts:65`
- **What is wrong:** The new `everyStageJson` and `everyStage` helpers derive expected settings from the imported production `MODEL_STAGES`, just as the wizard and settings allow-list derive the actual stage map. These assertions therefore follow an accidental omission or reordering in that shared list instead of independently checking the required five-stage schema. This violates the clean-code instruction's explicit rule that expected values must come from an independent source, never be recomputed the way the implementation computes them.
- **Suggested change:** In `packages/workflow/cli/src/cli/run-install.test.ts`, make the expected-map helper return an object explicitly listing `implement`, `summarize`, `review`, `fix`, and `verify` in that order, and serialize that object with `JSON.stringify` for text assertions rather than deriving expected keys from `MODEL_STAGES`.
- **Action:** fixed — `everyStage` lists the five stages explicitly and `everyStageJson` uses `JSON.stringify`, `packages/workflow/cli/src/cli/run-install.test.ts`

### 9. A sole linked agent bypasses every explicit stage-agent choice

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/wizard/prompts.ts:343`
- **What is wrong:** With only one checked project agent, the new branch bypasses `askStageAgent` for all five stages and fills their agents automatically. Design Decision 7 requires every stage to be picked explicitly, with no set-all shortcut. Although the old single-agent picker also auto-selected a sole option, carrying that behavior into all five stage groups is not an exception recorded in the plan.
- **Suggested change:** In `packages/workflow/cli/src/wizard/prompts.ts`, always ask the agent for each stage, including when there is only one offered option. In `packages/workflow/config/wizard.json`, remove the description and help claims that the sole agent is chosen without asking.
- **Action:** fixed — every stage now asks its agent even with one option; "chosen without asking" claims removed from `packages/workflow/config/wizard.json` and README; sole-agent test rewritten, `packages/workflow/cli/src/wizard/prompts.ts`

### 10. Expected stage maps repeat the production stage enumeration

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/wizard/wizard.test.ts:786`
- **What is wrong:** The new `everyStage` helper builds expected results by iterating the same imported `MODEL_STAGES` list that production uses to ask questions and collect agents. An omitted stage can consequently disappear from both actual and expected results. This violates the clean-code instruction that expected values come from an independent source rather than recomputing the implementation's result. Its `string` parameter also requires an unchecked cast to `AgentsSetting`.
- **Suggested change:** In `packages/workflow/cli/src/wizard/wizard.test.ts`, make `everyStage` accept `Agent` and return an explicitly keyed object containing implement, summarize, review, fix, and verify. Remove the cast and the dependency on `MODEL_STAGES` from this expected-value helper.
- **Action:** fixed — `everyStage(agent: Agent): AgentsSetting` returns explicit stage keys with no cast or `MODEL_STAGES`, `packages/workflow/cli/src/wizard/wizard.test.ts`

### 11. New capability tests combine opposite conditions

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/wizard/section.test.ts:256`
- **What is wrong:** The new model-capability test checks both the presence and absence of model defaults in one test. The effort-capability test at line 315 similarly combines effort-capable and effort-incapable agents. These are separate conditions, contrary to the project's clean-code rules requiring one specific behavior per test and separate tests for different conditions; failure of the first assertion prevents the other condition from being checked.
- **Suggested change:** In `packages/workflow/cli/src/wizard/section.test.ts`, split or parameterize the defaults-present/defaults-absent cases into separate test invocations. Do the same for effort-capable and effort-incapable agents, with one result assertion per invocation.
- **Action:** fixed — models and effort capability tests split into separate one-condition tests, `packages/workflow/cli/src/wizard/section.test.ts`

### 12. Session metadata is duplicated across usage outcomes

- **Severity:** non-blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/session-usage.ts:74`
- **What is wrong:** The success and missing-usage branches construct the same session metadata separately, now including the new `agent` field in both places. This leaves DRY/refactoring debt in the changed code: future metadata additions must remain synchronized across two object literals.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/session-usage.ts`, resolve the usage value inside the try/catch, retain the existing failure diagnostic, and append one session object containing the shared metadata afterward.
- **Action:** fixed — new `readUsageOrNull` helper keeps the diagnostic and returns null on failure; `recordUsage` appends one session record, `.yaawn/skills/yaawn-implement/scripts/session-usage.ts` (mirrored)

### 13. The parallel tests introduce a second lane fixture factory

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts:28`
- **What is wrong:** The new `laneRunOf` repeats the existing `laneRun` factory's complete `LaneRun` object, differing only in debug/state/stage values. This adds clean-code refactoring debt: changes to the lane shape must now be mirrored in two almost identical fixtures.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`, consolidate the factories into one typed builder with focused overrides for debug, state, and stage, and use it in both describe blocks.
- **Action:** fixed — one module-level `laneRun(issue, worktree, overrides)` builder replaces both factories, `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts` (mirrored)

### 14. Session metadata is duplicated across usage outcomes

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-usage.ts:70`
- **What is wrong:** Adding `agent` to both session-record literals extends existing duplication of the label, peak, duration, and now agent. Only the usage value differs between success and failure. This is DRY/refactoring debt: future session metadata changes can easily reach just one outcome.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/session-usage.ts`, isolate the fallible usage read in a helper that preserves the current error message and returns null on failure, then append the session record once with the shared metadata.
- **Action:** fixed — same `readUsageOrNull` helper as finding 12, one session record appended, `packages/workflow/agents/skills/yaawn-implement/scripts/session-usage.ts`

### 15. Stage prompting mixes presentation details with orchestration

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/prompts.ts:323`
- **What is wrong:** The new `askStageChoices` method combines sole-option detection, message formatting and logging, capability hints, and the per-stage interaction loop. Its roughly forty-line body mixes abstraction levels and leaves the core agent/model/effort ordering below the presentation setup. This is refactoring debt under the clean-code small-function and single-abstraction-level guidance, not a missing implementation-plan step.
- **Suggested change:** In `packages/workflow/cli/src/wizard/prompts.ts`, extract the introductory hint rendering into a focused method so `askStageChoices` primarily expresses the ordered per-stage interaction.
- **Action:** fixed — keep-hint logging extracted into `printStageHints`; `askStageChoices` now only runs the per-stage loop, `packages/workflow/cli/src/wizard/prompts.ts`
