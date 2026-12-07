# Review: #201 — Maintainability & clean code, part 1 of 1

## Verdict

blocking: 1
findings: 2
judged: yes
reviewed: all

The WSL behavior is covered in readable cases, but the new tests replace project modules despite the enforced test boundary rule. An unused WSL startup path also obscures the holder lifecycle.

## Findings

### 1. New tests mock project modules

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/keep-awake.test.ts:26`
- **What is wrong:** The new mock replaces the project's `yaawn-platform` module; `target-run.test.ts` does the same, and `preflight.test.ts` replaces the new `keepAwakeToolFailure` project function. The TypeScript clean-code instructions require mocking only system boundaries, never project modules. These substitutions also detach the tests from the real platform detection and preflight wiring.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/keep-awake.test.ts` and `target-run.test.ts`, control the OS release through the `node:os` boundary; in `preflight.test.ts`, exercise the real keep-awake check with controlled process and OS boundaries.

### 2. Unused WSL start callbacks obscure the holder path

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/keep-awake.ts:247`
- **What is wrong:** Each WSL candidate has a `start` callback, but the WSL flow extracts only its command and starts it through `holdWindowsAwake`; `keepAwakeWhileRunning` returns before the generic `start` call on WSL. These uncalled callbacks suggest a second startup path that skips confirmation and add clutter contrary to the clean-code rule against uncalled code.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/keep-awake.ts`, represent WSL candidates as command names and use that list for detection and confirmed acquisition, removing their unused `start` callbacks.
