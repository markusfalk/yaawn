# Review: #190 — Correctness & robustness, part 1 of 1

## Verdict

blocking: 2
findings: 2
judged: yes
reviewed: all

The new pull request title can omit changed domains for valid changes and valid base branch names, so it does not yet satisfy AC-1.

## Findings

### 1. Include the source domain of renamed files

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-changed-domains.ts:57`
- **What is wrong:** Git normally detects renames, and `diff --name-only` reports only the destination path for a rename. Moving `docs/guide.md` to `packages/workflow/guide.md` therefore produces only `workflow`, although the change removes a file from `docs` too. This omits a touched domain from the title, contrary to AC-1.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-changed-domains.ts`, disable rename detection for this diff so both the deleted source and added destination are listed, and cover a cross-domain rename in the changed-files tests.

### 2. Accept valid Git branch names when deriving the scope

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-changed-domains.ts:35`
- **What is wrong:** The branch allowlist excludes valid Git branch names such as `release+stable` and names containing non-ASCII characters. When such a branch is the repository's default, the diff is rejected and the PR opens without a scope even when changed files have domains, violating AC-1.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-changed-domains.ts`, accept valid Git branch names while preventing option interpretation, and add coverage for a valid default branch containing `+` or Unicode.
