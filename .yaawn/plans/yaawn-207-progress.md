# Progress: #207 — Overnight runs change installed yaawn files that the next update overwrites

## Steps

- [x] Step 1 — `outside: yaawn defect` + `yaawn-defect:` lines parsed into `RepairVerdict.yaawnDefects`; new cause/blocker `yaawn-defect` fails only its target; `**yaawn defects:**` section in `targetResult`
  - defects reach the result inside the new `yaawn-defect` blocker (unblock.ts), NOT on `SessionHandle` — step 4 must move `targetResult`'s source to the handle when it records defects there
  - `out-of-issue:` and `yaawn-defect:` share one parse helper; cap constant renamed `maxVerdictListLines`; malformed lines (no ` — `, no file, no symptom) dropped
  - repairs stop via existing `stopOnVerdict` (status is an `outside` verdict); `handle.outsideCause` is not set, so `isOutsideBlocker` stays false and the next targets run
  - no backtick escaping yet in the result (step 4); lines are single-line and control-char free already
  - cli `packages/workflow/cli/src/metrics/failure-causes.test.ts` (list equality) now fails until step 7 adds the cause there
  - prettier --check flagged the 7 touched files (not checked whether pre-existing); left for the verify stage
  - red confirmed: target-run.test.ts#fails the target on a yaawn defect a repair reports, without another repair, and still runs the next target failed with cause 'gave-up' instead of 'yaawn-defect' and 2 repair sessions instead of 1 (`outside: yaawn defect` parsed as status none; no `**yaawn defects:**` section)
- [x] Step 2 — `installedPayloadPaths` gains `.yaawn/.gitignore`, `.github/ISSUE_TEMPLATE/yaawn-*` and the 5 linker paths; new `isInstalledPayloadPath(path)` matcher in `yaawn-paths.ts`
  - matcher = one anchored regex from the list with git's default pathspec semantics (`*` crosses `/`, any entry also matches everything below it); no dependency — picomatch/minimatch stop `*` at `/`
  - test derives the overwritten paths from `install-tasks.json` (all targets: removeFirst globs + every non-seed-only source file, top-level renames applied, `node_modules` skipped) and checks each with the matcher; a third test fails on a `.yaawn/`/`.github/` list entry no install writes; linker paths are only spot-checked here (step 3 owns their completeness)
  - the longer list also widens `outsideInstalledPayload`, so review-diff and the repair diff now skip the new paths too (intended, decision 4)
  - red confirmed: yaawn-paths.test.ts#covers every path an install overwrites and #accepts the installed path … failed with false (stub `isInstalledPayloadPath` returning false; new paths missing from the list)
- [x] Step 3 — `linker.ts` exports `linkPaths(prefix)` (deduped, from `LAYOUT`, no production caller); `link.test.ts` checks every link path but `AGENTS.md` matches `isInstalledPayloadPath`
  - entry folders yield `<folder>/<prefix>*`; the test swaps `*` for a concrete name before matching, and asserts the unmatched paths equal exactly `['AGENTS.md']` (pins the exception both ways)
  - prefix is a parameter because `Linker` takes it from install/uninstall; the test passes `yaawn-`
  - red confirmed: link.test.ts#places links only on the installed payload list, AGENTS.md aside failed with [] instead of ['AGENTS.md'] (stub `linkPaths` returning no paths)
- [x] Step 4 — `readRepairVerdict` gates `yaawn-defect:` lines through `isInstalledPayloadPath` (cap counts only kept lines); `outside: yaawn defect` with none kept → `blocked` (blocked-step cause); defects recorded on new `SessionHandle.yaawnDefects` / `RunOutcome.yaawnDefects` via `recordYaawnDefects` (guarded-repair.ts, verify-stage.ts); result section deduped and escaped with `plainText`, shown on done targets too
  - the `yaawn-defect` Blocker lost its `defects` field: `targetResult` now reads the new `yaawnDefects` option (from the handle), so a `repaired` verdict's defects reach the result too
  - fallback reason: "the yaawn defect it reported names no installed yaawn file" — tail prints it as "… cannot pass — rework the plan: …"
  - every test-built `SessionHandle`/`RunOutcome` gained `yaawnDefects: new Map()`; main-update-conflict.ts and target-run.ts handles too
  - `tsc --noEmit` clean; tests not run beyond red (verify stage runs them)
  - red confirmed: session-files.test.ts#counts a yaawn-defect line only when its file is an installed yaawn file and #falls back to a blocked verdict … failed with off-list defects kept and status outside instead of blocked (no gate yet)
  - red confirmed: run-result.test.ts#lists each distinct defect once, also on a done target and #escapes file and symptom … failed with no `**yaawn defects:**` section (no `yaawnDefects` option yet)
  - red confirmed: verify-stage.test.ts#records a repaired verdict's yaawn defects for the result and passes failed with `handle.yaawnDefects` undefined (defects not recorded on the handle)
