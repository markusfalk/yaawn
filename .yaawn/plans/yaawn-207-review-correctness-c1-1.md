# Review: #207 — Correctness & robustness, part 1 of 2

## Verdict

blocking: 3
findings: 3
judged: yes
reviewed: all

The defect gate and reporting have correctness gaps, and two new test cases contradict the gate and will fail.

## Findings

### 1. Update the outside-defect tests to supply a counted defect

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-files.test.ts:535`
- **What is wrong:** This case expects `outside: yaawn defect` without a defect line to remain an outside verdict, while the new gate correctly turns it into `blocked`. The cause-id case at line 569 has the same contradiction and expects `yaawn-defect` instead of `blocked-step`. Both cases fail, preventing the verification suite from passing.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/session-files.test.ts`, provide a valid installed-file defect line in both outside-defect cases and retain the separate test for the no-line fallback.

### 2. Detect changes to ignored installed files

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/installed-changes.ts:65`
- **What is wrong:** The reused repair snapshot enumerates untracked files with `git ls-files --others --exclude-standard`. If a project ignores its installed `.yaawn/` payload or agent links, an edit to an ignored, untracked installed file is absent from both snapshots, so the session reports no change and no skipped check. Plan step 6 requires every changed listed path to be recorded.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/installed-changes.ts`, include ignored installed paths in the detection snapshot and compare them as well, with coverage for an ignored installed file or link.

### 3. Remove installed-file verdict lines from out-of-issue reporting

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.ts:128`
- **What is wrong:** Only the automatically generated file list filters installed paths; every agent-written `out-of-issue:` line is retained. A repair that edits an installed file and describes that edit in its verdict therefore lists it both as an out-of-issue repair and as an installed-file change, contrary to plan step 6 and design decision 15.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.ts`, filter or separate verdict descriptions that name changed installed paths before building the out-of-issue block, and cover that case in the result tests.

## Digest

This part defines the installed-path list and matcher, adds the writing-session prompt rule, and parses and gates repair verdict defects.
It records defects and session-attributed installed-file changes in target results and adds the failure cause and tests.
The rest supplies verification-stage handling, lane blocker behavior, and installer and metrics integration.
