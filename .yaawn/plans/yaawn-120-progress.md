# Progress: #120 — Run verification commands and their fixes in the overnight run

## Steps

- [x] Step 1 — Tracer bullet: runner/parsing/step state/summary moved to lib/yaawn-verification.ts; new verify-stage.ts runs commands after review-fix and writes yaawn-<n>-verify-overnight.json
  - red confirmed: target-run.test.ts#runs every verification command after review and records each as passed failed with ENOENT on .yaawn/plans/yaawn-97-verify-overnight.json (no verify stage yet)
  - record has `fingerprint: null` as placeholder — Step 2 fills it with workingTreeFingerprint()
  - stage stops at the first failing command; record deleted at stage start so a crash never leaves a stale pass; any exception = failed (fail closed)
  - unreadable commands file counts as configured (stage runs and fails); missing file → stage skipped, no record
  - `verify` added to STAGES in stages.ts; review/fix extracted to reviewAndFix() in target-run.ts
  - verify.ts re-exports moved symbols; npm ci was run once to get vitest (no node_modules)
- [x] Step 2 — Fingerprint: workingTreeFingerprint(cwd) in lib/yaawn-verification.ts (temp GIT_INDEX_FILE, `git add -A -- . :(exclude).yaawn/plans :(exclude).yaawn/metrics`, `git write-tree`); verify-stage.ts now writes it into the record
  - red confirmed: yaawn-verification.test.ts#workingTreeFingerprint (all 5) failed with "workingTreeFingerprint is not a function" (not yet implemented)
  - temp index starts empty (no read-tree HEAD) so tracked files under the excluded dirs never leak in; gitignored files are not part of the hash
  - record type is now `fingerprint: string`; if fingerprinting throws, recordOutcome's catch writes no record and the stage fails (fail closed)
  - target-run.test.ts `run` beforeEach now runs `git init` in its temp dir (lanes are always git worktrees) and asserts a hex fingerprint
  - `.yaawn/lib/` copy not synced yet — Step 9 runs `npm run sync:self`
- [x] Step 3 — Timeout and fail-closed runner: new `runCommand(command, log, {timeoutMs, killGraceMs})` in lib/yaawn-verification.ts returns `{outcome, cause?: "tool-error" | "timed-out"}`; verify-stage.ts passes `overnightCommandTimeoutMs` (60 min)
  - `runCommandToLog` stays the live wrapper (no timeout, outcome only), so verify.ts is unchanged
  - timeout: log gets `timed out after 60 min`, process group SIGTERM, then SIGKILL after a 10 s grace and the run settles as failed even if the child never exits (fail closed)
  - tool error = spawn error (`failed to start:` line, group SIGKILL) or exit 126/127 (`tool error: exit <n> — cause outside the issue` line in the log); the cause is returned but verify-stage does not use it yet — Step 4 skips the fix session on `cause: "tool-error"`
  - interrupted (SIGINT/SIGTERM exit) stays `interrupted`; verify-stage maps every non-pass to failed
  - spawn error is tested through exported `awaitCommand` with a non-shell spawn of a missing binary (shell spawns never emit `error`)
  - red confirmed: yaawn-verification.test.ts#runCommand timeout/grace tests failed with "Test timed out" (no timeout yet); tool-error tests (exit 127, exit 126, spawn error) failed with missing `cause: "tool-error"`