- [x] Step 5 — new `assets/installed-payload-block.md` (list filled as code-span bullets by `prompts.ts`) appended via `SessionSpec.installedPayloadRules` to implement, fix, verify-fix, repair, lane and main-update conflict sessions — not summarize/review/repair review; `repair-block.md` gains the exception, `outside: yaawn defect` and the `yaawn-defect:` line; session/fix prompts name the unchecked-step exception; conflict prompt keeps main's version
  - order: rule block BEFORE the repair block — the repair block must stay last (stubs in target-run/verify-stage tests read the verdict path from the prompt's end); so repair-block.md says "the section … above"
  - tried reading the block next to the script for every session: broke exact-prompt assertions in target-run.test.ts (`sessionsOf('fix')`, conflict stub JSON parse); instead `installedPayloadRules` holds the block path — lane sessions read the worktree `.yaawn/…` copy like every asset, the main update's conflict session reads it next to the script like its prompt
  - lane tests stub the block empty (target-run promptStubs, verify-stage beforeEach); `buildPrompt` drops empty appendices so stub prompts are unchanged; main-update-conflict.test's lane prompt points `installedPayloadRules` at the real asset; prompts.test copies the real asset into its temp project and mocks `sessionAgent`
  - a missing block file throws at prompt build (fail closed: no writing session without the rule)
  - the cause-id pin test appends the `yaawn-defect:` line format it extracts from repair-block.md, so the wording and the line format are both pinned
  - tests not run beyond red (verify stage runs them)
  - red confirmed: prompts.test.ts#appends the rule block … to the <session> session (7 writing sessions) and #places the rule block after (now: before) the repair block failed with no `## Installed yaawn files` in the prompt; #offers repair sessions only verdict wordings … failed with 4 wordings instead of 5 (no `outside: yaawn defect` in repair-block.md)
- [x] Step 6 — new `installed-changes.ts` (`InstalledPayloadWatch` before/after snapshot for first implement sessions and fix passes, `installedChanges` filter for guarded repair/verify-fix sessions, `conflictInstalledChanges` for main-sync conflict sessions) records `InstalledCheck`s on new `SessionHandle.installedChanges` / `RunOutcome.installedChanges`; `run-result.ts` writes `**Installed yaawn files changed:**` after the yaawn defects; `outOfIssueLines` drops installed paths
  - repair-guard.ts exports `changedSince(snapshot)` (diff only, no rules, no restore) and `pathsKeptFrom(paths, revision)` (`git --literal-pathspecs ls-tree -r`); `RepairGuardResult` unchanged — existing toEqual assertions on it stay valid
  - stage labels: `implement`, `fix`, `verify`, and `<stage> conflict` for a lane conflict session; a conflict session's listed file equal to MERGE_HEAD's version is not flagged (it kept main's version as the conflict prompt says); conflict flags are recorded only once the merge commits (an undone session leaves nothing)
  - snapshot/diff errors → one `{ kind: 'unchecked' }` note per session, shown as `- <stage> session not checked for installed yaawn file changes: <reason>` (plain text, ≤200 chars) in the same section; never fails the lane, reverts nothing
  - main-update-conflict.ts (main update, throwaway handle, not in Files to Change) gets only `installedChanges: new Map()` — no detection there
  - tests in new `installed-changes.test.ts` (own temp repo) instead of repair-guard.test.ts — the detection module owns them; every test-built handle/outcome gained `installedChanges: new Map()`
  - every implement chunk and fix pass now takes two worktree snapshots (hashes the tree): extra cost per session accepted per the plan; test dirs without git yield a note in the result — target-run tests init git, so none expected
  - `tsc --noEmit` clean; the 11 new tests pass; full suite left to the verify stage
  - red confirmed: installed-changes.test.ts (5 tests: flags a changed installed file/replaced link with its stage, conflict keeps the revision, snapshot-failure note) and run-result.test.ts#lists each changed file once per stage …, #notes a session whose check was skipped, #escapes the file name, #leaves out the installed yaawn files a repair changed failed with [] / no `**Installed yaawn files changed:**` section (stub module, no detection yet)
- [x] Step 7 — cli `FAILURE_CAUSES` gains `yaawn-defect` (outside, not agent-tied, key `metricsCauseYaawnDefect`, "yaawn defect" in wizard.json, key listed in messages.ts); new cli test pins its side and agent tie; the list-equality test step 1 broke now holds again
  - placed after `github-outage` with the other outside causes; no other cli code enumerates causes (report output iterates the table)
  - security lens: constant table and message text only, no input surface
  - red confirmed: failure-causes.test.ts (cli)#counts a yaawn defect as outside the project and tied to no agent failed with false (no `yaawn-defect` in the cli's `FAILURE_CAUSES`)
- [x] Step 8 — `plan-review.md` self-check gains a bullet: no Files to Change entry may match `installedPayloadPaths` (`.yaawn/lib/yaawn-paths.ts`); plan it in the payload source (`packages/workflow/agents/` in the yaawn repo) or drop it
  - points the agent at the list file instead of copying the patterns, so the check never drifts from the list; states the pathspec semantics (`*` crosses `/`, pattern covers its subtree) and names the team's own `.yaawn/` files as not listed
  - placed right after the Files-to-Change path bullet; no test pins plan-review.md, so no test written (doc-only step, no red line)
  - security lens: prose only, no input surface
- [x] Step 9 — `yaawn-implement/SKILL.md` gains an "Installed yaawn files" bullet (list, rule block, defect gate, `yaawn-defect` cause, detection), `outside: yaawn defect` + `yaawn-defect:` lines in the repair-block bullet, both result sections, and the "fails only its own target" exception; both metrics READMEs list `yaawn-defect` (outside, not agent-tied) after `github-outage`
  - `.yaawn/metrics/README.md` is the team's own file and already differs from the package copy (older wording); only the cause row was added there, nothing else synced
  - doc-only step, no test pins the wording, so no red line; security lens: prose only, no input surface
  - AC check: the plan has no acceptance criteria — the AC section stays `n/a`
- [x] Fix 1 — Update the outside-defect tests to supply a counted defect — both outside-defect cases in session-files.test.ts now carry an installed-file `yaawn-defect:` line (status case moved out of the empty-defects table into its own test); no-line fallback test kept [correctness c1]
- [x] Fix 2 — Detect changes to ignored installed files — detection now snapshots its own tree of every installed path (`installedPayloadTree`, ignored files included, repair-guard.ts) via `InstalledPayloadWatch` at every writing session incl. repair/verify-fix/conflict; guard rules/result unchanged; undone guarded sessions record leftover changes too; `pathsKeptFrom` sees ignored files; 4 tests in installed-changes.test.ts; git via arg arrays + literal pathspecs [correctness c1]
- [x] Fix 3 — Remove installed-file verdict lines from out-of-issue reporting — `outOfIssueLines` drops verdict lines naming a changed installed path (new `namesAnyPath`); shown texts from kept lines only, so co-named out-of-scope files still get an auto line; 3 tests in run-result.test.ts [correctness c1]
- [x] Fix 4 — Avoid storing ignored installed files in Git objects — installed-file detection now uses an in-memory `InstalledPayloadSnapshot` (path → `<mode> <type> <hash>`, `hash-object` without `-w`, symlink targets hashed in memory) instead of `treeOf`, so no installed file (ignored ones included) is written to `.git/objects`; `installedPayloadTree` → `installedPayloadSnapshot`, `pathsKeptFrom` compares against `ls-tree`; git via arg arrays, CR/LF/quoted paths hashed one by one; 2 tests in installed-changes.test.ts (no blob of an ignored file in the repo; kept symlink matches HEAD); limit: a nested repo's commit change is no longer seen [security c1]
- [x] Fix 5 — Synchronous snapshots repeatedly hash unrelated skill dependencies — `installedPayloadSnapshot` (repair-guard.ts) drops a wildcard-free listed path that is a real directory (a project's own `.vibe/skills` or `.claude/rules/yaawn`, which the linker skips), so its content is never listed or hashed; a link swapped for a real dir still shows as changed; 2 tests in installed-changes.test.ts; async part not applied — each lane is its own `tsx … lane` child process (parallel.ts), and the snapshot runs between sessions, so a sync snapshot stalls no other lane [performance c1]
- [x] Fix 6 — Use real agent settings in the prompt tests — removed the `vi.mock('./agent.js')` in prompts.test.ts; the `installed yaawn files` suite now `git init -b main`s its temp dir (git via arg array) and writes a real settings file at `settingsPath` assigning `claude` to every `sessionKinds` stage, so the real `sessionAgent` reads it [maintainability c1]
- [x] Fix 7 — Describe the installed-file watcher accurately — SKILL.md `**Detection**` bullet now describes the separate before/after in-memory installed-payload watcher (every writing session, ignored files included, nothing written to git objects, real-dir listed paths skipped) and its independence from the repair guard's snapshot; `**Repair guard**` bullet points to Detection [maintainability c1]

## AC → tests

- n/a — the issue has no acceptance criteria

## Manual checks (for the human, after the run)

- manual ui test — does not apply: the change touches prompts, run scripts, and the run result only, no UI; confirm no UI changed.

## Verification fixes

- verify-fix-1 — `npm test` — the payload-paths release check rejected the new `.agents/skills/yaawn-*` pathspec in `installedPayloadPaths` (plan decision 4; the link completeness test needs it); the check now also allows the `.agents/` pathspecs of that list, read from the list itself, next to the project's instructions; changed tests: `packages/workflow/cli/src/sync/payload.test.ts` — the allowed `.agents/` references grow by the linker's links named on the installed payload list, every other `.agents/` path still fails
- verify-fix-1 — changed files (recorded by the run): `packages/workflow/cli/src/sync/payload.test.ts`
