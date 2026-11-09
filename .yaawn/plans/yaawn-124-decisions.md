# Decisions: #124 — Review reports the issue run-metrics log as a blocking out-of-scope change

## Decisions

- Subject is one problem: Review stage's blocking finding on the run-metrics log only — Other stages are unaffected; one problem per issue (from issue)
- Log in the change set is intended: Run-metrics logs are intended workflow output committed with the issue's branch — Metrics documentation; confirmed in grilling (from issue)
- Expected behavior: Review ignores the metrics run logs — no finding, run not failed; scope: all metrics run logs — User-approved in grilling (from issue)
- Impact: Blocking finding fails the target on every implement run that includes a review — Reproduces on every review run, all agents, platform-independent (from issue)
- Why now: Every review run fails on it — Confirmed in grilling (from issue)

## Questions

- By what mechanism does the review come to ignore the metrics run logs? — owner: /yaawn-grill-design (from issue)

## Decisions

- Mechanism: orchestrator-side exclusion in review-diff.ts changedFiles() — the run logs never reach the reviewer's prompt, so no finding is possible; deterministic and immune to prompt injection via log content (log content is untrusted data)
- Ignored file scope: all of .yaawn/metrics — matches the exclusion verify-stage.ts already uses (:(exclude).yaawn/metrics), so review and verify treat metrics the same way

## Facts: Domain

