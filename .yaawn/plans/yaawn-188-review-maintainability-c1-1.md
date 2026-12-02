# Review: #188 — Maintainability & clean code, part 1 of 1

## Verdict

blocking: 2
findings: 2
judged: yes
reviewed: all

The agent-matching logic is straightforward, but the new comments and combined tests break the project's clean-code rules.

## Findings

### 1. Remove redundant helper comments

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/wizard/section.ts:405`
- **What is wrong:** The new comments on `savedModel`, `keepsSavedAgent`, and `savedEffort` repeat what the named helpers and their small bodies express. The clean-code comments rule prohibits explanatory comments that describe what code does, adding clutter that must be kept in sync.
- **Suggested change:** In `packages/workflow/cli/src/wizard/section.ts`, remove these three helper comments and use descriptive helper names if further clarification is needed.

### 2. Separate independent behaviors in the new tests

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/wizard/section.test.ts:557`
- **What is wrong:** The new tests combine model and effort suggestions with their saved output assertions; the switch-away-and-back test also combines both stages of the transition. A failure in an early assertion hides later failures. The TypeScript clean-code instructions require one assert per test and separate tests for different conditions.
- **Suggested change:** In `packages/workflow/cli/src/wizard/section.test.ts`, split the new cases into focused tests for each model and effort suggestion and saved output, including separate checks for switching away and back.
