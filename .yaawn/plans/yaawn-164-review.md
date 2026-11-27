# Review: #164

## Verdict

blocking: 44
findings: 46

Reviewed in 17 chunk(s), split by diff size.

- Chunk 1 of 17: The merge helper can fetch an outdated default branch and can commit unresolved conflict markers. Both issues affect the planned recovery path.
- Chunk 2 of 17: The repair and conflict paths have guardrail and outside-cause handling gaps that can leave prohibited changes behind or continue a lane that should stop.
- Chunk 3 of 17: The review found three failure paths that can bypass the planned checks or report a failed attempt as successful.
- Chunk 4 of 17: The changes have gaps in the repair review and in reporting out-of-issue work that should be fixed before merging.
- Chunk 5 of 17: The classifier can misidentify declared and undeclared tools, causing lanes to stop or spend repair sessions contrary to the plan.
- Chunk 6 of 17: The session failure handling has two gaps that can prevent the overnight run from recovering safely.
- Chunk 7 of 17: The added integration coverage exercises the repair flows, but the implement repair success test can pass without exercising a repair. The duplicated review fixture also adds maintenance debt.
- Chunk 8 of 17: The review found three blocking problems in verification recovery and the conflict unblock instruction. The specified chunk was reviewed against the requested axes.
- Chunk 9 of 17: The main-merge helper can fetch an outdated default branch and accept an unresolved conflict marker. Both need correction before the merge workflow can reliably apply the plan's safeguards.
- Chunk 10 of 17: The changes have gaps in the repair guard, conflict cleanup, timeout handling, and failed-lane reporting that can leave the run in an incorrect state or mislead the developer.
- Chunk 11 of 17: The chunk has failures in fix-stage completion, repair budgets, and synchronization with main, as well as added comments that violate the clean-code rules.
- Chunk 12 of 17: The out-of-issue reporting can leave changed files and repairs unnamed, contrary to the plan's disclosure requirement.
- Chunk 13 of 17: The classifier has several cases that can stop a repairable lane or wait for the wrong reset time. Both files were reviewed against the requested axes.
- Chunk 14 of 17: The session timeout can leave child processes running, and two boundary cases prevent the planned timeout and conflict-repair behavior from working correctly.
- Chunk 15 of 17: The added tests cover the main repair and review flows. One duplicated fixture adds maintenance debt.
- Chunk 16 of 17: The chunk has two failure-path defects that prevent the lane from stopping or giving a usable recovery instruction as planned.
- Chunk 17 of 17: The assigned changes implement the relevant plan steps, but one new test breaks the project's enforced test structure rule.

## Findings

### 1. Discover the current remote default branch before using the cached ref

- **Severity:** blocking
- **Location:** `.yaawn/lib/yaawn-main-merge.ts:218`
- **What is wrong:** The plan's main-source decision requires fetching the remote's default branch, but this prefers the local `refs/remotes/<remote>/HEAD` symbolic ref. Git does not automatically update that ref when the remote changes its default branch. If the old branch remains, the lane fetches and merges the wrong branch; if it was deleted, the check is skipped. The same selection also supplies the review base, so committed changes may be reviewed against the wrong branch.
- **Suggested change:** In `.yaawn/lib/yaawn-main-merge.ts`, discover the remote's advertised HEAD before falling back to cached local information, and use that current branch for the fetch.
- **Action:** fixed — `fetchMain` now asks the remote for its advertised HEAD (`git ls-remote --symref`, name validated) first; the cached `refs/remotes/<remote>/HEAD` is only a fallback when ls-remote fails (yaawn-main-merge.ts + test)

### 2. Detect all Git conflict marker forms before committing

- **Severity:** blocking
- **Location:** `.yaawn/lib/yaawn-main-merge.ts:93`
- **What is wrong:** The marker pattern only recognizes exactly seven `<`, `=`, or `>` characters and does not recognize the `|||||||` diff3 base marker. Git supports a configurable `conflict-marker-size` attribute, so a file using a larger marker size can retain every marker and still pass `checkResolution`; a diff3 base marker left behind after partial resolution also passes. The run then stages and commits unresolved conflict text, violating plan step 11 and the conflict guardrail.
- **Suggested change:** In `.yaawn/lib/yaawn-main-merge.ts`, recognize diff3 base markers and marker lengths used by Git, including lengths other than seven, before accepting a resolution.
- **Action:** fixed — conflict scan reads the file's `conflict-marker-size` (`git check-attr`, default 7) and rejects `|||||||` and markers of that size or longer (yaawn-main-merge.ts + tests)

