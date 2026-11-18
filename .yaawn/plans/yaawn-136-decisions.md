# Decisions: #136 — yaawn metrics: link runs to outcomes (merged PR, deploy, lifecycle, value class)

## Decisions

- persona: Developer — Role from the roles folder; serves the goal of developing with an AI agent without quality compromise (from issue)
- outcome unit: merged PR counts as resolved; deployments tracked additionally where GitHub records them — Feature-flag activation is untrackable generically — accepted limitation (from issue)
- surface: interactive yaawn metrics report only — No pipe/CI export; the report stays TTY-only (from issue)
- data timing: outcomes captured during the workflow steps and committed with the run log — The report also works offline; workflow steps call gh and need auth (from issue)
- value class source: value label applied at save time, created if missing — Structured and queryable, unlike parsing the issue body (from issue)
- scope: full scope in one story, no quick win — The 5-slice SPIDER split was assessed and declined by the user; reason in a comment (from issue)
- edge cases in scope: spikes (no PR), prototypes (never merged), failed/stopped runs — Out of scope: pre-metrics issues, multiple PRs per issue, offline degradation (from issue)
- permanent costs accepted: run-log schema evolves with backward-compatible reads; save step writes a label; TTY-only report; gh calls in workflow — Constraints the implementation must respect (from issue)
- value type: Future value — Improving the team's measurement practice (from issue)
- Rollout flag: flag: no — Low-risk, revertable — a revert restores old behavior (from issue)

## Questions

