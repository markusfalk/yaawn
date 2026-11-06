# Decisions: #94 — Run verification right away in the conversation instead of overnight

## Decisions

- Persona: Developer — The developer runs verification; the user roles list only Product Owner (from issue)
- Goal: Verification always runs right away in the current conversation; the overnight mode is dropped — One mode is cheaper to maintain and document than a choice (from issue)
- Benefit: Results in the same sitting, pull request without waiting — Overnight only adds waiting (from issue)
- Progress: One short line as each command finishes — The developer can tell a long run is alive (from issue)
- Interrupted run: Starting again reruns every command from the start — Same as today; no resume state to keep (from issue)
- Checking results later in a new chat: Dropped — The run lives in the conversation, so there is nothing to check later (from issue)
- Failure: Stop at the first failing command; the rest are skipped (bulk) — Unchanged (from issue)
- Logs: Full output of each command still saved to a log (bulk) — Unchanged (from issue)
- Scope: Implementation (/yaawn-implement-plan) stays overnight (bulk) — Out of scope (from issue)
- No verification commands: Manual checklist only (bulk) — Unchanged (from issue)
- Value type: Efficiency (bulk) — Shorter wait from implementation to pull request (from issue)

## Questions

- Should Developer be added as a role to the project's user roles? — owner: Product Owner (from issue)
## Decisions

- Rollout strategy: Ship directly (no flag) — skill text and dev tooling with no runtime flag mechanism; rollback is a git revert
- Seam exploration: n/a — Ship directly (no flag) uses no flag
- Progress mechanism: the skill loops over the verification commands and calls the script once per command (`step <issue> <n>`); each call writes its log and prints one result line, which the agent relays at once; a final call writes the summary `finish` needs — the only way to show a line per finished command in every agent; short per-call waits avoid agent tool time-outs
- Script name: rename verify's `scripts/overnight.ts` → `scripts/verify.ts` and `overnight.test.ts` → `verify.test.ts`, updating every reference — the run is no longer overnight
- Script name (superseded): the rename above is superseded by the user — keep overnight working for /yaawn-implement-plan; cut what verify needs into its own script
- Fact: no file under .agents/skills/yaawn-implement-plan/ invokes or imports .agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts; implement-plan has its own scripts/overnight.ts; verify's overnight.ts imports implement-plan's keep-awake.ts, targets.ts, worktrees.ts, processes.ts, agent.js — implement-plan uses those modules too, so they stay
- Script split: new `.agents/skills/yaawn-verify-executed-plan/scripts/verify.ts` holds everything verify needs (preflight, step, summary, finish, remove-worktree, reset-group-labels); delete verify's `scripts/overnight.ts` and move its tests to `scripts/verify.test.ts`; implement-plan's `scripts/overnight.ts` and `scripts/keep-awake.ts` stay untouched — verify needs its own entry point; implement-plan's overnight run keeps working
- Long commands: the skill runs each `step` call in the agent's background/async shell mode and waits for the completion notice, then relays the line — no agent tool time-out kills a long suite, still no polling
- Step contract: `step <issue> 1` first clears the earlier summary and step results so a restart reruns everything; each `step` writes full output only to `.yaawn/plans/yaawn-<issue>-verify-step-<n>.log`, records passed/failed, and prints one line `step-<n> passed|failed — <command> — <log>`; after the last step or the first failure `summary <issue>` marks the rest skipped and writes `.yaawn/plans/yaawn-<issue>-verify-summary.md` with failing tail; `finish` still requires its `Result: passed`; the agent reports one line per command with failing specs from it
- Domain exploration: subagent was cancelled before writing; brief gathered in the main session instead (below)

## Facts: Domain

- Bounded context "verification" — owner `.agents/skills/yaawn-verify-executed-plan/` (SKILL.md; scripts/overnight.ts 545 lines with commands preflight|run|finish|reset-group-labels|remove-worktree; overnight.test.ts; pull-request.ts; pull-request.test.ts). Mirror: `packages/workflow/agents/skills/yaawn-verify-executed-plan/`.
- Bounded context "implementation" — owner `.agents/skills/yaawn-implement-plan/`; its public script modules used by verify: scripts/keep-awake.ts (detectKeepAwakeTool, keepAwakeWhileRunning, noKeepAwakeToolMessage, printWalkAwayBanner), scripts/targets.ts, scripts/worktrees.ts, scripts/processes.ts, scripts/agent.ts — all also used by implement-plan's own scripts/overnight.ts and parallel.ts, so they stay.
- keep-awake.ts:3-4 comment: "Shared by the overnight scripts of yaawn-implement-plan and yaawn-verify-executed-plan."
- Verify-only overnight wording in .agents/skills/yaawn-verify-executed-plan/SKILL.md: :3 description ("runs ... overnight"), :17 unattended overnight paragraph, :43/:97/:163/:179 `scripts/overnight.ts` commands, :72-126 "Launch the overnight verification" section (keep-awake, walk-away banner, gotchas on power/editor open, start message), :92 "enable the overnight verification", :128-136 "asks about the verification later" pgrep/summary check, :139 "when the overnight verification ran". :62/:66/:68 "overnight session" refer to implement-plan's session — still accurate.
- verify overnight.ts:120-124 isRunActive pgreps `yaawn-verify-executed-plan/scripts/overnight.ts run <issue>`; used by toolFailures (preflight) and removeWorktree's runActiveBlocker; overnight.ts:109 usage string.
- overnight.test.ts tests: worktreeCheckPasses (:79-112), preflight (:114), finish (:154-237), removeWorktree (:239-336, incl. :281 "refuses while a verification run is active"). No tests for run/keep-awake/streaming.
- Tests run only from the mirror: package.json:11 `vitest run packages/workflow/agents packages/workflow/cli`; tsconfig.json:17-22 includes packages/workflow/agents/**/*.ts, excludes .agents/**/*.ts.
- .agents/yaawn-glossary.md:141 "Overnight run" row lists `yaawn-verify-executed-plan` as a user and mentions keep-awake; :127 DoD row (accurate). Mirror packages/workflow/agents/yaawn-glossary.md.
- index.html:935-938 verify skill cell "run your verification commands overnight"; index.html:1431-1436 prereq "The overnight skills (/yaawn-implement-plan, /yaawn-verify-executed-plan) keep your computer awake". index.html:258 "you verify the result in the morning" refers to after implement-plan — still accurate. Changelog is maintained in separate "chore: update changelog" commits.
- implement-plan assets: session-prompt.md:80 and fix-prompt.md:73 "the developer does it in the morning" — about after the implementation run, still accurate; implement-plan SKILL.md:188 hands over with "run /yaawn-verify-executed-plan <issue>" — accurate.
- Installer: packages/workflow/README.md:48 and packages/workflow/config/wizard.json:28 describe verification commands without "overnight" — accurate. README.md:7 "execute it overnight, then verify" — accurate.
<!-- end Domain -->