### 3. A repair can move a skip marker onto a different test

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/repair-guard.ts:245`
- **What is wrong:** The guard compares only the total number of each marker in a file. A repair can remove an existing `it.skip` from one test and add `it.skip` to a failing test in the same file; the count is unchanged and the new skipped test is accepted. This violates plan decision 16, which prohibits added skip markers, and weakens the guardrail against unattended test suppression.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/repair-guard.ts`, compare marker-bearing additions against the actual pre-session diff or equivalent test identities so moving a marker to a different test is rejected while unchanged markers remain allowed.
- **Action:** fixed — `addedMarkers` also pairs trimmed lines as multisets: a new marker-bearing line (a skip moved to another test) is rejected, an identical moved line stays allowed (repair-guard.ts + tests)

### 4. Undoing a repair does not restore the index

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/repair-guard.ts:444`
- **What is wrong:** The snapshot and restore cover working-tree content but never capture or restore the real index. If a repair stages a forbidden CI change and the guard restores the worktree, the forbidden version remains staged; likewise a staged change with its worktree reset to the original is invisible to the tree comparison. The session is therefore not restored to its pre-session state as required by plan step 6 and decision 16, and a subsequent Git operation can retain or commit the rejected change.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/repair-guard.ts`, snapshot and validate the real index as well as the worktree, and restore its original entries whenever a repair is undone or reject index changes before proceeding.
- **Action:** fixed — snapshot records the real index (`git ls-files --stage -z` + index bytes); any changed index entry is a violation and undo/restore writes the original index back via `index.lock`, failing closed (repair-guard.ts + tests)

### 5. Failed conflict sessions leave unrelated edits behind

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/main-sync.ts:190`
- **What is wrong:** When a conflict session edits an unrelated file, `commitResolvedMerge` detects it and returns a problem, but this path only aborts the merge. The pre-session repair snapshot is not restored when the guard itself passed, and `git merge --abort` does not remove unrelated untracked files or reliably revert unrelated edits. Those unauthorized edits remain in the failed lane despite plan decision 9 limiting the session to conflicted files.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/main-sync.ts`, retain the pre-conflict snapshot and restore the session's changes when resolution fails before aborting the merge, including unrelated added files.
- **Action:** fixed — a failed conflict session (guard violation, incomplete, failed resolution check/commit, thrown error) now restores the pre-session snapshot (worktree + index, removing only files the session added) and the stage files before `git merge --abort` (main-sync.ts, guarded-repair.ts exports, target-run.test.ts)

### 6. An outside repair verdict does not stop later targets

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/implement-stage.ts:134`
- **What is wrong:** An `outside: expired login`, `outside: full disk`, or `outside: undeclared tool` verdict stops this stage and records a blocker, but does not set the lane's `handle.outsideCause`. The target runner uses that field to skip remaining targets, so an outside cause reported by an implement repair lets the lane continue launching work on later targets. This violates plan decisions 7 and 32.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/implement-stage.ts`, propagate an outside repair verdict to the lane's outside-cause state before stopping so subsequent targets are skipped with the same unblock reason.
- **Action:** unresolved — not applied — finding is wrong: an outside repair verdict is recorded as an `outside-verdict` blocker, and `TargetRuns.runStop` returns it as the run stop via `isOutsideBlocker`, so later targets are already skipped; added a target-run.test.ts case proving the next target is skipped

### 7. Main checks stop after three merges

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/repair-loop.ts:97`
- **What is wrong:** The loop skips every subsequent main check after three successful or conflict-resolved merges. If main moves again while a stage is still repairing, the next repair runs without fetching and rerunning against the new main. This violates design decision 8 and plan step 12, which require the check before each repair session; the only planned limits are on repair sessions, not merges.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/repair-loop.ts`, remove the merge-count cutoff and check main before each repair as specified.
- **Action:** fixed — removed the 3-merge cap: main is checked before every repair session, with at most one merge before each repair so the loop stays bounded by the repair budget (repair-loop.ts + tests, SKILL.md limit text)

### 8. A timed-out fix pass can be treated as successful

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/review-stage.ts:396`
- **What is wrong:** `runPassOnce` records but otherwise ignores the session result. A timed-out session returns `null`, yet if it checked its steps before hanging, or timed out before creating any fix steps in an otherwise completed progress log, `attempt` reports success and the target can proceed. This violates design decision 29: a timed-out session is a failed attempt.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/review-stage.ts`, retain the incomplete session result and make the fix attempt fail and enter the repair loop even when the progress log has no unchecked steps.
- **Action:** fixed — a fix pass whose session returns `null` (timeout / stopping lane) now fails the attempt even with checked fix steps, so its repair reruns it (review-stage.ts `FixStage` + target-run.test.ts)

