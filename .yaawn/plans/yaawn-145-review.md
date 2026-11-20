# Review: #145

## Verdict

blocking: 8
findings: 10

Reviewed in 2 chunk(s), split by diff size.

- Chunk 1 of 2: Reviewed all 19 listed files against the implementation plan, applicable clean-code instructions, and matching OWASP references. The happy-path wiring is present, but finish-time recovery is unreachable after a failed commit or push, and the warning and test contracts need correction.
- Chunk 2 of 2: The shared recording seam covers the happy path, but recovery and unattended-push guarantees do not yet meet the plan. All ten assigned files were reviewed against the three axes; no tests, builds, or lint were run.

## Findings

### 1. Finish rejects the leftover metrics before it can retry them

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-verify/scripts/verify.ts:392`
- **What is wrong:** The new recording path can retry pending metrics, but `finish` calls `branchFailures()` at line 476 before reaching it. A rejected push leaves an ahead commit; a rejected commit leaves uncommitted metrics. On the next invocation, either state makes `finish` return before `openOrFindPullRequest` reaches the retry. This also prevents recovery of an uncommitted outcome left by the old implementation. Fixing the original hook or network failure therefore does not make the documented next finish succeed. This violates LLM Plan step 3 and Design Decision 3's unconditional retry requirement.
- **Suggested change:** In `.yaawn/skills/yaawn-verify/scripts/verify.ts`, arrange a guarded recovery of pending metrics before the clean/pushed-state rejection, then re-read branch state before proceeding. Preserve the refusal of unrelated changes and unrelated unpushed work; do not simply remove the existing gates.
- **Action:** fixed — finish runs a guarded `recoverPendingMetrics` (metrics-only commit; push only when every unpushed commit is non-merge and metrics-only) after the default-branch check, then re-reads the branch state, `.yaawn/skills/yaawn-verify/scripts/verify.ts` + `metrics-commit.ts`

### 2. New finish coverage substitutes project logic for real preflight state

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-verify/scripts/verify.test.ts:110`
- **What is wrong:** The change adds a mock of the project's own `mainCopy` resolver and uses it in the new finish setup. The new git-backed finish cases also retain the project's `readPushedState` mock returning `aheadCount: 0` and the `uncommittedChanges` mock returning an empty string. Only the removal probe reads real git state, so the tests bypass the preflight integration that prevents retries in production. This violates the clean-code instruction to mock only system boundaries, never the project's own modules.
- **Suggested change:** In `.yaawn/skills/yaawn-verify/scripts/verify.test.ts`, use a real temporary main-copy/linked-worktree layout for the new finish cases and exercise the real branch-state and main-copy resolvers, faking only external process/service boundaries. Include a failed finish followed by a successful retry after removing the rejection.
- **Action:** fixed — new "finish: outcome commit and push" cases use a real main copy, bare remote and linked worktree with the real branch-state and main-copy resolvers (only gh faked), incl. a rejected finish followed by a successful retry, `.yaawn/skills/yaawn-verify/scripts/verify.test.ts`

### 3. A metrics failure produces two warnings instead of one

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-verify/scripts/verify.ts:408`
- **What is wrong:** On a rejected commit or push, `metrics-commit.ts` already emits a redacted `metrics-commit: auto-… skipped (…)` warning through `console.error`. `printOutcomeCommit` then emits this additional `WARN` through `console.log`. Thus one failure produces two warning lines, contrary to Design Decision 5 and LLM Plan step 3. The new test named “warns once” only inspects the log output and does not count the separately suppressed error output.
- **Suggested change:** Coordinate failure reporting in `.yaawn/skills/yaawn-implement/scripts/metrics-commit.ts` and `.yaawn/skills/yaawn-verify/scripts/verify.ts` so an outcome failure emits one consolidated, redacted warning containing the reason and blocked-removal status, while standalone metrics callers still warn once. In `.yaawn/skills/yaawn-verify/scripts/verify.test.ts`, count warnings across both output channels.
- **Action:** fixed — metrics-commit returns the redacted failure reason to outcome callers; verify.ts (and save-plan.ts) print one consolidated WARN with reason and removal-blocked status; standalone `commitMetricsChanges` still warns once; tests count both output channels, `.yaawn/skills/yaawn-verify/scripts/verify.ts`

### 4. Finish rejects the leftover metrics before it can retry them

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-verify/scripts/verify.ts:385`
- **What is wrong:** Plan step 3 and Design Decisions 3–5 require a later finish to recover an outcome left by a failed commit or push. However, `finish` still calls `branchFailures()` and returns before reaching this recording call. A rejected commit leaves an uncommitted metrics line; a rejected push leaves an ahead commit. Both states fail that guard, so fixing the original failure and rerunning `verify.ts finish` never reaches the new recovery code. The new warning's promise that another finish will push it is therefore false.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-verify/scripts/verify.ts`, add narrowly scoped recovery for pending metrics-only changes or metrics-only commits before the clean/pushed-state rejection, then re-read the branch state. Preserve the existing refusal to publish unrelated changes or unpushed implementation commits automatically.
- **Action:** fixed — same guarded pre-gate recovery of pending metrics, `packages/workflow/agents/skills/yaawn-verify/scripts/verify.ts`

### 5. Cached tracking state is treated as a successful push

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/metrics-commit.ts:151`
- **What is wrong:** `%(upstream:trackshort)` compares against the local tracking ref, not the live remote. Returning `true` for `=` or `<` skips the planned unconditional push and can report an outcome as pushed even when the remote branch was deleted or rewound elsewhere. No fetch refreshes that state here, and the removal gate also relies on local tracking information. This violates Design Decisions 3–4 and the fail-closed requirement in OWASP A10.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/metrics-commit.ts`, remove the tracking-state success shortcut and perform the single explicit upstream push on every eligible recording attempt, including deduplicated outcomes. Return success only after that operation succeeds.
- **Action:** fixed — tracking-state shortcut removed; the upstream push runs on every eligible attempt and success is reported only after it succeeds, `packages/workflow/agents/skills/yaawn-implement/scripts/metrics-commit.ts`

