# Review: #145 — chunk 2 of 2

## Verdict

blocking: 5
findings: 6

The shared recording seam covers the happy path, but recovery and unattended-push guarantees do not yet meet the plan. All ten assigned files were reviewed against the three axes; no tests, builds, or lint were run.

## Findings

### 1. Finish rejects the leftover metrics before it can retry them

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-verify/scripts/verify.ts:385`
- **What is wrong:** Plan step 3 and Design Decisions 3–5 require a later finish to recover an outcome left by a failed commit or push. However, `finish` still calls `branchFailures()` and returns before reaching this recording call. A rejected commit leaves an uncommitted metrics line; a rejected push leaves an ahead commit. Both states fail that guard, so fixing the original failure and rerunning `verify.ts finish` never reaches the new recovery code. The new warning's promise that another finish will push it is therefore false.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-verify/scripts/verify.ts`, add narrowly scoped recovery for pending metrics-only changes or metrics-only commits before the clean/pushed-state rejection, then re-read the branch state. Preserve the existing refusal to publish unrelated changes or unpushed implementation commits automatically.

### 2. Cached tracking state is treated as a successful push

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/metrics-commit.ts:151`
- **What is wrong:** `%(upstream:trackshort)` compares against the local tracking ref, not the live remote. Returning `true` for `=` or `<` skips the planned unconditional push and can report an outcome as pushed even when the remote branch was deleted or rewound elsewhere. No fetch refreshes that state here, and the removal gate also relies on local tracking information. This violates Design Decisions 3–4 and the fail-closed requirement in OWASP A10.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/metrics-commit.ts`, remove the tracking-state success shortcut and perform the single explicit upstream push on every eligible recording attempt, including deduplicated outcomes. Return success only after that operation succeeds.

### 3. The new network push can still prompt interactively

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/metrics-commit.ts:152`
- **What is wrong:** Design Decision 4 requires an unattended push whose failures warn instead of stopping the workflow. The imported `gitUnattended` only sets `GIT_TERMINAL_PROMPT=0`; it does not disable SSH passphrase/host-key prompts, Git askpass programs, or interactive credential-manager dialogs. SSH and askpass can interact independently of stdin, so `stdio: ignore` does not close this gap. On those authentication paths, the synchronous push can wait indefinitely instead of reaching the warning handler, blocking the finishing step and subsequent lanes. This also violates OWASP A10's exceptional-condition/resource-management guidance.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/metrics-commit.ts`, invoke the push with per-process noninteractive transport and credential settings, including SSH batch mode and disabled askpass/credential-manager interaction. Route resulting authentication failures through the existing redacted warning path.

### 4. A single push failure produces two warnings

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-verify/scripts/verify.ts:408`
- **What is wrong:** A failed push first prints `metrics-commit: auto-push skipped (...)` from `pushedToUpstream`, then prints this additional `WARN pull request outcome not committed and pushed ...` line. Commit failures have the same duplication. Design Decisions 4–5 explicitly require one clear, redacted warning; the changed skill documentation instead instructs the agent to relay both.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-verify/scripts/verify.ts` and `packages/workflow/agents/skills/yaawn-implement/scripts/metrics-commit.ts`, give one layer ownership of the warning and include the redacted reason, outcome log path, and removal-blocked context in that single message. Update `packages/workflow/agents/skills/yaawn-verify/SKILL.md` to describe that one warning.

### 5. The new integration setup mocks a project-owned module

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-verify/scripts/verify.test.ts:110`
- **What is wrong:** The change adds a mock of the project's own `mainCopy` function and substitutes a directory unrelated to the temporary repository. The applicable clean-code instructions explicitly prohibit mocking project-owned modules and require mocks at system boundaries only. In this new recording path, the substitution also bypasses the real relationship between the current repository, main copy, and issue worktree, so the integration assertions do not exercise that relationship.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-verify/scripts/verify.test.ts`, remove the added `mainCopy` mock and its setup/reset calls. Arrange a real temporary main-copy/issue-worktree layout for the new integration cases and let the actual worktree-resolution functions run, keeping substitutes at external process/API boundaries.

### 6. Rejected-push setup is duplicated across test suites

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-verify/scripts/verify.test.ts:836`
- **What is wrong:** The newly added `rejectPushes` helper duplicates the pre-receive-hook construction in `pull-request.test.ts:175`. Both suites already use the shared temporary-git fixture. Keeping the same hook path, script, and executable-mode setup in separate suites adds DRY/refactoring debt under the clean-code axis.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/temp-git.fixture.ts`, extract a shared rejected-push setup helper, then use it from `packages/workflow/agents/skills/yaawn-verify/scripts/verify.test.ts` and `packages/workflow/agents/skills/yaawn-verify/scripts/pull-request.test.ts`.
