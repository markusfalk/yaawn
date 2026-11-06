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
