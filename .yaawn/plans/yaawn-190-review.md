# Review: #190

## Verdict

blocking: 2
findings: 3

- Correctness & robustness, cycle 1, part 1 of 1: The new pull request title can omit changed domains for valid changes and valid base branch names, so it does not yet satisfy AC-1.
- Security & privacy, cycle 1, part 1 of 1: The changes are good enough to ship from the security and privacy perspective.
- API & contract design, cycle 1, part 1 of 1: The changed pull request title and label contracts are good enough to ship from the API and contract design perspective.
- Performance & scalability, cycle 1, part 1 of 1: The changes are good enough to ship from the performance and scalability perspective.
- Accessibility, cycle 1, part 1 of 1: The changed pull request titles and terminal warnings are good enough to ship from the accessibility perspective.
- Maintainability & clean code, cycle 1, part 1 of 1: The change is good enough to ship from the maintainability perspective; one validation detail would be simpler to maintain using Git's own rules.

## Blocking findings

### 1. Include the source domain of renamed files

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-changed-domains.ts:57`
- **What is wrong:** Git normally detects renames, and `diff --name-only` reports only the destination path for a rename. Moving `docs/guide.md` to `packages/workflow/guide.md` therefore produces only `workflow`, although the change removes a file from `docs` too. This omits a touched domain from the title, contrary to AC-1.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-changed-domains.ts`, disable rename detection for this diff so both the deleted source and added destination are listed, and cover a cross-domain rename in the changed-files tests.
- **Action:** fixed — `changedFilesSince` now runs `git diff --name-only --no-renames`, so a rename lists both source and destination; cross-domain rename test added, `packages/workflow/agents/lib/yaawn-changed-domains.ts`

### 2. Accept valid Git branch names when deriving the scope

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-changed-domains.ts:35`
- **What is wrong:** The branch allowlist excludes valid Git branch names such as `release+stable` and names containing non-ASCII characters. When such a branch is the repository's default, the diff is rejected and the PR opens without a scope even when changed files have domains, violating AC-1.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-changed-domains.ts`, accept valid Git branch names while preventing option interpretation, and add coverage for a valid default branch containing `+` or Unicode.
- **Action:** fixed — base branch is validated against git's branch-name rules plus a leading-dash ban instead of an ASCII allowlist; tests for `release+stable` and a Unicode branch added, `packages/workflow/agents/lib/yaawn-changed-domains.ts`

## Non-blocking findings

### 3. Avoid maintaining a second implementation of Git's branch rules

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/lib/yaawn-changed-domains.ts:38`
- **What is wrong:** The ten regular expressions duplicate Git's branch-name validation, creating a separate set of rules that maintainers must compare with Git and keep in sync. This adds complexity contrary to the clean-code skill's guidance to reuse established functionality.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-changed-domains.ts`, use Git's `check-ref-format --branch` through the existing Git runner for validation, retaining explicit checks needed to reject option-like names and branch shorthand before invoking it.
- **Action:** fixed — branch validation now delegates to `git check-ref-format --branch` through the injected Git runner, keeping only an explicit pre-check for empty, option-like (`-`) and `@{` names; tests updated, `packages/workflow/agents/lib/yaawn-changed-domains.ts`
