# Review: #201

## Verdict

blocking: 2
findings: 3

- Correctness & robustness, cycle 1, part 1 of 1: The WSL keep-awake check can accept a holder that cannot keep Windows awake, leaving AC-8 unmet.
- Security & privacy, cycle 1, part 1 of 1: The changes are good enough to ship from the security and privacy perspective.
- API & contract design, cycle 1, part 1 of 1: The changed platform and preflight contracts are good enough to ship from the API and contract design perspective.
- Performance & scalability, cycle 1, part 1 of 1: The changes are good enough to ship from the performance and scalability perspective.
- Accessibility, cycle 1, part 1 of 1: The changed markup and terminal output are good enough to ship from the accessibility perspective.
- Maintainability & clean code, cycle 1, part 1 of 1: The WSL behavior is covered in readable cases, but the new tests replace project modules despite the enforced test boundary rule. An unused WSL startup path also obscures the holder lifecycle.

## Blocking findings

### 1. Preflight accepts a PowerShell that cannot hold a wake request

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/keep-awake.ts:139`
- **What is wrong:** AC-8 requires refusal before work starts when Windows cannot be kept awake. Checking only `which` accepts a PowerShell executable even if WSL interop is disabled or the script cannot load its native method or acquire the request. The holder is started after the pre-launch update, and its spawn event does not establish that the request succeeded; its errors and early exit are ignored. The run can therefore perform work and announce that the computer stays awake when it does not. Design decision 9 explicitly chooses this behavior, but it does not satisfy AC-8.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/keep-awake.ts`, verify during preflight that the holder starts and successfully acquires the wake request, report a cause when it fails, and retain the verified holder for the run; update `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.ts` to await that check before work starts.
- **Action:** fixed — in WSL2 the keep-awake check now starts the holder and waits for its confirmed wake request (refusing with each PowerShell's cause, killing a failed holder) and retains it for the run; preflight awaits it — `packages/workflow/agents/skills/yaawn-implement/scripts/keep-awake.ts`, `preflight.ts`

### 2. New tests mock project modules

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/keep-awake.test.ts:26`
- **What is wrong:** The new mock replaces the project's `yaawn-platform` module; `target-run.test.ts` does the same, and `preflight.test.ts` replaces the new `keepAwakeToolFailure` project function. The TypeScript clean-code instructions require mocking only system boundaries, never project modules. These substitutions also detach the tests from the real platform detection and preflight wiring.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/keep-awake.test.ts` and `target-run.test.ts`, control the OS release through the `node:os` boundary; in `preflight.test.ts`, exercise the real keep-awake check with controlled process and OS boundaries.
- **Action:** fixed — the tests now mock only the `node:os` release and `node:child_process` boundaries; the real `isWsl` and `keepAwakeToolFailure` run — `keep-awake.test.ts`, `target-run.test.ts`, `preflight.test.ts`

## Non-blocking findings

### 3. Unused WSL start callbacks obscure the holder path

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/keep-awake.ts:247`
- **What is wrong:** Each WSL candidate has a `start` callback, but the WSL flow extracts only its command and starts it through `holdWindowsAwake`; `keepAwakeWhileRunning` returns before the generic `start` call on WSL. These uncalled callbacks suggest a second startup path that skips confirmation and add clutter contrary to the clean-code rule against uncalled code.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/keep-awake.ts`, represent WSL candidates as command names and use that list for detection and confirmed acquisition, removing their unused `start` callbacks.
- **Action:** fixed — WSL2 candidates are now the command-name list `wslKeepAwakeCommands`, used for detection and confirmed acquisition; their `start` callbacks are gone and `detectKeepAwakeTool` returns a start-less `KeepAwakeCommand` — `packages/workflow/agents/skills/yaawn-implement/scripts/keep-awake.ts`
