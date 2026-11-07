# Progress: #115 — Metrics: record token usage of all five plan workflow steps per issue

## Steps

- [x] Step 1 — tracer bullet: `step-usage.ts` start/finish for Copilot, `RunMetric.step` + optional `issue`; test green
  - red confirmed: step-usage.test.ts#logs a Copilot step's usage from its start marker to its finish, main agent and subagents together failed with "not implemented" (stubbed startStep)
  - API: `startStep(step, {mainCopy, copilotHome, now})`, `finishStep(step, issue|undefined, ctx)`, `newestCopilotSession`, `copilotWindowUsage`, `parseStepCommand` (already validates step ∈ prepare/create/save/verify and `--issue` positive int, finish only); CLI catches every error and exits 0.
  - Copilot usage is logged as `{allAgents: …}` (one events log holds main + subagent records with no reliable split); cachedTokens = `cacheReadTokens`; no records in window → `usage: null`, `peakContext: null`.
  - Added `StepMetric` type in metrics.ts (no worktree/branch/debug/prototype, `agent` may be "unknown"); `appendRunMetric` accepts `RunMetric | StepMetric`; `runSteps`/`RunStep` exported there.
  - peak.ts: extracted exported `forEachSafeLine(file, onLine)` (O_NOFOLLOW|O_NONBLOCK, regular file, bounded lines) used by `copilotPeak`, and exported `isUuid`.
  - Marker: `<main>/.yaawn/metrics/step-markers/copilot-<uuid>-<step>.json` `{startedAt}`, written O_NOFOLLOW|O_TRUNC mode 0600; finish deletes it in `finally`. Main copy via `mainCopyFromPorcelain(listPorcelain(), defaultBranches())`.
- [x] Step 2 — hardened recorder: events log must be a regular file, marker folder must be a real dir, exported `runStepUsage(args, contextOf)` never throws; 12 seam-A tests + 9 rejected-command cases added
  - Most hardening (no marker, second finish, O_TRUNC stale marker, usage null on read/parse failure, arg validation, O_NOFOLLOW marker/log) already existed from step 1 — those tests passed at once by design; only the three new behaviours were red.
  - `newestCopilotSession` now requires lstat `isFile` (symlinked/FIFO events.jsonl is no session). Marker read/write refuse a symlinked `step-markers` folder (O_NOFOLLOW only covers the last path component); read returns null, write throws (caught by `runStepUsage`).
  - `main` replaced by `runStepUsage`; the entry point calls it. Errors go to stderr as one generic line, exit code stays 0. A failed log append still deletes the marker (`finally`).
  - The unreadable-log test uses chmod 000 and is skipped under root.
  - red confirmed: step-usage.test.ts#ignores a session whose events log is a symlink failed with "expected { …(2) } to be null" (symlinked events.jsonl counted as a session)
  - red confirmed: step-usage.test.ts#refuses to write a marker into a symlinked marker folder failed with "expected [Function] to throw" (marker written through the symlinked folder)
  - red confirmed: step-usage.test.ts#never throws from the command line, even on invalid input or a failing write failed with "not implemented" (stubbed runStepUsage)
