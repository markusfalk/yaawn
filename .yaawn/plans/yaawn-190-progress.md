# Progress: #190 — Conventional-commit titles and type labels on pipeline pull requests

## Steps

- [x] Step 1 — vertical slice: `commitType` on workItemTypes (spike/prototype null), new `lib/yaawn-changed-domains.ts`, `createPullRequest` builds `<type>(<scopes>): <title>` + `--label`; happy-path test green
  - red confirmed: pull-request.test.ts#opens a story pull request titled as a conventional commit… failed with changedFilesSince never called (createPullRequest still titles with the branch name, no --label)
  - `createPullRequest(issue, branch, base, changedFilesOf = changedFilesSince)` — 4th param injects the file list so tests never mock the project's git module; verify.ts call unchanged.
  - Issue title + labels come from `fetchIssue` (lib/yaawn-issues.ts); old `issueTitle` helper and `branchName` import removed. `pullRequestTitle` is now `(commitType, domains, title)`; the old slug-title tests were replaced.
  - `changedFilesSince(base)` runs `git diff --name-only -z <base@{upstream} commit, else base>...HEAD` (three-dot = the PR diff; upstream because local main can lag). Base branch validated (`[A-Za-z0-9._/-]`, no leading `-`) against argument injection. No warn-on-failure yet — git failure currently throws; step 2 adds the scopeless fallback.
  - `domainOf`: drops the file name, first folder not in `packages`/`src`/`apps`; if every folder is a container (`src/index.ts`) the innermost container is the domain; root-level file → null. Slug = titleSlug style without the length cap.
  - Untyped issue already falls back to `chore` with no `--label` (no warning yet — step 2).
  - Updated the PR-title sentence in skills/yaawn-verify/SKILL.md (finish section).
  - `npm ci` was needed in the worktree (no node_modules) for the red run.
- [x] Step 2 — edge cases: `createPullRequest` warns (`WARN …` via console.log, like verify.ts) on untyped issue (chore, no label) and on failed/empty diff (scopeless); new `lib/yaawn-changed-domains.test.ts` covers slug rule, domainOf, changedDomains, changedFilesSince
  - Logic split into `workItemTypeOf(issue, labels)` and `scopeDomains(base, changedFilesOf)` in pull-request.ts; root-level-only diff opens scopeless WITHOUT a warning (only failed/empty diff warns, per decision 11).
  - Diff-failure warning uses `gitErrorReason` (first line, stderr with credentials in remote URLs redacted — A09) instead of the raw error message.
  - Tests that pass at once (root-level-only scopeless, all changed-domains tests) characterize behaviour step 1 already built; only the three warning/fallback tests went red.
  - SKILL.md finish paragraph now mentions both WARN fallbacks.
  - red confirmed: pull-request.test.ts#falls back to the chore type, opens without a label and warns when the issue has no type failed with no WARN line logged; #warns and opens without a scope when the diff against the base branch fails failed with the git error thrown out of createPullRequest; #…lists no files failed with no WARN line logged
- [x] Step 3 — `lib/yaawn-work-item-types.test.ts` gains "the conventional-commit type of each work-item type": one test that the expected map covers every listed slug, plus `it.each` story→feat, bug-report→fix, refactor→refactor, other→chore, spike/prototype→null
  - No production code written: step 1 already added `commitType`, so the new tests pass at once (ran once, 7 passed) — characterization tests, hence no `red confirmed:` line.
  - Expected values are literals keyed by slug (independent source, not read from `workItemTypes`); the coverage test fails if a new type is added without a commit-type decision.
  - AC-3 mapped to the untouched `yaawn-worktree-names.test.ts` branch/worktree naming tests; AC-4 to verify.test.ts's existing-PR test (finish never calls `createPullRequest` when `openPullRequestUrl` finds one).
- [x] Fix 1 — Include the source domain of renamed files — `changedFilesSince` diffs with `--no-renames` so a move lists source and destination; tests cover the arg and a docs→packages/workflow rename yielding both domains [correctness c1]
- [x] Fix 2 — Accept valid Git branch names when deriving the scope — ASCII allowlist replaced by `git check-ref-format --branch` rules plus leading-dash rejection (A05: no option injection; `@{` rejected so `${base}@{upstream}` stays a plain lookup; Unicode C1 controls also rejected as secure default); tests accept `release+stable` and `entwicklung/größe`, reject `main@{1}`, `main..HEAD`, empty [correctness c1]
- [x] Fix 3 — Avoid maintaining a second implementation of Git's branch rules — regex list replaced by `git check-ref-format --branch <base>` via the injected runner, after a pre-check refusing empty, leading `-` (A05 option injection) and `@{` (upstream lookup / `@{-1}` expansion) without calling git; failure still throws `unusable base branch`; separate Unicode C1 check dropped (no shell, git decides); tests cover the check-ref-format call, its refusal, and pre-check refusals with no git call [maintainability c1]

## AC → tests

- AC-1 ← packages/workflow/agents/lib/yaawn-work-item-types.test.ts#the conventional-commit type of each work-item type maps <slug> to <commitType> (story/bug-report/refactor/other); packages/workflow/agents/skills/yaawn-verify/scripts/pull-request.test.ts#opens a story pull request titled as a conventional commit, scoped to the changed domains and labelled with the issue type; packages/workflow/agents/lib/yaawn-changed-domains.test.ts#changedDomains lists every domain once, sorted alphabetically; packages/workflow/agents/skills/yaawn-verify/scripts/pull-request.test.ts#opens without a scope and without a warning when the change touches only root-level files
- AC-2 ← packages/workflow/agents/skills/yaawn-verify/scripts/pull-request.test.ts#opens a story pull request titled as a conventional commit, scoped to the changed domains and labelled with the issue type; packages/workflow/agents/skills/yaawn-verify/scripts/pull-request.test.ts#falls back to the chore type, opens without a label and warns when the issue has no type
- AC-3 ← packages/workflow/agents/lib/yaawn-worktree-names.test.ts#branchName names the issue branch yaawn/<n>-<slug>; packages/workflow/agents/lib/yaawn-worktree-names.test.ts#worktreeName names the worktree yaawn-<issue>-<slug>
- AC-4 ← packages/workflow/agents/skills/yaawn-verify/scripts/verify.test.ts#reports the already-open pull request instead of creating a duplicate

## Manual checks (for the human, after the run)

- manual ui test — n/a: this change touches no UI (pull request title and label only); confirm nothing visual changed

## Verification fixes

- verify-fix-1 — `npm run typecheck` — the `warnings` helper typed its spy as `ReturnType<typeof vi.spyOn>`, so its call arguments were implicit `any` (TS7031/TS7006); typed it as `MockInstance<typeof console.log>` (type-only import from vitest), no production code changed; changed tests: packages/workflow/agents/skills/yaawn-verify/scripts/pull-request.test.ts — helper parameter type only, no assertion changed
- verify-fix-1 — changed files (recorded by the run): `packages/workflow/agents/skills/yaawn-verify/scripts/pull-request.test.ts`