- [x] Step 4 — Fix loop: verify-stage.ts runs up to `verifyFixBudget` (3) `verify-fix-<i>` sessions (kind "fix", prompt assets/verify-fix-prompt.md), rerunning all commands from command 1 after each own verdict; record gains `failure {step, command, log, cause: own|foreign}`
  - red confirmed: verify-stage.test.ts (8 cases) failed with no fix session run / `expected false to be true` / record without `failure`; session-files.test.ts verify-fix paths failed with "verifyFixSessionLabel is not a function"; progress-log.test.ts appendVerificationFixFiles (4) failed with "appendVerificationFixFiles is not a function"
  - verdict file: first non-empty line exactly `own` or `foreign` (then `reason: …`); verdict file removed before each session; missing/invalid verdict stops fixing and records failed own (secure default: an unverified session is never followed by a trusted rerun)
  - tool error → no session, cause foreign; changed commands file (snapshot always includes it, even if gitignored) → fail closed, cause own
  - file snapshot = sha256 per path from `git ls-files -co --exclude-standard` minus .yaawn/plans/.yaawn/metrics; symlinks hashed by target, never followed; changed list appended by `appendVerificationFixFiles` as a plain bullet at the end of `## Verification fixes` (created if missing), written via writeReportFile
  - pass requires no failure in this run AND all step states passed (a session writing verify-steps.txt cannot fake a pass); commands never reloaded after a fix
  - writeVerifyOvernight hardened: rm + `wx` (no symlink follow); `verifyTarget(target, tail, handle)` — target-run.ts passes the handle
  - assets/verify-fix-prompt.md exists only in packages/ — Step 9's sync:self copies it to .yaawn/ (runtime prompt path is .yaawn/…)
- [x] Step 5 — Relaunch: runInOrder runs only `runVerify` for an alreadyDone target when `verificationPending(target)` (verify-stage.ts); new `readVerifyOvernight`/`overnightRecordMatches` in lib/yaawn-verification.ts (Step 7 can reuse them)
  - red confirmed: target-run.test.ts#relaunches a failed verification without implementing or reviewing again failed with marker not created (done target skipped, verify stage never reran)
  - pending = not prototype, commands configured, and no record that is `passed` with equal commands (order-sensitive) and equal workingTreeFingerprint(); any read/fingerprint error = pending (fail closed)
  - readVerifyOvernight: lstat + O_NOFOLLOW, 1 MiB cap, shape-validated; a symlinked/oversized/malformed record counts as no record
  - interrupted run needs no extra code: verifyTarget deletes the record at stage start, so a relaunch sees no record and reverifies
  - a done target whose reverify fails becomes `failed`, so its pending dependents are skipped
  - test setup note: the review report must be written after the first run (before it, alreadyDone skips the whole first run)
- [x] Step 6 — Lane result: `targetResult` in run-result.ts appends a `### Verification` block (after Review) from readVerifyOvernight + readStepStates: `- step-<n> passed|failed|skipped — <command> — <log>`, then `failed in verification: <command> — <log>` (+ ` — cause outside the issue` if foreign)
  - commands come from the record (not the commands file), so the block shows what actually ran; no/untrusted record → no block (prototypes, no commands)
  - record strings are stripped of control chars (one line each) so a tampered record cannot forge result lines; block ends with a blank line so the failure tail never joins it
  - red confirmed: run-result.test.ts#verification in the result (3 cases) failed with the result lacking the `### Verification` block (not implemented)
- [x] Step 7 — Morning verify: verify.ts preflight reads the overnight record of `<issue>` → skip (prints step lines + `overnight verification passed on this code — no command runs; …`), stop (`FAIL overnight verification failed — relaunch /yaawn-implement-plan <n>`), or live (`overnight verification does not match this code — the commands run live`); live `step 1` deletes the record; SKILL.md (packages copy) steps 1–3 updated
  - preflight gained an optional `worktreeSwitch` param (like step/summary) so tests can run it in a temp git repo
  - skip also requires the step states to show every command passed; otherwise live (fail closed — a record alone never skips)
  - only the record of the invoked issue is read; a group parent has no lane record and runs live as today
  - skip relies on the overnight `verify-summary.md` (written by the verify stage) for finish's summary guard — no change to finish
  - `oneLine` sanitizer duplicated from run-result.ts (left as is to keep Step 6 code untouched); `.yaawn/` SKILL.md/verify.ts copies synced in Step 9
  - red confirmed: verify.test.ts#preflight: overnight verification (skip, stop, live after code change, live after commands change) failed with no overnight lines printed / preflight returning true on a failed record (not implemented)