- How does the report learn that a PR was merged and deployed (recorded at verify time into the run log, GitHub Actions deploy runs, deployments API, releases), and how are those joined to the issue? — owner: /yaawn-grill-design (from issue)
- How do run logs join to issues and PRs (issue number, branch, PR by head), and where are gh results cached so the report also works offline? — owner: /yaawn-grill-design (from issue)
- What are the exact value-label names for the five value types and their lifecycle (created if missing)? — owner: /yaawn-grill-design (from issue)
- Feature-flag activation after merge has no generic tracking mechanism — revisit when a convention exists. — owner: Product Owner (from issue)
- Rollout strategy: ship directly — Low-risk, revertable; a revert restores old behavior (from issue Rollout flag: flag: no)
- Seam exploration: n/a — ship directly uses no flag
## Facts: Domain
- Issue 136 (labels: Yaawn: Story, Yaawn: To Be Refined) wants per-issue PR outcome (size, review rounds/comments, verification result), wait-for-review/merge time, end-to-end lifecycle timeline, merged+deployed outcomes, value-class label at plan-save time, aggregated views, graceful spike/prototype/failed-run handling. Decisions already recorded: outcomes captured during workflow steps and committed with the run log (report works offline); value label applied at save time, created if missing; TTY-only report; merged PR = resolved, deployments tracked additionally; run-log schema evolves backward-compatibly.
- Metrics report (read side, TTY): packages/workflow/cli/src/metrics/ — entry `runMetrics(messages, deps, config)` in index.ts, invoked from cli/run.ts:160 (`options.metrics`, command parsed in cli/args.ts `metricsCommand="metrics"`); log-reader.ts (`issueLogsDir`=<root>/.yaawn/metrics/runs, `metricsLogPaths`, `readMetricsLog`, `mergeMetricsLogs`, types `MetricsLog`/`LoggedRun`/`LoggedSession`/`RunStep`/`RunState`, `UnsafeLogError`); report.ts (`buildReport(log, limit): MetricsReport`, `hasTokenData`, token/duration helpers); render.ts (`renderReport`, `reportWidth`, `formatDuration`); issue-picker.ts (`issuesOf`, `pickerLabel`); issue-details.ts + issue-details-render.ts (`renderIssueDetails`, per-step/stage/session model); names.ts. Report reads merged logs from the main copy root only.
- Run-log writer (skills side): packages/workflow/agents/skills/yaawn-implement-plan/scripts/metrics.ts — schema `RunMetric` (step "implement", state done/failed/stopped, worktree, branch, stage, sessions), `StepMetric` (steps prepare/create/save/verify, state done), `LaneMetric`, `LaneSession`; API `issueMetricsLogPath`, `appendRunMetric`, `appendIssueRunMetric(worktree, issue, record)`, `writeLaneMetric`, `readLaneSessions`/`parseLaneSessions`, `realDirBelow` (O_NOFOLLOW, bounded reads). Writers: lane-metric.ts `recordRunMetric` (implement lines carry branch/worktree), step-usage.ts `startStep`/`finishStep`/`runStepUsage` (step lines; marker in main-copy .yaawn/metrics/step-markers/, appended to the issue log in its worktree); orchestrated by target-run.ts, lane-results.ts, run-result.ts, verify-stage.ts. Logs live in the issue worktree at .yaawn/metrics/runs/yaawn-<n>.jsonl, committed on the branch, merged into the main copy; documented in packages/workflow/yaawn/metrics/README.md.
- GitHub access (skills side): packages/workflow/agents/lib/yaawn-gh.ts — the single gh wrapper: `gh(args)`, `ghGraphql`, `ghRepositoryGraphql`, `succeeds`, `ghFailure`. yaawn-issues.ts: `Issue`, `fetchIssue`, `resolveTargets`, `fetchBlocking`/`fetchBlockedBy`/`addBlockedBy` (GraphQL). yaawn-labels.ts: `readyLabel`="Yaawn: Ready To Implement", `groupLabel`/`isGroupLabel`/`groupLabelRemovals`, `issueLabels`, `addLabel`, `removeLabel`, `ensureLabel` (creates if missing), `ensureGroupLabel`, `removeGroupLabels` (warn-only). PR access exists only in yaawn-verify-executed-plan/scripts/pull-request.ts: `openPullRequestUrl(branch)` (`gh pr list --head <branch> --state open`), `createPullRequest` (branch `yaawn/<n>-<slug>`, "Closes #<n>"), `removeReadyLabel`, `readVerifyResult`/`parseVerifyResult` ("passed"/"failed"/"missing" from the verify summary file); verify.ts exposes `preflight`/`step`/`summary`/`finish`.
- Plan-save step (value-class label at save time): yaawn-save-plan/scripts/save-plan.ts — saves the issue body (`gh issue edit --body-file`), removes the refinement label, adds `readyLabel`, calls `removeGroupLabels`; plan-body.ts builds the body sections (Human Readable / Implementation Plan / Questions / Files to Change / LLM Plan; decisions incl. "value type" live in the issue body). Value types are the five from yaawn-write-user-story/references/five-types-of-value.md: Commercial, Efficiency, Market, Customer, Future. Work-item type labels: `Yaawn: Story|Spike|Bug Report|Refactor|Prototype|Other` (prototype constant in agents/lib/yaawn-worktree-names.ts: `prototypeLabel`, `isPrototype`).
- Cross-domain access this change needs: save-plan/verify scripts would import `appendIssueRunMetric` + new outcome record types from yaawn-implement-plan/scripts/metrics.ts and call gh via agents/lib/yaawn-gh.ts to record PR/merge/deploy/value-label outcomes into the run log (per decision: captured in-step, committed with the log); the CLI report (cli/src/metrics/log-reader.ts, report.ts, issue-details*.ts, render.ts) extends its backward-compatible line parsing and rendering to show them; label lifecycle (create-if-missing value-class labels) goes through yaawn-labels.ts `ensureLabel`/`addLabel`.
<!-- end Domain -->

## Decisions

- Outcome storage: new `outcome` line type appended to the issue's existing JSONL run log (.yaawn/metrics/runs/yaawn-<n>.jsonl) — one log per issue keeps a single join key and the settled backward-compatible-read rule
- Merge/deploy learning: verify step appends what it sees when the PR opens (PR number, branch, openedAt, verification result); the report polls gh when online (mergedAt, size, review rounds, comments, deployments of the merge commit) and appends those as outcome lines to the log so offline runs still show them — resolves issue Q1
- Join keys: `issue` field on every log line; outcome line carries PR number + branch (yaawn/<n>-<slug>); gh results cached as outcome lines in the same committed log; report reads only merged logs under the main copy's .yaawn/metrics/runs/ — resolves issue Q2
- Value-class labels: `Yaawn: Value: Commercial`, `Yaawn: Value: Efficiency`, `Yaawn: Value: Market`, `Yaawn: Value: Customer`, `Yaawn: Value: Future` — created if missing via ensureLabel; save-plan adds the label from the issue's `value type` decision row — resolves issue Q3