### 9. An incomplete repair review can pass as a clean review

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/repair-review.ts:112`
- **What is wrong:** A report containing `## Verdict` and `weakened: 0` but no `## Findings` section is accepted because the missing section produces zero finding bodies. A session can therefore leave a truncated report and still pass the weakened-test check, contrary to design decision 17 and the fail-closed review contract.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/repair-review.ts`, require a Findings section and an explicit `No findings.` for a zero verdict before accepting the report; retry incomplete reports.
- **Action:** fixed — repair-review report is unreadable (retried with its reason) when `## Findings` is missing or `weakened: 0` comes without `No findings.`, matching the prompt's format (repair-review.ts + tests, fixtures updated)

### 10. Saved repair diffs can disappear before the repair review

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/session-files.ts:216`
- **What is wrong:** `savedRepairDiffs` discovers only files still present and silently filters out non-regular entries. A later repair session can delete or replace an earlier saved diff in `.yaawn/plans/`, which the repair snapshot excludes; the repair review then receives an incomplete list or no diffs at all, in which case it passes without reviewing that repair. This violates plan step 14 and the OWASP A06/A10 requirement that the test-weakening guard fail closed.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/session-files.ts`, retain and validate the expected saved diffs for the current stage and fail the review if any is missing, replaced, or modified after it was saved.
- **Action:** fixed — the run keeps a sha256 of each repair diff it saves (`saveRepairDiff`/`removeRepairDiff`); `savedRepairDiffs` lists recorded diffs and throws when one is missing, not a regular file, or changed, failing the stage closed (session-files.ts, repair-guard.ts, repair-review.ts + tests)

### 11. Repair summary hides changes beyond its display limits

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/run-result.ts:91`
- **What is wrong:** After ten distinct lines the result replaces all remaining descriptions with a count; the fallback at line 71 also uses a helper that lists only five files. Thus a repair touching six unlisted files, or a run with more than ten out-of-issue repairs, leaves the remaining work unnamed. This violates plan step 15 and design decisions 13 and 14, which require each out-of-issue repair to be named and unnamed changed files to be identified.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/run-result.ts`, emit enough bounded lines to identify every out-of-issue repair and every otherwise unnamed changed file instead of replacing them with counts.
- **Action:** fixed — removed the 10-line cap and count line; unnamed changed files are packed into as many ≤200-char lines as needed (over-long names split, never cut), so every repair and file is named (run-result.ts + tests)

### 12. Cross-check accepts file names that never appear in the result

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/run-result.ts:68`
- **What is wrong:** The cross-check searches the raw verdict with `includes` before the result line is sanitized and cut to 200 characters. For example, a long verdict can mention `lib/a.ts` near its end; the check treats that file as named, but the displayed line truncates the name and no fallback is added. A substring such as `lib/a.ts` inside `lib/a.ts.backup` also incorrectly counts as naming the former. This violates plan step 15 and design decision 14's requirement that changed files without a visible name get a fallback line.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/run-result.ts`, check whole file names against the final sanitized, length-limited text and add fallback lines for names that are not actually visible.
- **Action:** fixed — cross-check runs on the sanitized, length-limited text actually displayed (without the prefix) and matches whole paths with path-character boundaries via `indexOf`, no regex from model text (run-result.ts + tests)

### 13. Workspace manifests beyond two levels are ignored

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/session-retry.ts:443`
- **What is wrong:** The plan's cause check treats a tool as outside only when no project manifest or lockfile declares it. A workspace at `packages/group/app/package.json` is never searched, so a missing tool declared there is reported as undeclared and the lane stops instead of repairing its installation. The same false conclusion occurs when the 200-file or 8 MiB caps omit the declaration.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/session-retry.ts`, search project manifests throughout the workspace and treat incomplete or failed searches as unknown rather than proof that the tool is undeclared.
- **Action:** fixed — declaration search covers the whole tree (skips node_modules/dot-dirs, no symlinks) and returns declared/undeclared/unknown; a hit cap, unreadable dir/file, oversize or invalid package.json gives unknown → repair path (`toolDeclaration` in session-retry.ts + tests)

