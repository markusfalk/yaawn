# Review: #203

## Verdict

blocking: 7
findings: 9

- Correctness & robustness, cycle 1, part 1 of 3: The changes in this part are consistent with the reviewed plan and are good enough to ship from the correctness and robustness perspective.
- Correctness & robustness, cycle 1, part 2 of 3: The resolver integration leaves a remote-only branch vulnerable to being opened from the wrong starting point, and the planned launch-level coverage is missing.
- Correctness & robustness, cycle 1, part 3 of 3: The recorder can select the wrong branch when both issue prefixes exist, and verification lacks the planned end-to-end coverage for opening a remote-only branch.
- Correctness & robustness, cycle 1, whole-change pass: Verification does not preserve the resolver's remote when opening a branch, so it can verify a newly created or unrelated branch instead of the issue's existing work. The three part reports were reviewed; the earlier review report does not exist.
- Security & privacy, cycle 1, part 1 of 3: The changes in this part are good enough to ship from the security and privacy perspective.
- Security & privacy, cycle 1, part 2 of 3: The changes are good enough to ship from the security and privacy perspective.
- Security & privacy, cycle 1, part 3 of 3: The changes in this part are good enough to ship from the security and privacy perspective.
- Security & privacy, cycle 1, whole-change pass: The cross-part worktree resolution and opening flow is good enough to ship from the security and privacy perspective.
- API & contract design, cycle 1, part 1 of 3: The branch lookup and worktree check contracts in this part are good enough to ship from the API and contract design perspective.
- API & contract design, cycle 1, part 2 of 3: The branch-resolution interfaces and workflow command contracts in this part are good enough to ship from the API and contract design perspective.
- API & contract design, cycle 1, part 3 of 3: The branch-resolution interfaces are generally coherent; the shared worktree documentation overstates what verification and its recorder create.
- API & contract design, cycle 1, whole-change pass: The interfaces and documented contracts across the three parts are good enough to ship from the API and contract design perspective.
- Performance & scalability, cycle 1, part 1 of 3: The changes in this part are good enough to ship from the performance and scalability perspective.
- Performance & scalability, cycle 1, part 2 of 3: The changes are good enough to ship from the performance and scalability perspective.
- Performance & scalability, cycle 1, part 3 of 3: The changes are generally good enough to ship from a performance perspective, with one avoidable repeated remote lookup in the step recorder.
- Performance & scalability, cycle 1, whole-change pass: The shared resolver and its callers are good enough to ship from the performance and scalability perspective. The repeated recorder lookup is already covered by the part 3 report.
- Accessibility, cycle 1, part 1 of 3: The changed terminal messages are clear and the changes are good enough to ship from the accessibility perspective.
- Accessibility, cycle 1, part 2 of 3: The changed terminal output is understandable without relying on visual styling. This part is good enough to ship from the accessibility perspective.
- Accessibility, cycle 1, part 3 of 3: The changed terminal output is understandable without relying on color or other visual cues and is good enough to ship from the accessibility perspective.
- Accessibility, cycle 1, whole-change pass: The shared worktree outcomes and their presentation across the workflow are good enough to ship from the accessibility perspective.
- Maintainability & clean code, cycle 1, part 1 of 3: The changes in this part are good enough to ship from the maintainability and clean code perspective.
- Maintainability & clean code, cycle 1, part 2 of 3: The shared resolver and its callers are generally clear. The new launcher tests duplicate and replace project pre-flight logic, contrary to the repository's testing rule.
- Maintainability & clean code, cycle 1, part 3 of 3: The worktree handling is generally readable, but the new preflight tests replace the project's resolver in violation of the test isolation rule.
- Maintainability & clean code, cycle 1, whole-change pass: The shared resolver and its integration across the three parts are good enough to ship from the maintainability perspective, apart from the issues already reported in the parts.

## Blocking findings