- [x] Step 8 — Metrics report: names.ts maps `verify-fix-<i>` → "verification fix <i>" (kind verifyFix) in a new `verify` stage after fix in STAGE_ORDER; messages metricsStageVerify/metricsSessionVerifyFix added to messages.ts + config/wizard.json; both metrics READMEs list the label
  - number beyond safe integers keeps the label as an other session (same numberIn guard as review-<i>)
  - red confirmed: index.test.ts#names each verification fix session and sorts them into a verify stage after the fix stage failed with verify-fix-<i> listed raw under the other stage (no verify stage yet)
- [x] Step 9 — Prompts and docs: fix-prompt.md, implement-plan SKILL.md (Verify section, description), verify-executed-plan SKILL.md (description/overview skip/stop/live), yaawn-glossary (Overnight run, Verification commands, new Overnight verification), project glossary Stage, index.html; `npm run sync:self` ran (copies Steps 1–8 code into .yaawn/)
  - glossary is grouped by topic, so "Overnight verification" sits right after "Verification commands" (not alphabetical)
  - verify-executed-plan overview said "nothing runs overnight" — corrected
- [x] Fix 1 — Test mocks internal project modules — target-run.test.ts and verify-stage.test.ts (both copies) now mock only `node:child_process` (fake `copilot` agent, `gh issue view`, `caffeinate`/`which`); real implement/review/sessions/run-result/keep-awake modules run; COPILOT_HOME and stdin stubbed to the temp dir; test names unchanged
- [x] Fix 2 — Run-specific metrics artifact is outside the planned source change set — not applied — the team versions per-run metrics (`.yaawn/metrics/runs/yaawn-*.jsonl` of earlier issues are tracked), the run itself is still appending session usage to this file, and keeping it out of the changeset is a staging decision for the human

## AC → tests

- AC-1 ← target-run.test.ts#runs every verification command after review and records each as passed
- AC-2 ← target-run.test.ts#runs every verification command after review and records each as passed, run-result.test.ts#shows every command as passed with its log, run-result.test.ts#names the failing command and its log, and shows later commands as skipped
- AC-3 ← verify-stage.test.ts#ends in a pass when an own fix makes the failing command pass
- AC-4 ← verify-stage.test.ts#records each fix session's usage under verify-fix-<i>
- AC-5 ← verify-stage.test.ts#records each fix session's usage under verify-fix-<i>, metrics/index.test.ts#names each verification fix session and sorts them into a verify stage after the fix stage
- AC-6 ← verify-stage.test.ts#notes the files a fix session changed in the progress log
- AC-7 ← verify-stage.test.ts#fails closed when a fix session changes the commands file
- AC-8 ← verify-stage.test.ts#fails with the command and its log after 3 fix sessions that never succeed, run-result.test.ts#names the failing command and its log, and shows later commands as skipped
- AC-9 ← verify-stage.test.ts#starts no fix session for a tool error and marks it foreign, verify-stage.test.ts#stops fixing after a foreign verdict, run-result.test.ts#says the cause lies outside the issue for a foreign failure
- AC-10 ← target-run.test.ts#relaunches a failed verification without implementing or reviewing again, target-run.test.ts#verifies again on relaunch when the code changed after a pass
- AC-11 ← verify.test.ts#skips the commands and prints the overnight results when the record passed on this code
- AC-12 ← verify.test.ts#runs live after the code changed, and step 1 deletes the record, verify.test.ts#runs live when the commands changed since the overnight pass
- AC-13 ← target-run.test.ts#runs no command and writes no record for a prototype
- AC-14 ← target-run.test.ts#runs as before without the commands file

## Manual checks (for the human, after the run)

- AC-7: only the commands-file change is enforced by the run; read a `verify-fix-<i>` session's diff and assets/verify-fix-prompt.md to confirm no test was skipped/deleted and no check loosened.
- manual ui test (Definition of Done) — applies: `index.html` changes in Step 9; eyeball the workflow section on the website.
- Docs (Step 9): read implement-plan/verify-executed-plan SKILL.md, glossaries, and index.html wording for accuracy against the implemented behaviour.
