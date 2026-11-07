# Decisions: #120 — Run verification commands and their fixes in the overnight run

## Decisions

- Persona: Developer — Runs the plan pipeline and does verification today (from issue)
- Goal: Run and fix verification overnight (full story, not the run-only quick win) — Running without fixes still leaves the fix-and-restart loop to the developer (from issue)
- Scope: Verify the final code after review fixes — A green result means the pushed branch is green (from issue)
- Guardrail: Never weaken checks (skip/delete tests, loosen rules, change commands); changed tests are listed — No compromise in quality (from issue)
- Prototypes: Skip overnight verification — Throwaway code has no quality bar (from issue)
- Fix attempts: 3 — Enough for follow-on failures without burning tokens all night (from issue)
- Foreign failures: Report, don't fix — Keeps the issue's branch in scope (from issue)
- Exhausted fixes: Issue fails in verification; a relaunch resumes at verification — No re-implementation needed (from issue)
- Changed after overnight: /yaawn-verify-executed-plan reruns the commands live — A stale result is never trusted (from issue)
- Cost: Longer runs and more tokens accepted — The cost lands while the developer sleeps (from issue)
- Value type: Efficiency — Removes the attended verification loop (from issue)
- Fix sessions: One agent session per fix attempt, each recorded in the metrics report — Keeps context small and makes every fix's cost visible (from issue)
- Split: None — Slice 1 alone makes the commands run twice and adds no value without fixing and skipping the rerun (from issue)

## Questions

- How does the run tell failures caused by the issue's changes apart from foreign ones (already failing on main, broken tool)? — owner: /yaawn-grill-design (from issue)
- How do parallel lanes run their suites at the same time without interfering (ports, databases, shared caches)? — owner: /yaawn-grill-design (from issue)
- How does verification detect that the branch changed since the overnight pass? — owner: /yaawn-grill-design (from issue)
- Where is the overnight verification result stored and shown — the run result, the progress log, or both? — owner: /yaawn-grill-design (from issue)
- How do the glossary's "Verification commands" entry and the /yaawn-verify-executed-plan docs change? — owner: /yaawn-grill-design (from issue)

## Facts: Domain

- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/target-run.ts`: `runTarget` orders implement → summarize → review → optional fix; verification can slot after `fixTarget`, before return. Prototype currently exits after summarize without review (`runTarget`, `alreadyDone`).
- Session launches use `runSession` in `scripts/sessions.ts` → `startSession`; `review-stage.ts` calls it for review chunks and each fix pass. Implement sessions are orchestrated by `implement-stage.ts`.
- `recordUsage` in `scripts/session-usage.ts` captures session label, tokens, peak, duration into handle usage after every `runSession`; per-lane JSON metrics at `.yaawn/plans/yaawn-<issue>-overnight-metrics.json`, appended committed log `.yaawn/metrics/runs/yaawn-<issue>.jsonl`.
- Existing labels include `overnight-session-<i>`, `summarize`, `review-<i>`, `fix-session-blocking/non-blocking`; metrics schema accepts session labels and unknown future stage labels.
- Lane result paths in `scripts/targets.ts`: `.yaawn/plans/yaawn-<issue>-lane-result.md` (lane output) and `yaawn-<issue>-overnight-result.md` (parent-facing); plain Markdown text. Stage state includes started/done/failed/stopped; run result distinguishes failed lane and stopped-in-stage (`stages.ts`).
- `runMany` (`scripts/parallel.ts`) schedules bounded concurrent lanes, prints `combinedResult`, returns true only if all done. It reads lane result in parent, writes final result, reports failures; it appends lane metrics.
- Resume uses progress-log checked steps (`progress-log.ts` / `implement-stage.ts`); `alreadyDone` skips fully checked targets only if nonprototype review report parses. Existing result removed at new lane start. Parent live result records current stage; stage markers are emitted by lane and matched by issue. No branch commit SHA snapshot/check found.
- Prototype detection is `isPrototype(labels)` from shared worktree naming; `runTarget` skips review, lane result adds prototype note, metrics records boolean. Use same label detection for verification skip.
- Verification command source `.yaawn/yaawn-verification-commands.md`; `parseCommand` accepts `- item`, strips enclosing backticks, `parseSuites` assigns ordered `step-N`; `loadSuites` returns empty when file absent (`verify.ts`).
- `verify.ts` runs each command via `spawn(command, {shell:true, detached:true, stdio:...})`; cwd/env default inherited. No timeout. Logs `.yaawn/plans/yaawn-<issue>-verify-step-N.log`; summary `.yaawn/plans/yaawn-<issue>-verify-summary.md`, step state file `...-verify-steps.txt`.
- Reusable exports in verify.ts: `parseCommand`, `parseSuites`, `suiteResults`, `step`, `summary`; command runner and `loadSuites` are private. `step` checks worktree, reads configured command by index, enforces earlier passed, writes log and status; missing statuses become skipped. Empty suite list skips and reports no configured commands; all commands must pass for overall passed.
- Existing suite logs capture stdout/stderr and command header; failures show last 40 lines in summary. Interrupted command is not recorded; nonzero or spawn error fails. Commands execute sequentially via step gate.
- No per-worktree port/cache isolation found in overnight scripts; worktrees are separate directories/branches but inherit environment and shared external resources.
- Existing guardrails: `assets/fix-prompt.md` forbids weakening? It sets working-tree constraints but does not explicitly forbid skipping/deleting/loosening tests; `session-prompt.md` requires red-first confirmation and says not to run verification suites. Issue #120 decision table explicitly forbids skipping/deleting tests, loosening checks, or changing commands; list every changed test.
- Verification skill currently runs commands live one at a time; summary and logs are under `.yaawn/plans/`; no existing overnight-pass branch-change detection.
- `index.html` has general overnight/verification descriptions, no specific implementation mechanism located.
<!-- end Domain -->

## Decisions

- Foreign failures: hybrid — tool errors (spawn error, exit 126/127, command not found) are foreign automatically; otherwise each fix session first writes a verdict (own/foreign) from the log and the issue's diff, and a foreign verdict stops fixing — cheap, no second worktree
- Result storage: overnight writes the same artifacts verify uses (verify-step-<n>.log, verify-steps.txt, verify-summary.md) plus the pass record; lane/overnight result lists each command passed/failed/skipped; fix notes and changed tests go to the progress log — one format for both skills
- Fix budget: 3 fix sessions in total per lane run, across all commands — every fix restarts from command 1
- Relaunch: a target is done only when its overnight verification passed (non-prototype, commands configured); a relaunch restarts verification at command 1 with a fresh budget of 3, without re-implementing
- Timeout: fixed 60-minute per-command timeout in the overnight run only; a timeout is a failure the fix session judges — a hung suite must not stall the lane all night
- Guardrail enforcement: prompt rules plus orchestrator checks — fail closed if .yaawn/yaawn-verification-commands.md changes during a fix session; orchestrator snapshots files before/after each fix session and writes the changed-file list to the progress log; the session lists changed tests with the reason
- Fix sessions running commands: allowed to run the failing command or a narrowed form of it to confirm the fix; the orchestrator still reruns every command from #1
- Domain boundaries: workflow domain owns the change; move command parsing, running, logging, and step state from verify.ts into lib/yaawn-verification.ts, used by both yaawn-implement-plan and yaawn-verify-executed-plan — no cross-skill imports
- Rollout strategy: ship directly (no flag) — workflow tooling without a flag mechanism; projects without verification commands keep today's behaviour; rollback is a revert
- Seam exploration: n/a — ship directly uses no flag
- Parallel lanes: run verification in every lane in parallel with no lock — the user treats every worktree as fully independent; ports, databases, and caches shared across lanes are the project's concern
- Branch-changed detection: at pass time record a content fingerprint, a git tree hash of the working tree (tracked + untracked not-ignored files, excluding .yaawn/plans and .yaawn/metrics); verify recomputes it and skips the commands only on an exact match — the dev commits after the run, so HEAD always moves and cannot be compared
- Verify after failed overnight verification: /yaawn-verify-executed-plan stops when the overnight run recorded a failed verification and tells the dev to relaunch /yaawn-implement-plan — each step keeps its own job and verify stays small; with no overnight record at all, or a pass record whose fingerprint no longer matches, it runs the commands live as today (AC)
- Progress-log format: a separate `## Verification fixes` section of plain notes (no checkboxes), one entry per fix session: command, verdict, what was fixed, changed tests, and the orchestrator's changed-file list — checkbox steps would make isDone() false mid-run
- Session labels: metrics and transcripts use `verify-fix-<i>` (yaawn-<n>-verify-fix-<i>) (bulk)
- Lane stage: new stage `verify` announced via announceStage in runTarget, after the review-fix stage (bulk)
- Interrupted run during verification: restarts at command 1 with a fresh budget of 3, like a relaunch (bulk)
- Verdict: each fix session writes `.yaawn/plans/yaawn-<n>-verify-fix-<i>-verdict.md` (own/foreign + reason) before fixing; a missing or invalid verdict fails closed as an unfixed own failure (bulk)
- Verify on fingerprint match: prints the overnight per-command result lines and log paths, runs no command; tests-passing DoD steps count as covered (bulk)
- Pass record: `.yaawn/plans/yaawn-<n>-verify-pass.json` with fingerprint, commands, passedAt; verify skips only if fingerprint and commands both match the current state (bulk)
- Review-fix prompt: replace "the developer does verification in the morning" with the overnight verification stage (bulk)
- Docs: update yaawn-implement-plan and yaawn-verify-executed-plan SKILL.md, the glossary entry "Verification commands" plus a new "Overnight verification" term, and index.html (concept change, website ADR 0002) (bulk)
- Verification: vitest tests in the mirror at public boundaries — lib/yaawn-verification.ts, the lane's verify stage with fake sessions and commands, and verify.ts's skip/stop paths (bulk)
- Security (A05/A08): commands come only from the repo's .yaawn/yaawn-verification-commands.md, never from issue text, logs, or agent output; logs and verdicts are handed to fix sessions as data under the untrusted-data contract (bulk)
- Security (A01/A06): fix sessions get the working-tree rules (no commit/push/git-history commands); orchestrator fails closed if the commands file changes during a fix session (bulk)
- Security (A10): spawn errors, timeouts, and interruptions fail closed and are reported, never treated as a pass; timed-out commands are killed with their process group (bulk)
- Fix prompt: new asset assets/verify-fix-prompt.md (bulk)
- Docs (correction of the bulk docs entry): "Verification commands" and "Overnight run" live in yaawn's glossary packages/workflow/agents/yaawn-glossary.md (payload, synced to .yaawn/), which gets the new "Overnight verification" term too; the project glossary .yaawn/yaawn-project-glossary.md "Stage" entry gains the verify stage — create-plan writes no glossary now, the plan step does
- ADR: none — no decision passes all three gates (each is cheap to reverse inside the workflow scripts)
- Overnight verification record (refines the pass record): `.yaawn/plans/yaawn-<n>-verify-overnight.json` with outcome (passed/failed), failing command + log + cause (own/foreign) on failure, fingerprint, commands, finishedAt; verify skips on passed + match, stops with "relaunch /yaawn-implement-plan" on failed + match, runs live on mismatch or no record — a failed record must not block verify after the dev changed code by hand; live `step 1` deletes the record
- Fingerprint mechanism: `git add -A` into a temporary index (GIT_INDEX_FILE) excluding .yaawn/plans and .yaawn/metrics, then `git write-tree` — content-only, independent of HEAD, so the dev's commit keeps it equal; review-diff.ts treeSnapshot includes HEAD and is not reusable for this
- Relaunch mechanics: runInOrder keeps alreadyDone() for implement+review; a target that is alreadyDone but has no passed, matching overnight record runs only the verify stage
- Metrics report: packages/workflow/cli/src/metrics/names.ts gains a verify stage (`verify-fix-<i>` → "verification fix <i>") after fix, instead of falling into "other"; packages/workflow/yaawn/metrics/README.md and .yaawn/metrics/README.md list the new label — AC "fix session usage appears in the metrics report"
- Lane result: run-result.ts targetResult adds a `### Verification` block with one line per command (passed/failed/skipped + log) and, on failure, "failed in verification: <command> — <log>" plus "cause outside the issue" for foreign failures
- Plan review (self-check): new names used by the plan — `verify-stage.ts` / `verify-stage.test.ts` (new verify stage module in yaawn-implement-plan/scripts), `verifyFixSession` (new in session-specs.ts next to fixSession), `workingTreeFingerprint()` (new in lib/yaawn-verification.ts), and packages/workflow/cli/src/metrics/index.test.ts as the metrics test file — logged so the plan has no unlogged symbol
- Plan review (self-check): runtime artifacts and the read-only commands file are named in steps but are not files to change — correctly absent from Files to Change
