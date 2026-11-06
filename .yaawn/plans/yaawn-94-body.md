<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want the verification of an implemented issue to run right away in my current conversation, so that I get the results in the same sitting and can open the pull request without waiting.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** an implemented issue and a project with verification commands configured
  - [ ] **When** the developer starts the verification
    - [ ] **then** the commands run right away, and the developer is not asked to keep the computer on power or to leave the editor and terminal open overnight
    - [ ] **then** a short line appears in the conversation as each command finishes
    - [ ] **then** once all commands have finished, the conversation shows one line per command — pass or fail, plus the failing specs — without the full command output
    - [ ] **then** the full output of each command can still be opened in a log file
    - [ ] **then** when every command passes, the conversation moves straight on to the manual checks, without starting a new session or coming back later
  - [ ] **When** a verification command fails
    - [ ] **then** the remaining commands are skipped, the failure is reported in the conversation, and the developer is told to fix it and start the verification again
  - [ ] **When** the run is interrupted before it ends and the developer starts the verification again
    - [ ] **then** every command runs again from the start
- [ ] **Given** a project with no verification commands configured
  - [ ] **When** the developer starts the verification
    - [ ] **then** verification is the manual checklist only, as today

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

Think of today's verification like a dishwasher you start before bed: one script runs every command in one long go, keeps the computer awake, and you check the result the next morning. The new version is more like washing dishes by hand while someone watches: the agent runs one command at a time and says "done" after each one.

#### How it works today

The verify skill calls one script, `overnight.ts run`. That script runs all verification commands back to back, keeps the machine awake with a keep-awake tool, streams output to the terminal, and writes a summary file at the end. The developer comes back later and asks for the result.

#### What changes

- **A new script, `verify.ts`, replaces verify's `overnight.ts`.** It keeps the parts that still matter: the preflight check, `finish`, worktree removal, label reset, and the summary writer. The long-running `run` command and all keep-awake code go away.
- **One command per call.** A new `step <issue> <n>` command runs exactly one verification command — the n-th line of `.yaawn/yaawn-verification-commands.md`. The command text is always read from that file by number, never taken from the agent. The full output goes only to a log file, and the script prints one short line: passed or failed, the command, and the log path.
- **A small state file keeps the order honest.** Each `step` writes its result to `yaawn-<issue>-verify-steps.txt`. A step refuses to run unless every earlier step passed. `step 1` wipes the old summary, logs, and state, so starting again always begins from scratch. If the run is interrupted (Ctrl+C), the running command is stopped and nothing is recorded.
- **A closing `summary` command.** It reads the state file, marks every command that never ran as `skipped`, and writes the same summary file as today — `Result: passed` only when everything passed, plus the tail of the failing log. A missing state file counts as failed.
- **The skill drives the loop.** The skill text tells the agent to call `step` for each command in a background shell, wait for it to finish, and pass on its one line. It stops at the first failure, then calls `summary`. On success it goes straight on to the manual checks; on failure it tells the developer to fix it and start again. The walk-away, power, and keep-editor-open warnings are removed.
- **The "already running" guard** now looks for a running `verify.ts step <issue>` process instead of the old overnight run.

#### Left alone

`/yaawn-implement-plan` still runs overnight and keeps its keep-awake script. Only comments, the glossary row, and the website text stop naming verify as an overnight user.

```mermaid
flowchart LR
    Skill[Verify skill in the conversation] -->|preflight| V[verify.ts]
    Skill -->|step 1..n, one at a time| V
    V -->|reads command by number| Cmds[verification-commands.md]
    V -->|full output| Logs[step logs]
    V -->|passed / failed| State[steps state file]
    V -->|one line per step| Skill
    Skill -->|summary| V
    State --> Summary[verify summary]
    Summary -->|passed| Manual[Manual checks]
    Summary -->|failed| Fix[Developer fixes and restarts]
```

### Questions

| #   | Questions                                                        | Owner         | Answer |
| --- | ---------------------------------------------------------------- | ------------- | ------ |
| 1   | Should Developer be added as a role to the project's user roles? | Product Owner | Yes — in a separate change, not part of this issue |

### Design Decisions

