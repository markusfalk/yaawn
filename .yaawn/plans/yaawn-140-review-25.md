# Review: #140 — chunk 25 of 66

## Verdict

blocking: 1
findings: 2

All ten files were reviewed, including comparison with their original skill paths. The rename follows the implementation plan, but the relocated tests retain the following clean-code debt.

## Findings

### 1. Session tests mock the project's own modules

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/sessions.test.ts:55`
- **What is wrong:** The suite replaces `./prompts.js` and `./session-usage.js` with mocks. This carried-forward debt violates the explicit clean-code instruction to mock only system boundaries, never project modules. It also hides integration failures in prompt loading and usage recording from the session tests.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/sessions.test.ts`, remove both project-module mocks, supply real prompt and usage fixtures in the existing temporary directory, and assert recorded usage through its observable output. Keep mocks at the child-process and clock boundaries.

### 2. Session fixtures are duplicated before reusable builders appear

- **Severity:** non-blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/sessions.test.ts:149`
- **What is wrong:** The Vibe and Codex tests separately construct nearly identical `SessionSpec` and `SessionHandle` objects, while the nested failure suite defines builders for the same structures. This retained duplication violates the clean-code DRY guidance and makes fixture changes require several coordinated edits.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/sessions.test.ts`, move `sessionOf` and `handleOf` to the enclosing `runSession` suite, accept typed overrides for differing fixture values, and reuse them in the Vibe and Codex tests.
