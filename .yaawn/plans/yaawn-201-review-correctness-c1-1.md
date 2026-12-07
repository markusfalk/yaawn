# Review: #201 — Correctness & robustness, part 1 of 1

## Verdict

blocking: 1
findings: 1
judged: yes
reviewed: all

The WSL keep-awake check can accept a holder that cannot keep Windows awake, leaving AC-8 unmet.

## Findings

### 1. Preflight accepts a PowerShell that cannot hold a wake request

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/keep-awake.ts:139`
- **What is wrong:** AC-8 requires refusal before work starts when Windows cannot be kept awake. Checking only `which` accepts a PowerShell executable even if WSL interop is disabled or the script cannot load its native method or acquire the request. The holder is started after the pre-launch update, and its spawn event does not establish that the request succeeded; its errors and early exit are ignored. The run can therefore perform work and announce that the computer stays awake when it does not. Design decision 9 explicitly chooses this behavior, but it does not satisfy AC-8.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/keep-awake.ts`, verify during preflight that the holder starts and successfully acquires the wake request, report a cause when it fails, and retain the verified holder for the run; update `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.ts` to await that check before work starts.