### 14. A script reference is mistaken for a tool declaration

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/session-retry.ts:433`
- **What is wrong:** The whole-token search counts any occurrence in a manifest as a declaration. For example, `package.json` containing `"scripts": { "test": "foo" }` but no dependency on `foo` makes a missing `foo` look declared. The plan requires an undeclared tool to end the lane without repair, but this case instead enters the repair loop.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/session-retry.ts`, distinguish dependency or tool declarations from script references and other unrelated manifest text when deciding whether the tool is declared.
- **Action:** fixed — package.json is parsed: only dependency-field keys and `bin` count as declarations; a script-only mention is undeclared only beside an npm lockfile that doesn't list the command, else unknown (pnpm/yarn/bun/no lockfile) so differently-named bins still get repaired (session-retry.ts + tests)

### 15. Codex disk errors are discarded before classification

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/session-retry.ts:246`
- **What is wrong:** All Codex stderr lines without an uppercase `ERROR:` prefix are discarded before the full-disk check. A failed session reporting `Error: ENOSPC: no space left on device` therefore receives no full-disk classification when the free-space probe is unavailable or still reports at least 1 GiB, despite the plan explicitly requiring ENOSPC to end the lane as an outside cause.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/session-retry.ts`, retain reliable disk-full evidence from Codex stderr for the disk check while keeping transcript text separate from agent-specific login and outage signals.
- **Action:** unresolved — not applied — Codex is a Rust binary, so a Node-style `Error: ENOSPC` line in its stderr is transcript text (e.g. command output); counting it would falsely stop lanes, while Codex's own `ERROR: … No space left on device` line and the <1 GiB free-space probe already classify a real full disk

### 16. Timed-out session descendants can continue running

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/sessions.ts:345`
- **What is wrong:** Plan step 10 and design decision 29 require the timed-out session's process group to be killed. If the leader exits on SIGTERM while a descendant ignores it, the exit handler cancels the scheduled SIGKILL and sends only another SIGTERM. The descendant can continue editing the worktree while the stage starts a repair or review, defeating the timeout and potentially interfering with subsequent work.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/sessions.ts`, ensure timed-out process groups receive the escalation even when their leader exits, and wait for cleanup before allowing the stage to continue.
- **Action:** fixed — new `SessionTimeout`: SIGTERM to the group, probe every 250 ms, SIGKILL after the 10 s grace even when the leader already exited; the session settles only after the escalation finished (sessions.ts + tests)

### 17. Failure evidence is truncated before classification

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/sessions.ts:114`
- **What is wrong:** Plan steps 9 and 10 require known outside causes and usage limits to be detected before a repair. `keepTail` retains only 20 lines, so an authentication, disk, rate-limit, or outage message followed by more than 20 lines of diagnostics is discarded before the classifier sees it. The lane then treats the failure as an internal problem and may spend repair sessions or fail instead of waiting or stopping for the actual cause.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/sessions.ts`, retain or classify failure evidence independently of the 20-line display tail so relevant signals survive subsequent diagnostic output.
- **Action:** fixed — classifier evidence uses a separate bounded buffer (`sessionEvidenceLimits`: 200 lines × 500 chars) via `keepTail` limits; the 20-line display tail is unchanged (sessions.ts, lane-output.ts, session-retry.ts + test)

### 18. Implement repair test can pass without a repair

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/target-run.test.ts:510`
- **What is wrong:** The test asserts only the overall success result. If the implement stage incorrectly treats the unchecked step as complete or skips it, the lane can succeed without invoking the repair callback, so this test would still pass. This violates the clean-code requirement that tests be self-validating for the behavior they claim to cover.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/target-run.test.ts`, also assert that the repair session ran and that it checked the progress step before the lane succeeded.
- **Action:** fixed — added two one-assertion tests sharing the setup: exactly one repair session ran, and Step 1 is checked after the run (target-run.test.ts)

### 19. Outside causes do not stop the verification repair loop

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/verify-stage.ts:193`
- **What is wrong:** When a verification repair session detects an expired login, full disk, or lasting outage, `runSession` records `handle.outsideCause`, but this function continues as if the repair completed and can return `repaired`. The loop reruns all verification commands and may attempt further repairs; if a flaky command now passes and there is no saved repair diff, the target can even be recorded as passed despite the outside cause. This violates design decisions 6 and 7, which require the lane to stop on a known outside cause.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/verify-stage.ts`, check the session's outside cause immediately after `runSession` and stop the repair loop with a foreign failure before rerunning verification.
- **Action:** fixed — `runFixSession` checks `handle.outsideCause` after the guard (kept or undone) and stops the loop as `foreign` before rerunning commands or syncing main (verify-stage.ts + tests)

