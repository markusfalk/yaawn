# Review: #156

## Verdict

blocking: 3
findings: 5

Reviewed in 2 chunk(s), split by diff size.

- Chunk 1 of 2: The state transitions are wired into the requested stages, but an overnight label failure is lost from the persisted handoff. The review covers the specified chunk only.
- Chunk 2 of 2: The transition paths largely follow the plan, but an overnight label failure can be lost from the result and the planned glossary entry is missing. The review was read-only; tests were not run.

## Findings

### 1. Overnight label failures are absent from the lane result

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/parallel.ts:322`
- **What is wrong:** The lane result is saved in `finishLane` before the label move runs, and `moveStateLabel` only prints its warning to the launcher terminal. Consequently a failed GitHub label update is absent from the lane's saved result, which the final-result instructions tell the agent to relay, and the handoff can claim that the label moved while it still says To Be Implemented. This undermines design decision 4's warning and recovery path for the unattended run.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/parallel.ts`, capture a failed label move's warning and rerun command in the corresponding lane result before saving the final result, while keeping the lane done.
- **Action:** fixed — `moveStateLabel` returns its WARN line; `moveLaneStateLabel` appends a failed move's warning and rerun command to the done lane's result and rewrites the result file, lane stays done (packages/workflow/agents/lib/yaawn-labels.ts, packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts, synced to .yaawn/)

### 2. Overnight label failures are absent from the lane result

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts:281`
- **What is wrong:** The lane result is saved before this move, and `moveStateLabel` writes its warning only to the parent terminal. The final-result workflow reads the saved lane result and the terminal's `run result:` line, so a failed move and its rerun command are not included in the reported result. An unattended successful lane can therefore remain labelled To Be Implemented and be picked up again by `--ready` without the developer seeing the required warning. This undermines the plan's warn-and-recover decision.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts`, include a failed state-label move and its exact rerun command in the saved lane result while keeping the lane done.
- **Action:** fixed — `moveLaneStateLabel` appends the failed move's WARN line with its exact rerun command to the saved lane result and the run summary, lane stays done; test added (packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts, parallel.test.ts, packages/workflow/agents/lib/yaawn-labels.ts)

### 3. The glossary has no State label entry

- **Severity:** blocking
- **Location:** `packages/workflow/agents/yaawn-glossary.md:150`
- **What is wrong:** The revised lifecycle row mentions and explains state labels, but the glossary does not gain the separate “State label” entry explicitly required by the answer to plan question 2. Readers looking up that term cannot find it as a glossary entry.
- **Suggested change:** In `packages/workflow/agents/yaawn-glossary.md`, add a State label row defining the label as the next pipeline step and referring to its lifecycle.
- **Action:** fixed — added a **State label** row before **Label lifecycle** (packages/workflow/agents/yaawn-glossary.md, synced to .yaawn/)

### 4. The fake GitHub label store is repeated across tests

- **Severity:** non-blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/parallel.test.ts:162`
- **What is wrong:** The new tests repeat essentially the same mutable fake issue and `gh` argument handling in the label, state-label, document, implement, and verify tests. Changes to the simulated GitHub behavior must be kept in sync across copies, contrary to the clean-code rule against duplication.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/parallel.test.ts`, reuse a common test fixture for the fake GitHub label store rather than maintaining another copy of its argument handling.
- **Action:** fixed — the duplicated `fakeIssue` helpers were replaced by one shared fixture `fakeIssue(gh, labels)` in packages/workflow/agents/lib/yaawn-gh.fixture.ts, used by parallel.test.ts and the state-label, verify, save-plan and yaawn-labels tests; synced to .yaawn/

### 5. GitHub label fakes are duplicated across tests

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts:162`
- **What is wrong:** The new in-memory GitHub label fake repeats the same argument parsing and label mutations in the label, document, CLI, parallel, and verify tests. This added duplication creates several places to update if the GitHub label calls change, contrary to the clean-code DRY guidance.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`, reuse a shared test fixture for the repeated label-list and label-edit behavior, retaining any scenario-specific setup locally.
- **Action:** fixed — parallel.test.ts and the other label tests now share packages/workflow/agents/lib/yaawn-gh.fixture.ts; the edit-order check in yaawn-labels.test.ts stays local (`labelEdits()` from the mock calls)
