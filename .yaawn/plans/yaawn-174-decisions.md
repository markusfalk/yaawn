# Decisions: #174 — Overnight review checks each change from six perspectives the Developer can switch off

## Decisions

- Persona: Developer — the role that runs the overnight run and reads its review result; its goal is quality without compromise (from issue)
- Problem: Real problems slipped past the single general review — found later by hand in the product owner's own runs (from issue)
- Alternative: A separate review per perspective instead of a longer checklist in the one review — a review with one job digs deeper; the higher cost is accepted (from issue)
- Perspectives: Six: Correctness & robustness, Security & privacy, Maintainability & clean code, API & contract design, Performance & scalability, Accessibility — "Clean code & best practices" and "Maintainability & consistency" are merged because they would flag the same lines (from issue)
- Always on and on demand: The first three review every change; API & contract design, Performance & scalability, and Accessibility review only when the change has something they can judge — avoids reviews with nothing to say (from issue)
- On-demand control: On or off only, no "always" choice — keeps the settings simple (from issue)
- Plan check: The check against the implementation plan is part of Correctness & robustness and is switched off with it — one switch; the settings choice says so (from issue)
- Whole change: Each perspective reviews the whole change; a change is reviewed in parts only when it is too large for one review, and every part is told what the whole change does — judgement needs the whole picture; parts cut by size separate what belongs together (from issue)
- Personas: One reviewer persona per perspective; the general Reviewer persona is removed — one set of review mindsets everywhere (from issue)
- Reviews asked for in a session: The agent reviews in the perspectives that fit the request and never asks the Developer to choose — the general Reviewer is gone; the user never picks a persona (from issue)
- Verify persona: `/yaawn-verify` works in a new Verifier persona — the perspective personas review; verify proves the acceptance criteria (from issue)
- Settings: All six on by default; the Developer chooses in the setup wizard and the settings; every perspective can be switched off, and with all off no review runs and the result says so — the Developer decides what is relevant for the project (from issue)
- Settings reach: The choice steers the overnight run only; a review asked for in a session may use a switched-off perspective — the choice is about the overnight run's cost (from issue)
- Update: A project without a choice gets all six on and is told once where to switch them off — the review's cost rises with the update (from issue)
- Cost: No limit; the metrics report shows per perspective the tokens and time of its reviews and fixes, findings raised, findings applied versus rejected, and how often an on-demand perspective had nothing to judge, and per review cycle the findings raised — the Developer decides from the numbers which perspectives and how many cycles to keep (from issue)
- Failure: A perspective that cannot deliver a readable review fails the lane, and the to-unblock line names it — a missing review never passes silently (from issue)
- Duplicates: The same problem at the same place from two perspectives is one finding that names both — it is fixed once (from issue)
- Conflicts: A later perspective's finding that reverses an earlier perspective's fix is applied like any other finding; the order decides — simple rule; the last perspective in the order has the final word (from issue)
- Models: All perspectives use the review stage's agent, model, and thinking effort — a choice per perspective can be a later story (from issue)
- Custom perspectives: Out of scope: only the six shipped perspectives — own perspectives can be a later story (from issue)
- Remit (bulk): Each perspective reports only problems within its own subject — reports do not overlap by design (from issue)
- Parts named (bulk): The run result says when a change was reviewed in parts — the Developer sees how the review ran (from issue)
- Value type (bulk): Customer — makes the workflow more useful to its existing users (from issue)
- Rollout flag: flag: no — Settings are the switch: every perspective can be switched off in the settings, so a flag adds nothing (from issue)
- Review and fix alternate: Each perspective reviews, then its findings are fixed, blocking ones first, before the next perspective reviews — findings never point at code that has moved; later perspectives also review the earlier fixes; fix sessions stay small (from issue)
- Order: Correctness & robustness, Security & privacy, API & contract design, Performance & scalability, Accessibility, Maintainability & clean code — Correctness fixes change the most and are reviewed by all later perspectives; Maintainability cleans up what earlier fixes left behind, and the verify stage's tests guard its changes (from issue)
- Review cycles: The number of review cycles is a setting chosen in the setup wizard and the settings: default 1, any whole number from 1, no upper limit; each further cycle runs every switched-on perspective and its fixes again on the whole change — fixes get reviewed too; the Developer carries the cost (from issue)
- Early stop: The review ends as soon as a full cycle raises no finding; a perspective sits a cycle out when nothing changed since it last reviewed — no cost for cycles that cannot find anything new (from issue)
- Settled findings: A later cycle may raise a finding again that an earlier cycle already settled — every cycle reviews from scratch; known consequence: a finding the fix keeps rejecting, or two perspectives that disagree, repeat in every cycle, so such a run uses all configured cycles (from issue)
- Rollout strategy: ship directly — Settings are the switch: every perspective can be switched off in the settings, so a flag adds nothing (Rollout flag row: flag: no)
- Seam exploration: n/a — rollout strategy is ship directly, no feature flag

## Questions

- How does an on-demand perspective decide that a change has something it can judge? — owner: /yaawn-grill-design (from issue)
- How large is "too large for one review", and how is such a change cut into parts? — owner: /yaawn-grill-design (from issue)
- Do the perspectives review one after another or at the same time? — owner: /yaawn-grill-design (from issue) — answer: One after another: review and fix alternate per perspective, in the order of decision 26
- Which perspective applies the project's own instruction files, the clean-code rules, and the OWASP rules? — owner: /yaawn-grill-design (from issue)
- How are two findings recognised as the same problem? — owner: /yaawn-grill-design (from issue)
- Where and how is the Developer told once, after an update, that the review now runs six perspectives? — owner: /yaawn-grill-design (from issue)
- Which persona does the repair review (the check for weakened tests) use once the general Reviewer is gone? — owner: /yaawn-grill-design (from issue)
- How do the stage overview, the progress lines, and the repair budget treat review and fix now that they alternate per perspective and can repeat in cycles? — owner: /yaawn-grill-design (from issue)
- What happens when the settings hold an invalid number of review cycles? — owner: /yaawn-grill-design (from issue)

## Facts: Domain

