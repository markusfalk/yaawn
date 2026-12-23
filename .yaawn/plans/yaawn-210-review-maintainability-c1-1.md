# Review: #210 — Maintainability & clean code, part 1 of 1

## Verdict

blocking: 0
findings: 4
judged: yes
reviewed: all

The removal is clean: dead helpers (`allowListedModelEfforts`, `ownEntry`, `otherModelEfforts`, `chosenStageEffort`) are gone, nothing unused is left, and names and comments match the new behavior. A few new tests check two behaviors in one test, and one test helper is duplicated. Good enough to ship.

## Findings

### 1. New config test checks read and save in one test, with an act between the asserts

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/config/config.test.ts:1520`
- **What is wrong:** `ignores a leftover per-model effort on read and drops it on the next save` reads, asserts, then saves and asserts again. That is two behaviors in one test and Arrange-Act-Assert-Act-Assert. It breaks the "One assert per test" and "AAA pattern" testing rules in `.yaawn/instructions/yaawn-clean-code.typescript.instructions.md`. When the read assert fails, the save behavior is never checked.
- **Suggested change:** In `packages/workflow/cli/src/config/config.test.ts`, split it into two tests that share the same leftover settings file: `ignores a leftover per-model effort on read` (asserts `readEffortSetting`) and `drops a leftover per-model effort on the next save` (calls `writeAgentsSetting` and asserts the file text).

### 2. Section effort tests mix display and save asserts, and act between asserts

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/section.test.ts:512`
- **What is wrong:** `shows the stage's saved effort and ignores a leftover per-model effort` asserts `currentEffort`, then calls `setModel`, then asserts again (AAA broken). `shows the default effort for a stage with only per-model efforts and saves nothing for it` (line 555) asserts both `currentEffort` and `chosenEffort`, so two behaviors in one test. Both break the "One assert per test" and AAA rules in `.yaawn/instructions/yaawn-clean-code.typescript.instructions.md`.
- **Suggested change:** In `packages/workflow/cli/src/wizard/section.test.ts`, split each into two tests. For line 512: one for the saved stage effort, one for the stage effort after a model switch (call `setModel` in the arrange step). For line 555: one for `currentEffort` falling back to the default, one for `chosenEffort` saving nothing.

### 3. `leftoverEffort` test helper is duplicated in two test files

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/wizard.test.ts:1125`
- **What is wrong:** The same `leftoverEffort(value: unknown): EffortSetting` helper, with the same doc comment, is defined in `wizard.test.ts:1125` and `section.test.ts:449`. This is small, but it duplicates the one place that says how the tests build a pre-v0.12 settings shape, which goes against DRY in `.yaawn/instructions/yaawn-clean-code.typescript.instructions.md`.
- **Suggested change:** In `packages/workflow/cli/src/wizard/wizard.test.ts`, import the helper from one shared test module instead of defining it again. For example, export it from a small wizard test-helper file next to the tests, and use it in both `wizard.test.ts` and `section.test.ts`. Keeping both copies is also acceptable if the project wants no shared test module for a two-line helper.

### 4. Renamed vibe effort test keeps the `--effort` check apart but still checks only one flag

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts:202`
- **What is wrong:** `passes vibe its effort as --thinking, never as --effort` says two things in its name (`--thinking` and not `--effort`), but it asserts only `not.toContain('--effort')`. The `--thinking` part is covered by the test above it. So the name promises more than the test checks, which makes it harder to read ("descriptive test names that explain the behavior being tested").
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`, rename the test to `never passes vibe its effort as --effort`, so the name matches its one assert.
