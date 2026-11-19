# Review: #140 — chunk 58 of 66

## Verdict

blocking: 1
findings: 2

All ten files were reviewed across the three axes. The rename matches the implementation plan, with no identified security regression; the relocated tests retain one enforced testing-rule violation and one non-blocking refactoring-debt item.

## Findings

### 1. Session tests mock the project's own modules

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.test.ts:55`
- **What is wrong:** The moved suite retains mocks of `./prompts.js` and `./session-usage.js`. These replace application logic rather than a system boundary, explicitly violating the clean-code instruction to mock only external services, clock, randomness, or storage. Consequently, session tests bypass real prompt construction and usage recording, hiding integration failures between those modules and the session lifecycle.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.test.ts`, remove both application-module mocks. Write the minimal prompt and agent-usage fixtures into the existing temporary directory, isolate agent-home paths there, and assert recorded attempts through the real handle or metrics output. Keep the child-process boundary mocked.

### 2. Session fixtures duplicate helpers already present in the suite

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.test.ts:121`
- **What is wrong:** The Vibe and Codex session tests each repeat a complete `SessionSpec` and `SessionHandle`, while the nested failure suite defines substantially identical `sessionOf` and `handleOf` helpers. This retained DRY debt requires session-contract changes to update several copies and obscures which fields actually distinguish each scenario.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.test.ts`, lift `sessionOf` and `handleOf` into the enclosing `runSession` suite and reuse them in the Vibe and Codex tests, keeping scenario-specific values as explicit overrides.