Root for all paths below: `packages/workflow/` (+ repo-root `index.html`). S = `agents/skills/yaawn-implement/scripts/`.
- **Overnight orchestrator** — S`target-run.ts`: `runTarget` runs implement → summarize → (prototype: `lane.stages.skip(["review","fix","verify"], notRunReasons.prototype)`) → `reviewAndFix` (`reviewTarget` once, then `fixFindings`/`fixTarget` once) → verify; `alreadyDone` treats a target as done only when `reviewCounts(readReviewReport(n))` parses. `run()` reads settings once per lane via `readStageAgents()` + `readLaneTimeouts()` and builds the `SessionHandle` (S`session-specs.ts`).
- **Review/fix stages** — S`review-stage.ts` exports `reviewTarget(target, tail, handle): ReviewCounts|null` and `fixTarget(target, counts, tail, handle): boolean`. Review = `ReviewStage` over size chunks (S`review-diff.ts`: `changedFiles`, `packDiffChunks`, `toReviewChunks`, `reviewBase`), each chunk a read-only session (S`read-only-session.ts` `runReadOnlySession`), merged by S`review-report.ts` (`mergeReviewReports`, `writeReviewReport`, `reviewCounts`, `unresolvedFindings` reads the fix's `- **Action:** fixed|unresolved` line = applied/rejected signal). Fix = two passes blocking/non-blocking (`FixPass` in S`session-files.ts`), then `reviewStageRepairs` (S`repair-review.ts`). Both run inside S`repair-loop.ts` `runRepairLoop` + `freshRepairBudget` (`maxRepairSessions=10`).
- **Session specs & labels** — S`session-specs.ts` `reviewSession`/`reviewRetrySession`/`fixSession`/`fixRepairSession` (prompt from `assets/review-prompt.md`, `fix-prompt.md`, `repair-review-prompt.md`); labels/paths in S`session-files.ts`: `reviewSessionLabel(i)="review-<i>"`, `fixSessionLabel(pass)="fix-session-<pass>"`, `reviewReportPath`, `reviewChunkReportPath`, `stageOfSession` (regex table `sessionStages`). Labels are the only key the metrics report has to attribute a session.
- **Stages / markers / result** — S`stages.ts`: `STAGES` const (implement…verify), `stageMarker`/`parseStageMarker` (parent S`parallel.ts` parses lane stdout), `runResultLine`. S`stage-progress.ts`: `StageRecorder` (start/skip/stop/notStarted), `notRunReasons`, `stopNotes`. S`stage-overview.ts`: one row per Stage, review/fix rows read the merged review report. S`run-result.ts` `targetResult`/`reportFinalResult`. S`unblock.ts`: `Blocker`/`StuckPoint` (has `review-chunk` point — no perspective field yet) + `recordBlocker`; S`failure-causes.ts` To-unblock templates.
- **Stage agent/model/effort** — S`agent.ts`: `SessionKind` = the 5 stages, `sessionAgent/sessionModel/sessionEffort(kind)`, private `readSettings()` (raw JSON from main copy `.yaawn/yaawn-settings.json` via `settingsPath` in `agents/lib/yaawn-paths.ts`), `readLaneTimeouts()` = existing pattern for an int setting with fallback+WARN (`timeoutMinutes`). Perspectives use the `review` kind (decision 19).
- **Prompt filling** — S`prompts.ts` `buildPrompt(spec)`/`fillPlaceholders`; overnight review prompt reads no persona file today (axes: plan, clean-code skill + matching instructions, OWASP skill).
- **Personas** — `agents/personas/yaawn-{developer,product-owner,reviewer}.md`; picker table in `agents/instructions/yaawn-personas.instructions.md` (Reviewer for `/yaawn-verify` and "Reviewing code…"); `agents/skills/yaawn-verify/SKILL.md` Step 0 reads `yaawn-reviewer.md`. Lookup is by path in Markdown only (no code lookup). Install sync wipes `personas/yaawn-*` (`config/install-tasks.json` removeFirst), so deleting the Reviewer file removes it from projects.
- **Installer settings (CLI)** — `cli/src/config/agents.ts`: `ProjectSettings`, `SETTING_*` keys, `readProjectSettings` (allow-list), `write*Setting`, `orderedSettings`; header comment: "any other key is dropped on the next write" → new keys (perspectives, cycles) must be added to `ProjectSettings`/`allowListed`/`orderedSettings`. `cli/src/config/config.ts` `Config.previous*/save*` wrap them (`agentSettingsPath`). Exports via `cli/src/config/index.ts`.
- **Setup wizard** — sections in `config/wizard.json` (+ `messages`), kinds/validation in `cli/src/config/wizard.ts` (`KIND_MULTISELECT` is a singleton used by Languages; no number kind exists; `Prompts.input` has `validate`), build in `cli/src/wizard/build.ts` (`buildWizard`, `previousChoices`), result in `cli/src/wizard/wizard.ts` (`WizardResult`, `result(fallback)`), prompting `cli/src/wizard/prompts.ts`/`section.ts`; saved in `cli/src/cli/install.ts` `Installer.linkAndSave`; summary lines `cli/src/cli/install-report.ts` + `ui.installSummary({warnings,lines})` — natural place for a one-time update notice (no existing "notice/once/migration" mechanism in `cli/src`).
- **Metrics writer (lane)** — S`metrics.ts`: `RunMetric`/`LaneSession`/`LaneMetric`, `appendIssueRunMetric`, `writeLaneMetric`, `readLaneRecord`; sessions pushed by S`session-usage.ts` `recordUsage` (label, usage, peakContext, durationMs, agent); line appended by S`lane-metric.ts` `recordRunMetric`. No finding counts or perspective/cycle fields today. Format doc: `yaawn/metrics/README.md`.
- **Metrics report (CLI)** — `cli/src/metrics/`: `log-reader.ts` (`LoggedRun`, `LoggedSession`, lenient parse, `LANE_STAGES`), `names.ts` (`sessionNameOf` regexes `review-(\d+)`, fixed `fix-session-*` labels), `issue-details.ts` (`STAGE_ORDER`, `STAGE_OF` session-kind→stage), `report.ts` `buildReport`, `render.ts`/`issue-details-render.ts`/`aggregates*.ts`, entry `index.ts` `runMetrics` (gets `settingsPathOf`); message keys `metricsSession*`/`metricsStage*` in `config/wizard.json`. Note: `reviewRounds` on `pr` outcome lines = PR review rounds, unrelated.
- **Cross-domain needs** — (1) overnight (S`agent.ts`/target-run) must read new perspectives+cycles keys from the same settings file the CLI writes (two independent parsers: CLI `agents.ts`, lane `agent.ts`; verify has a third, `agents/skills/yaawn-verify/scripts/settings.ts`). (2) The ordered perspective list is needed by installer/wizard, orchestrator, and metrics report: existing shared-data precedent is JSON in `agents/lib/` read by CLI via `Config` (`AGENT_LIB_DIR`, e.g. `yaawn-model-defaults.json`) and by scripts via `new URL("../../../lib/…", import.meta.url)`; `agents/lib/yaawn-agents.ts` is imported by CLI tests. (3) Metrics report needs new session labels and/or new run-line fields (per-perspective findings, applied/rejected, nothing-to-judge, per-cycle findings) → touch S`metrics.ts`, S`session-files.ts` labels, CLI `log-reader.ts`/`names.ts`/`issue-details.ts`, README. (4) Personas referenced by docs: `README.md` l.175, `agents/yaawn-glossary.md` "Agent persona", `index.html` `#skill-yaawn-reviewer`, l.1767, stage/model text ~l.959-1051, settings ~l.2637-2726, implement SKILL.md "Review"/"Fix" bullets l.61-88.
- **Guarding tests** — S`target-run.test.ts`, `review-report.test.ts`, `review-diff.test.ts`, `stage-overview.test.ts`, `run-result.test.ts`, `metrics.test.ts`, `prompts.test.ts`, `agent.test.ts`, `repair-review.test.ts`, `stages.test.ts`; CLI `config/config.test.ts`, `wizard/*.test.ts`, `cli/run-install.test.ts`, `cli/run-metrics*.test.ts`, `metrics/index.test.ts`, `sync/sync.test.ts`, `sync/payload.test.ts`.
<!-- end Domain -->

## Decisions

- Rule sets (issue question 4): one owner each — OWASP rules → Security & privacy; clean-code rules and all of the project's instruction files → Maintainability & clean code; implementation plan and acceptance criteria → Correctness & robustness; switching Maintainability off also switches off the check against the instruction files — every rule set is read by one perspective only, nothing is paid for twice
- Session review without a named subject: the agent picks the one or two perspectives that fit the change best; a request that names a subject uses only the fitting one(s); never asks the Developer — user's choice: cheapest in a session
- Empty cycle: when a cycle raised findings but the fix rejected all of them and nothing changed, the review ends without starting an empty cycle; the run result names a third ending "nothing changed since the last review, N findings rejected" next to "clean" and "at the configured number" — "clean" must not hide rejected findings; adds to the acceptance criterion about the run result (see Questions)
- Payload location: personas, skills, instructions, lib and shared docs are edited only in `packages/workflow/agents/`, then `npm run sync:self` — settled by yaawn-0001-agent-payload-is-maintained-in-two-copies.adr.md (from ADR)
- Website: this issue changes concepts (personas, review stage, settings), so `index.html` goes into the plan's Files to Change — settled by yaawn-0002-create-plan-keeps-the-website-in-sync.adr.md (from ADR)
- Wizard config: the new wizard questions and every user-facing message are data in `packages/workflow/config/wizard.json`, validated strictly on load — settled by yaawn-0002-installer-config-is-json-read-at-runtime.adr.md (from ADR)
- No migration: a project without the new settings gets defaults at read time; no migration code for older settings files — settled by yaawn-0003-no-backwards-compatibility-or-migration-until-1-0-0.adr.md (from ADR)
- Terminal only: the wizard questions and the one-time update notice appear only in the interactive installer; no flags, no headless path — settled by yaawn-0001-terminal-input-only-from-interactive-installer.adr.md (from ADR)
- Entry point: the perspectives get no user-facing skill of their own; they run under the hood of the overnight run and of session reviews — settled by yaawn-0001-the-plan-skill-is-the-only-contact-point.adr.md (from ADR)

## Questions

- The acceptance criterion "it says how many cycles ran and whether the review ended clean or at the configured number" gets a third ending: "nothing changed since the last review, N findings rejected" — owner: product owner — answer: yes, decided in the design grill

## Facts: Review mechanics

State of the worktree today. Path prefixes: `P/` = `packages/workflow/`, `S/` = `P/agents/skills/yaawn-implement/scripts/`, `A/` = `P/agents/skills/yaawn-implement/assets/`, `C/` = `P/cli/src/`.

1. **Orchestrator**
- Entry `S/overnight.ts` (`main`: `questions|preflight|run|lane`). Launcher `S/parallel.ts` (`startLaneProcess`) spawns one `npx tsx <worktree>/.yaawn/skills/yaawn-implement/scripts/overnight.ts lane <issue>` per lane; the lane runs `run` → `runInOrder` → `runTarget` (`S/target-run.ts:135-191`): `implementTarget` → `summarizeTarget` (`S/implement-stage.ts`) → `reviewAndFix` = `reviewTarget` once, then `fixFindings` → `fixTarget` (both in `S/review-stage.ts`) → `runVerify` → `verifyTarget` (`S/verify-stage.ts`).
- Stage list: `STAGES = ["implement","summarize","review","fix","verify"] as const`, `type Stage` (`S/stages.ts:3-11`). Same five names are repeated in: `SessionKind`/`sessionKinds` (`S/agent.ts:18,403` — the keys of settings `agents`/`models`/`effort`), `MODEL_STAGES` (`C/config/agents.ts:53`), `LANE_STAGES` (`C/metrics/log-reader.ts:21`), `STAGE_ORDER` (`C/metrics/issue-details.ts:25`), and per agent × stage in `P/agents/lib/yaawn-model-defaults.json` and `yaawn-effort-defaults.json`.
- A session is a `SessionSpec` (`S/session-specs.ts:78`: agent, target, promptPath, kind, nameSuffix, label, transcriptPath, usagePath, placeholders, repair?, retryReason?, rerunOf?), one builder per kind in that file (`reviewSession`, `reviewRetrySession`, `fixSession`, `fixRepairSession`, `repairReviewSession`, …). Spawn: `runSession` → `runSessionOnce` → `startSession` (`S/sessions.ts:225,343,94`) → `agentCli(spec.agent, …)` (`S/agent.ts:586`) → `spawn(binary, args)`, argument array, no shell, cwd = lane worktree, one session at a time.
- Prompt: `buildPrompt(spec)` (`S/prompts.ts:137`) reads the asset at `spec.promptPath`, `fillPlaceholders` (`<target>` first, then the spec's placeholders), then appends `A/repair-block.md` (repair sessions) or a "Why this chunk runs again" section (read-only reruns). Assets: `session-prompt.md`, `summarize-prompt.md`, `review-prompt.md`, `fix-prompt.md`, `verify-fix-prompt.md`, `conflict-prompt.md`, `repair-review-prompt.md`, `repair-block.md`.
- Agent, model and effort are read at every session start and keyed by `SessionKind` only: `sessionAgent(kind)`, `sessionModel(agent, kind)`, `sessionEffort(agent, kind)` (`S/agent.ts:438,377,394`).

2. **Review stage today**
- `reviewTarget` (`S/review-stage.ts:238`): `removeStaleReviewReports` → `reviewBaseOf(handle)` (`S/main-sync.ts:50`; `reviewBase` in `S/review-diff.ts:207` = `git merge-base HEAD <fetched main>`, else `HEAD`) → `changedFiles(base)` (`git diff <base> --name-only -z`, `git ls-files --others --exclude-standard -z`, `git diff <base> --numstat -z`, all outside `.yaawn/plans` and `.yaawn/metrics`; a file name outside `[A-Za-z0-9._@+/-]` throws and fails the review) → `packDiffChunks` → `toReviewChunks`.
- Threshold: `defaultReviewChunkBytes = 100 * 1024` (`S/review-diff.ts:29`), hard-coded, no setting; `packDiffChunks(files, limitBytes = default)` has the parameter, the only caller (`S/review-stage.ts:246`) passes none. Unit = estimated bytes: tracked file = changed lines × `estimatedBytesPerDiffLine` (100), binary = size on disk, untracked = size on disk, file without numstat entry = 0. Cut = greedy next-fit over whole files sorted by path; a file above the limit is a chunk of its own; no file is ever split. No changed files → `emptyReviewReport` is written without a session.
- One session per chunk, one after another (`ReviewStage.runEveryChunk`), each under `runReadOnlySession` (`S/read-only-session.ts:78`): tree snapshot before/after; a changed tree is restored and the report dropped ("untrusted"), a moved HEAD is "unrecoverable" and fails the stage.
- Session input = `A/review-prompt.md` with `reviewPlaceholders` (`S/session-specs.ts:240`): `<target>`, `<chunk-files>`, `<chunk-report>`, `<chunk-index>`, `<chunk-count>`, `<review-base>`. The prompt names three axes and their files: (1) plan `.yaawn/plans/yaawn-<target>-llm-plan.md`, (2) `.yaawn/skills/yaawn-clean-code/SKILL.md` plus every `.agents/instructions/*.instructions.md` and `.yaawn/instructions/*.instructions.md` whose `applyTo` matches a changed file, (3) `.yaawn/skills/yaawn-owasp-security/SKILL.md`. Acceptance criteria are explicitly no axis. The session reviews only its chunk's files; it gets neither the summarize output (`yaawn-<target>-summary.md`) nor any text on what the whole change does.
- Persona: none is handed over. No asset and no script under yaawn-implement names a persona file; the prompt only says "You are the reviewer, not the implementer". `P/agents/skills/yaawn-implement/SKILL.md:21` (Step 0) puts the launching agent in the Developer persona "for this skill and every session it launches" — that text never reaches a session prompt.

3. **Findings**
- Format: markdown, written by the session to `.yaawn/plans/yaawn-<t>-review-<chunk>.md` (`reviewChunkReportPath`, `S/session-files.ts:63`), specified in `A/review-prompt.md:54-96`: `## Verdict` with one `blocking: N` and one `findings: N` line plus free assessment text; `## Findings` with `### N. <title>` and the bullets `- **Severity:** blocking|non-blocking`, `- **Location:** file:line`, `- **What is wrong:**`, `- **Suggested change:**`; `No findings.` when empty.
- Parsing (`S/review-report.ts`): `parseChunkReport` = `reviewCounts` (exactly one line per count, findings ≥ blocking) + `parseFindings` (heading `^### \d+\.`, every finding needs a Severity line) + counts must equal the findings listed. Code keeps only `title`, `body` (opaque text) and `blocking`; Location, What is wrong and Suggested change are never parsed. Read through `readSessionFile` (`S/session-files.ts:368`): no symlink, cap `maxSessionFileBytes` = 256 KB.
- Unreadable: `ReviewStage` is a `RepairStage` (`S/review-stage.ts:83`); `chunkReportProblem` names the reason; readable chunk reports are kept and the first unreadable chunk reruns as `review-<i> retry <r>` (`reviewRetrySession`, reason appended, no repair block); progress = more readable chunk reports. Give-up → tail `review failed: chunk i of n has no readable report after …`, blocker `{kind:"gave-up", at:{kind:"review-chunk",chunk,count}}` → To-unblock "review chunk i of n has no readable report — check the review agent's output in the session log, then relaunch the lane" (`S/unblock.ts`, `gaveUpTexts["no-report"]` in `S/failure-causes.ts`); `reviewTarget` returns null → stage note `stopped: the review wrote no valid report` (`S/stage-progress.ts:25`).
- Merge: `mergeReviewReports` (`S/review-report.ts:286`) → `.yaawn/plans/yaawn-<t>-review.md` (`reviewReportPath`): counts summed, blocking findings first, renumbered across chunks, assessment "Reviewed in N chunk(s), split by diff size." plus one line per chunk; merged report over 256 KB throws. De-duplication: none.

4. **Fix stage today**
- `fixFindings` (`S/target-run.ts:180-191`) skips the stage (`not run — no findings`) when `counts.findings === 0`. `FixStage.attempt` (`S/review-stage.ts:303-337`): a blocking pass session when `blocking > 0`, then a non-blocking pass session when `findings > blocking`; `fixSession(target, pass)` → `A/fix-prompt.md` with `<fix-pass>` and `<other-fix-pass>`; labels `fix-session-blocking`, `fix-session-non-blocking`. The session reads the merged review report, the progress log and the llm-plan, and loads the OWASP skill as a lens.
- The first fix session appends every finding to the progress log's `## Steps` as `- [ ] Fix N — blocking|non-blocking — <title> (file:line)`, numbered from 1, blocking first; the prompt says existing fix-steps are never appended again. The run checks only the checkboxes: `firstOpenFix(log, required)` wants Fix 1..N checked (N = blocking, then findings) and `hasUncheckedBlockingFix` (`S/progress-log.ts:78-111`). Fix numbering, the one review report and `removeStaleReviewReports` are per target: nothing models a second review or fix round.
- Applied vs rejected is written by the session only: progress log `- [x] Fix N — <title> — <what changed>` or `… — not applied — <reason>`; review report, per finding, `- **Action:** fixed — …` or `- **Action:** unresolved — <reason>`. Code reads only the Action line (`unresolvedFindings`, `S/review-report.ts:97`; no Action line = unresolved) for the stage rows. No applied/rejected count is stored anywhere else.
- Unchecked fix-steps → repair session `fix-session-<pass> retry <r>` with the repair block under the repair guard (`runGuardedRepair`), main merged before repairs (`BehindMainCheck`); after the loop `reviewStageRepairs(target, "fix", …)`.

5. **Repair review** — `S/repair-review.ts` (`reviewStageRepairs`, `RepairReviewRun`, `parseRepairReviewReport`), prompt `A/repair-review-prompt.md`, builder `repairReviewSession` (`S/session-specs.ts:490`), label `<stage>-repair-review`, only for `fix` and `verify` (`RepairReviewStage`, `S/session-files.ts:153`). After a fix or verify stage whose repair or conflict sessions saved diffs (`yaawn-<t>-<stage>-repair-<n>.diff`, sha256-checked), one read-only session reads only those diffs and answers one question: did a repair weaken a test. Report `yaawn-<t>-<stage>-repair-review.md`: `weakened: N` and a `**Test file:**` line per finding. Weakened → lane fails (`weakened-test` blocker); unreadable → rerun with the reason, spending the stage's own repair budget. It runs on the fix or verify stage's agent and model (`sessionAgent(stage)`, kind = stage), not the review stage's. Persona: none; the prompt says "You are the reviewer, not the implementer".

6. **Stage markers, progress lines, stage overview, budget**
- Marker: `startStage` (`S/target-run.ts:108`) → `announceStage` prints `yaawn-stage: <laneIssue> <stage>` (`S/sessions.ts:483`, `stageMarker` in `S/stages.ts:28`), once per stage start. Parent: `watchStages` (`S/parallel.ts:94`) accepts only an exact marker of a `STAGES` name (`parseStageMarker`), sets `run.stage`, prints `#<issue> <stage>` and rewrites the live result `#<issue> running — stage <stage>` (`saveRunningResult`, `S/lane-results.ts:162`). Stopped: `#<issue> stopped in <stage>`; run line `run result: … stopped (#51 in review)` (`runResultLine`, `S/stages.ts:63`).
- State model: `StageRecorder` (`S/stage-progress.ts:42`) with `StageProgress = Map<Stage, StageStatus>` — one entry per stage name, so a stage started twice overwrites its entry; `StageStatus = {ran:true, outcome:"unresolved"|"passed"|"failed", note?} | {ran:false, reason}`; methods `start`, `notStarted`, `skip(stages, reason)`, `stop(note)`, `finish(succeeded)` (the stage it stopped in = failed, earlier = passed, later = `not run — lane failed in <stage>`). Reasons and notes are fixed strings (`notRunReasons`, `stopNotes`).
- `## Stages` table: `stageOverview` / `stageRows` / `stageTable` (`S/stage-overview.ts`), one row per `STAGES` entry, appended by `targetResult` (`S/run-result.ts:170`). Row text = recorder outcome + artifact: review row `reviewState` ("no findings" | "N finding(s), M blocking; all fixed" | "…; unresolved: <title> (<note>)"), fix row `fixState` ("all fixed" | "N unresolved") — both read the one merged review report; a passed stage with a missing or malformed artifact reads `unreadable — review report missing or malformed`; a stage never recorded reads `unresolved`. `--debug` adds a tokens-and-time column via `stageOfSession(label)` (`S/session-files.ts:347`). A lane without a result file: `failedLaneResult` (`S/lane-results.ts:99`).
- Budget (`S/repair-loop.ts`): `maxRepairSessions = 10`, `maxRepairsWithoutProgress = 2`, `RepairBudget {repairs, withoutProgress}`, `runRepairLoop(stage, budget = freshRepairBudget())`. One fresh budget per stage call, in memory only: review `S/review-stage.ts:222`, fix `:476` (shared with its repair review), verify `S/verify-stage.ts:411`, implement `S/implement-stage.ts:248`.

7. **Prototype** — `S/target-run.ts:145-150`: after summarize, `if (isPrototype(target.labels)) { lane.stages.skip(["review","fix","verify"], notRunReasons.prototype); return true; }` (reason text "prototypes skip review, fix, and verify"); `isPrototype` in `P/agents/lib/yaawn-worktree-names.ts:29`. Also `alreadyDone` (`S/target-run.ts:197`: a prototype is done without a review report; every other target needs a parseable `yaawn-<t>-review.md`) and `verificationPending` (`S/verify-stage.ts:120`).

8. **Settings**
- File `.yaawn/yaawn-settings.json` (`settingsPath`, `P/agents/lib/yaawn-paths.ts:5`; name from `settingsFileName` in `P/config/settings.json`), one JSON object, gitignored (`P/yaawn/gitignore`), so only the main copy has it: lanes read the main copy's file (`readSettings`, `S/agent.ts:105`, via `mainCopy()`).
- Installer side: type `ProjectSettings` (`C/config/agents.ts:82`) with `agents`, `verificationOpensPullRequest`, `contextLimitTokens`, `verifyCommandTimeoutMinutes`, `sessionTimeoutMinutes`, `models`, `effort`; reader `readProjectSettings` → `allowListed` drops invalid values silently; every write goes through `writeProjectSettings` / `orderedSettings`, which keep only these keys — a key not added there is deleted by the installer's next write.
- Overnight run side (own untyped reader, `ownValue` on the parsed JSON, `S/agent.ts`): `agents.<stage>` (`sessionAgent`, `readStageAgents`), `models.<stage>` (`sessionModel`), `effort.<stage>.default` and `effort.<stage>.models.<model>` (`sessionEffort`), `verifyCommandTimeoutMinutes`, `sessionTimeoutMinutes` (`readLaneTimeouts`). `contextLimitTokens` is read only by the metrics report, `verificationOpensPullRequest` only by `/yaawn-verify` (`P/agents/skills/yaawn-verify/scripts/settings.ts`).
- Invalid values, three patterns today: (a) fallback + one warning — `sessionTimeoutMinutes: "abc"` → `readLaneTimeouts` (`S/agent.ts:657-687`) uses 120 and the lane prints `WARN sessionTimeoutMinutes in .yaawn/yaawn-settings.json is not a whole number of minutes from 1 to 35791 (got "abc") — using the default of 120 min` (`S/target-run.ts:408`); (b) fail closed before any session — missing or unknown `agents.review` → `readStageAgents` → `.yaawn/yaawn-settings.json: unknown agent "x" for the review stage (expected one of: …) — re-run the setup (npx @yaawn/workflow)`; (c) fail closed in the CLI — bad `contextLimitTokens` → `readContextLimitSetting` throws `ValidationError` → one stderr line (`metricsLimitInvalid`), exit 1 (`C/metrics/index.ts:194`). Model and effort strings are never validated.

9. **Setup wizard / installer**
- Library `@clack/prompts` 1.8.1 (`P/package.json`). Sections and all texts are data in `P/config/wizard.json`, decoded and validated in `C/config/wizard.ts`, built by `buildWizard` (`C/wizard/build.ts:88`), asked by `PromptSession.ask` (`C/wizard/prompts.ts:244`), state in `Section` (`C/wizard/section.ts`), result `WizardResult` (`C/wizard/wizard.ts:26`), saved in `Installer.linkAndSave` (`C/cli/install.ts:206`) via `config.save*` → `write*Setting` (`C/config/agents.ts`). Nothing is written before the wizard completes.
- Kinds: `text-list`, `multiselect`, `single-select`, `projects-list`, `roles-list`, `agents-multiselect`, `stage-choices`. A multi-select is asked by `askCheckbox` → `Prompts.checkbox` → clack `multiselect` with `initialValues` from `option.selected`. Both existing multi-select kinds are taken and are `SINGLETON_KINDS`: `multiselect` is the languages section (options injected from detected languages; `options` in wizard.json are rejected for it; `Wizard.multiselect()` returns the one section) and `agents-multiselect` accepts only agent values. A perspectives multi-select needs a new kind or a generalised one.
- Number question: no kind exists. Building block: `Prompts.input({message, default, validate})` → clack `text` (default shown as placeholder and returned on an empty answer; `validate` returns true or an error text shown in the prompt and asked again) — used today by `askModel` / `askStageEffort`, without validation.
- Default without a stored choice: `newSingleSelect` → `section.setSelected([...previous, spec.default])` (saved value, else the `default` in wizard.json); saved values come from `config.previous*`; a missing section falls back to `WizardFallback`. Every run asks every section again — there is no "ask only the new questions" path.
- First setup vs update: `Dispatcher.dispatch` (`C/cli/run.ts:187`) → `Uninstaller.findInstalled()` (`C/cli/uninstall.ts:60`): any yaawn agent link or shipped yaawn file in the project = installed → mode menu `chooseMode` (install / update, or uninstall); else the install starts directly. No package version is stored in the project.
- Tell once after an update: no mechanism exists — no release notice, no "what's new", no seen marker. The install ends with `ui.installSummary({warnings, lines, outroValues, failure?})` (`C/display/renderer.ts:113`): `warnings` print on every run, `outro` is a static text. A marker in the settings file would be per machine (gitignored). index.html has a hand-written changelog section.

10. **Metrics**
- Log `.yaawn/metrics/runs/yaawn-<issue>.jsonl` in the lane's worktree, one JSON line per lane when it ends: `recordRunMetric` (`S/lane-metric.ts:48`) → `appendIssueRunMetric` (`S/metrics.ts:489`). Type `RunMetric` (`S/metrics.ts:82`): `timestamp, issue, step:"implement", state, cause?, stage?, stageAgent?, agent, debug, prototype, worktree, branch, durationMs?, sessions[]`.
- Session entry `LaneSession` (`S/metrics.ts:56`): `session` (the label), `usage` (`{mainAgent, subagents}` | `{allAgents}` | null), `peakContext`, `durationMs?`, `agent?`. No stage field per session and no findings count anywhere: the stage is derived from the label. A label must match `sessionLabelPattern` `^[A-Za-z0-9._-]{1,100}(?: retry [1-9]\d{0,2})?$` (`S/metrics.ts:335`), else the lane's sessions are dropped. Labels today: `overnight-session-<i>`, `summarize`, `review-<chunk>`, `fix-session-blocking`, `fix-session-non-blocking`, `verify-fix-<i>`, `<stage>-conflict-<i>`, `<stage>-repair-review`, each optionally + ` retry <n>`. Collected by `recordUsage` (`S/session-usage.ts:54`) into `handle.usage`, written after every session to `.yaawn/plans/yaawn-<issue>-overnight-metrics.json`.
- Label → stage is mapped in four places: `sessionStages` / `stageOfSession` (`S/session-files.ts:329-354`), `sessionNameOf` and the `SessionName` kinds (`C/metrics/names.ts:55-113`; `review-(\d+)` → "review {round}"), `STAGE_OF` (`C/metrics/issue-details.ts:358`), `SESSION_STAGES` / `STAGE_PREFIXED_LABELS` (`C/metrics/failures.ts:88-107`). An unknown label lands in stage "other".
- Report (`npx @yaawn/workflow metrics`, `runMetrics` in `C/metrics/index.ts`): reader `C/metrics/log-reader.ts`; trend view, run statistics and limit check built in `C/metrics/report.ts` (`buildReport`) and rendered in `C/metrics/render.ts` (`renderReport`, `renderTrendLine`, `renderStatistics`, `renderLimitCheck`); failure causes and agent shares `C/metrics/failures.ts` + `failures-render.ts`; aggregates `C/metrics/aggregates.ts` + `aggregates-render.ts`; issue details `C/metrics/issue-details.ts` (`issueDetailsOf`: implement step → stages → session rows merged by label over all runs) + `issue-details-render.ts`; picker `C/metrics/issue-picker.ts`; texts `messages.metrics*` in `P/config/wizard.json`; format doc `P/yaawn/metrics/README.md`.
- Where per-perspective numbers attach: tokens and time can ride on the session label alone (perspective and cycle in the label → new `SessionName` kind → rows in the issue details). Findings raised, applied vs rejected, "nothing to judge" and findings per cycle have no carrier today: they need new fields on the lane metric (`LaneMetric` / `RunMetric` and their validation in `S/metrics.ts`, reader in `C/metrics/log-reader.ts`).

11. **Reviewer persona references** (payload and repo root; the `.yaawn/` copies follow by sync)
- `P/agents/personas/yaawn-reviewer.md` — the file (16 lines: Mindset, Avoid).
- `P/agents/instructions/yaawn-personas.instructions.md:16` (`/yaawn-verify` → Reviewer) and `:23` (reviews and audits → Reviewer).
- `P/agents/skills/yaawn-verify/SKILL.md:31` — Step 0 reads `.yaawn/personas/yaawn-reviewer.md`.
- `P/agents/yaawn-glossary.md:155` and `P/README.md:175` — "Developer (default), Reviewer, and/or Product Owner".
- `index.html:1602-1610` (card `skill-yaawn-reviewer`), `:1767` (text of the personas instruction card), `:3237` (old changelog entry "3 personas"); `:982` "the reviewer differs from the implementer" is about the review model, not the persona.
- Not referenced: orchestrator prompts and scripts (no persona at all); installer file lists (`P/config/install-tasks.json` has the glob `personas/yaawn-*` in `removeFirst`, so a removed persona file disappears from a project on its next update); tests (none names `yaawn-reviewer`; `C/sync/sync.test.ts:541-562` uses `yaawn-developer.md`).

12. **Tests** — `S/`: `stages.test.ts`, `target-run.test.ts`, `review-diff.test.ts`, `review-report.test.ts`, `repair-review.test.ts`, `repair-loop.test.ts`, `repair-guard.test.ts`, `prompts.test.ts`, `sessions.test.ts`, `session-files.test.ts`, `session-usage.test.ts`, `stage-overview.test.ts`, `run-result.test.ts`, `unblock.test.ts`, `failure-causes.test.ts`, `progress-log.test.ts`, `agent.test.ts`, `metrics.test.ts`, `lane-metric.test.ts`, `parallel.test.ts`, `verify-stage.test.ts`, `usage.test.ts`. `C/`: `config/config.test.ts`, `wizard/wizard.test.ts`, `wizard/section.test.ts`, `wizard/prompts.test.ts`, `cli/run-install.test.ts`, `cli/run.test.ts`, `cli/run-metrics.test.ts`, `cli/run-metrics-report.test.ts`, `cli/run-metrics-limit.test.ts`, `cli/run-metrics-picker.test.ts`, `metrics/index.test.ts`, `metrics/failure-causes.test.ts`, `sync/sync.test.ts`, `sync/payload.test.ts` (payload links must exist once installed). `P/agents/skills/yaawn-verify/scripts/settings.test.ts`. Repo root: `scripts/sync-self.test.ts` (`.yaawn/` copy byte-identical to the payload).

<!-- end Review mechanics -->

## Decisions

- Domain — shared perspective list: one JSON data file in `packages/workflow/agents/lib/` (id, order, always-on or on-demand, persona file), read by the overnight scripts, the installer, and the metrics report; the wizard's labels and hints stay in `config/wizard.json`, and a test checks its option ids against the list — existing way to share data between the three (precedent `yaawn-model-defaults.json`); one source, no copies
- Settings shape: `"reviewPerspectives": { "<id>": true|false, … }` and `"reviewCycles": <whole number>` in `.yaawn/yaawn-settings.json`; a missing key or a missing id counts as on, a missing `reviewCycles` as 1 — mirrors the per-stage maps (agents, models) and shows every switch when editing by hand
- Invalid settings value (issue question 9): default plus one warning, as the timeout settings do today — an invalid `reviewCycles` runs 1 cycle, an invalid perspective entry (unknown id, wrong type) counts as switched on, and the run prints one warning naming key and value; the wizard accepts only whole numbers from 1 — a typo never silently switches a review off and never stops a night's run

## Decisions

- On-demand applicability (issue question 1): the perspective decides itself — its review session first checks whether the change contains anything in its subject (its persona file says what counts) and otherwise reports "nothing to judge" and stops; when in doubt it reviews; the three always-on perspectives never get that choice — no extra session, no rules tied to a tech stack
- Duplicates (issue question 5): the reviewer marks it — each review session gets the findings already in the report and marks its finding "same as #N" when it is the same problem at the same place; the run checks that #N exists and merges into one finding that names both perspectives and is handed to the fix again — works when two reviewers name slightly different lines; a mark with an unknown number is kept as a new finding
- Update notice (issue question 6): a note right above the perspectives question in the installer, shown when the project is already installed and has no saved perspective choice; it says the overnight review now runs six perspectives one after another, that this costs more tokens, and that they are switched off here or in `.yaawn/yaawn-settings.json`; the run saves the choice, so the note never shows again; no marker file — the wizard asks every question on every run anyway
- Repair review persona (issue question 7): the Verifier persona — it guards the proof the verify step relies on; every judging session of the run then has a persona
- Stage overview and progress lines (issue question 8): review and fix stay two stages and two rows that sum up all perspectives and cycles; a new perspective table in the result block lists every perspective with its state per cycle (reviewed with findings, applied, rejected / nothing to judge / sat out / switched off) plus one line with the cycles run, the ending, and "reviewed in N parts"; progress lines name perspective and cycle, e.g. "#174 review — Security & privacy (cycle 1 of 2)" — the overview stays short, the detail has its own table
- Repair budget (issue question 8): a fresh budget per turn — every perspective's review and every perspective's fix gets its own give-up budget (2 without progress, 10 in total), as each stage call does today — a stubborn perspective cannot use up the retries of the ones after it
- Plan check (supersedes the "plan and acceptance criteria" wording of the Rule sets decision only in its reason): Correctness & robustness checks that the change follows the implementation plan and judges the change against every acceptance criterion directly, mapped test or not — user's choice after the fact that `/yaawn-verify` only checks that each criterion has a mapped test or a manual check and never judges whether the test proves it; goes beyond the story's "also checks that the change follows the implementation plan" (see Questions); switching Correctness off switches off both checks
- Parts (issue question 2): today's limit and cut stay — 100 KB estimate (about 1,000 changed lines), whole files only, packed in path order; a change within the limit is reviewed by one session per perspective; a larger change is reviewed in parts plus a whole-change pass: each part session gets the summary's gist line and the list of all changed files with their part, and reports its findings plus a short digest (what its part does, what it expects from the rest); then one whole-change session of the same perspective reads all digests and findings, not the diffs, judges what only shows across parts, may open single files, and adds its findings — the whole change is judged and no session exceeds the context limit; run by the overnight run's own sessions, not agent subagents, so it works with every agent and every session is measured, retried, and guarded as today
- Relaunch: continue where it stopped — the run stores the review's position in the issue's worktree; a relaunch keeps the cycle count and continues at the first perspective turn that is not finished; a lane that failed in verify still reruns only verify — user's choice: saves the cost of the finished turns after a late failure
- Subjects: the six persona files are written from this map — Correctness & robustness (always): wrong or missing behaviour, edge cases, error handling, races, data loss, missing tests for changed behaviour, the plan, the acceptance criteria; Security & privacy (always): OWASP Top 10, secrets, personal data, access checks, unsafe input handling, risky dependencies; API & contract design (on demand): public interfaces (HTTP, CLI, exported code, config and file formats, database schema, events) with naming, breaking changes, error contracts — has something when the change adds or changes one; Performance & scalability (on demand): needless work, slow queries, blocking calls, memory, behaviour under growing data or load — has something when the change adds or changes code that runs per item, per request, or on a hot path; Accessibility (on demand): what people perceive and operate (markup, keyboard use, contrast, labels, motion, terminal output) — has something when the change adds or changes user-facing output or controls; Maintainability & clean code (always): naming, structure, duplication, complexity, dead code, test readability, the project's instruction files — border rules: an error path that leaks data or fails open belongs to Security, every other error handling to Correctness; a missing test belongs to Correctness, a hard-to-read test to Maintainability
- Acceptance criteria source: Correctness & robustness reads the criteria, labelled `AC-<n>`, from the plan file `.yaawn/plans/yaawn-<target>-llm-plan.md`, which the run already writes — no GitHub call in a review session
- Review size guard: none — as decided in the issue (no cost limit); data: dytab never had a review above 6 parts in 12 reviewed lanes, yaawn had two outliers in 31 (17 and 66 parts); the run result names the parts and the metrics report the cost; a stop for oversized reviews can become its own story
- Part size evidence: the limit stays at the 100 KB estimate — reviews of small single-part changes peak almost as high as parts at the limit (dytab 103k vs 115k tokens, yaawn 75k vs 76k), so smaller parts would not lower the peak; each perspective session reads one rule set where today's review reads three
- ADR: none written — the user declined both candidates (parts plus whole-change pass by the run's own sessions; review and fix alternate per perspective in a fixed order)
- Review report layout (bulk): one report for the whole review; a finding keeps its number through all perspectives and cycles; two sections, blocking findings first, then non-blocking; every finding names its perspective(s), cycle, location, what is wrong, the suggested change, and what the fix did; a merged duplicate takes the higher severity — one place to read, numbers stay valid for the fix-steps
- Metrics view (bulk): a new "Review perspectives" view in the main metrics report, summed over all logged runs — one row per perspective (tokens, time, blocking and non-blocking findings, applied, rejected, nothing to judge) and one row per cycle number (findings raised); the issue details list each perspective's sessions; runs logged before this change show no perspective numbers — the Developer compares perspectives across runs
- To-unblock wording (bulk): "To unblock: the <perspective name> review (cycle <c>, part <i> of <n>) has no readable report — check the review agent's output in the session log, then relaunch the lane"; the whole-change pass reads "whole-change pass" where the part is named — names the perspective, as the issue requires
- Fix per perspective (bulk): per perspective one session fixes its blocking findings, a second its non-blocking ones, as today; the check for weakened tests runs after each perspective's fix that needed repair sessions — a weakened test fails the lane early
- Nothing changed at all (bulk): when the issue's change holds no changed file, no perspective session runs and the run result says "nothing to review" — as today's empty report without a session
- Relaunch details (bulk): a relaunch uses the settings as they are then — a perspective switched off meanwhile is skipped, a lower cycle number ends the review; a lane whose review finished before this update has no stored position and is reviewed again with the perspectives — no migration code
- Wizard questions (bulk): the two new questions come right after the questions about the overnight stages; the Correctness choice says switching it off also switches off the check against the plan and the acceptance criteria; the Maintainability choice says the same for the project's instruction files; the cycle number is typed, with 1 preset
- Persona files (bulk): seven new files — `yaawn-reviewer-correctness.md`, `-security.md`, `-api.md`, `-performance.md`, `-accessibility.md`, `-maintainability.md`, and `yaawn-verifier.md`; `yaawn-reviewer.md` is removed and the installer deletes it from projects on their next update; the six ids `correctness`, `security`, `api`, `performance`, `accessibility`, `maintainability` are also the settings keys
- Lean review sessions (bulk): the review prompt tells every session to read the diff of its files and to open surrounding code only where a finding depends on it — context is filled by exploring, not by the size of the part
- Domain ownership: overnight run (`packages/workflow/agents/skills/yaawn-implement/scripts` and `assets`) owns order, cycles, sit-out, turns, parts and whole-change pass, the report, the stored position, run result, stage overview, markers, and the lane metric; shared lib (`packages/workflow/agents/lib`) owns the perspective list; personas and instructions (`packages/workflow/agents/personas`, `instructions`, `skills/yaawn-verify`) own the mindsets and the persona picker; installer (`packages/workflow/cli/src/config`, `cli/src/wizard`, `cli/src/cli`, `packages/workflow/config/wizard.json`) owns the settings keys, the wizard questions, and the update note; metrics report (`packages/workflow/cli/src/metrics`) owns the perspective view — cross-domain access only through the lib list, the settings file (written by the installer, read by the run's own reader), and the run-metrics line (written by the run, read by the report)
- Shared list file: `packages/workflow/agents/lib/yaawn-review-perspectives.json`, an array in review order of `{ id, name, onDemand, persona }`, with a typed reader next to it that validates strictly on load (id lower-case letters only, persona a plain `yaawn-reviewer-<id>.md` file name) — one source for order, names, and persona files
- Persona handover: one review prompt for all perspectives; it names the perspective and tells the session to read `.yaawn/personas/<persona file>` first; the persona file holds the subject, what it judges, what it leaves to which other perspective, the rule sets it reads, and for an on-demand perspective when it has something to judge — the same file serves reviews asked for in a session
- Review turn: one perspective's review followed by the fix of its findings within one cycle; a turn's review is one session for a change within the limit, else one session per part plus the whole-change pass; an on-demand perspective has nothing to judge when every part says so, and then runs no whole-change pass
- Session labels: `review-<id>-c<cycle>-<part>`, `review-<id>-c<cycle>-whole`, `fix-<id>-c<cycle>-blocking`, `fix-<id>-c<cycle>-non-blocking`, retries with ` retry <r>` as today; the old labels `review-<n>` and `fix-session-*` stay readable in the metrics report for runs logged before — labels are the only key that ties a session's tokens and time to a perspective and cycle
- Report files: part reports `.yaawn/plans/yaawn-<t>-review-<id>-c<cycle>-<part>.md`, whole-change report `…-c<cycle>-whole.md`, the one report `.yaawn/plans/yaawn-<t>-review.md`; review sessions write only their own part report; the run writes numbers, perspective and cycle lines into the one report; fix sessions add the `Action:` line as today — a session never renumbers or relabels findings
- Part report format: today's format plus a `judged: yes|nothing` verdict line (`nothing` only from an on-demand perspective), a `## Digest` section in reviews in parts, and an optional `- **Same as:** #<n>` line per finding; parsed strictly, counts cross-checked
- Re-raised finding: a finding marked same as #N adds its perspective to #N, takes the higher severity, clears #N's action, and gets a new fix-step in the progress log, so this turn's fix handles it again; the run checks the latest fix-step per finding number — "handed to the fix again", as chosen for duplicates
- Applied and rejected: read from each finding's `Action:` line after the turn's fix — `fixed` counts as applied, `unresolved` or no line as rejected — the signal the run already reads today
- Stored position: `.yaawn/plans/yaawn-<t>-review-state.json` in the issue's worktree, written by the run after every step — cycle, per turn its perspective, state (reviewed, nothing to judge, sat out), parts, counts, the fingerprint of the change it reviewed, and whether the turn is finished, plus the ending once the review ended; `alreadyDone` treats a review as finished when the ending is stored; on relaunch the file is validated strictly, and a missing, invalid, or report-contradicting file restarts the review from cycle 1 with one warning — fail safe: more review, never less
- Sit-out fingerprint: the tree snapshot the read-only session guard already takes, limited to the reviewed files (outside `.yaawn/plans` and `.yaawn/metrics`), recorded when a perspective starts its review; a perspective sits a cycle out when the current fingerprint equals the one it last reviewed
- Cycle rules: per cycle every switched-on perspective takes its turn in list order; a cycle that raised no finding ends the review "clean"; after the configured number of cycles it ends "at the configured number"; before a further cycle, when every perspective would sit out, it ends "nothing changed since the last review, N findings rejected"; with every perspective switched off review and fix read "not run — every perspective is switched off" and verify still runs
- Markers and progress lines: the stage marker stays as it is; a second marker line names issue, perspective id, cycle, and configured cycles before each turn's review and fix; the launcher accepts it only for an id from the list and two whole numbers and then prints "#<issue> <stage> — <perspective name> (cycle c of n)"; a lane with older scripts prints no such line and shows the plain stage — lanes run their worktree's own copy of the scripts, so launcher and lane can differ in version
- Result block: after `## Stages` a `## Review perspectives` table with one row per perspective and one column per cycle run (cells: findings with applied and rejected, no findings, nothing to judge, sat out, switched off), one line with cycles run and the ending, and one line "reviewed in N parts plus a whole-change pass" when it applies; the review and fix rows of `## Stages` sum up all turns
- Settings code: installer side adds `reviewPerspectives` and `reviewCycles` to `ProjectSettings`, its allow-list, its ordered write, and `Config`'s previous/save pairs, and writes all six ids on save; run side adds one reader next to `readLaneTimeouts` that returns the switched-on ids, the cycle number, and the warnings; `reviewCycles` must be a safe whole number from 1; `/yaawn-verify`'s own settings reader is unchanged — the installer drops every key missing from its allow-list on its next save
- Wizard code: two new section kinds — a multi-select whose options (value, label, hint) come from `wizard.json` and whose values are checked against the perspective list on load, with all selected by default and none required, and a number input that accepts whole numbers from 1 — because both existing multi-select kinds are single-purpose and no number kind exists; the update note shows when the project counts as installed (the check the mode menu uses) and no perspective choice is saved
- Lane metric line: a new `review` object — configured cycles, cycles run, ending, parts, the switched-off ids, and one entry per turn with cycle, perspective, state, blocking, non-blocking, applied, rejected — validated on write, read leniently by the report; a lane that fails mid-review still records its finished turns; tokens and time per perspective come from the session labels
- Session review instruction: the persona picker lists the six perspective personas with their subject in one line each; a review request picks the one or two that fit best, a request that names a subject only the fitting one(s); `/yaawn-verify` and the repair review use the Verifier; the settings never apply in a session
- Website and docs: `index.html` (persona cards, persona picker text, review stage text, settings), `packages/workflow/README.md`, `packages/workflow/agents/yaawn-glossary.md`, `packages/workflow/yaawn/metrics/README.md`, the implement skill's Review, Fix, and Repairs text, and the project glossary's Stage, Stage overview, Give-up rule, and Repair session entries change with the code
- Security (A05): perspective ids from the settings file, the stored position, and the marker line are only ever matched against the shipped list; labels, file names, and prompts are built from the list's own ids and never from text read out of settings, reports, or session output — no path, label, or prompt injection
- Security (A08): part reports, the one report, and the stored position are session-reachable and untrusted — read through the existing guarded file reader (no symlink, size cap), parsed strictly, counts cross-checked, "same as" accepted only for an existing number; findings and digests reach later sessions only as files to read under the untrusted-data contract, never pasted into a prompt
- Security (A10): fail closed — an unreadable review fails the lane, invalid settings and an invalid stored position fall back to more review, and the read-only guard covers every perspective session and the whole-change pass
- Security (A09): every fallback prints one warning naming the key and the shown value, through the helper that already bounds the value in today's timeout warning
- Scope (checklist): every part traces to the story or an acceptance criterion; beyond the story, each confirmed by the user — Correctness judges the acceptance criteria, the third ending, continuing after a relaunch, the whole-change pass with digests, the Verifier for the repair review, lean review sessions
- Approach (checklist): the design reuses the repair loop and budget, the read-only session guard, the session spec builders, the prompt placeholders, the settings allow-list, the lib data files, and the label-to-stage maps; new are only the two wizard kinds, the stored position, and the lane metric's `review` object
- Interfaces (checklist): changed — the settings file (two keys), the part and review report formats, the stored position (new), the marker (one added line), the lane metric line (one added object), `wizard.json` (two sections, new messages); no caller breaks: old log lines and old labels stay readable, old lanes show the plain stage
- Rollout (checklist): ship directly; no data migration — defaults apply at read time; switched off per perspective in the settings, rolled back by a revert
- Verification (checklist): unit tests next to every changed module at its public boundary — the perspective list, settings readers, report and state parsing, the turn and cycle run with a fake session handle, result block and stage overview, unblock texts, marker parsing, lane metric, the metrics report views, the wizard kinds and the installer run; criteria about what an agent does inside a session (personas, subject borders, session reviews) are proven by content tests on the shipped files plus manual checks
- Domain exploration: done — see Facts: Domain
- Clean code: n/a in the design grill — code-level guidance belongs to /yaawn-implement

## Questions

- The acceptance criterion "Correctness & robustness also checks that the change follows the implementation plan" is widened: it also judges the change against every acceptance criterion — owner: product owner — answer: yes, decided in the design grill
- Sit-out fingerprint (re-verified): the snapshot comes from `treeSnapshot` and `snapshotsMatch` in `packages/workflow/agents/skills/yaawn-implement/scripts/review-diff.ts`, which the read-only session guard imports — `read-only-session.ts` itself does not change
- Wizard placement (re-verified): the two new sections follow the section with id `stage-choices` in `packages/workflow/config/wizard.json`
- CLI list reader: the installer and the metrics report read the perspective list through a new `packages/workflow/cli/src/config/review-perspectives.ts`, built like `packages/workflow/cli/src/config/model-defaults.ts`, which reads a lib data file at runtime — production CLI code never imports from `agents/`
- Plan names: new modules `review-turns.ts` (the cycle and turn run) and `review-state.ts` (the stored position) in the overnight scripts, `perspectives.ts` and `perspectives-render.ts` in the metrics report; new prompt `review-whole-prompt.md`; new names `reviewPerspectives()` (list reader), `readReviewSettings()` (run-side settings reader), `reviewWholeSession` (session builder), `SETTING_REVIEW_PERSPECTIVES`, `SETTING_REVIEW_CYCLES`, `writeReviewPerspectivesSetting`, `writeReviewCyclesSetting`, `previousReviewPerspectives`, `saveReviewPerspectives`, `previousReviewCycles`, `saveReviewCycles`, wizard kinds `options-multiselect` and `number`, wizard section ids `review-perspectives` and `review-cycles`, prompt placeholders `<perspective-name>`, `<persona-file>`, `<judging-rule>`, `<all-parts>`, `<fix-numbers>`, marker `yaawn-review-turn:`, message keys `metricsPerspective*` and `reviewPerspectivesUpdateNote`; existing helper `shownSetting` in `agent.ts` bounds a shown settings value
- Files to change (every payload file is listed with its `.yaawn/` copy, which `npm run sync:self` writes):
  - `packages/workflow/agents/lib/yaawn-review-perspectives.json`
  - `packages/workflow/agents/lib/yaawn-review-perspectives.ts`
  - `packages/workflow/agents/lib/yaawn-review-perspectives.test.ts`
  - `packages/workflow/agents/personas/yaawn-reviewer-correctness.md`
  - `packages/workflow/agents/personas/yaawn-reviewer-security.md`
  - `packages/workflow/agents/personas/yaawn-reviewer-api.md`
  - `packages/workflow/agents/personas/yaawn-reviewer-performance.md`
  - `packages/workflow/agents/personas/yaawn-reviewer-accessibility.md`
  - `packages/workflow/agents/personas/yaawn-reviewer-maintainability.md`
  - `packages/workflow/agents/personas/yaawn-verifier.md`
  - `packages/workflow/agents/personas/yaawn-reviewer.md`
  - `packages/workflow/agents/instructions/yaawn-personas.instructions.md`
  - `packages/workflow/agents/yaawn-glossary.md`
  - `packages/workflow/agents/skills/yaawn-verify/SKILL.md`
  - `packages/workflow/agents/skills/yaawn-implement/SKILL.md`
  - `packages/workflow/agents/skills/yaawn-implement/assets/review-prompt.md`
  - `packages/workflow/agents/skills/yaawn-implement/assets/review-whole-prompt.md`
  - `packages/workflow/agents/skills/yaawn-implement/assets/fix-prompt.md`
  - `packages/workflow/agents/skills/yaawn-implement/assets/repair-review-prompt.md`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/review-stage.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/review-report.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/review-report.test.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/review-turns.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/review-turns.test.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/review-state.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/review-state.test.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/review-diff.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/review-diff.test.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/session-specs.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/session-files.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/session-files.test.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/prompts.test.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/progress-log.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/progress-log.test.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/repair-review.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/repair-review.test.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/stages.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/stages.test.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.test.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/lane-results.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/stage-progress.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.test.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.test.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/unblock.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/unblock.test.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/failure-causes.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/failure-causes.test.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/metrics.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/metrics.test.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/lane-metric.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/lane-metric.test.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/session-usage.ts`
  - `packages/workflow/agents/skills/yaawn-implement/scripts/session-usage.test.ts`
  - `.yaawn/lib/yaawn-review-perspectives.json`
  - `.yaawn/lib/yaawn-review-perspectives.ts`
  - `.yaawn/lib/yaawn-review-perspectives.test.ts`
  - `.yaawn/personas/yaawn-reviewer-correctness.md`
  - `.yaawn/personas/yaawn-reviewer-security.md`
  - `.yaawn/personas/yaawn-reviewer-api.md`
  - `.yaawn/personas/yaawn-reviewer-performance.md`
  - `.yaawn/personas/yaawn-reviewer-accessibility.md`
  - `.yaawn/personas/yaawn-reviewer-maintainability.md`
  - `.yaawn/personas/yaawn-verifier.md`
  - `.yaawn/personas/yaawn-reviewer.md`
  - `.yaawn/instructions/yaawn-personas.instructions.md`
  - `.yaawn/yaawn-glossary.md`
  - `.yaawn/skills/yaawn-verify/SKILL.md`
  - `.yaawn/skills/yaawn-implement/SKILL.md`
  - `.yaawn/skills/yaawn-implement/assets/review-prompt.md`
  - `.yaawn/skills/yaawn-implement/assets/review-whole-prompt.md`
  - `.yaawn/skills/yaawn-implement/assets/fix-prompt.md`
  - `.yaawn/skills/yaawn-implement/assets/repair-review-prompt.md`
  - `.yaawn/skills/yaawn-implement/scripts/agent.ts`
  - `.yaawn/skills/yaawn-implement/scripts/agent.test.ts`
  - `.yaawn/skills/yaawn-implement/scripts/review-stage.ts`
  - `.yaawn/skills/yaawn-implement/scripts/review-report.ts`
  - `.yaawn/skills/yaawn-implement/scripts/review-report.test.ts`
  - `.yaawn/skills/yaawn-implement/scripts/review-turns.ts`
  - `.yaawn/skills/yaawn-implement/scripts/review-turns.test.ts`
  - `.yaawn/skills/yaawn-implement/scripts/review-state.ts`
  - `.yaawn/skills/yaawn-implement/scripts/review-state.test.ts`
  - `.yaawn/skills/yaawn-implement/scripts/review-diff.ts`
  - `.yaawn/skills/yaawn-implement/scripts/review-diff.test.ts`
  - `.yaawn/skills/yaawn-implement/scripts/session-specs.ts`
  - `.yaawn/skills/yaawn-implement/scripts/session-files.ts`
  - `.yaawn/skills/yaawn-implement/scripts/session-files.test.ts`
  - `.yaawn/skills/yaawn-implement/scripts/prompts.test.ts`
  - `.yaawn/skills/yaawn-implement/scripts/progress-log.ts`
  - `.yaawn/skills/yaawn-implement/scripts/progress-log.test.ts`
  - `.yaawn/skills/yaawn-implement/scripts/repair-review.ts`
  - `.yaawn/skills/yaawn-implement/scripts/repair-review.test.ts`
  - `.yaawn/skills/yaawn-implement/scripts/target-run.ts`
  - `.yaawn/skills/yaawn-implement/scripts/target-run.test.ts`
  - `.yaawn/skills/yaawn-implement/scripts/stages.ts`
  - `.yaawn/skills/yaawn-implement/scripts/stages.test.ts`
  - `.yaawn/skills/yaawn-implement/scripts/sessions.ts`
  - `.yaawn/skills/yaawn-implement/scripts/sessions.test.ts`
  - `.yaawn/skills/yaawn-implement/scripts/parallel.ts`
  - `.yaawn/skills/yaawn-implement/scripts/parallel.test.ts`
  - `.yaawn/skills/yaawn-implement/scripts/lane-results.ts`
  - `.yaawn/skills/yaawn-implement/scripts/stage-progress.ts`
  - `.yaawn/skills/yaawn-implement/scripts/stage-overview.ts`
  - `.yaawn/skills/yaawn-implement/scripts/stage-overview.test.ts`
  - `.yaawn/skills/yaawn-implement/scripts/run-result.ts`
  - `.yaawn/skills/yaawn-implement/scripts/run-result.test.ts`
  - `.yaawn/skills/yaawn-implement/scripts/unblock.ts`
  - `.yaawn/skills/yaawn-implement/scripts/unblock.test.ts`
  - `.yaawn/skills/yaawn-implement/scripts/failure-causes.ts`
  - `.yaawn/skills/yaawn-implement/scripts/failure-causes.test.ts`
  - `.yaawn/skills/yaawn-implement/scripts/metrics.ts`
  - `.yaawn/skills/yaawn-implement/scripts/metrics.test.ts`
  - `.yaawn/skills/yaawn-implement/scripts/lane-metric.ts`
  - `.yaawn/skills/yaawn-implement/scripts/lane-metric.test.ts`
  - `.yaawn/skills/yaawn-implement/scripts/session-usage.ts`
  - `.yaawn/skills/yaawn-implement/scripts/session-usage.test.ts`
  - `packages/workflow/README.md`
  - `packages/workflow/config/wizard.json`
  - `packages/workflow/yaawn/metrics/README.md`
  - `packages/workflow/cli/src/config/agents.ts`
  - `packages/workflow/cli/src/config/config.ts`
  - `packages/workflow/cli/src/config/config.test.ts`
  - `packages/workflow/cli/src/config/index.ts`
  - `packages/workflow/cli/src/config/wizard.ts`
  - `packages/workflow/cli/src/config/review-perspectives.ts`
  - `packages/workflow/cli/src/wizard/build.ts`
  - `packages/workflow/cli/src/wizard/wizard.ts`
  - `packages/workflow/cli/src/wizard/wizard.test.ts`
  - `packages/workflow/cli/src/wizard/prompts.ts`
  - `packages/workflow/cli/src/wizard/prompts.test.ts`
  - `packages/workflow/cli/src/wizard/section.ts`
  - `packages/workflow/cli/src/wizard/section.test.ts`
  - `packages/workflow/cli/src/cli/install.ts`
  - `packages/workflow/cli/src/cli/run-install.test.ts`
  - `packages/workflow/cli/src/cli/run-metrics-report.test.ts`
  - `packages/workflow/cli/src/cli/run-metrics-picker.test.ts`
  - `packages/workflow/cli/src/metrics/log-reader.ts`
  - `packages/workflow/cli/src/metrics/names.ts`
  - `packages/workflow/cli/src/metrics/issue-details.ts`
  - `packages/workflow/cli/src/metrics/failures.ts`
  - `packages/workflow/cli/src/metrics/report.ts`
  - `packages/workflow/cli/src/metrics/render.ts`
  - `packages/workflow/cli/src/metrics/perspectives.ts`
  - `packages/workflow/cli/src/metrics/perspectives-render.ts`
  - `packages/workflow/cli/src/metrics/perspectives.test.ts`
  - `packages/workflow/cli/src/metrics/index.test.ts`
  - `.yaawn/metrics/README.md`
  - `.yaawn/yaawn-project-glossary.md`
  - `index.html`
- Plan formats (plan review): the plan fixes these new formats — persona file sections `## Subject`, `## Not my subject`, `## Rule sets`, `## Has something to judge when`, `## Mindset`, `## Avoid`; list entries with `onDemand: true` for the three on-demand ids; report sections `## Blocking findings` and `## Non-blocking findings` with findings as `### <n>. <title>` and the run-written lines `- **Perspective:** <name>` and `- **Cycle:**`; part-report verdict `judged: yes \| nothing` (`judged: nothing` only with `findings: 0`); whole-change report `.yaawn/plans/yaawn-<t>-review-<id>-c<cycle>-whole.md`; the repair review's label per fix turn `fix-<id>-c<cycle>-repair-review`; marker line `yaawn-review-turn: <issue> <id> <cycle> <cycles>`; example labels `review-correctness-c1-1` to `review-maintainability-c1-1` and report text `Perspective: Security & privacy` in the vertical slice's test; `Action: fixed` is the applied signal; settings writers throw a `TypeError` on a wrong shape like their siblings in `cli/src/config/agents.ts`; `npm test` proves the two payload copies match
- Plan review corrections: step 2 names the OWASP and clean-code skills and the instruction files by reference to the paths today's `assets/review-prompt.md` names, and step 12 names the model defaults reader in words — a step may only carry paths that are in the plan's Files to Change
