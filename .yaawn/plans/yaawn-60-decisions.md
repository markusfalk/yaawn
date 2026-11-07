# Decisions: #60 — bug: launching session never posts the overnight /yaawn-implement-plan result unasked

## Facts (reconnaissance)

### Seam
- Launch command is `NO_COLOR=1 npx tsx .agents/skills/yaawn-implement-plan/scripts/overnight.ts run <args>`; SKILL.md:116-123 says run it in an async/background terminal, but gives no `&`, `nohup`, or `setsid` wrapper.
- `overnight.ts` dispatches `run` to `runMany` (lines 716-721, 758-767); `parallel.ts:1145-1176` preflights/syncs, deletes stale result files, awaits `keepMacAwakeWhileRunning`, prints banner, then `await runPool`, so the launcher process remains foreground/blocking until every lane ends.
- Multi-lane parent launches each lane with `overnight.ts lane <issue> --agent <name>` (parallel.ts:84, 1097-1099); `runLaneProcess`/child spawn call site is in parallel.ts around 1033-1099. Lane processes are awaited and completion determines `done` vs `failed`.
- Single-lane `overnight.ts:646-675` awaits `runInOrder`, then `reportFinalResult`; therefore it also does not exit immediately after spawning a session.
- Agent sessions are spawned by `startSession` in overnight.ts:218-237 with argument arrays, `stdio` pipes, and `detached: true`; `runSession` awaits exit (overnight.ts:239-264), then kills the detached process group (overnight.ts:267-282). This is internal session detachment, not launcher detachment.
- Final result is written synchronously by `reportFinalResult` at overnight.ts:636-644 to `.yaawn/plans/yaawn-<parent>-overnight-result.md` (path helper in targets.ts; lane parent copies worktree result to main result in parallel.ts:1018-1058). Live lane status is rewritten at launch/stage changes; final result contains summaries, review, failure tail, and `run result:`.
- Per-target worktree files: `.yaawn/plans/yaawn-<target>-progress.md`, `-summary.md`, `-review.md`, LLM plan, and session transcripts; SKILL.md:28,36,173. The lane result is produced in the lane worktree, then read by parent (`readWorktreeResult`, parallel.ts:1000-1018).
- End reporting seam is documentation/harness behavior: SKILL.md:176 says end turn and wait for harness notification; SKILL.md:182-197 says on process exit read result files and post them. No `wait`/`watch` CLI subcommand exists; only `questions|preflight|run`, plus internal `lane` (overnight.ts:61-63, 682-767). `pgrep` is status checking only (SKILL.md:194).
- Caffeinate seam: `keepMacAwakeWhileRunning` in caffeinate.ts:6-18 spawns `caffeinate -ims -w <process.pid>`, unrefs it, and resolves once spawned. `-i`/`-m`/`-s` prevent idle/display/system sleep; `-w` exits when orchestrator exits. SKILL.md:150 and banner say AC power and lid may close; closing terminal/editor terminates run.
- Stop seam: parent signal handler `stopLanesOnSignal` (parallel.ts:946-965) terminates lane children, writes stopped results, prints summary, exits 143. Lane shutdown watcher is overnight.ts:300-329 and kills current session on signals/stdin end/close.
- Candidate seams/call sites: `runMany` (parallel.ts:1145), `runPool` (parallel.ts:1099), `runLane` (parallel.ts:1072), `runLaneProcess`/lane child spawning (parallel.ts:1033-1099), `run` (overnight.ts:646), `startSession`/`runSession` (overnight.ts:218/239), `reportFinalResult` (overnight.ts:636), `resultPath` (targets.ts), and `keepMacAwakeWhileRunning` (caffeinate.ts:6).
- Agent selection is not a feature flag: `agent.ts:7-20,64-105` uses `.yaawn/yaawn-settings.json` (`agent: copilot|claude|vibe`) or `--agent`; absent settings defaults to copilot. No launch/reporting feature-flag mechanism was found. The generic session prompt mentions feature flags only as planning guidance (session-prompt.md:32-33).
- Tests covering implement-plan scripts: `stages.test.ts`, `targets.test.ts`, `worktrees.test.ts`, `groups.test.ts`, `processes.test.ts`; no overnight/parallel/caffeinate integration test. Run command is `npm test`, package.json:8 (`vitest run packages/agent-skills/agents`).
- Issue 60's bug seam is therefore the contract between a background-terminal invocation and the launching agent harness: the documented launch is async externally, while the orchestrator itself correctly stays alive through completion and only then writes the result; the harness notification/report-posting path is not implemented in repository code.
<!-- end Seam -->