### 20. Relaunch discards repairs that still need review

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/verify-stage.ts:384`
- **What is wrong:** If verification repairs make the commands pass but the repair review finds a weakened test or cannot produce a readable report, verification fails while the repair changes remain in the worktree. On relaunch this call removes their saved diffs before the commands run; if they still pass, there are no current repair diffs and the review is skipped, so the same unreviewed or known-weakened changes can receive a passed verification record. This violates design decision 17's repair-review guardrail.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/verify-stage.ts`, retain and review outstanding repair diffs across a failed verification relaunch until their review succeeds or the corresponding changes are removed.
- **Action:** fixed — stage start no longer deletes leftover repair diffs: `prepareRepairReview`/`keepEarlierRepairDiffs` merge them into an earlier-repairs diff that is reviewed on relaunch; diffs are removed only after a passing review; weakened To-unblock line names deleting the stage's saved diffs (verify-stage.ts, review-stage.ts, repair-review.ts, session-files.ts, unblock.ts, SKILL.md + tests)

### 21. Conflict unblock instruction assumes an active merge

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/unblock.ts:119`
- **What is wrong:** The conflict recovery path aborts the unsuccessful merge before recording this blocker, so the worktree normally has no merge or conflict markers to resolve and no merge to commit. Telling the developer to resolve and commit that already-aborted merge omits the action needed to recreate it, contrary to design decisions 9 and 31's actionable unblock instruction.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/unblock.ts`, tell the developer to start the merge of the remote default branch again before resolving and committing its conflicts, then relaunch the lane.
- **Action:** fixed — conflict blocker now carries the merged remote ref and whether the abort worked; after an aborted merge the To-unblock line says to merge that ref again, resolve, commit, then relaunch (unblock.ts, main-sync.ts, yaawn-main-merge.ts + tests)

### 22. Cached remote HEAD takes precedence over the actual default branch

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-main-merge.ts:218`
- **What is wrong:** Plan step 11 and Question 5 require fetching the remote's default branch. `refs/remotes/<remote>/HEAD` is a local symbolic ref and is not automatically updated when the server changes its default branch. Because it is preferred over the advertised HEAD, a renamed or changed default branch makes the run fetch the old branch, or skip the merge if that branch was deleted; fixes on the current default branch are missed.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-main-merge.ts`, discover the advertised remote HEAD before relying on the cached symbolic ref, and handle failure to determine the current default without treating a stale ref as authoritative.
- **Action:** fixed — same fix as Fix 1 — advertised remote HEAD before the cached symbolic ref; an invalid advertised name skips instead of trusting the stale ref

### 23. Diff3 ancestor markers pass the conflict scan

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-main-merge.ts:93`
- **What is wrong:** The marker pattern recognizes `<<<<<<<`, `=======`, and `>>>>>>>`, but omits Git's `|||||||` ancestor marker used by diff3 and zdiff3 conflict styles. If a conflict session removes the other markers but leaves the ancestor marker, `checkResolution` reports the file clean and the run commits it. This violates plan steps 11 and 12, which require checking that no conflict markers remain.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-main-merge.ts`, include `|||||||` in the conflict-marker scan and reject a resolution containing that marker.
- **Action:** fixed — same fix as Fix 2 — `|||||||` ancestor markers now fail the resolution check

### 24. A new skip can replace an existing skip undetected

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/repair-guard.ts:247`
- **What is wrong:** The guard compares only the total number of each marker in a file. A repair can remove `it.skip` from one test and add it to a different test, leaving the count unchanged; the guard accepts the newly skipped test. This violates plan step 6 and design decision 16, which prohibit adding skip or disable markers.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/repair-guard.ts`, compare the actual added marker-bearing changes rather than only per-file totals, so a marker newly applied to a different test is rejected while a genuinely unchanged moved line can be recognized.
- **Action:** fixed — same fix as Fix 3 — line-level marker comparison instead of per-file totals only

### 25. Failed conflict sessions can leave unrelated files behind

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/main-sync.ts:214`
- **What is wrong:** When a conflict session creates an unrelated untracked file, the guard accepts it and `commitResolvedMerge` rejects the resolution as an unrelated change. The subsequent `git merge --abort` does not remove that untracked file, and the pre-session snapshot is never restored. The failed lane therefore retains an unauthorized conflict-session edit, contrary to the conflict-only restriction in plan step 12 and the rollback requirement of OWASP A10.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/main-sync.ts`, restore the pre-session snapshot when a conflict session fails its resolution checks or otherwise cannot be committed, including removal of unrelated untracked files, before abandoning the merge.
- **Action:** fixed — same fix as Fix 5 — unrelated untracked files from a failed conflict session are removed before the merge is abandoned; pre-existing untracked/ignored files are kept

