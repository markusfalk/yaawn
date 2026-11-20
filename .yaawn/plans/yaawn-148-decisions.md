# Decisions: #148 — Issue branches carry the same name as their worktree and pull request

## Decisions

- Persona: Maintainer — Role file maintainer.role.md; the story serves improving the yaawn workflow project (from issue)
- Branch naming [ADR]: Branch keeps the yaawn/ prefix plus slug (yaawn/<n>-<slug>); folder stays flat (yaawn-<n>-<slug>) — The folder cannot carry the slash; the slug carries the readability value (from issue)
- Name lifecycle: Name fixed at worktree creation — A later rename would break pushed branches and open PRs (from issue)
- Prototypes: Unchanged — prototype/ branches already carry the slug and are never merged (from issue)
- PR title: Unchanged — The PR is identified by its source branch (from issue)
- Legacy branches: Old-style yaawn/<n> branches may break; no backwards compatibility — Pre-1.0, consistent with installer ADR yaawn-0003; in-flight branches are finished (from issue)
- Consumers: Naming ships to all consumer projects — It is part of the @yaawn/workflow package (from issue)
- Value type: Efficiency — Removes the mental translation between a bare issue-number branch and a slugged folder (from issue)
- Rollout flag: flag: no — Pre-1.0, no compat needed (from issue)

## Questions

- How does lookup resolve an issue's branch and worktree by the single shared name? — owner: /yaawn-grill-design (from issue)
- How do verify and cleanup treat old-style yaawn/<n> branches that may break? — owner: /yaawn-grill-design (from issue)
- Which docs and glossary entries must describe the single naming scheme? — owner: /yaawn-design (from issue)

## Decisions

- Rollout strategy: Ship directly (no flag) — Pre-1.0, no compat needed (flag: no recorded in /yaawn-refine)
- Seam exploration: n/a — ship directly uses no flag
## Facts: Domain
- Owning module: `.yaawn/lib/yaawn-worktree-names.ts` (mirrored at `packages/workflow/agents/lib/yaawn-worktree-names.ts`) owns all issue branch/worktree naming. Public API: `branchName(issue, labels?, title?)` (line 41-49; non-prototype returns `` `yaawn/${issue}` `` at line 49), `worktreeName(issue, title, labels?)`, `titleSlug`, `prototypeBranchPrefix`, `isPrototype`, `assertIssueNumber`.
- Lookup/derivation layer: `.yaawn/lib/yaawn-porcelain.ts` (`branchWorktreeFromPorcelain`, `issueWorktreeFromPorcelain`, `issueWorktreeAndBranchFromPorcelain`, `anyIssueWorktreeFromPorcelain` — all key off `branchName(issue)`; comment at line 131 hard-codes `yaawn/<issue>`), `.yaawn/lib/yaawn-worktrees.ts` (`worktreePath`, `laneWorktreePath`, `laneWorktreeAndBranch`, `ensureWorktree`), `.yaawn/lib/yaawn-worktree-check.ts`, `.yaawn/lib/yaawn-worktree-removal.ts`, `.yaawn/lib/yaawn-start-point.ts` (branch passed through to `worktree add`/`ls-remote`; only validates shape via `branchNamePattern`).
- Non-test consumers (each also mirrored under `packages/workflow/agents/`): 10 skill script files — `yaawn-implement/scripts/issue-worktree.ts:46` (creates worktree on `laneWorktreeAndBranch` branch), `lanes.ts:138`, `preflight.ts:139,160`, `parallel.ts:338`, `leftover-sessions.ts:41`, `overnight.ts:64` (worktreePath), `step-usage.ts:743` (anyIssueWorktreeFromPorcelain), `yaawn-document/scripts/save-plan.ts:141` (plan lookup), `yaawn-verify/scripts/verify.ts:141,398,470` (removeIssueWorktree / createPullRequest / classifyRemoval), `yaawn-verify/scripts/pull-request.ts:80,123,128` (currentBranch, pullRequestTitle, createPullRequest).
- Only two non-test code spots hard-code the `yaawn/` branch string: `yaawn-worktree-names.ts:49` and `yaawn-verify/scripts/pull-request.ts:125` (`pullRequestTitle` returns `yaawn/<issue>-<slug>` — already slugged, unlike the branch). No non-test code parses a branch back to an issue number.
- yaawn-verify resolves the branch it pushes/PRs by `currentBranch()` = `git branch --show-current` in the worktree (`pull-request.ts:80`; `verify.ts:395` `const branch = currentBranch()` → `openPullRequestUrl(branch)` / `createPullRequest(issue, branch, ...)` with `--head branch`). Cleanup computes the branch as `const branch = branchName(issue);` (no title → `yaawn/<n>`) in `yaawn-worktree-removal.ts:78` (classifyRemoval) and `:161` (removeIssueWorktree, then `git branch -d <branch>`).
- Dual-copy rule (`.yaawn/adr/package/yaawn-0001-...adr.md`): `packages/workflow/agents/` is the edited source; `npm run sync:self` mirrors it into `.yaawn/`; verified in sync (`diff -rq` clean for `lib/` and `skills/`). Hand-mirrored: `packages/workflow/yaawn/*.md` (definition-of-done, verification-commands, metrics/README, gitignore) and `packages/workflow/github/ISSUE_TEMPLATE/`; the glossary copy `packages/workflow/yaawn/yaawn-project-glossary.md` is curated/exempt.
- Docs mentioning `yaawn/<issue>` / `yaawn/<n>` naming: `.yaawn/yaawn-worktrees.md` (lines 13, 22-23, 25, 68); SKILL.md of yaawn-design:60, yaawn-document:33,41, yaawn-implement:25,244, yaawn-refine:163, yaawn-verify:54,186,200,209 (each mirrored in `packages/workflow/agents/skills/` and `packages/workflow/agents/yaawn-worktrees.md`); `.yaawn/adr/git/yaawn-0001-issue-worktrees-live-inside-the-project.adr.md:10`. (yaawn-0004 installer ADR match is a project path, not a branch; glossaries say "issue's own branch" without the literal scheme.)
- Tests hard-coding old-style branches (mirrored in both copies): `yaawn-worktree-names.test.ts:70` (`branchName(25)` → `"yaawn/25"`), `yaawn-porcelain.test.ts:34,61,133`, `yaawn-worktree-removal.test.ts:53,104,111,166-203`, `yaawn-start-point.test.ts:28-126`, plus `save-plan`, `metrics`, `metrics-commit`, `target-run`, `settings`, `verify`, `pull-request.test.ts:78-285` in skills, and `packages/workflow/cli/src/cli/run-metrics-report.test.ts`, `cli/src/metrics/*.test.ts`.
<!-- end Domain -->

