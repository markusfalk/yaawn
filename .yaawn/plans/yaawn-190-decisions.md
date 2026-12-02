# Decisions: #190 — Conventional-commit titles and type labels on pipeline pull requests

## Decisions

- Persona: Developer — The Developer runs yaawn in their repo and triages the pull requests the pipeline opens (from issue)
- Type prefix mapping: story → feature type, bug → fix type, refactor → refactor type, other → chore type — The natural conventional-commit type for each issue type; spikes and prototypes never open a PR (from issue)
- Scope in the title: Derived from the files the PR changes; multi-domain PRs list all changed domains — Names the changed area in any consumer repo, not only yaawn's own domains (from issue)
- Subject: The issue's full title verbatim, no truncation — The issue title is the canonical subject; cutting it loses information (from issue)
- PR label: The issue's own type label (e.g. Yaawn: Story) — Same vocabulary on PR and issue; no new label set to maintain (from issue)
- Re-run behavior: The format applies only at PR creation; existing PRs are left untouched — Re-titling an open PR mid-review would confuse reviewers (from issue)
- Slug as identifier: Branch and worktree naming stay exactly as they are — Nothing looks PRs up by title today — the branch is resolved by issue number — so only the PR title changes (from issue)
- Issue without a type label at PR-open: Out of scope for this story — The pipeline only opens PRs for typed issues; spikes and prototypes never reach this step (from issue)
- Value type: Efficiency — Faster PR triage: change type and area are visible without opening each PR (from issue)
- Rollout flag: flag: no — Small additive metadata change — PR title and labels only, no code path to protect (from issue)

## Questions

- How is the changed domain derived from the files a pull request changes in an arbitrary consumer repo (path grouping, ordering)? — owner: /yaawn-grill-design (from issue)
- What is the exact title layout when several domains are listed (separator, order)? — owner: /yaawn-grill-design (from issue)
- Must the website and docs document the new pull request title format? — owner: /yaawn-design (from issue)
- PR identification: the pull request is resolved by issue number through the branch, and the branch/worktree/PR-source name is fixed at creation — settled by yaawn-0001-issue-worktrees-live-inside-the-project.adr.md (from ADR)
- Rollout strategy: Ship directly (no flag) — Small additive metadata change — PR title and labels only, no code path to protect (from issue Rollout flag row: flag: no)
- Seam exploration: n/a — ship directly uses no flag

## Facts: Domain

- PR creation: `verify.ts finish <issue>` step 6 calls `openOrFindPullRequest` (packages/workflow/agents/skills/yaawn-verify/scripts/verify.ts:528), which calls `createPullRequest` (packages/workflow/agents/skills/yaawn-verify/scripts/pull-request.ts:124): `gh pr create --title <title> --body "Closes #<n>" --assignee @me --base <default> --head <branch>` — no `--label`. Gated by `verificationOpensPullRequest()` reading `.yaawn/yaawn-settings.json` key `verificationOpensPullRequest` (scripts/settings.ts; verify.ts:645). The overnight verify stage (yaawn-implement/scripts/verify-stage.ts) never opens PRs.
- Title today: `pullRequestTitle` (pull-request.ts:120) = `branchName(issue, [], await issueTitle(issue))`, i.e. `yaawn/<issue>-<slug-of-issue-title>` (lib/yaawn-worktree-names.ts); issue title fetched via `gh issue view <n> --json title` (pull-request.ts:113). Comment at :118: prototypes never open a PR, so no labels are passed.
- Re-runs: `openPullRequestUrl` (pull-request.ts:103) runs `gh pr list --head <branch> --state open` — an existing PR is found by branch and left untouched; only `assignIfUnassigned` (`gh pr edit --add-assignee`, :146) and outcome logging run then. Title/labels are set only at creation, confirming the issue's re-run AC.
- Bounded contexts: `.yaawn/adr/<domain>/` folders are git, installer, owl, package, release, website, workflow; `packages/` holds only `packages/workflow` (agents/, cli/, config/). Owning module for PR title/label formatting = the workflow domain: yaawn-verify skill plus the shared lib `packages/workflow/agents/lib/yaawn-*.ts`, which is the payload shipped into consumer repos as `.yaawn/lib/yaawn-*` (installedPayloadPaths in lib/yaawn-paths.ts). Public API to other modules: lib/yaawn-gh.ts (`gh`, `ghGraphql`), yaawn-issues.ts (`fetchIssue` → number/title/body/labels), yaawn-labels.ts (state/value/group label actions), yaawn-work-item-types.ts, yaawn-worktree-names.ts (`branchName`, `titleSlug`).
- Type→label mapping: single source is `workItemTypes` in lib/yaawn-work-item-types.ts: story→`Yaawn: Story`, bug-report→`Yaawn: Bug`, refactor→`Yaawn: Refactor`, spike→`Yaawn: Spike`, prototype→`Yaawn: Prototype`, other→`Yaawn: Other`. No type→conventional-commit-prefix table exists anywhere; the only conventional-commit format today is the step commit `chore(yaawn): <step> step for #<n>` (lib/yaawn-step-push.ts:62).
- Labels at PR-open: issue's own labels are available via `fetchIssue`/`gh issue view --json labels` (verify.ts preflight + `resolveTargets`); the type label would be `labels ∩ workItemTypes[].typeLabel`. `gh pr create --label` is unused in the codebase — only `gh issue create --label` exists (agents/yaawn-issue-writing.md, yaawn-split-story/scripts/create-issue.ts:96).
- Path→domain grouping for arbitrary consumer repos: nothing exists. Domains are LLM-inferred by grills (agents/yaawn-adr.md "Detection": infer from plan/session/files); `.yaawn/yaawn-settings.json` holds only `agents` + `verificationOpensPullRequest`; lib/yaawn-paths.ts knows only `.yaawn` paths and installed-payload pathspecs. Changed files are computed via `git diff <base> --name-only` in yaawn-implement/scripts/review-diff.ts:249 but never grouped into domains; no pathspec→domain config anywhere.
- Tests: pull-request.test.ts (350 lines) asserts pushedStateFailures/defaultBranchFailure/parseVerifyResult, `pullRequestTitle` = `yaawn/<n>-<slug>` shared with `branchName`, `createPullRequest`'s exact gh arg array (title/body/assignee/base/head, no labels), `assignIfUnassigned`, and `recordPullRequestOutcome` log folding/idempotency; verify.test.ts and settings.test.ts cover finish gating and the settings flag.
<!-- end Domain -->