### 1. Open a remote-only lane from the main copy's remote

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/lanes.ts:196`
- **What is wrong:** The resolved lane discards that its branch exists only on the main copy's upstream remote. At lane start, `ensureWorktree` resolves the start point using the launcher's current directory, which can be another worktree with no upstream or a different upstream. It can therefore create the discovered branch from that worktree's HEAD, or track a different remote, instead of continuing the existing branch. This violates design decisions 6 and 9 and LLM Plan step 4.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/lanes.ts`, preserve the resolved remote/start-point information and make lane creation use the main copy's upstream; fail if the found remote branch can no longer be opened, rather than starting it from HEAD.
- **Action:** fixed — the resolver's `open` result keeps the found remote; new `openIssueBranch` fetches and tracks from that remote or throws, never starting from HEAD; used at lane start via `foundBranch` (`lib/yaawn-worktrees.ts`, `skills/yaawn-implement/scripts/lanes.ts`, `parallel.ts`, `issue-worktree.ts`)

### 2. Exercise skipped lanes through the actual launcher

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts:1479`
- **What is wrong:** LLM Plan step 4 requires launch tests for a two-branch issue and a taken worktree folder alongside another launching issue, including the skip line before the banner. The new tests stop at `checkedLanes`, while this file only adapts an existing helper. They do not verify that `runMany` prints and repeats the skip line or starts the remaining lane, leaving the new cross-module launch behavior untested.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`, add launcher-level cases for ambiguous and taken-folder lanes alongside a runnable lane, asserting the output order, final repeat, and actual launch.
- **Action:** fixed — `runMany` takes an injectable `deps` (default unchanged); new `runMany` tests for a two-branch and a taken-folder issue beside a runnable one assert skip line before the banner, repeat at the end, the other lane's launch, and a false result (`skills/yaawn-implement/scripts/parallel.ts`, `parallel.test.ts`)

### 3. Earlier step recorders do not check both branch prefixes

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.ts:809`
- **What is wrong:** The non-verify recorder delegates directly to `ensureIssueWorktree`, whose lookup uses the issue's current labels and searches only the corresponding prefix. If both a normal and a prototype branch exist for the issue, it can record, commit and push to one instead of stopping. This violates design decisions 15 and 16, which require number-only recorders to search both prefixes and record nothing on ambiguity.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.ts`, resolve both prefixes before creating or reusing an earlier step's worktree, and stop on ambiguity or failure; add a regression test with one branch under each prefix.
- **Action:** fixed — `issueWorktreeOfStep` runs the number-only lookup (both prefixes) before `ensureIssueWorktree` and stops with one `step-usage:` line on ambiguity or failure; regression test with a `yaawn/` and a `prototype/` branch (`skills/yaawn-implement/scripts/step-usage.ts`, `step-usage.test.ts`)

### 4. Verify does not test opening a remote-only branch end to end

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-verify/scripts/verify.test.ts:225`
- **What is wrong:** The new tests stub both the lookup and the open operation, so they cannot detect failures in wiring the real resolver to `ensureWorktree`, fetching the remote-only branch, or switching to the resulting checkout. LLM Plan step 5 explicitly requires a renamed remote-only branch to be opened and verified there, as well as a two-branch failure test.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-verify/scripts/verify.test.ts`, exercise the real verification worktree switch against a temporary bare layout with a renamed remote-only branch and assert the checked-out branch and verification directory; add the two-branch stop scenario.
- **Action:** fixed — real-git `worktreeCheckPasses` tests on a bare layout: remote-only renamed branch opened (no upstream / different upstream) with branch, tracking, commit, and cwd asserted; two-branch stop with no folder and no chdir (`skills/yaawn-verify/scripts/verify.test.ts`)

