# Progress: #156 — Rework state labels to name the next pipeline step

## Steps

- [x] Step 1 — yaawn-labels.ts gained state labels + table (`nextStateLabel`, `stateLabelFor`, `stateLabelChanges`, `setStateLabel`, `clearStateLabels`, warn-only `moveStateLabel`); `save` in save-plan.ts now exported and calls `moveStateLabel(issue, { finished: "document" })` before the value class
  - red confirmed: save-plan.test.ts#moves an issue labelled To Be Documented to To Be Implemented failed with labels [Story, To Be Documented, Ready To Implement] — save still added the old ready label and left To Be Documented
  - `moveStateLabel(issue, { finished: step } | { back: step })` in the lib is the shared warn-only mover: prints `state label: #<n> → <label|none>`, on error `WARN state label not moved — <first line>; rerun: <stateLabelCommand>`; invalid issue → WARN, no gh call. Reuse it in steps 4, 5, 7 (CLI can wrap it) instead of a second warn path.
  - `stateLabelCommand(issue, move)` builds `npx tsx .yaawn/skills/yaawn-implement/scripts/state-label.ts <n> <step|back step>` — step 4 must create the CLI at exactly that path.
  - Label descriptions name the real skill: extract → "Waiting for /yaawn-extract-learnings" (not /yaawn-extract); color `febc2e`; created via `ensureLabel` inside `setStateLabel`.
  - Spike detection uses "Yaawn: Spike" (local const); prototype reuses `prototypeLabel` from yaawn-worktree-names.ts (no import cycle).
  - Already removed in step 1 because they became unused (tsc noUnusedLocals): `removeRefinementLabel`, `markReady`, the local `refinementLabel`/ready color/description constants and the `readyBlocker` import in save-plan.ts. Step 3 still deletes `readyBlocker` itself from plan-body.ts + its tests. `readyLabel` export stays for step 2.
  - Refactor: `applyValueLabel` now shares the private `applyLabelChanges` helper with the state-label setters.
- [x] Step 2 — yaawn-labels.test.ts covers the lifecycle (`nextStateLabel` per step incl. spike/prototype, `stateLabelFor` per back step, `setStateLabel` add-before-remove / no-op / stray removal / keeps type+value+group / rejects non-state label); `readyLabel` replaced in both lib tests and deleted from yaawn-labels.ts
  - No `red confirmed:` line: step 2 writes tests only for behaviour step 1 already shipped — no production code was written to make them pass, so nothing could go red first. Tests not run (implementation-phase rule); the verify stage runs them.
  - `setStateLabel` tests mock only `./yaawn-gh.js` (system boundary) with a fake repo where every label exists (`label list` echoes the searched name), so `ensureLabel` never creates one.
  - HAND-OFF: deleting `readyLabel` leaves three dangling imports that later steps own — `lanes.ts` + `preflight.ts` (step 5: switch to `stateLabelFor("implement")`) and `pull-request.ts` `removeReadyLabel` (step 7: delete it). tsc fails until both steps are done; at runtime the import is `undefined`.
  - Session gotcha: a `cat > file` with no stdin in a Bash call hangs until the 120 s timeout — don't chain it before a heredoc.
- [x] Step 3 — `readyBlocker` (+ its now-unused helpers `hasFilesToChange`, `countUnansweredQuestions` and the `openQuestions` import) deleted from plan-body.ts; save-plan.test.ts `save` suite gained To Be Refined+To Be Documented → only To Be Implemented and the warn-only label-failure test; yaawn-document SKILL.md step 5 + description + open-questions bullet name To Be Implemented (no question gate)
  - No `red confirmed:` line: the new save tests cover behaviour step 1 already shipped (`moveStateLabel` in `save`); no production code was written to make them pass. Tests not run (implementation-phase rule).
  - plan-body.test.ts needed no change: it never had `readyBlocker` tests. The save-plan.ts constants were already gone in step 1.
  - The failure test throws on `--add-label` only, so `ensureLabel` and the body save still run; it asserts the body-file edit happened, labels are unchanged, and the exact `WARN state label not moved — <first line>; rerun: … state-label.ts 55 document` line (warning goes to `console.log`, not `console.warn`).
  - SKILL.md frontmatter description is a double-quoted YAML string — the label name in it is written without quotes to keep the YAML valid.
