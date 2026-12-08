# Review: #197 — Correctness & robustness, part 1 of 2

## Verdict

blocking: 2
findings: 2
judged: yes
reviewed: all

The normal result path shows session peaks, but two failure paths lose information required by the plan.

## Findings

### 1. Preserve perspective session peaks when the review state is unreadable

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts:456`
- **What is wrong:** The stage rows always move perspective sessions below, but `reviewPerspectivesSection` produces no table when the stored position is missing or malformed. If the review state cannot be written or read after sessions ran, their peaks disappear except for the single lane maximum, and the stage points to a table that is not there. This violates AC-1 and the session placement decision.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts`, retain those sessions in their stage rows when a perspectives table cannot be rendered, and cover missing and malformed review state with multiple recorded peaks.

### 2. Report the context-limit fallback for a lane without a result

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/lane-results.ts:115`
- **What is wrong:** `failedLaneResult` discards the warning returned by `readContextLimit`. With invalid or unreadable settings it silently displays the 120K default, contrary to design decision 12, which requires one note naming the setting when the fallback is used.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/lane-results.ts`, retain the read result and append its warning below the stage table when present; test invalid and unreadable settings for this failure path.

## Digest

This part adds context-limit rules and per-session peak cells to run results, and changes summed usage labels to tokens processed.
It reads the main copy's context limit and passes it through the result rendering paths.
The CLI portion supplies matching limit rules and renders the corresponding metrics changes.
