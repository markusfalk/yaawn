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

## Decisions

- Website sync: an issue that changes a user-facing concept adds `index.html` to the plan's Files to Change in the same change — settled by yaawn-0002-create-plan-keeps-the-website-in-sync.adr.md (from ADR)
- Scope derivation: per changed file, the first path segment is its domain — unless it is a generic container (`packages`, `src`, `apps`), then the segment below it; slugified, deduped, sorted alphabetically; root-level files contribute no scope — works in any consumer repo without config, and yaawn's own payload PRs read `workflow` (resolves issue Q1)
- Title layout: `<type>(<domain1>,<domain2>): <issue title verbatim>` — multiple domains comma-separated without space in one scope token, alphabetical; single domain `type(domain): title`; no domains → `type: title` with the scope omitted (resolves issue Q2)
- Website/docs: the PR title format is pipeline metadata, not a website concept — `index.html` and README stay out of Files to Change (issue Q3; pending check against yaawn-0002)
- Domain ownership: the whole change stays in the workflow domain — no cross-domain call and no public-API extension; the domain's public API remains the `lib/yaawn-*.ts` payload (must-ask topic)
- Type prefix mapping: a `commitType` field (`feat`/`fix`/`refactor`/`chore`) on each `WorkItemType` in `lib/yaawn-work-item-types.ts`, so the mapping lives in the single source of work-item types and is asserted by its tests
- Website/docs: the PR title format is pipeline metadata, not a user-facing website concept — ADR yaawn-0002 stands unreversed, `index.html` and README stay out of Files to Change (resolves issue Q3)
- Security (A05): the issue title and label reach `gh pr create` only as array arguments through `execFileAsync('gh', args)` in `lib/yaawn-gh.ts` — never interpolated into a shell string, so a title containing quotes or `$(...)` cannot inject commands
- Changed files at PR creation: reuse the existing pattern from review-diff.ts — `git diff <base> --name-only` (two-dot, base = default branch, which verify merges in before opening the PR), not a new diff mechanism
- Untyped issue at PR open: fall back to prefix `chore`, open without `--label`, log a warning — defensive path, must not crash verify
- Diff failure or empty diff at PR creation: log a warning and open scopeless (`type: <title>`) — metadata degrades, the verified PR still opens
- Scope slug rule: lowercase, each run of non-[a-z0-9] becomes a single `-`, leading/trailing dashes trimmed — same style as `titleSlug` in `lib/yaawn-worktree-names.ts`
- Scope: every plan part traces to an acceptance criterion — title format, type label, and creation-only behavior; nothing extra
- Approach: alternatives for scope derivation, title layout, and code placement were weighed in grill rounds 1–2; the chosen ones reuse `workItemTypes`, `titleSlug`, and the review-diff `git diff` pattern instead of new abstractions
- Data flow / interfaces: `pullRequestTitle` is reworked into the conventional-commit builder; its only non-test caller is `createPullRequest` (verify.ts:532), updated with it; `WorkItemType` gains an additive `commitType` field, existing field consumers unaffected; tests updated in the same files
- Verification: unit tests at the existing public boundaries — `pull-request.test.ts` (exact `gh pr create` arg array: title format, `--label`, scopeless and untyped fallbacks) and `yaawn-work-item-types.test.ts` (commitType per type) plus a new `yaawn-changed-domains.test.ts`; LLM Plan step 1 is the vertical slice, green before further tests
- Files to change: `packages/workflow/agents/lib/yaawn-work-item-types.ts`, `packages/workflow/agents/lib/yaawn-work-item-types.test.ts`, new `packages/workflow/agents/lib/yaawn-changed-domains.ts` (path segment → slug with the `packages`/`src`/`apps` skip list; scopes from `git diff <base> --name-only`) with new `packages/workflow/agents/lib/yaawn-changed-domains.test.ts`, `packages/workflow/agents/skills/yaawn-verify/scripts/pull-request.ts`, `packages/workflow/agents/skills/yaawn-verify/scripts/pull-request.test.ts`; `verify.ts` stays unchanged — `createPullRequest` already fetches the issue and takes `base`