- [x] Step 4 — CLI `skills/yaawn-implement/scripts/state-label.ts` (`<issue> <step>` / `<issue> back <step>`) exports `parseStateLabelCommand` + `runStateLabel(args) → exit code`; it validates, then delegates to the lib's `moveStateLabel` (no second warn path); `state-label.test.ts` covers forward, back, verify→none, 10 rejected issues, 9 rejected arg shapes, warn path
  - red confirmed: state-label.test.ts (all 23) failed against a stub `runStateLabel` that returned 0 and moved nothing — labels unchanged, no `state label:` line, invalid args exited 0 instead of 1
  - Security (OWASP A05 injection): issue must match `/^[1-9]\d*$/` AND be a safe integer (leading zeros, `1e3`, 20-digit numbers rejected); step only via `isPipelineStep` (case-sensitive); extra args rejected; invalid input prints usage to stderr, exits 1, and never calls gh. gh runs only through the lib's args-array helpers.
  - Exit code is set via `process.exitCode` (not `process.exit`) so stdout flushes; the entry-point guard is the `realpathSync(argv[1]) === import.meta.url` pattern from step-usage.ts, so tests import without running it.
  - Test mocks only `../../../lib/yaawn-gh.js` with a fake repo (label list echoes the searched name, as in step 2). Green run not done (implementation-phase rule) — the verify stage runs it.
  - `.yaawn/` copy not synced yet — step 10 runs `npm run sync:self`; `npm test`'s copy check fails until then.
- [x] Step 5 — parallel.ts exports `moveLaneStateLabel(run)` (done lane → lib `moveStateLabel(issue, { finished: "implement" })`, else no gh call), awaited in `runLane` right after `finishLane`; `--ready` (lanes.ts) and the "nothing to implement" FAIL (preflight.ts) use `stateLabelFor("implement")`; unassigned FAIL hint → `run /yaawn-implement <issue> for each one first`
  - red confirmed: parallel.test.ts#moveLaneStateLabel (done → To Be Verified, prototype → To Be Extracted, warn path) failed against a no-op stub — labels stayed To Be Implemented, no WARN line printed
  - Hook sits in `runLane`, not inside sync `finishLane`: the ensureWorktree-failure path and the shutdown/stop path never reach it, so failed and stopped lanes keep To Be Implemented. Lane metrics (`commitLaneMetrics`) still run after it at the end of `runMany`.
  - parallel.test.ts mocks `../../../lib/yaawn-gh.js` with `importOriginal` spread + `gh` override (other gh helpers stay real for the existing tests); fake repo same shape as steps 2/4.
  - lanes.ts keeps a module-local `toBeImplementedLabel = stateLabelFor("implement")` (renamed from `readyLabel`). Only remaining `readyLabel` import: yaawn-verify `pull-request.ts` (step 7). Green run not done (implementation-phase rule).
- [x] Step 6 — yaawn-implement SKILL.md names `Yaawn: To Be Implemented` everywhere (description, Lanes, Implementation groups, Nothing to implement, Unassigned FAIL with the `run /yaawn-implement <issue> for each one first` hint); step 2 claim = `state-label.ts <target> back implement` + `gh issue edit --add-assignee @me`; final result says done → To Be Verified, prototype → To Be Extracted, failed/stopped keep To Be Implemented
  - No test, no `red confirmed:` line — docs-only step.
  - The unassigned bullet keeps the "never assign inside a --ready launch" rule; the hint is explained as the human's single-issue claim path (step 2), so the two don't contradict.
  - "Not ready" bullet now says pre-flight moves no state label (design decision 7). Description trigger phrase "run all my ready issues" kept on purpose (user wording, not the label).
  - Security lens: the documented CLI call relies on state-label.ts's digits-only issue + step allowlist (step 4); no shell-string gh call added to the docs.
- [x] Step 7 — verify.ts `summary` calls lib `moveStateLabel(issue, { back: "implement" })` only when it printed `Result: failed`; `finish` replaced `removeReadyLabel` with `moveStateLabel(issue, { finished: "verify" })` (clears every state label) before `removeGroupLabels`; `removeReadyLabel` + now-unused `stderrOf` + `readyLabel`/`removeLabel` import deleted from pull-request.ts; verify SKILL.md: gate block runs `state-label.ts <issue> back implement`, `Result: failed` and step 6 describe the moves
  - red confirmed: verify.test.ts#moves a failed issue back to To Be Implemented failed with labels [Story, To Be Verified] (summary moved nothing); finish state-label tests failed in the old `removeReadyLabel` path (`readyLabel` no longer exported since step 2) instead of clearing the state labels
  - Used the warn-only `moveStateLabel` (not bare `clearStateLabels`) in finish: the old `removeReadyLabel` threw on non-"not found" errors after the PR was already open; design decision 4 says a label failure only warns, so finish now prints `WARN state label not moved — …; rerun: … state-label.ts <n> verify` and still returns true.
  - summary moves nothing when the worktree check fails or no commands are configured (it returns before the result); the overnight lane's own verify stage is untouched.
  - verify.test.ts: `removeReadyLabel` mock removed; module-level `fakeIssue` (same fake repo as steps 2/4/5) drives `gh`; the summary describe resets `gh` in `afterEach` (vitest 5 `mockReset` restores the throwing factory impl). The three old `removeReadyLabel` assertions now expect `state label: #80 → none`. pull-request.test.ts needed no change (it never tested `removeReadyLabel`).
  - Deviation: after the green change the whole yaawn-verify test folder was run once by mistake (146 passed) — beyond the red-first-only rule; tsc not run.
  - Security lens: no new input; gh only via the lib's args-array helpers; issue already validated by `parseInvocation`.