- Bounded context 1 — agent payload (skills + shared lib): owning module `packages/workflow/agents/` (edited source), mirrored verbatim into `.yaawn/` by `npm run sync:self` (`scripts/sync-self.mjs`, guarded by `scripts/sync-self.test.ts`); rule recorded in `.yaawn/adr/package/yaawn-0001-agent-payload-is-maintained-in-two-copies.adr.md`. Any fix to skill files must be made in `packages/workflow/agents/` and synced; main copy and issue-124 worktree copies are currently identical (diff -q clean).
- Bounded context 2 — implement-plan skill: `.yaawn/skills/yaawn-implement-plan/` (= `packages/workflow/agents/skills/yaawn-implement-plan/`). Public API of `scripts/review-diff.ts`: `changedFiles()`, `treeSnapshot()`, `snapshotsMatch()`, `packDiffChunks()`, `toReviewChunks()`, `parseStatusEntries()`, `parseNumstat()`, `isSafePath()`, types `DiffFile`/`ReviewChunk`/`TreeSnapshot`. Callers: `review-stage.ts` is the ONLY caller of `changedFiles`/`treeSnapshot` (`reviewTarget` at line 91/45, itself called from `target-run.ts:71`); `session-specs.ts` imports only `type ReviewChunk`; `verify-stage.ts` has its own unrelated local `changedFiles`; `progress-log.ts` only has `changedFilesNote`.
- Root cause location: `review-diff.ts` `outsidePlansDir = ["--", ".", ":!.yaawn/plans"]` — the single git pathspec exclusion used by `changedFiles()`, `treeSnapshot()` and `untrackedFilesHash()`; `.yaawn/metrics/runs/yaawn-<n>.jsonl` is not excluded, so it lands in review chunks and the plan axis of `assets/review-prompt.md` flags it as out-of-scope (prompt has no metrics mention).
- Bounded context 3 — shared paths lib: `.yaawn/lib/yaawn-paths.ts` (= `packages/workflow/agents/lib/yaawn-paths.ts`) exports only `plansDir`, `settingsPath`, `progressPath(issue)`; imported by ~15 files across lib (`yaawn-worktrees`, `yaawn-issues`, `yaawn-verification`) and skills (implement-plan: review-diff, metrics, review-report, session-files, targets, lane-results, progress-log, overnight, agent, step-usage; verify-executed-plan, split-story, save-plan). No metrics path constant exists here.
- Bounded context 4 — metrics/run-logs: writer `scripts/metrics.ts` exports `metricsDir=".yaawn/metrics"`, `issueMetricsDir`, `issueMetricsLogPath(issue)`; step lines appended via `step-usage.ts` (gitignored markers under `metrics/step-markers/`). `.yaawn/metrics/` is team state, NOT payload (excluded from sync; only `step-markers/` gitignored; run logs meant to be committed per `.yaawn/metrics/README.md`). Reader: `packages/workflow/cli/src/metrics/log-reader.ts` (`yaawn metrics` CLI; `ISSUE_LOGS_SEGMENTS = [".yaawn","metrics","runs"]`).
- Cross-domain access a fix would need: review-diff (payload) must learn the runs-log path — either a new exported constant in shared `yaawn-paths.ts` (touches all ~15 importers' domain contract) or importing `issueMetricsDir` from sibling `scripts/metrics.ts` (same skill, no new cross-domain edge), then adding a `:!.yaawn/metrics/runs` pathspec next to the existing `:!.yaawn/plans` in `review-diff.ts`; prompt-side alternative: amend `assets/review-prompt.md` plan axis. Dual-copy sync applies to all three candidate files.
<!-- end Domain -->

## Decisions

- Rollout strategy: ship directly (no flag) — bug fix in yaawn's own workflow tooling with no runtime switch-off and no flag mechanism for these orchestrator scripts; rollback means a revert
- Seam exploration: n/a — ship directly uses no flag

## Questions

- By what mechanism does the review come to ignore the metrics run logs? — owner: /yaawn-grill-design (from issue) — answer: orchestrator-side exclusion — changedFiles() in packages/workflow/agents/skills/yaawn-implement-plan/scripts/review-diff.ts extends its git pathspec with :!.yaawn/metrics (metricsDir imported from the sibling metrics script)

## Decisions

- Domain ownership: all changes stay in the agent-payload bounded context — edited in packages/workflow/agents/ and mirrored to .yaawn/ by npm run sync:self (ADR yaawn-0001); review-diff.ts imports metricsDir from the sibling scripts/metrics.ts (same skill, no cycle — metrics.ts does not import review-diff); no change to shared lib/yaawn-paths.ts
- Implementation shape: one shared git pathspec in review-diff.ts — the existing outsidePlansDir exclusion list gains :!${metricsDir}, used by changedFiles(), treeSnapshot() and untrackedFilesHash(); the constant is renamed to match (e.g. outsidePlansAndMetrics); no JS filter
- Tamper snapshot: .yaawn/metrics excluded from the snapshot too — consistent with verify-stage.ts's existing :(exclude).yaawn/metrics; accepted trade-off: review-session tampering with run logs is no longer snapshot-detected
- Edge case, only run logs changed: chunks.length === 0 and review-stage.ts already writes the empty report without a review session — the run proceeds with 0 findings, matching the expected behavior
- Interfaces: no signature change — changedFiles() keeps its signature; sole caller review-stage.ts reviewTarget unaffected; session-specs.ts imports only the ReviewChunk type
- Verification: regression tests in packages/workflow/agents/skills/yaawn-implement-plan/scripts/review-diff.test.ts against a temp git repo (existing mkdtemp fixture pattern) proving changedFiles() excludes .yaawn/metrics/** yet still collects other changed files; then npm run sync:self and npm test (vitest covers packages/workflow/agents plus the scripts/sync-self guard) green
- Security (A05): excluding .yaawn/metrics from review chunks keeps untrusted run-log file names out of the reviewer prompt; assertSafePaths still guards remaining entries and fail-closed parsing is unchanged
- Scope: every plan step traces to the issue's expected behavior — nothing extra
- Data migration: n/a — no data changes

## Decisions

- Plan wording (self-check fix): the shared pathspec in review-diff.ts is `["--", ".", `:!${plansDir}`, `:!${metricsDir}`]` — `plansDir` from lib/yaawn-paths.ts and `metricsDir` from the sibling metrics script are the two imported constants
