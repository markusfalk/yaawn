# Summary: #120 — Run verification commands and their fixes in the overnight run

## The short version

Think of a night-shift worker. Before, they built the thing and went home. The morning shift still had to run the quality checks and fix what broke. Now the night shift also runs the checks and fixes what breaks. In the morning you find a finished, checked result instead of a to-do list.

The "quality checks" are the **verification commands**: the project's test, lint, and build commands listed in `.yaawn/yaawn-verification-commands.md`.

## What changed

**1. One shared checker.** Before, only the morning skill (`/yaawn-verify-executed-plan`) knew how to run the verification commands. That code moved into one shared helper, `lib/yaawn-verification.ts`. Now the overnight run and the morning skill use the same runner, the same logs (`verify-step-<n>.log`), and the same step states (`verify-steps.txt`). The morning skill still works as before.

**2. A new last stage in each lane.** A *lane* is one issue being worked on overnight in its own worktree. After the review-fix stage, a new `verify` stage (`verify-stage.ts`) runs the commands in order on the final code.
- Prototypes skip it. Throwaway code has no quality bar.
- Projects without a commands file skip it and behave as today.
- Each command gets 60 minutes. A hung command is stopped (first politely, then forcefully after 10 seconds) and counts as a failure.
- If a tool is broken (it cannot start, or the shell exits with 126/127, meaning "can't run" or "not found"), the failure is marked **foreign** — not this issue's fault — and nothing is fixed.
- Anything unexpected counts as a failure. It never counts as a pass ("fail closed").

**3. Fixing, with a budget.** For any other failure, a short fix session starts, named `verify-fix-<i>`. It uses its own prompt, `assets/verify-fix-prompt.md`.
- First, the session writes a **verdict**: did this issue cause the failure (`own`) or not (`foreign`)? `foreign` stops fixing.
- On `own`, it fixes the cause. The prompt forbids skipping or deleting tests, loosening checks, or editing the commands file.
- After each fix, every command reruns from the first one.
- A lane gets 3 fix sessions in total.
- If a session edits the commands file, or leaves no valid verdict, the run counts it as a failure instead of trusting it.
- Each fix leaves a note and its list of changed files under `## Verification fixes` in the progress log. These are plain notes, not checkboxes, so they never make a finished plan look unfinished.

**4. A fingerprint of the result.** At the end, the stage writes a small record: `.yaawn/plans/yaawn-<n>-verify-overnight.json`. It holds passed or failed, which command failed and why, the command list, and a **fingerprint**. The fingerprint is a hash of the files' contents — like a seal on a box. Any later edit breaks the seal. A plain commit of the same content does not. Files under `.yaawn/plans` and `.yaawn/metrics` are left out of the seal.

**5. The lane's result shows it.** The run result gets a `### Verification` block: one line per command (passed, failed, or skipped, with its log). On failure it names the command and its log, and says `cause outside the issue` when the failure was foreign.

**6. Relaunching.** Say an issue was already implemented and reviewed, but has no passed, still-matching record. Maybe verification failed, was interrupted, or the code changed. Relaunching `/yaawn-implement-plan` then runs only the verify stage — from command 1, with a fresh budget of 3. Nothing is implemented again.

**7. The morning check.** `/yaawn-verify-executed-plan` now reads the overnight record before running anything:
- **Passed, and seal and commands match:** skip the commands, print the overnight results, and go straight to the manual checks.
- **Failed, and they match:** stop and say "relaunch `/yaawn-implement-plan <n>`".
- **No match, or no record:** run the commands live, as today. The live run deletes the old record.

**8. Cost shows up.** `yaawn metrics` now lists each `verify-fix-<i>` session as "verification fix <i>" in a new verify stage after the fix stage. The new label text was added to `messages.ts` and `config/wizard.json`, and both metrics READMEs list it.

**9. Docs.** The fix prompt, both skill descriptions (`SKILL.md`), the yaawn glossary (new entry "Overnight verification"), the project glossary's "Stage" entry, and the website (`index.html`) describe the new stage and the morning skip rules. The verify skill's overview used to say "nothing runs overnight"; that was corrected. `npm run sync:self` copied everything into `.yaawn/`.

## Why

Running checks without fixing them would still leave the fix-and-restart loop to you. Doing both overnight removes that loop. The cost is longer runs and more tokens, which land while you sleep.

## Files

- New: `lib/yaawn-verification.ts` (+ test), `scripts/verify-stage.ts` (+ test), `assets/verify-fix-prompt.md` — each in `packages/workflow/agents/` and its `.yaawn/` copy.
- Changed in `yaawn-implement-plan`: `target-run.ts`, `stages.ts`, `session-specs.ts`, `session-files.ts`, `progress-log.ts`, `run-result.ts`, their tests, `fix-prompt.md`, `SKILL.md`.
- Changed in `yaawn-verify-executed-plan`: `verify.ts`, `verify.test.ts`, `SKILL.md`.
- Metrics CLI: `names.ts`, `index.test.ts`, `issue-details.ts`, `issue-details-render.ts`, `config/messages.ts`, `config/wizard.json`, both metrics `README.md`.
- Docs: both glossaries, `index.html`.

Every acceptance criterion (AC-1 to AC-14) is mapped to a test in the progress log.

## Manual checks

- **AC-7:** the run only enforces "the commands file was not changed". Read a `verify-fix-<i>` session's diff and `assets/verify-fix-prompt.md` to confirm no test was skipped or deleted and no check was loosened.
- **Manual UI test (Definition of Done):** `index.html` changed in Step 9. Eyeball the workflow section on the website.
- **Docs (Step 9):** read the implement-plan and verify-executed-plan `SKILL.md` files, the glossaries, and the `index.html` wording. Check they match the implemented behaviour.