## Decisions

- Branch name source: branchName() in yaawn-worktree-names.ts returns yaawn/<n>-<slug> for non-prototypes — single source of truth; worktreeName() already derives the folder from the same slug; all 10 consumer scripts get it through the existing API
- Empty-slug fallback: branch falls back to yaawn/<n> when the title slugifies to empty — matches worktreeName() and pullRequestTitle() fallbacks, folder yaawn-<n> keeps the same name
- Number-only lookup: anyIssueWorktreeFromPorcelain matches any yaawn/<n>-* branch prefix — one shared name resolves worktree and branch; the prefix pins the issue number exactly (yaawn/148-* never matches issue 14) — answers issue question 1
- Rename fallback: issueWorktreeFromPorcelain / issueWorktreeAndBranchFromPorcelain fall back to any yaawn/<n>-* when the exact slugged branch is absent — extends the prototype prefix fallback to all issues, preserving "existing checkout wins over title-derived path"
- Security (A05): titleSlug already confines issue titles to [a-z0-9-] max 40 chars, so a slug cannot inject path separators, whitespace, or refspec syntax into branch names or worktree paths; assertBranchName in yaawn-start-point.ts stays as the second gate and slugged names remain within its pattern

## Decisions

- Cleanup branch source: classifyRemoval/removeIssueWorktree read the worktree's actual checked-out branch from the porcelain entry instead of computing branchName(issue) — works for slugged and old-style worktrees alike — answers issue question 2
- Old-style branches in lookup: number-only lookup matches yaawn/<n>-* only, not an exact old-style yaawn/<n> — per the settled issue decision (Legacy branches: old-style yaawn/<n> may break, no backwards compatibility, pre-1.0, in-flight branches are finished); note the prefix yaawn/<n>- does not match the slugless yaawn/<n>, which is exactly the accepted break
- Domain ownership: the shared naming lib owns the change — yaawn-worktree-names.ts (naming) + yaawn-porcelain.ts (lookup) + yaawn-worktree-removal.ts (cleanup); the 10 skill scripts consume the existing public API, no cross-domain calls, no API extension needed; ships inside @yaawn/workflow (dual copy via npm run sync:self)
- Cross-domain exception: pull-request.ts pullRequestTitle() builds the slugged name itself (line 125) — it should call the lib's shared naming (branchName) instead so PR title and branch can never diverge

## Decisions