- [x] Step 3 — Claude (per-message usage deduped by `message.id`, subagent transcripts) and Vibe (`usage: null`, peak from meta.json) support, `detectAgent` (newest session → settings → "unknown"), windowed peaks in peak.ts; 4 seam-A tests
  - New exports: step-usage.ts `newestClaudeSession`, `newestVibeSession`, `detectAgent`, `claudeTranscripts`, `claudeWindowUsage`; peak.ts `copilotWindowPeak`, `claudeWindowPeak`, `isInWindow`, `vibeSessionLastTurn`, `readBoundedRegularFile`. `copilotWindowUsage` now returns only tokens (peak moved to peak.ts). `StepContext` gained `claudeHome`, `vibeHome`.
  - `CLAUDE_CONFIG_DIR` not honoured (nothing else reads it) → `~/.claude`; `VIBE_HOME` honoured.
  - No session found: start still writes `<agent>-<step>.json` (agent from settings or "unknown"); finish logs duration with `usage: null`, `peakContext: null`.
  - Missing settings → "unknown" (unlike agent.ts's copilot default); settings read bounded, O_NOFOLLOW, only known agent names accepted.
  - Claude subagent transcripts: `<project>/<uuid>/subagents/*.jsonl`, real dirs + regular files only; lines without `message.id` skipped; repeated id → last line wins. Claude usage logged as `{allAgents}` like Copilot.
  - Vibe newness = later of session folder and its meta.json mtime; folder name never used in a marker name. An unlistable agent root just means "no session" for that agent.
  - Tests not run after implementing (verification is a later job).
  - red confirmed: step-usage.test.ts#logs a Claude step's usage over the window, each message once, subagent transcripts included failed with "expected [ Array(1) ] to deeply equal [ Array(1) ]" (copilot marker written, Claude session not detected)
  - red confirmed: step-usage.test.ts#logs a Vibe step with no usage and the peak from the session meta failed with "expected [ Array(1) ] to deeply equal [ 'vibe-verify.json' ]" (Vibe session not detected)
  - red confirmed: step-usage.test.ts#detects the agent from the newest session, then the settings, then unknown failed with "not implemented" (stubbed detectAgent)
  - red confirmed: step-usage.test.ts#ignores a symlinked or non-UUID Claude transcript failed with "not implemented" (stubbed newestClaudeSession)
- [x] Step 4 — `recordRunMetric` in parallel.ts now writes `step: "implement"` (after `issue`) on every implement line
  - No test written: the plan names none for this step and no test seam covers `recordRunMetric`; the literal is type-checked against `RunStep`.
- [x] Step 5 — appended `metrics/step-markers/` to `.yaawn/.gitignore` and `packages/workflow/yaawn/gitignore` (both are rooted at `.yaawn/`); `git check-ignore` confirms the marker path is ignored
  - No test written: config-only step, no test seam covers the gitignore.
- [x] Step 6 — prepare/create/save/verify SKILL.md (packages copies only) call `step-usage.ts start <step>` as first action (before Step 0) and `finish <step> [--issue <n>]` via a shared "## Record the usage" section at every end
  - Each skill's file-write rule got an explicit exception for the recorder's marker and log line (prepare's "never change a file", create/save's "only under .yaawn/plans/", verify's out-of-scope list).
  - Prepare: saved → issue no.; split → original story's issue; stop without saving → no `--issue` (also for an existing issue, per Decision 6). Create: after step 4 review at step 5, later re-reviews record nothing (marker gone). Save: after `save` succeeds; early stops record with the issue if known (Decision 6 "every deliberate end"). Verify: after `verify.ts finish` + worktree-removal question, or any early stop (pre-flight, AC gate, failed result, developer declines).
  - Security: SKILLs say `--issue` only with digits, never interpolate other text; recorder failures are mentioned once, never retried.
  - `.yaawn/` twins not touched — Step 11 copies them. No test: prose-only step.
- [x] Step 7 — `log-reader.ts` parses optional `step` into `LoggedRun.step: RunStep` (exported `RUN_STEPS` in workflow order, `RunStep`); missing → "implement"; 3 seam-B tests in index.test.ts `readMetricsLog: step`
  - red confirmed: index.test.ts#readMetricsLog: step (3 tests) failed with "expected [ undefined, … ] to deeply equal [ 'prepare', … ]" / no `step: 'implement'` / unreadableLines `[]` (step not parsed)
  - Security default: an unknown or non-string `step` makes the whole line unreadable (listed in unreadableLines) instead of silently counting its tokens as implement — unlike bad `durationMs`, which is treated as absent.
  - `npm install` at repo root was needed first: `@clack/prompts` was missing from node_modules (no manifest change, no lockfile change).
- [x] Step 8 — `report.ts`: branchless step lines join the same issue's runs on any branch (`isSameIssue`); trend needs a done *implement* run; per-plan-step row built from implement runs only (`implementRunsOf`); 1 seam-B test
  - A step line of an issue with two implement branches joins both branch groups (counted in each trend row) — accepted, branches per issue are rare; legacy lines with a non-string branch now also join any branch of their issue.
  - Per-plan-step row keeps the issue's latest-run date (may be a verify line), same as the total row.
  - red confirmed: index.test.ts#totals all five steps of an issue with a done implement run, per plan step implement only, step-only issues left out failed with "expected [ …(4) ] to have a length of 1 but got 4" (branchless step lines stood alone as trend rows)
- [x] Step 9 — issue details list all five steps (prepare, create, save, implement, verify) at top level; non-implement steps show subtotal + one `<step> <YYYY-MM-DD HH:MM>` row per run (oldest first); implement keeps stages (indent 2) → sessions (indent 4); shares/total over all five steps
  - New messages metricsStep{Prepare,Create,Save,Implement,Verify} and metricsStepRun "{step} {time}" (wizard.json + messages.ts); names.ts `stepNameOf`, `stepRunName`; `IssueDetails.steps: StepDetails[]` (discriminated: implement → stages, others → run rows).
  - Step row duration = sum of its sessions' durations; rows without usage still show their duration. Run bar coloured by the run's highest session peak; step/stage rows keep brand colour.
  - 6 existing issue-details tests were updated to the new indentation only (intent kept).
  - issue-details.ts already failed `prettier --check` at HEAD; left its formatting alone (never reformat others' changes).
  - red confirmed: index.test.ts#runMetrics: issue details steps (4 new tests) failed with missing step/run rows (e.g. "got 7 rows, expected 11", no `create` row) — step dimension not rendered yet
  - red confirmed: 6 updated index.test.ts#runMetrics: issue details tests failed on the old indentation (stages top level, sessions 2 spaces) — new layout not rendered yet
  - run.test.ts#totals all five steps of an issue on its picker row and lists step lines without an issue under no issue passed at once by design (picker needs no change, plan says so)
- [x] Step 10 — docs: metrics README (both copies, byte-identical) gained "Implement lines"/"Step lines" sections (recorder start/finish, step markers, step-line example, `step` field, durationMs, agent detection, Vibe usage null), trend/picker/issue-details step dimension; package README, index.html metrics section and ADR package/0001 sentence updated in place
  - `packages/workflow/yaawn/metrics/README.md` was identical to `.yaawn/metrics/README.md` before, so it was copied with `cp` after editing (not part of Step 11's agents/ pairs).
  - jq example now prints `(.step // "implement")`; no test (docs-only).
- [x] Step 11 — copied the 9 changed `packages/workflow/agents/` files (step-usage.ts/.test.ts, metrics.ts, peak.ts, parallel.ts, prepare/create/save/verify SKILL.md) to their `.yaawn/` twins with `cp -p`; per-pair `diff` clean for all 9
  - Each twin was unmodified in the working tree and identical to its package copy at HEAD before copying, so no twin-only change was overwritten.
  - Last step: AC-6 has no test (prepare SKILL.md prose passes the original story's issue on a split) → recorded as a manual check.
- [x] Fix 1 — Non-transitive issue grouping drops runs from older branches — `issueRunsOf` now groups per issue, then one group per branch with the issue's branchless step lines joining every branch group (no run can be dropped); `isSameIssue` removed; test for branch A → step line → branch B added in index.test.ts (not run)

## AC → tests

- AC-1 ← packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.test.ts#logs a Copilot step's usage from its start marker to its finish, main agent and subagents together, packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.test.ts#logs a Claude step's usage over the window, each message once, subagent transcripts included, packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.test.ts#detects the agent from the newest session, then the settings, then unknown
- AC-3 ← packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.test.ts#logs a Copilot step's usage from its start marker to its finish, main agent and subagents together, packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.test.ts#logs a Claude step's usage over the window, each message once, subagent transcripts included
- AC-2 ← packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.test.ts#logs no data and skips malformed lines when the window holds no usable record, packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.test.ts#logs no data when the session log cannot be read, packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.test.ts#logs a Vibe step with no usage and the peak from the session meta
- AC-4 ← packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.test.ts#records nothing when the step has no start marker, packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.test.ts#counts from the newest start when a stale marker is left behind
- AC-7 ← packages/workflow/cli/src/metrics/index.test.ts#totals all five steps of an issue with a done implement run, per plan step implement only, step-only issues left out, packages/workflow/cli/src/cli/run.test.ts#totals all five steps of an issue on its picker row and lists step lines without an issue under no issue
- AC-8 ← packages/workflow/cli/src/cli/run.test.ts#totals all five steps of an issue on its picker row and lists step lines without an issue under no issue
- AC-9 ← packages/workflow/cli/src/metrics/index.test.ts#lists the five steps in workflow order, implement's stages and sessions underneath, and the total over all five steps
- AC-10 ← packages/workflow/cli/src/metrics/index.test.ts#lists each run of a step that ran more than once with its date and time, added to the step's subtotal
- AC-11 ← packages/workflow/cli/src/metrics/index.test.ts#lists each run of a step that ran more than once with its date and time, added to the step's subtotal
- AC-12 ← packages/workflow/cli/src/metrics/index.test.ts#shows no data for a step without records and a run without usage, leaving them out of totals and shares
- AC-13 ← packages/workflow/cli/src/metrics/index.test.ts#lists the five steps in workflow order, implement's stages and sessions underneath, and the total over all five steps
- AC-14 ← packages/workflow/cli/src/metrics/index.test.ts#shows a legacy issue's implement usage and no data for the other four steps
- AC-5 ← packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.test.ts#logs no data and skips malformed lines when the window holds no usable record

## Manual checks (for the human, after the run)

- manual ui test
- AC-6: run /yaawn-prepare-plan on a story that gets split and confirm the step line in `.yaawn/metrics/` carries the original story's issue (behaviour lives in prepare SKILL.md prose, no test seam)
- AC-15: read `.yaawn/metrics/README.md`, `packages/workflow/README.md` (Metrics report) and `index.html` (#metrics) — each explains that all five steps record their token usage and how the issue details show them