### 26. A timed-out implement session can be treated as successful

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/implement-stage.ts:216`
- **What is wrong:** `runSession` returns `null` for a timeout, but this path accepts a checked progress step regardless of the return value. If an agent checks off a step before hanging, the stage can advance or finish even though the session was killed partway through. This contradicts design decision 29 and plan step 10, which require a timed-out session to be a failed attempt.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/implement-stage.ts`, treat a timeout or incomplete session as a failed attempt even when it changed the progress log, while preserving the intended handling of ordinary nonzero exits.
- **Action:** fixed — a `null` session result (timeout / stopping lane) now fails the implement attempt even when the session checked a step, so the repair loop reruns it; ordinary nonzero exits still defer to the progress log (implement-stage.ts + target-run.test.ts timeout case)

### 27. A failed process can publish a successful lane result

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/lane-results.ts:108`
- **What is wrong:** The caller marks a lane failed when its process exits nonzero or abnormally, but this function returns any existing worktree result unchanged. If the child writes an all-done result and then fails before exiting, the saved result still says all targets are done and has no To-unblock line. This violates plan step 16 and design decisions 31 and 33 for failed lanes.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/lane-results.ts`, reconcile the result with `run.state` and emit a failed-lane result ending in a To-unblock line when the child failed despite a successful-looking worktree result.
- **Action:** fixed — a failed lane whose own result reports every target done keeps that result and ends with a new `lane-failed-after-result` To-unblock line (lane-results.ts, unblock.ts, SKILL.md + target-run.test.ts)

### 28. A failed fix session can pass without fixing any findings

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/review-stage.ts:320`
- **What is wrong:** Plan step 8 requires unchecked fix work to trigger a repair. If the fix session times out or fails before adding fix steps, the existing implementation progress log can still contain only checked steps. `attempt` ignores the session result and `outcome` treats that log as a pass, so even blocking review findings can remain unfixed while the lane continues. An outside cause can similarly be missed because `stopBeforeRepair` is reached only after a failed attempt. This violates the plan's fix and cause-check decisions.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/review-stage.ts`, propagate incomplete sessions and outside causes into a failed attempt, and require evidence that the applicable findings were processed before passing the fix stage.
- **Action:** fixed — fix attempt also fails on `handle.outsideCause` (so `stopBeforeRepair` stops before a repair) and when fix steps 1..blocking (blocking pass) or 1..all (non-blocking pass) are missing or unchecked, via new `firstOpenFix` (review-stage.ts, progress-log.ts + tests)

### 29. Repair review retries receive a fresh stage budget

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/repair-review.ts:280`
- **What is wrong:** Plan step 14 requires unreadable repair-review reports to be retried under the fix or verify stage's budget. Starting a new `runRepairLoop` resets both counters, so a stage that already used ten repairs can start additional retries, exceeding the per-stage cap and bypassing its no-progress history.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/repair-review.ts`, run report retries using the originating stage's remaining repair budget and progress streak.
- **Action:** fixed — `runRepairLoop` takes an optional shared budget (repairs used + no-progress streak); fix and verify stages share one budget with `reviewStageRepairs`, so report reruns spend the stage's remaining cap (repair-loop.ts, repair-review.ts, review-stage.ts, verify-stage.ts + tests)

### 30. The loop stops checking main after three merges

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/repair-loop.ts:97`
- **What is wrong:** The new merge cap silently skips every subsequent fetch after three merges. If main advances again before a later failure, the stage starts a repair without incorporating a potentially relevant fix. This contradicts design decision 8 and plan step 12, which require the check before a repair on each failure and do not set a merge limit.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/repair-loop.ts`, remove the merge-count cutoff and continue checking main before each eligible repair.
- **Action:** fixed — same fix as Fix 7

### 31. A repair review can pass without a findings section

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/repair-review.ts:111`
- **What is wrong:** A report containing `## Verdict` and `weakened: 0` but no `## Findings` produces an empty findings list and is accepted as clean. An incomplete report therefore bypasses the required review of saved repair diffs instead of being retried, contrary to plan step 14 and OWASP A10's fail-closed handling.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/repair-review.ts`, require a present, readable Findings section before accepting a zero-finding verdict.
- **Action:** fixed — same fix as Fix 9

### 32. Added comments restate code behavior

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/repair-review.ts:71`
- **What is wrong:** The added comment repeats what `sectionLines` already expresses, and similar explanatory and redundant comments occur throughout the new repair-loop and review code. The applicable clean-code comments rule prohibits redundant comments and requires code to express behavior instead.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/repair-review.ts` and the other changed files in this chunk, remove redundant explanatory comments and use descriptive names where clarification is needed.
- **Action:** fixed — removed comments that only restated names in repair-review.ts and repair-loop.ts; why/contract comments kept