## Questions

- How does the report learn that a PR was merged and deployed, and how are those joined to the issue? — owner: /yaawn-grill-design (from issue) — answer: outcome lines in the run log; verify records PR-open data, report caches gh polled merge/deploy data as outcome lines
- How do run logs join to issues and PRs, and where are gh results cached? — owner: /yaawn-grill-design (from issue) — answer: issue field + PR number/branch on the outcome line; gh results cached as outcome lines in the same log; report reads merged logs only
- What are the exact value-label names for the five value types and their lifecycle? — owner: /yaawn-grill-design (from issue) — answer: `Yaawn: Value: <Type>` for the five types, created if missing at save time

## Decisions

- Domain boundaries: CLI report (packages/workflow/cli/src/metrics/) owns reading/aggregating/rendering outcomes; agents side owns recording — verify + save-plan append outcome lines via appendIssueRunMetric from yaawn-implement-plan/scripts/metrics.ts, labels via agents/lib/yaawn-labels.ts ensureLabel, gh via agents/lib/yaawn-gh.ts; missing public APIs (outcome record type, backward-compatible log-reader parse) are extended as explicit plan steps; no business rules in shared code

## Decisions

- Outcome line shape: event lines `{type:"outcome", timestamp, issue, kind}` — kind `pr` (number, branch, state, openedAt, mergedAt, additions, deletions, reviewRounds, comments, verifyResult), `deploy` (deployedAt, environment, source), `value-class` (label); report folds them in log order
- Backlog aggregation: report queries open issues + labels via gh when online and caches the snapshot into the logs; offline it aggregates over issues with logs and says so

## Decisions

- Edge cases: absence-driven rendering — no `pr` outcome line + issue type label → "no PR" (spike) / "not merged" (prototype); failed/stopped runs render alongside from existing log lines; malformed outcome lines skipped like existing unreadable lines, never a crash or false number
- Verification: vertical slice = log-reader parses outcome lines + report builds the per-issue PR panel, one green test at the cli/src/metrics boundary first; then writer tests (metrics.test.ts, save-plan), aggregation tests, render tests in the existing *.test.ts pattern
- Migration: none — readers treat absent outcome as "none recorded" (backward-compatible reads settled); ship-directly is reversible by revert
- Security (A05/A09/A10): outcome lines parsed with the same bounded, validated, fail-closed rules as existing log lines (O_NOFOLLOW, size caps, field validation); report-side appends reuse appendRunMetric; gh output validated before caching; malformed lines skipped, never crash; no secrets in logs

## Decisions

- Lifecycle timeline source: report fetches issue createdAt/closedAt via gh when online and caches them as `issue` kind outcome lines; stages come from log-line timestamps + pr outcome lines; offline shows stages present in the log

## Decisions

- Scope: every design element traces to an acceptance criterion (PR panel, wait time, lifecycle timeline, merge/deploy outcome, value label at save, aggregated views, type grouping, edge cases); nothing extra (bulk)
- Approach: reuse existing abstractions — appendRunMetric/appendIssueRunMetric + O_NOFOLLOW hardening, log-reader backward-compatible parsing, yaawn-gh wrapper, ensureLabel, verify's pull-request.ts helpers; new code only for outcome lines, gh caching, and report views (bulk)

## Decisions

- Outcome record type (re-verified): `OutcomeMetric` union exported from yaawn-implement-plan/scripts/metrics.ts, kinds `pr` / `deploy` / `value-class` / `issue`; the CLI reader gets its own `LoggedOutcome` type in cli/src/metrics/log-reader.ts
- Report-side caching append (re-verified): the CLI has no production imports from the agents payload (only a test imports agents/lib), so the report cannot reuse appendRunMetric — it appends cached gh results through its own hardened writer in a new packages/workflow/cli/src/metrics/outcomes.ts (O_NOFOLLOW, single write, bounded), same rules as appendRunMetric; agents-side steps keep using appendIssueRunMetric
- gh helpers (re-verified): no yaawn-gh.ts change needed — verify's pull-request.ts and save-plan already go through the existing gh wrapper; the CLI polls gh through its own new outcomes.ts module