| #   | Decision                   | Choice | Rationale |
| --- | -------------------------- | ------ | --------- |
| 1   | Rollout strategy           | `Ship directly (no flag)` | Skill text and dev tooling with no runtime flag mechanism; rollback is a git revert |
| 2   | Domain access              | Verification context only; `verify.ts` uses implement-plan's public exports from `targets.ts`, `worktrees.ts`, `processes.ts`, `agent.ts` unchanged and stops importing `keep-awake.ts` | Implement-plan's overnight run keeps working untouched; only two doc lines naming verify as an overnight user change |
| 3   | Script split               | New `scripts/verify.ts` (preflight, step, summary, finish, remove-worktree, reset-group-labels); delete verify's `scripts/overnight.ts`; tests move to `scripts/verify.test.ts` | Verify gets its own entry point; nothing outside the verify skill calls verify's `overnight.ts` |
| 4   | Progress mechanism         | The skill loops over the commands, one `verify.ts step <issue> <n>` call each; every call prints one result line the agent relays at once; `summary <issue>` ends the run | The only way to show a line per finished command in every agent |
| 5   | Long commands              | Each `step` call runs in the agent's background/async shell mode; the agent waits for the completion notice | No agent tool time-out kills a long suite; no polling |
| 6   | Step contract              | `step 1` clears the earlier summary, step logs, and state; each `step` writes full output only to `.yaawn/plans/yaawn-<issue>-verify-step-<n>.log` and prints `step-<n> passed\|failed — <command> — <log>`; `summary` marks the rest `skipped` and writes `.yaawn/plans/yaawn-<issue>-verify-summary.md` with the failing tail | A restart reruns everything; `finish` keeps requiring `Result: passed` |
| 7   | Step state                 | `step` appends `step-<n> passed\|failed` to `.yaawn/plans/yaawn-<issue>-verify-steps.txt`; `step n` refuses unless steps 1..n-1 passed and n is in range; the command is read from `.yaawn/yaawn-verification-commands.md` by index only | Fails closed (A10); no command ever comes from agent input (A05) |
| 8   | Interrupt                  | Ctrl+C/SIGTERM on a `step` kills its child and records nothing | A restart begins at step 1 |
| 9   | Run guard                  | Preflight drops the keep-awake tool check; the "already running" check pgreps `yaawn-verify-executed-plan/scripts/verify.ts step <issue> ` | No keep-awake needed; the guard follows the new command |
| 10  | Skill text                 | SKILL.md steps 3/4 become "Run the verification"; drop walk-away/power/editor gotchas, the start message, and the "asks about the verification later" section | Matches the acceptance criteria |
| 11  | Website                    | `index.html` verify cell says "right away"; caffeinate prereq no longer names verify; no `styles.css`, no changelog entry | The workflow concept changed |
| 12  | Persona                    | Developer | The developer runs verification; the user roles list only Product Owner |
| 13  | Progress                   | One short line as each command finishes | The developer can tell a long run is alive |
| 14  | Interrupted run            | Starting again reruns every command from the start | Same as today; no resume state to keep |
| 15  | Checking results later in a new chat | Dropped | The run lives in the conversation, so there is nothing to check later |
| 16  | Failure                    | Stop at the first failing command; the rest are skipped | Unchanged |
| 17  | Logs                       | Full output of each command still saved to a log | Unchanged |
| 18  | Scope                      | Implementation (`/yaawn-implement-plan`) stays overnight | Out of scope |
| 19  | No verification commands  | Manual checklist only | Unchanged |

### Files to Change

- `.agents/skills/yaawn-verify-executed-plan/scripts/verify.ts`
- `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/verify.ts`
- `.agents/skills/yaawn-verify-executed-plan/scripts/verify.test.ts`
- `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/verify.test.ts`
- `.agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts`
- `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts`
- `.agents/skills/yaawn-verify-executed-plan/scripts/overnight.test.ts`
- `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/overnight.test.ts`
- `.agents/skills/yaawn-verify-executed-plan/scripts/pull-request.ts`
- `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/pull-request.ts`
- `.agents/skills/yaawn-verify-executed-plan/SKILL.md`
- `packages/workflow/agents/skills/yaawn-verify-executed-plan/SKILL.md`
- `.agents/skills/yaawn-implement-plan/scripts/keep-awake.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/keep-awake.ts`
- `.agents/yaawn-glossary.md`
- `packages/workflow/agents/yaawn-glossary.md`
- `index.html`

### LLM Plan

Every change under `.agents/` is applied identically to its mirror under `packages/workflow/agents/` (AGENTS.md dual-copy rule); vitest runs only the mirror.