### 33. Output limits hide out-of-issue repairs and files

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.ts:71`
- **What is wrong:** Plan decisions 13 and 14 require every out-of-issue repair to be named and every otherwise unnamed changed file to be disclosed. `namedFiles` lists only five files, the resulting line is truncated to 200 characters, and `outOfIssueBlock` replaces lines after the first ten with a count. For example, a repair changing six unlisted files leaves the sixth unnamed; a long list can lose names even sooner. The reviewer cannot tell what else entered the branch from the count.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.ts`, emit as many length-limited lines as needed to preserve every repair and every unnamed file rather than replacing names with counts or truncating them away.
- **Action:** fixed — same fix as Fix 11

### 34. Substring matching mistakes a different path for a named file

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.ts:68`
- **What is wrong:** The cross-check required by plan decision 14 treats any substring as a file name. If both `src/foo.ts` and `src/foo.ts.bak` changed outside the plan and a verdict mentions only `src/foo.ts.bak`, the shorter path is incorrectly considered named and is omitted from the fallback disclosure.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.ts`, match complete path references rather than arbitrary substrings when deciding whether a changed file is named, and include paths whose references are ambiguous in the fallback disclosure.
- **Action:** fixed — same fix as Fix 12 — `lib/a.ts.backup` / `src/lib/a.ts` no longer count as naming `lib/a.ts`

### 35. Script references are mistaken for declared dependencies

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.ts:433`
- **What is wrong:** The plan's step 9 treats a missing tool as outside when no manifest or lockfile declares it. Searching the entire manifest for a token also matches a mere invocation: `{"scripts":{"test":"foo"}}` makes a missing `foo` look declared even when there is no dependency or lockfile entry. The lane then spends repair sessions on an undeclared tool instead of ending with the install instruction.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.ts`, inspect declaration fields or lockfile entries rather than arbitrary manifest text, so a command mentioned only in a script does not count as a declared dependency.
- **Action:** fixed — same fix as Fix 14

### 36. Declared tools beyond the search limits are treated as undeclared

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.ts:443`
- **What is wrong:** Step 9 requires searching the project's manifests and lockfiles, but this search stops at two directory levels, 200 manifests and 8 MiB per file. For example, a dependency in `apps/team/service/package.json` is never examined. An exit 127 for that declared tool is classified as an outside cause, ending the lane and skipping remaining targets instead of allowing repair to install it. Read errors are likewise treated as proof that the tool is absent.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.ts`, search the applicable project manifests and lockfiles without interpreting an incomplete or unreadable search as proof that a tool is undeclared.
- **Action:** fixed — same fix as Fix 13

### 37. Vibe's answer can be mistaken for a session failure

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.ts:249`
- **What is wrong:** The last ten nonempty stdout lines are treated as error evidence even when they are the agent's ordinary answer. If a failed session ends with an explanation quoting `login expired`, `usage limit`, or `service unavailable`, the classifier reports an outside login failure or waits instead of repairing the actual project failure. This violates the plan's distinction between known outside signals and project failures.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.ts`, identify Vibe's actual error output or structured failure boundary before applying the signal patterns, and do not classify quoted answer text as a CLI error.
- **Action:** fixed — Vibe failures are classified from stderr only; its stdout answer text is no longer read as CLI error evidence (no reliable error boundary in stdout) (session-retry.ts + tests)

### 38. Reset times discard their stated time zone

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.ts:302`
- **What is wrong:** The parser removes every parenthesized time zone and interprets the clock in the machine's local zone. A message such as `resets 3pm (Europe/Berlin)` on a machine configured for UTC is therefore converted to a different instant, violating the plan's requirement to wait until the stated reset plus 30 seconds. A zone ahead of the machine can also cause an early retry and repeated waits.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.ts`, interpret an explicitly stated time zone when converting a reset to an instant, or treat an unsupported zone as an unreadable reset and use the probe schedule.
- **Action:** fixed — a parenthesized IANA zone is honoured via `Intl.DateTimeFormat` (offset re-read for DST, next-day/year rollover in that zone); an unknown zone makes the reset unreadable → probe schedule (session-retry.ts + tests)

