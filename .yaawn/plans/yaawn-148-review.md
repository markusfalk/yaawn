# Review: #148

## Verdict

blocking: 3
findings: 5

Reviewed in 2 chunk(s), split by diff size.

- Chunk 1 of 2: Reviewed all listed chunk files against the implementation plan, applicable clean-code rules, and security guidance using static inspection only. The naming migration leaves two lookup regressions and a test-oracle rule violation; no additional security findings were identified.
- Chunk 2 of 2: Reviewed all changes in `packages/workflow/cli/src/metrics/outcomes.test.ts` against the implementation plan, applicable clean-code rules, and relevant OWASP checks. The slugged branch fixtures, mocked GitHub calls, and expected outcomes remain consistent; no actionable issues were identified.

## Findings

### 1. New branch names break document issue inference

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-worktree-names.ts:61`
- **What is wrong:** The new `yaawn/<n>-<slug>` output is incompatible with the document-inference consumer. Context inspection shows that `inferenceCandidates` in `packages/workflow/agents/skills/yaawn-document/scripts/save-plan.ts` still filters ordinary branches with the anchored `yaawn\/[1-9]\d*` alternative, which excludes every new slugged branch. From the main copy, `/yaawn-document` without an issue therefore misses plans in ordinary issue worktrees. The changed `save-plan.test.ts` fixtures already demonstrate the mismatch: `inferenceCandidates(search(mainCopy))` can now return only the main copy, despite the existing expectation that both issue worktrees are included. This is a correctness/clean-code regression introduced by the naming API migration, not a request to change test placement.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-document/scripts/save-plan.ts`, update `issueBranchPattern` so its ordinary-issue alternative accepts the new `yaawn/<positive integer>-<slug>` output, accounting for the supported empty-slug fallback. Mirror that directly dependent correction into `.yaawn/skills/yaawn-document/scripts/save-plan.ts`; retain the changed slugged fixtures and their independent expectations.
- **Action:** fixed — `issueBranchPattern` accepts `yaawn/<n>` and `yaawn/<n>-<slug>`, `packages/workflow/agents/skills/yaawn-document/scripts/save-plan.ts` + `.yaawn` mirror

### 2. Number-only lookup rejects newly created empty-slug branches

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-porcelain.ts:146`
- **What is wrong:** `branchName(25, [], "✨")` intentionally returns `yaawn/25`, as required by plan step 1 and documented in the changed worktree guide. However, `anyIssueWorktreeFromPorcelain` now accepts only `yaawn/25-` and prototype prefixes, so it returns `null` for that newly created, supported worktree. This is not merely the accepted legacy break: valid new emoji-only or non-Latin titles can produce the same name. The document plan search then omits the issue's own worktree when run from the main copy, and verify-step usage recording also cannot resolve it. The creation and lookup contracts are inconsistent.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-porcelain.ts`, make the number-only resolver recognize the exact `branchName(issue)` empty-slug fallback as well as the slugged prefixes, with slugged matches preferred. Mirror the correction in `.yaawn/lib/yaawn-porcelain.ts`, and clarify in the changed worktree guides that this supported fallback is indistinguishable by name alone from a legacy slugless branch.
- **Action:** fixed — number-only lookup prefers slugged prefixes, then the exact `branchName(issue)` fallback; tests and worktree guide updated, `packages/workflow/agents/lib/yaawn-porcelain.ts`, `yaawn-porcelain.test.ts`, `yaawn-worktrees.md` + `.yaawn` mirrors

### 3. PR-title assertion derives its expected result from the implementation

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-verify/scripts/pull-request.test.ts:118`
- **What is wrong:** The new test compares `pullRequestTitle(25, title)` with `branchName(25, [], title)`, but the changed production function is exactly that delegation. Any erroneous output from `branchName` is accepted on both sides. This directly violates the applicable clean-code instruction that expected values come from an independent literal or worked example, never the implementation's own computation. The existing literal-based cases do not make this added self-referential assertion independent.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-verify/scripts/pull-request.test.ts`, remove the redundant equality test and its now-unneeded `branchName` import, or replace its expected value with the literal `yaawn/25-verify-executed-plan-works`. Apply the same correction in `.yaawn/skills/yaawn-verify/scripts/pull-request.test.ts`.
- **Action:** fixed — test now asserts `pullRequestTitle` and `branchName` against the literal `yaawn/25-verify-executed-plan-works`, `packages/workflow/agents/skills/yaawn-verify/scripts/pull-request.test.ts` + `.yaawn` mirror

### 4. Exact-match tests duplicate the same porcelain fixture

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/lib/yaawn-porcelain.test.ts:259`
- **What is wrong:** Both newly added exact-match-precedence tests construct the same second worktree, HEAD, branch, and porcelain block independently. This adds clean-code refactoring debt: the scenario fixture can drift between the path-only and path-plus-branch APIs even though both are meant to exercise the same precedence rule. The intentional packaged/self payload duplication is not the issue.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-porcelain.test.ts`, define one descriptively named two-checkout fixture and its second worktree path alongside the existing fixtures, then reuse it in both precedence tests. Mirror that test cleanup in `.yaawn/lib/yaawn-porcelain.test.ts`.
- **Action:** fixed — one shared `renamedWorktree` + `porcelainWithRenamedCheckout` fixture reused by both precedence tests, `packages/workflow/agents/lib/yaawn-porcelain.test.ts` + `.yaawn` mirror

### 5. Verification documentation overstates PR-title equality after renames

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-verify/SKILL.md:186`
- **What is wrong:** The new wording promises that the PR title is the same name as its source branch and worktree. After a supported issue-title rename, the branch and folder intentionally retain their creation-time slug, while `createPullRequest` fetches the current issue title and derives the PR title from that. For example, a checkout on `yaawn/25-old-title` opens a PR titled `yaawn/25-new-title`. Keeping that PR-title behavior is consistent with design decisions 8 and 9; the new documentation and the new comment above `pullRequestTitle` are misleading.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-verify/SKILL.md`, state that the PR title retains its existing current-issue-title naming behavior, whereas the source branch and folder retain their creation-time name. Correct the matching comment in `packages/workflow/agents/skills/yaawn-verify/scripts/pull-request.ts` and both `.yaawn` mirrors without changing PR-title behavior.
- **Action:** fixed — docs and comment now say the PR title comes from the issue's current title and may differ from the branch/worktree's creation-time name, `packages/workflow/agents/skills/yaawn-verify/SKILL.md`, `scripts/pull-request.ts` + `.yaawn` mirrors
