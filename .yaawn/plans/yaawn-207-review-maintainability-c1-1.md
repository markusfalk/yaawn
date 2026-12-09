# Review: #207 — Maintainability & clean code, part 1 of 2

## Verdict

blocking: 1
findings: 2
judged: yes
reviewed: all

The installed-file detection and prompt changes are generally understandable, but the new prompt tests mock a project module against the repository's test rules. The detection documentation also describes an obsolete implementation.

## Findings

### 1. Use real agent settings in the prompt tests

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/prompts.test.ts:45`
- **What is wrong:** The new suite mocks the project's own `agent.js` module to replace `sessionAgent`. The TypeScript clean-code instructions and unit-test rules explicitly permit mocks only at system boundaries, never for project modules: this couples the prompt tests to that internal import and hides integration problems with session configuration.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/prompts.test.ts`, remove the module mock and set up the temporary settings needed by the real session builders, using the filesystem boundary.

### 2. Describe the installed-file watcher accurately

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/SKILL.md:79`
- **What is wrong:** The detection paragraph says guarded sessions filter the repair guard's change list and other sessions take the same snapshot. They now use a separate installed-payload watcher, including ignored files that the guard snapshot omits. A maintainer following this description will misunderstand which changes detection can see and where to update it.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/SKILL.md`, describe the separate before/after installed-payload watcher used by writing sessions and its relationship to the repair guard.

## Digest

This part defines installed-payload path matching and adds writing-session prompt rules, change detection, and result reporting.
It provides a defect failure cause and integrates the watcher into implementation, fix, repair, and conflict sessions.
The remaining part supplies session configuration, verdict parsing, verification integration, lane handling, and installer-related changes.