### 39. Escalation is cancelled while descendants can still run

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.ts:345`
- **What is wrong:** When a timed-out session's group leader exits on SIGTERM, this cancels the scheduled SIGKILL. `killLeftovers` sends only another SIGTERM, so a descendant that ignores SIGTERM can keep running and modifying the worktree after the stage has resumed. This violates plan step 10 and decision 29, which require the timed-out process group to be killed, and the OWASP A10 resource-cleanup check.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.ts`, ensure surviving members of a timed-out process group are terminated before the session settles, including when the group leader exits before the grace period.
- **Action:** fixed — same fix as Fix 16

### 40. Large valid session timeouts fire immediately

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.ts:292`
- **What is wrong:** Node timers overflow above 2,147,483,647 ms and fire almost immediately. The settings accept positive whole minutes, so a valid `sessionTimeoutMinutes` of 35792 or more causes every session to time out immediately instead of after the configured duration. This violates plan steps 3 and 10 and decision 29.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.ts`, schedule long session timeouts in bounded intervals until the configured deadline, as the wait implementation already does.
- **Action:** fixed — session deadline uses the existing `waitUnlessAborted` (≤24 h chunks), so timeouts above 2^31-1 ms no longer fire immediately (sessions.ts + test)

### 41. Conflict prompt changes valid file names

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-specs.ts:427`
- **What is wrong:** `sanitizeStepText` collapses repeated whitespace, replaces backticks, and truncates long strings. Those characters and long paths can occur in valid Git file names, so the conflict session is told to edit a different path and cannot resolve the actual conflict. This violates plan step 12 and decision 9.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/session-specs.ts`, represent conflict paths losslessly in a safely delimited or escaped format and instruct the session how to interpret that format.
- **Action:** fixed — conflict paths are listed losslessly as one JSON string per line (`jsonStringLine`, also escaping U+2028/9 and bidi/zero-width chars); conflict-prompt.md explains decoding (session-specs.ts, assets/conflict-prompt.md + tests)

### 42. Verify continues after an outside cause in a repair session

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/verify-stage.ts:193`
- **What is wrong:** Plan steps 9 and 10 require an expired login, full disk, undeclared tool, or lasting outage found by an agent session to end the lane. `runSession` records such a cause on `handle.outsideCause`, but this path ignores it and treats a missing verdict as a repair. The loop reruns verification and can fetch and merge main or consume further repair attempts before the target stops. A guard violation also returns `undone` without checking the outside cause.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/verify-stage.ts`, check `handle.outsideCause` after the guard has handled the session's changes and stop the repair loop with a foreign failure before retrying verification or syncing main.
- **Action:** fixed — same fix as Fix 19

### 43. Conflict recovery asks to resolve an aborted merge

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/unblock.ts:119`
- **What is wrong:** Plan steps 12 and 16 require the run to abort an unresolvable merge and provide an actionable unblock line. The conflict handler aborts the merge before recording this blocker, so the worktree no longer contains the conflicts or an in-progress merge to resolve and commit. Following this instruction cannot complete the stated action.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/unblock.ts`, tell the developer to initiate the merge of the remote default branch again before resolving the named conflicts and committing it, then relaunch the lane.
- **Action:** fixed — same fix as Fix 21

### 44. Two independent key checks share one test

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/config/config.test.ts:1511`
- **What is wrong:** The test asserts two independent exported constants. This violates the TypeScript clean-code instruction requiring one assertion per test and makes the second check unreachable when the first fails.
- **Suggested change:** In `packages/workflow/cli/src/config/config.test.ts`, split the two key assertions into separate tests, each named for the constant it checks.
- **Action:** fixed — split the key test into two tests, one per constant (config.test.ts)

### 45. Blocking review fixture is duplicated

- **Severity:** non-blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/target-run.test.ts:746`
- **What is wrong:** The same multiline `oneBlockingFinding` fixture is defined in both the fix repairs and repair review groups. Changes to the report format must be repeated in both places, contrary to the clean-code rule against duplication.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/target-run.test.ts`, define the shared blocking review fixture once at the enclosing scope and use it in both groups.
- **Action:** fixed — `oneBlockingFinding` defined once in the enclosing `run` suite and reused by both groups (packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts, synced to .yaawn/)

### 46. Duplicate review fixture and repair prompt matcher

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts:746`
- **What is wrong:** The clean-code rule against duplication is violated by a second copy of the same `oneBlockingFinding` fixture and `isRepair` matcher already defined in the fix repairs group. Changes to the review format or repair prompt must be kept in sync across both copies.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts`, define the shared fixture and matcher once in the enclosing `run` suite and reuse them in both groups.
- **Action:** fixed — `oneBlockingFinding` and `isRepair` defined once in the enclosing `run` suite and reused by both groups (packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts)
