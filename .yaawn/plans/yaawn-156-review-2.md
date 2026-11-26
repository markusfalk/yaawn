# Review: #156 — chunk 2 of 2

## Verdict

blocking: 2
findings: 3

The transition paths largely follow the plan, but an overnight label failure can be lost from the result and the planned glossary entry is missing. The review was read-only; tests were not run.

## Findings

### 1. Overnight label failures are absent from the lane result

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts:281`
- **What is wrong:** The lane result is saved before this move, and `moveStateLabel` writes its warning only to the parent terminal. The final-result workflow reads the saved lane result and the terminal's `run result:` line, so a failed move and its rerun command are not included in the reported result. An unattended successful lane can therefore remain labelled To Be Implemented and be picked up again by `--ready` without the developer seeing the required warning. This undermines the plan's warn-and-recover decision.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts`, include a failed state-label move and its exact rerun command in the saved lane result while keeping the lane done.

### 2. The glossary has no State label entry

- **Severity:** blocking
- **Location:** `packages/workflow/agents/yaawn-glossary.md:150`
- **What is wrong:** The revised lifecycle row mentions and explains state labels, but the glossary does not gain the separate “State label” entry explicitly required by the answer to plan question 2. Readers looking up that term cannot find it as a glossary entry.
- **Suggested change:** In `packages/workflow/agents/yaawn-glossary.md`, add a State label row defining the label as the next pipeline step and referring to its lifecycle.

### 3. GitHub label fakes are duplicated across tests

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts:162`
- **What is wrong:** The new in-memory GitHub label fake repeats the same argument parsing and label mutations in the label, document, CLI, parallel, and verify tests. This added duplication creates several places to update if the GitHub label calls change, contrary to the clean-code DRY guidance.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`, reuse a shared test fixture for the repeated label-list and label-edit behavior, retaining any scenario-specific setup locally.