### 5. Open verification branches from the remote the resolver found

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-verify/scripts/verify.ts:221`
- **What is wrong:** The resolver searches the main copy's upstream, but verification passes only the path and branch to `ensureWorktree`, which selects a remote from the current checkout. When verification starts in another worktree with no upstream or a different upstream, a remote-only issue branch can be created from that checkout's HEAD or tracked from the wrong remote. Verification then runs against the wrong code, contrary to design decisions 6 and 9 and plan step 5.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-verify/scripts/verify.ts`, preserve the resolver's remote and open the found branch from that remote, failing if it is no longer available; cover verification launched from a checkout with a different or missing upstream.
- **Action:** fixed — `WorktreeCheck` `open` carries the resolver's remote; verify opens through `openIssueBranch` from that remote and fails if it is gone; covered from checkouts with no and with a different upstream (`skills/yaawn-verify/scripts/verify.ts`, `lib/yaawn-worktree-check.ts`)

### 8. Exercise the real pre-flight in launcher tests

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts:61`
- **What is wrong:** The new tests mock the project's `checkedLanes` and reconstruct its worktree selection in `worktreePreflight`. The TypeScript clean-code instructions require mocks only at system boundaries, never for project modules. The duplicate selection also has to track pre-flight changes independently and can keep passing if the real pre-flight stops passing skipped lanes to the launcher.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`, run the real pre-flight for these launcher cases and arrange its external dependencies at their system boundaries, removing the `checkedLanes` mock and duplicated `worktreePreflight`.
- **Action:** fixed — removed the `./preflight.js` mock, `checkedLanesMock` and the duplicated `worktreePreflight`; the skipped-lane launcher tests run the real `checkedLanes` with boundaries arranged via fake CLIs on PATH, the `gh` module mock, env stubs, and real bare-layout git, `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`

### 9. Exercise the worktree resolver through its system boundaries

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.test.ts:247`
- **What is wrong:** The new tests replace `listRemoteIssueBranches` and `resolveIssueWorktree` from the project's own worktree module with scripted results. The TypeScript clean-code instructions require mocking only system boundaries, never project modules. These tests are coupled to the resolver's internal result shapes and cannot exercise its integration with preflight.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.test.ts`, use the real worktree resolver with a temporary repository and remote, or fake its external git boundary, to set up the branch and failure cases.
- **Action:** fixed — removed the scripted `listRemoteIssueBranches`/`resolveIssueWorktree` overrides; each issue-worktree case sets up real branches on a temporary bare layout with a local `origin` (unreachable remote via a nonexistent origin path), `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.test.ts`

## Non-blocking findings

### 6. Document the verification exceptions to worktree creation

- **Perspective:** API & contract design
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/yaawn-worktrees.md:29`
- **What is wrong:** The section includes verify and the usage recorder among its steps, then promises that each opens a missing checkout and creates a branch when none exists. The verify recorder only uses an existing checkout, and verify falls back to the main copy when there is no branch. This contradicts the verify skill's documented contract and can mislead readers about where verification and metrics run.
- **Suggested change:** In `packages/workflow/agents/yaawn-worktrees.md`, qualify the one-branch and no-branch outcomes with the verify recorder and verification exceptions.
- **Action:** fixed — the one-branch-no-worktree and no-branch bullets of "Finding an issue's branch" now name the exceptions: the verify recorder opens nothing and records no usage; verify creates no branch and verifies the main copy with a `WARN` line, `packages/workflow/agents/yaawn-worktrees.md`

### 7. Reuse the recorder's branch lookup

- **Perspective:** Performance & scalability
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.ts:810`
- **What is wrong:** For every non-verify step, the number-only resolution lists the remote branches and then `ensureIssueWorktree` resolves the same issue again, including another synchronous remote listing. This adds an extra network round trip to recording each step, even when the first lookup already found its checkout; slow remotes delay the step's completion twice.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.ts`, reuse the number-only resolution or its remote listing when opening the worktree, while retaining the check across both branch prefixes.
- **Action:** fixed — non-verify steps make one shared remote listing (number-only + label query) used by the two-prefix check and by `ensureIssueWorktree` via a new optional `ResolveOptions` param, `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.ts`, `issue-worktree.ts`