- [x] Step 8 — refine, design, extract-learnings SKILL.md run `state-label.ts <issue> refine|design|extract` as the last issue change after a successful save; write-spike says the script keeps a spike at To Be Refined
  - No test, no `red confirmed:` line — docs-only step (model-driven moves; the table behind them is unit-tested since step 2).
  - refine: new `## Move the state label` section, called from Writer path step 3 and Story path step 5 after the save **and** any re-type swap (so a re-type to spike is seen by the table), before the cleanup follow-up; the flag follow-up issue keeps To Be Refined (never moved); a split moves no label on the original story; issue number = validated `<issue>` or the number `gh issue create` printed.
  - design: "Out of scope: editing the issue" and the step-4 "do not edit the issue" line narrowed to allow only the state label move; step 5 runs `design` after the handover check, before the recorder; pipeline bullet + hand-off message say `/yaawn-document` moves to To Be Implemented.
  - extract-learnings: new `## 9. Clear the state label` (old 9. Report → 10.), runs on every outcome of steps 6–8 incl. closed/declined; fail-closed stops before step 6 move nothing; the "nothing on GitHub without approval" hard rule names the label move as its only exception; report lists the cleared label or WARN line.
  - Every new call relays a `WARN state label not moved` line with its rerun command in one line, never retries; the step still counts as done (design decision 4).
  - Added the manual checks for the model-driven moves (AC-2, AC-3, AC-8, AC-9) below — step 10 need not add them again.
- [x] Step 9 — glossary Label lifecycle row rewritten to the full state-label chain (spike, prototype, send-backs, claim, add-before-remove, warn-only, `state-label.ts`) + skills column gains refine/design/extract-learnings; Implementation group row says "issues labelled `Yaawn: To Be Implemented`"; issue-writing step 5 says the writer never moves the state label, `/yaawn-refine` does after the save; index.html labels table has one row per state label (column renamed "Created by" → "Set by", new intro paragraph) and the ready mentions (implement stage list, document "What you get", document flow outcome, document skill card, group row) name To Be Implemented
  - No test, no `red confirmed:` line — docs-only step.
  - Project glossary needed no change: `.yaawn/yaawn-project-glossary.md` already defines **State label** (written by /yaawn-design).
  - Left untouched on purpose: website changelog entries mentioning "ready issues" (release history), and `research/*.md` (historical notes, not shipped docs).
  - Document flow outcome on the website dropped "when no question is left open and files to change are listed" — the save now always sets To Be Implemented (design decision 5).
  - Glossary table cells were edited in place without re-padding columns (no prettier check in `npm run lint`/`test`).
- [x] Step 10 — `npm run sync:self` copied the payload to `.yaawn/` (incl. new `state-label.ts` + test); manual checks for AC-1 and AC-11 added (AC-2, AC-3, AC-8, AC-9 were already added in step 8); every AC-1…AC-12 now has a test line or a manual check
  - No test, no `red confirmed:` line — sync + progress-log step.
  - AC-1 needs no code: the issue templates in `packages/workflow/github/ISSUE_TEMPLATE/` and `.github/ISSUE_TEMPLATE/` already carry `Yaawn: To Be Refined`.
  - `npm test` / tsc not run (implementation-phase rule); the verify stage runs them — the copy check should now pass.