1. **[verification]** Create `scripts/verify.ts` from verify's `scripts/overnight.ts`: keep `preflight`, `finish`, `reset-group-labels`, `remove-worktree`, `worktreeCheckPasses`, `removalEligibility`, `removeWorktree`, the suite parsing (`parseCommand`, `loadSuites`), and the summary writer; drop `run`, the streaming to the terminal, and every `keep-awake.ts` import (`detectKeepAwakeTool`, `keepAwakeWhileRunning`, `noKeepAwakeToolMessage`, `printWalkAwayBanner`). Update the usage string to `verify.ts <preflight|step|summary|finish|reset-group-labels|remove-worktree>` — `.agents/skills/yaawn-verify-executed-plan/scripts/verify.ts`
2. **[verification]** Add `step <issue> <n>` to `verify.ts`: run the worktree check; for `n = 1`, delete the earlier `.yaawn/plans/yaawn-<issue>-verify-summary.md`, `.yaawn/plans/yaawn-<issue>-verify-step-*.log`, and `.yaawn/plans/yaawn-<issue>-verify-steps.txt`; refuse (exit 1, nothing run) when `n` is not a positive integer within the configured commands or steps 1..n-1 are not all `passed` in `.yaawn/plans/yaawn-<issue>-verify-steps.txt`; read the command from `.yaawn/yaawn-verification-commands.md` by index only; run it through the shell with stdout/stderr written only to `.yaawn/plans/yaawn-<issue>-verify-step-<n>.log`; append `step-<n> passed|failed` to the state file; print exactly `step-<n> passed|failed — <command> — <log>`. On SIGINT/SIGTERM kill the child and record nothing — `.agents/skills/yaawn-verify-executed-plan/scripts/verify.ts`
3. **[verification]** Add `summary <issue>` to `verify.ts`: run the worktree check; read the state file; mark every configured command without a recorded state as `skipped`; write `.yaawn/plans/yaawn-<issue>-verify-summary.md` in today's format (`Result: passed` only when every command passed; failing tail of the failed step's log); print one line per command and the result. A missing or unreadable state file yields `Result: failed` — `.agents/skills/yaawn-verify-executed-plan/scripts/verify.ts`
4. **[verification]** Change the run guard in `verify.ts`: `isRunActive` pgreps `yaawn-verify-executed-plan/scripts/verify.ts step <issue> `; `toolFailures` drops the keep-awake check; `removeWorktree`'s run-active blocker uses the new `isRunActive`. Keep the `runsAsScript` check matching the `verify.ts` basename — `.agents/skills/yaawn-verify-executed-plan/scripts/verify.ts`
5. **[verification]** Delete verify's `scripts/overnight.ts` and `scripts/overnight.test.ts` — `.agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts`, `.agents/skills/yaawn-verify-executed-plan/scripts/overnight.test.ts`
6. **[verification]** Create `scripts/verify.test.ts`: move every test from verify's `overnight.test.ts` with the import changed to `./verify.js`; add tests for `step` (refuses out of range, refuses when an earlier step is missing or failed, step 1 resets summary/logs/state, records passed and failed, prints the one result line, writes output only to the log), for `summary` (passed, failed with tail, skipped after a failure, missing state file → failed), and for the new run-guard pgrep pattern — `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/verify.test.ts`
7. **[verification]** Update the comment at `pull-request.ts:5` to `verify.ts finish <issue>` — `.agents/skills/yaawn-verify-executed-plan/scripts/pull-request.ts`
8. **[verification]** Rewrite `SKILL.md`: description (:3) and intro (:17) say the commands run right away in the conversation, no keep-awake; every `scripts/overnight.ts` command becomes `scripts/verify.ts`; replace steps 3 and 4 with "Run the verification" — for each command printed by preflight, run `npx tsx .agents/skills/yaawn-verify-executed-plan/scripts/verify.ts step <issue> <n>` in the agent's background/async shell mode, wait for the completion notice, relay its one line; stop the loop at the first `failed`; then run `verify.ts summary <issue>` and report one line per command (pass/fail/skipped plus failing specs, no full output, log paths named); on pass continue straight to step 5; on fail tell the developer to fix it and start the verification again. Remove the walk-away/power/editor gotchas, the start message, and the "asks about the verification later" section; restarting reruns from step 1 — `.agents/skills/yaawn-verify-executed-plan/SKILL.md`
9. **[implementation]** Update the comment at `keep-awake.ts:3-4` to name only yaawn-implement-plan's overnight scripts — `.agents/skills/yaawn-implement-plan/scripts/keep-awake.ts`
10. **[implementation]** Remove `yaawn-verify-executed-plan` from the users column of the "Overnight run" row (:141) — `.agents/yaawn-glossary.md`
11. **[website]** Change the verify skill cell (`index.html:935-938`) to "run your verification commands right away in the conversation"; drop `/yaawn-verify-executed-plan` from the caffeinate prereq (`index.html:1431-1436`), which then names only `/yaawn-implement-plan` — `index.html`