### Domain
- Bounded context 1 — implement-plan skill contract: `.agents/skills/yaawn-implement-plan/SKILL.md` §4 Launch (:114-123: run `overnight.ts run <args>` in an async/background terminal), §5 Start message (ends "I will post the final result here when the run ends", then "end your turn and wait. Do not poll … the harness notifies you when the background process ends"), §6 Final result (:182-197: on harness exit notice read `.yaawn/plans/yaawn-<issue>-overnight-result.md` per lane and post verbatim; "when the human asks later" path uses `pgrep -fl "yaawn-implement-plan/scripts/overnight.ts run"`).
- Bounded context 2 — overnight orchestrator scripts `.agents/skills/yaawn-implement-plan/scripts/`: `overnight.ts` (CLI `questions|preflight|run`, internal `lane`; single-lane `run` overnight.ts:646-675), `parallel.ts` (`runMany` :1145-1176, lane children, `stopLanesOnSignal` :962-978 exit 143), `processes.ts` (`drainOutput`, `killProcessGroup`), `caffeinate.ts` (`keepMacAwakeWhileRunning`, unref'd `caffeinate -ims -w <pid>`), `stages.ts`, `targets.ts` (`resultPath`). Public API: CLI commands, stdout stage markers / `--- summary` / `run result:` line, exit codes 0/1/143, result file.
- Bounded context 3 — published mirror `packages/agent-skills/agents/skills/yaawn-implement-plan/` (identical copy; AGENTS.md dual-copy rule).
- Agents differ only in CLI flags/transcripts/models (`agent.ts` `agentCli`, SKILL.md:125-144); the harness (Copilot CLI / Claude Code / Vibe) that runs the launching session is outside the repo — its background-exit notification is not repo code.
- History: 678e8f4 (2026-10-20, #51) added detached session groups, SIGHUP/stdin shutdown, live stage results; 4b31a5f (2026-10-20) moved to worktrees; 85dfc21 (2026-10-15) added parallel lanes (parent → `lane` child). Launch/notify wording ("async/background terminal … end your turn and wait … harness notifies you") dates from 5b3160b (2026-10-14) — unchanged since, so the regression is not a wording change.
- Verified (main session): #57 result `.yaawn/plans/yaawn-57-overnight-result.md` mtime 2026-10-21 02:11:48, ends `run result: all 1 targets done`; no `overnight.ts`/`caffeinate` process alive now; no local Copilot CLI session launched #57 (session store), no `overnight.ts run` trace in `~/.vibe/logs` — so whether the launcher process exited at 02:11 or only later is unknown.
- Unverified (web search, unreliable): Claude Code reportedly does not start a new turn on background-bash exit while idle; Vibe claims it does. Harness wake-up on background exit is not guaranteed across the three agents.
<!-- end Domain -->

## Decisions

- Approach: active wait — after the start message the launching agent does not end its turn; it blocks on a new `overnight.ts wait` command in bounded calls until the run ends, then posts the final result — the only approach that does not rely on harness wake-up on background exit, which is not guaranteed for Claude Code/Vibe/Copilot alike (AC: all three).
- Exit guard: yes — after the final result is printed and written, the launcher (runMany parent and `lane` child) ends with an explicit exit instead of waiting for the event loop to drain — `drainOutput` only stops waiting on timeout and leaves streams open; a stray pipe holder (leftover outside the session's process group) can keep the process (and `caffeinate -w`) alive after the result is written, so the harness never sees an exit. Plausible root cause of #60, not proven (no #57 trace).
- `wait` end signal: run ended = no live `overnight.ts run` process whose args match these issues (same rule as SKILL §6 step 1, incl. `--ready` runs) — covers done, failed, stopped and hard kill; a leftover `running — stage` result after that is reported as a hard kill per §6.
- `wait` bound: each call returns after at most 9 minutes with "still running" so the agent calls it again — fits Claude Code's 10-minute Bash cap, so one rule works in every harness.
- Rollout strategy: Ship directly (no flag) — workflow tooling and skill docs, no runtime flag mechanism in the repo (seam brief); rollback is a revert / previous package version.
- Seam: n/a — ship directly.
- Feature flag: n/a — ship directly.
- Scope /yaawn-verify-executed-plan: n/a for #60 — already tracked in #52 (same "end your turn, harness notifies you" pattern at verify SKILL.md:110); user wants #52 linked to #60 and its findings (active wait + exit guard).
- Interrupt during wait: the agent answers the human's message, then resumes `wait` unless told to stop waiting — keeps the unasked post guaranteed.
- `wait` exit codes: 0 = run ended, 2 = still running at the 9-min bound; prints each lane's live stage line (bulk)
- Process match: implemented in TS — list processes with `ps` spawned via an argument array (no shell), parse args, match numeric issues / `--ready` exactly; `wait` arguments validated like `run` (bulk)
- Security (A05): process listing via arg-array spawn, numeric-only issue matching, no shell interpolation — `wait` args come from the agent/human.
- Exit guard exit codes: unchanged — 0/1 as today, 143 on signal; caffeinate ends via `-w` (bulk)
- Harness cuts a `wait` call short (backgrounds or times it out): the agent calls `wait` again (bulk)
- Security (A10): `wait` fails closed — an error listing processes is reported, never treated as "run ended".
- Verification: vitest unit tests for process match and wait loop (injected process lister + clock) in new `wait.test.ts`; manual check: fake-agent run in Copilot CLI, Claude Code and Vibe (bulk)
- Website index.html: n/a — concept "result posted when the run ends" unchanged (bulk)
- Mirror: every change applied under `packages/agent-skills/agents/skills/yaawn-implement-plan/` (bulk)
- #52 link: posted comment on #52 linking #60 with active wait + exit guard summary (https://github.com/markusfalk/yaawn/issues/52#issuecomment-6324402254) — user request.
- Loop output: after every `wait` call the agent posts the progress `wait` printed, verbatim — user: "if we are polling anyway, we could very well post the current progress" (supersedes bulk "silent loop", which was ticked for discussion and never accepted).
- Progress line: one line per lane, stage + steps done/total from the target's progress log, e.g. `#57 — stage implement, 3/7 steps done`; printed by `wait` (script owns wording), relayed verbatim — progress log is `<worktree>/.yaawn/plans/yaawn-<issue>-progress.md`, checkboxes `- [x]`/`- [ ]` (existing parsing near targets.ts:199).
- Domain ownership: all changes in the implement-plan skill context (`.agents/skills/yaawn-implement-plan/` SKILL.md + scripts `overnight.ts`, `parallel.ts`, new `wait.ts`/`wait.test.ts`) and its package mirror; no cross-domain call; shared `processes.ts`/`caffeinate.ts` (also used by verify-executed-plan) left unchanged.
- Lanes for `wait`: explicit issue numbers as given; for `--ready`, read once at `wait` start from the main-copy result files the run wrote at launch — no GitHub call overnight (bulk)
- Lane worktree for progress: `git worktree list --porcelain`, branch `yaawn/<n>`; missing worktree or progress log → stage only (bulk)
- `wait` error: exit 1 with the reason; the agent calls again; after 3 errors in a row it stops waiting and uses the "asked later" path (bulk)
- SKILL §5/§6: §5 "end your turn and wait / harness notifies you" replaced by the active-wait loop; §6 trigger becomes "`wait` reports the run ended"; "asked later" path kept (bulk)

## Open questions

- none
- Helpers for `wait` (fact): `resultPath` and `progressPath` are exported from `targets.ts` (:28, :31); `wait.ts` imports them, so `targets.ts` stays unchanged.

## Decisions (review corrections)

- Fact: `main` in overnight.ts dispatches `lane` → `runLaneCommand` (sets `process.exitCode` :697) and `run` → `launch` → `runMany` (sets `process.exitCode` :721); CLI `usage` string lists commands — exit guard and `wait` wiring go there.
- Open question (supersedes "none"): Does the manual fake-agent run post the result unasked in Copilot CLI, Claude Code, and Vibe? — owner @markusfalk.
- Manual check step targets the implementer's run summary, not SKILL.md — SKILL.md is not where the check lives.
- Debug note: posted a comment on #60 saying the implement-plan run for this plan doubles as the first real test, and its session/run is the debug source if the bug persists — user request.
- Manual check scope: Copilot CLI only — user: "we will do the manual test with copilot" (supersedes the three-agent manual check in Verification and the open question). Claude Code and Vibe are covered only by design (9-min bound fits Claude's 10-min Bash cap) and unit tests.
- Open question (supersedes the three-agent one): Does the manual fake-agent run in Copilot CLI post the result unasked? — owner @markusfalk.