- [x] Fix 1 — Overnight label failures are absent from the lane result — moveStateLabel now returns its WARN line (or null); moveLaneStateLabel appends a failed move's warning + rerun command to the done lane's result and rewrites the result file (lane stays done); test + SKILL.md wording added; synced
- [x] Fix 2 — Overnight label failures are absent from the lane result — moveStateLabel now returns its WARN line (or null); moveLaneStateLabel appends a failed move's warning + rerun command to the done lane's result and rewrites the result file (lane stays done); test + SKILL.md wording added; synced (same change as Fix 1, payload copy)
- [x] Fix 3 — The glossary has no State label entry — added a **State label** row before **Label lifecycle** in packages/workflow/agents/yaawn-glossary.md (one `Yaawn: To Be <Step>` label naming the next step, moves forward/back, removed when no step is left); synced. The plan's "project glossary" (.yaawn/yaawn-project-glossary.md) already had it; the shipped glossary lacked it
- [x] Fix 4 — The fake GitHub label store is repeated across tests — new shared `lib/yaawn-gh.fixture.ts` `fakeIssue(gh, labels)` replaces the local copies in parallel, state-label, verify, save-plan and yaawn-labels tests (yaawn-labels keeps a local `labelEdits()` read from the mock calls); excluded from the package like `temp-git.fixture.ts`; synced
- [x] Fix 5 — GitHub label fakes are duplicated across tests — same change as Fix 4 (payload copy): parallel.test.ts and the other label tests use the shared `packages/workflow/agents/lib/yaawn-gh.fixture.ts`; note save-plan tests now see every label as existing (no `label create` calls), assertions unchanged; tests not run (verify stage runs them)

## AC → tests

- AC-4 ← packages/workflow/agents/skills/yaawn-document/scripts/save-plan.test.ts#moves an issue labelled To Be Documented to To Be Implemented; packages/workflow/agents/skills/yaawn-document/scripts/save-plan.test.ts#leaves only To Be Implemented on an issue that carried To Be Refined and To Be Documented; packages/workflow/agents/lib/yaawn-labels.test.ts#moves a documented issue to To Be Implemented
- AC-2 ← packages/workflow/agents/lib/yaawn-labels.test.ts#moves a refined issue to To Be Designed (table only — the refine wiring stays a manual check, step 10)
- AC-3 ← packages/workflow/agents/lib/yaawn-labels.test.ts#moves a designed issue to To Be Documented (table only — the design wiring stays a manual check, step 10)
- AC-5 ← packages/workflow/agents/lib/yaawn-labels.test.ts#moves an implemented issue to To Be Verified; packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts#moves the issue of a done lane to To Be Verified
- AC-6 ← packages/workflow/agents/lib/yaawn-labels.test.ts#removes the state label of a verified issue; packages/workflow/agents/skills/yaawn-verify/scripts/verify.test.ts#removes every state label of the verified issue
- AC-7 ← packages/workflow/agents/lib/yaawn-labels.test.ts#moves an implemented prototype to To Be Extracted; packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts#moves the prototype issue of a done lane to To Be Extracted
- AC-8 ← packages/workflow/agents/lib/yaawn-labels.test.ts#removes the state label of a prototype whose learnings were extracted
- AC-9 ← packages/workflow/agents/lib/yaawn-labels.test.ts#keeps a refined spike at To Be Refined
- AC-10 ← packages/workflow/agents/lib/yaawn-labels.test.ts#sends an issue back to implement with the label Yaawn: To Be Implemented; packages/workflow/agents/skills/yaawn-implement/scripts/state-label.test.ts#sends an issue back to implement; packages/workflow/agents/skills/yaawn-verify/scripts/verify.test.ts#moves a failed issue back to To Be Implemented
- AC-12 ← packages/workflow/agents/lib/yaawn-labels.test.ts#keeps the type, value and implementation-group labels

## Manual checks (for the human, after the run)

- AC-2: run `/yaawn-refine <issue>` on a To Be Refined story/refactor and confirm the issue ends with only `Yaawn: To Be Designed` (also after a re-type).
- AC-3: run `/yaawn-design <issue>` to the hand-off and confirm the label is `Yaawn: To Be Documented`, set after the plan file exists and before the usage recorder.
- AC-8: run `/yaawn-extract-learnings <issue>` on a To Be Extracted prototype (story created, and rejected + closed) and confirm every state label is removed.
- AC-9: run `/yaawn-refine` on a spike and confirm it still carries `Yaawn: To Be Refined` after the save.
- AC-1: create a new issue from each yaawn issue template (story, refactor, spike, bug report, prototype, other) and confirm it carries `Yaawn: To Be Refined`.
- AC-11: after the pull request is merged, run the post-merge migration from the plan (`.yaawn/plans/yaawn-156-llm-plan.md`, "Post-merge" steps 1–4): Ready To Implement → To Be Implemented, To Be Refined for typed issues with no state label and no open closing PR, confirm the old-label count prints `0`, then delete `Yaawn: Ready To Implement`.
- manual ui test (Definition of Done) — applies: step 9 changes the website `index.html` (labels table); eyeball the page.

## Verification fixes

- verify-fix-1 — `npm test` — foreign — no fix: `metrics-commit.test.ts` (untouched by #156) matches the English git message `fatal: ... index.lock`, but the machine git runs in a German locale (`Schwerwiegend: ...`); changed tests: none
- verify-fix-1 — changed files (recorded by the run): none
