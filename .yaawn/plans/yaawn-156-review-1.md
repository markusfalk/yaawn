# Review: #156 — chunk 1 of 2

## Verdict

blocking: 1
findings: 2

The state transitions are wired into the requested stages, but an overnight label failure is lost from the persisted handoff. The review covers the specified chunk only.

## Findings

### 1. Overnight label failures are absent from the lane result

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/parallel.ts:322`
- **What is wrong:** The lane result is saved in `finishLane` before the label move runs, and `moveStateLabel` only prints its warning to the launcher terminal. Consequently a failed GitHub label update is absent from the lane's saved result, which the final-result instructions tell the agent to relay, and the handoff can claim that the label moved while it still says To Be Implemented. This undermines design decision 4's warning and recovery path for the unattended run.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/parallel.ts`, capture a failed label move's warning and rerun command in the corresponding lane result before saving the final result, while keeping the lane done.

### 2. The fake GitHub label store is repeated across tests

- **Severity:** non-blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/parallel.test.ts:162`
- **What is wrong:** The new tests repeat essentially the same mutable fake issue and `gh` argument handling in the label, state-label, document, implement, and verify tests. Changes to the simulated GitHub behavior must be kept in sync across copies, contrary to the clean-code rule against duplication.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/parallel.test.ts`, reuse a common test fixture for the fake GitHub label store rather than maintaining another copy of its argument handling.
