# Review: #137

## Verdict

blocking: 2
findings: 3

Reviewed in 1 chunk(s), split by diff size.

- Chunk 1 of 1: All 12 chunk files were reviewed against the implementation plan, applicable clean-code rules, and matching security references. The two payload copies agree, but the issues below need attention before merging; no tests, builds, or lint commands were run.

## Findings

### 1. Git display settings can silently suppress metrics commits

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement-plan/scripts/metrics-commit.ts:52`
- **What is wrong:** The status pre-check inherits `status.showUntrackedFiles`. With the valid consumer setting `status.showUntrackedFiles=no`, a newly created issue log is invisible to this command, so the helper returns without staging or committing it and without warning. Subsequent steps can keep appending to the same untracked log without ever committing it. Although the command follows the plan's example literally, its behavior violates design decision 6's requirement to include all pending metrics changes. The installed copy has the same defect.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement-plan/scripts/metrics-commit.ts`, explicitly pass `--untracked-files=normal` to the status command before `--`. Add a regression case in `packages/workflow/agents/skills/yaawn-implement-plan/scripts/metrics-commit.test.ts` that configures `status.showUntrackedFiles=no` in the temporary repository and verifies that a new metrics log is committed. Mirror both changes into their `.yaawn/skills/yaawn-implement-plan/scripts/` counterparts.
- **Action:** fixed — status pre-check passes `--untracked-files=normal`, plus a regression test with `status.showUntrackedFiles=no`; `metrics-commit.ts` and `metrics-commit.test.ts`, both copies

### 2. The step-usage test inherits the developer's global Git hooks

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.test.ts:362`
- **What is wrong:** The new repository initializer disables commit signing but does not override `core.hooksPath`, unlike the other two new Git fixtures. A developer's globally configured hooks therefore execute during both the initial commit and the metrics commit. Hooks that require project files, reject the fixture's messages, or prompt for input can fail or hang the suite, and arbitrary developer hooks can have unrelated side effects. This violates the clean-code axis's F.I.R.S.T. repeatability and isolation requirements. The installed test copy has the same omission.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.test.ts`, configure the temporary repository's `core.hooksPath` to its own `.git/hooks` directory before the initial commit, matching the isolation used in the other fixtures. Apply the same change to `.yaawn/skills/yaawn-implement-plan/scripts/step-usage.test.ts`.
- **Action:** fixed — `initRepo` sets local `core.hooksPath` to the repo's own `.git/hooks` before the initial commit; `step-usage.test.ts`, both copies

### 3. Temporary-Git test plumbing is duplicated across suites

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement-plan/scripts/parallel.test.ts:31`
- **What is wrong:** The added Git runner, repository initialization, commit inspection, and warning inspection helpers substantially repeat those in `metrics-commit.test.ts`; `step-usage.test.ts` introduces another runner and initializer. This is duplication within the source payload, not the intentional source/installed mirroring required by the ADR. It adds clean-code DRY debt and has already allowed the hook-isolation setup to diverge between suites.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement-plan/scripts/parallel.test.ts`, `packages/workflow/agents/skills/yaawn-implement-plan/scripts/metrics-commit.test.ts`, and `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.test.ts`, replace the repeated Git setup and inspection routines with one shared temporary-repository fixture, retaining scenario-specific setup in each suite. Keep the corresponding installed payload files aligned.
- **Action:** fixed — shared test-only fixture `temp-git.fixture.ts` now holds the git runner, isolated repo init, and commit/warning inspection; `parallel.test.ts`, `metrics-commit.test.ts`, `step-usage.test.ts` import it (both copies), and `packages/workflow/package.json` excludes `*.fixture.ts` from publishing