## Decisions

- Domain ownership: every code change is in the verification context (`.agents/skills/yaawn-verify-executed-plan/` + mirror `packages/workflow/agents/skills/yaawn-verify-executed-plan/`); verify.ts uses implement-plan's public exports from targets.ts, worktrees.ts, processes.ts, agent.ts unchanged and stops importing keep-awake.ts; implement-plan code untouched except two doc lines: comment `.agents/skills/yaawn-implement-plan/scripts/keep-awake.ts:3-4` and users column of "Overnight run" in `.agents/yaawn-glossary.md:141` (both + mirrors) drop verify — they would be false after the change
- Run guard: preflight drops the keep-awake tool check; the "verification already running" check (preflight toolFailures + removeWorktree runActiveBlocker) pgreps `yaawn-verify-executed-plan/scripts/verify.ts step <issue> ` instead of `overnight.ts run <issue>` (bulk)
- Step state: each `step` appends `step-<n> passed|failed` to `.yaawn/plans/yaawn-<issue>-verify-steps.txt`; `step <issue> 1` resets it together with the earlier step logs and summary; `step n` refuses unless steps 1..n-1 passed and n is within the configured commands; the command is read from `.yaawn/yaawn-verification-commands.md` by index only, never taken from agent input; `summary` reads the state file (bulk)
- Interrupt: Ctrl+C/SIGTERM on a `step` kills its child command and records nothing, so a restart begins at step 1 (bulk)
- Website: `index.html` verify skill cell (935-938) says the commands run right away; the caffeinate prereq (1431-1436) no longer names /yaawn-verify-executed-plan; no styles.css change, no changelog entry (bulk)
- Skill text: SKILL.md steps 3/4 rewritten as "Run the verification" — step loop in background shell, one relayed line per finished command, then one line per command from the summary; drop walk-away/power/editor gotchas, the start message, and the "asks about the verification later" section; on pass go straight to manual checks (step 5); on fail report and tell the developer to fix and start the verification again; description (:3) and intro (:17) drop "overnight" (bulk)
- Tests: unit tests in `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/verify.test.ts` (vitest runs only the mirror) for step order/refusal, reset on step 1, state recording, summary passed/failed/skipped, new run-guard pattern; existing overnight.test.ts tests move over unchanged apart from the import path (bulk)
- Security (A05): step takes only an integer index; the shell command comes from the developer's own config file, never from agent or issue input — no injection path added
- Security (A10): step fails closed — out-of-order, out-of-range, or unreadable state refuses without running anything; summary of a run with a missing step reports failed, so `finish` never sees a false `Result: passed`
- Interfaces: nothing outside the verify skill invokes verify's script (see Facts); SKILL.md is the only caller of the new commands — no external caller breaks
- Migration: n/a — no persisted data; old `.yaawn/plans/yaawn-<issue>-verify-*.log` files are reset by step 1
- Scope: every change traces to the issue's acceptance criteria or to removing the now-false overnight wording for verification
- ADR: n/a — no decision passes the hard-to-reverse gate
- Fact: `.agents/skills/yaawn-verify-executed-plan/scripts/pull-request.ts:5` comment names `overnight.ts finish <issue>`; overnight.test.ts:17 imports from "./overnight.js"
- pull-request.ts comment: update `.agents/skills/yaawn-verify-executed-plan/scripts/pull-request.ts:5` (+ mirror) to `verify.ts finish <issue>` — would be false after the rename (bulk, follows Script split)
- Fact (re-verified): verify's overnight.ts defines `parseCommand`, `loadSuites`, `worktreeCheckPasses`, `removalEligibility`, `isRunActive`, `toolFailures`, `runActiveBlocker`, and `runsAsScript` — all carried into verify.ts as named in the plan