- Docs set: .yaawn/yaawn-worktrees.md, SKILL.md of yaawn-design/-document/-implement/-refine/-verify, .yaawn/adr/git/yaawn-0001 context line, and the "Issue worktree" entry in .yaawn/yaawn-project-glossary.md all describe the single scheme yaawn/<n>-<slug> / yaawn-<n>-<slug>; mirrored into packages/workflow per the dual-copy ADR; website index.html does not document the scheme, no change there — answers issue question 3
- ADR handling: update .yaawn/adr/git/yaawn-0001-issue-worktrees-live-inside-the-project.adr.md in place (fresh date, accepted status) to record the slugged branch naming instead of a new yaawn-0002 — user's choice over the recommendation; written as an implementation step because /yaawn-design may only write under the worktree's .yaawn/plans/
- Verification: unit tests at the lib public API — update yaawn-worktree-names.test.ts, yaawn-porcelain.test.ts, yaawn-worktree-removal.test.ts, pull-request.test.ts and the skill-script tests from yaawn/<n> to slugged names; step 1 vertical slice = branchName() returns yaawn/148-<slug> plus a porcelain round-trip finding the worktree by prefix; npm test incl. sync-self.test.ts guards the dual copy
- Edge cases: no special handling — the issue-number prefix prevents cross-issue slug collisions; resolveStartPoint already takes the full branch string so the slugged name is looked up/tracked on the remote as-is; truncation can only collide within one issue, where the prefix fallback resumes the same worktree

## Decisions

- Scope: every change traces to an acceptance criterion — code changes serve AC 1-3 (branch = worktree = PR source branch), docs serve AC 4 (bulk)
- Approach: reuse the existing abstractions — branchName/worktreeName/titleSlug already exist, only return values and lookup matching change; alternatives settled in the issue's Branch naming [ADR] row (bulk)
- Interfaces: branchName signature unchanged (issue, labels, title); classifyRemoval reads the actual branch from the porcelain entry instead of branchName(issue); pullRequestTitle delegates to the lib naming; verify.ts removal caller adjusted only as the facts flow requires (bulk)
- Rollout migration: no data migration — old-style yaawn/<n> branches need none (issue decision 6); rollback is a plain revert, consistent with ship directly (bulk)
- Verification: vertical slice at the lib public API, then porcelain/removal/pull-request/skill-script/cli tests, npm test incl. sync-self.test.ts (bulk)

## Facts: Files
- Edited source (payload, mirrored to .yaawn/ by `npm run sync:self`): packages/workflow/agents/lib/yaawn-worktree-names.ts, yaawn-porcelain.ts, yaawn-worktree-removal.ts, yaawn-worktree-check.ts (comment), packages/workflow/agents/skills/yaawn-verify/scripts/pull-request.ts, verify.ts; docs packages/workflow/agents/yaawn-worktrees.md and SKILL.md of yaawn-design/-document/-implement/-refine/-verify under packages/workflow/agents/skills/
- Test files with hard-coded yaawn/<n> expectations: packages/workflow/agents/lib/yaawn-worktree-names.test.ts, yaawn-porcelain.test.ts, yaawn-worktree-removal.test.ts, yaawn-start-point.test.ts; packages/workflow/agents/skills/yaawn-document/scripts/save-plan.test.ts; packages/workflow/agents/skills/yaawn-implement/scripts/metrics.test.ts, metrics-commit.test.ts, target-run.test.ts, parallel.test.ts; packages/workflow/agents/skills/yaawn-verify/scripts/pull-request.test.ts, verify.test.ts, settings.test.ts; packages/workflow/cli/src/cli/run-metrics-report.test.ts, run-metrics.test-harness.ts; packages/workflow/cli/src/metrics/index.test.ts, outcomes.test.ts; packages/workflow/cli/src/sync/payload.test.ts
- Non-payload files edited directly: .yaawn/adr/git/yaawn-0001-issue-worktrees-live-inside-the-project.adr.md (updated in place, fresh date, accepted), .yaawn/yaawn-project-glossary.md ("Issue worktree" entry — not in the curated packages/workflow/yaawn/yaawn-project-glossary.md copy)
- Symbols named by the plan: branchName, worktreeName, titleSlug, anyIssueWorktreeFromPorcelain, issueWorktreeFromPorcelain, issueWorktreeAndBranchFromPorcelain, classifyRemoval, removeIssueWorktree, pullRequestTitle, resolveStartPoint, assertBranchName; commands npm run sync:self, npm test, sync-self.test.ts

## Questions

- How does lookup resolve an issue's branch and worktree by the single shared name? — owner: /yaawn-grill-design — answer: exact slugged branch match when title+labels are known, with a yaawn/<n>-* prefix fallback on rename; number-only lookup (anyIssueWorktreeFromPorcelain) matches any yaawn/<n>-* prefix
- How do verify and cleanup treat old-style yaawn/<n> branches that may break? — owner: /yaawn-grill-design — answer: cleanup reads the worktree's actual checked-out branch from porcelain, so an old-style worktree still removes cleanly; lookup no longer matches the slugless yaawn/<n> — the accepted pre-1.0 break
- Which docs and glossary entries must describe the single naming scheme? — owner: /yaawn-design — answer: .yaawn/yaawn-worktrees.md, the five pipeline SKILL.md files, .yaawn/adr/git/yaawn-0001, and the "Issue worktree" glossary entry, mirrored into packages/workflow per the dual-copy ADR