### 6. The new network push can still prompt interactively

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/metrics-commit.ts:152`
- **What is wrong:** Design Decision 4 requires an unattended push whose failures warn instead of stopping the workflow. The imported `gitUnattended` only sets `GIT_TERMINAL_PROMPT=0`; it does not disable SSH passphrase/host-key prompts, Git askpass programs, or interactive credential-manager dialogs. SSH and askpass can interact independently of stdin, so `stdio: ignore` does not close this gap. On those authentication paths, the synchronous push can wait indefinitely instead of reaching the warning handler, blocking the finishing step and subsequent lanes. This also violates OWASP A10's exceptional-condition/resource-management guidance.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/metrics-commit.ts`, invoke the push with per-process noninteractive transport and credential settings, including SSH batch mode and disabled askpass/credential-manager interaction. Route resulting authentication failures through the existing redacted warning path.
- **Action:** fixed — push runs through new `gitPushUnattended` (credential.interactive=never, no askpass, GCM_INTERACTIVE=never, SSH BatchMode, 120 s timeout) with failures on the redacted warning path, `packages/workflow/agents/lib/yaawn-git.ts` + `metrics-commit.ts`

### 7. A single push failure produces two warnings

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-verify/scripts/verify.ts:408`
- **What is wrong:** A failed push first prints `metrics-commit: auto-push skipped (...)` from `pushedToUpstream`, then prints this additional `WARN pull request outcome not committed and pushed ...` line. Commit failures have the same duplication. Design Decisions 4–5 explicitly require one clear, redacted warning; the changed skill documentation instead instructs the agent to relay both.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-verify/scripts/verify.ts` and `packages/workflow/agents/skills/yaawn-implement/scripts/metrics-commit.ts`, give one layer ownership of the warning and include the redacted reason, outcome log path, and removal-blocked context in that single message. Update `packages/workflow/agents/skills/yaawn-verify/SKILL.md` to describe that one warning.
- **Action:** fixed — one warning owned by verify.ts carrying log path, redacted reason and removal-blocked context; verify SKILL.md describes the one warning, `packages/workflow/agents/skills/yaawn-verify/scripts/verify.ts`

### 8. The new integration setup mocks a project-owned module

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-verify/scripts/verify.test.ts:110`
- **What is wrong:** The change adds a mock of the project's own `mainCopy` function and substitutes a directory unrelated to the temporary repository. The applicable clean-code instructions explicitly prohibit mocking project-owned modules and require mocks at system boundaries only. In this new recording path, the substitution also bypasses the real relationship between the current repository, main copy, and issue worktree, so the integration assertions do not exercise that relationship.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-verify/scripts/verify.test.ts`, remove the added `mainCopy` mock and its setup/reset calls. Arrange a real temporary main-copy/issue-worktree layout for the new integration cases and let the actual worktree-resolution functions run, keeping substitutes at external process/API boundaries.
- **Action:** fixed — `mainCopy` mock and its setup removed; the new integration cases run the real worktree resolvers on a real main-copy/linked-worktree layout, `packages/workflow/agents/skills/yaawn-verify/scripts/verify.test.ts`

### 9. Push-rejection setup is duplicated across the new tests

- **Severity:** non-blocking
- **Location:** `.yaawn/skills/yaawn-document/scripts/save-plan.test.ts:353`
- **What is wrong:** Constructing the bare remote's `hooks/pre-receive` path, writing a rejecting shell hook, and making it executable is repeated in the document, pull-request, verify, and metrics tests. Each test consequently knows the sibling-remote layout owned by `temp-git.fixture.ts`. This is added clean-code refactoring debt under the DRY and readable-test rules, separate from the intentional duplication of the two shipped payload copies.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/temp-git.fixture.ts`, extract named reject/allow-push helpers with an optional rejection message for the redaction case. Replace the repeated hook setup in `.yaawn/skills/yaawn-document/scripts/save-plan.test.ts`, `.yaawn/skills/yaawn-verify/scripts/pull-request.test.ts`, `.yaawn/skills/yaawn-verify/scripts/verify.test.ts`, and `.yaawn/skills/yaawn-implement/scripts/metrics-commit.test.ts` with those helpers.
- **Action:** fixed — shared `rejectPushes(repo, message?)` / `allowPushes(repo)` in `temp-git.fixture.ts` (message shell-quoted) replace the hook setup in the save-plan, pull-request, verify and metrics-commit tests (both copies), `.yaawn/skills/yaawn-implement/scripts/temp-git.fixture.ts`

### 10. Rejected-push setup is duplicated across test suites

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-verify/scripts/verify.test.ts:836`
- **What is wrong:** The newly added `rejectPushes` helper duplicates the pre-receive-hook construction in `pull-request.test.ts:175`. Both suites already use the shared temporary-git fixture. Keeping the same hook path, script, and executable-mode setup in separate suites adds DRY/refactoring debt under the clean-code axis.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/temp-git.fixture.ts`, extract a shared rejected-push setup helper, then use it from `packages/workflow/agents/skills/yaawn-verify/scripts/verify.test.ts` and `packages/workflow/agents/skills/yaawn-verify/scripts/pull-request.test.ts`.
- **Action:** fixed — verify.test.ts and pull-request.test.ts now use the shared `rejectPushes`/`allowPushes` from `temp-git.fixture.ts`, `packages/workflow/agents/skills/yaawn-implement/scripts/temp-git.fixture.ts`
