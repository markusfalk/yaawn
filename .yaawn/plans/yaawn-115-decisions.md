# Decisions: #115 — Metrics: record token usage of all five plan workflow steps per issue

## Decisions

- Problem: The Maintainer suspects create-plan and the grills are expensive but cannot see it — Only implement-plan records tokens today; the story makes the suspicion testable (from issue)
- Alternatives: Automatic recording for every step — Beats doing nothing, copying usage by hand, and a one-off spike, which shows no trend (from issue)
- Persona: Maintainer — The benefit is tuning the yaawn workflow, the Maintainer's goal; matches #114 (from issue)
- Scope: All five steps: prepare, create, save, implement, verify — The suspicion covers every step, not only create-plan (from issue)
- View: Per issue, picked from the metrics report's picker — The other steps are not part of an implement-plan run (from issue)
- Picker shape: The picker lists issues instead of runs; the issue details include the implement stages from #114 — One picker, one level; nothing from #114 is lost (from issue)
- Dependency: Depends on #114, which is re-planned to an issue picker before it is built — Avoids building a run picker and rebuilding it right after (from issue)
- Details depth: Per step subtotal with its sessions underneath — Shows which repeat of a step was expensive (from issue)
- Implement runs: All implement runs of an issue merged: stages and sessions added together across runs — One implement step per issue, like the other steps (from issue)
- Sessions without an issue: Recorded under a "no issue" entry — No tokens are lost (from issue)
- Split: A prepare session that splits a story counts on the original story's issue — That is where the work was done (from issue)
- Prototypes: /yaawn-extract-learnings is out of scope — Only the five plan workflow steps (from issue)
- When usage counts: When the step finishes its job; later chat is not counted; a step closed halfway is not recorded — The step's cost, not the conversation around it (from issue)
- Recorded fields: Issue, step, date and time, agent; main agent and subagents added together (bulk) — Same as the implement-plan runs (from issue)
- Repeated steps: Each run listed under the step with its date and time, added to the subtotal (bulk) — Repeats stay visible (from issue)
- Columns: Fresh, cached, output, share of the issue total, as in #114 (bulk) — One layout for all steps (from issue)
- Step order and gaps: Always prepare, create, save, implement, verify; a step without records shows "no data", left out of totals and shares (bulk) — Gaps stay visible; never invent numbers (from issue)
- Picker rows: Issue total over all five steps; "no issue" entry (bulk) — Spots the expensive issue at a glance (from issue)
- Older logs: Issues logged before this change show implement; other steps "no data" (bulk) — No migration needed (from issue)
- No usage from agent: The step shows "no data" (bulk) — Never invent numbers (from issue)
- Spikes: Appear with only their prepare step (bulk) — A human answers a spike (from issue)
- Docs: Metrics docs, website, package README explain the recording and the issue details (bulk) — Feature must be discoverable (from issue)
- Value type: Efficiency (primary) (bulk) — Cuts token spend and tuning effort (from issue)

## Questions

- Re-plan #114 so its picker lists issues instead of implement-plan runs, with the implement step merging all runs of the issue — owner: Maintainer (/yaawn-prepare-plan 114) (from issue)
- How can each supported agent report a step's token usage at the moment the step finishes its job in an interactive session? — owner: /yaawn-grill-design (from issue)

## Facts: Domain

- Bounded contexts: (a) workflow skills = payload `packages/workflow/agents/skills/yaawn-{prepare,create,save,implement}-plan`, `yaawn-verify-executed-plan`; (b) metrics log writer = `yaawn-implement-plan/scripts/metrics.ts` + `usage.ts`; (c) installer CLI report = `packages/workflow/cli/src/metrics/{index,log-reader,report,render}.ts`, wired in `cli/src/cli/run.ts:169` (`runMetrics`); (d) docs.
- Two hand-maintained copies (ADR `.yaawn/adr/package/yaawn-0001-…`): `packages/workflow/agents/` ↔ `.yaawn/` (real dirs, verify with `diff -r`). `.github/skills` is a symlink → `../.yaawn/skills`. `.agents/skills/` holds only non-payload skills (grill, skill-review, …). No `.claude/` dir. Metrics README seed copy: `packages/workflow/yaawn/metrics/README.md` (identical to `.yaawn/metrics/README.md`).
- Today only implement-plan records tokens. Usage sources in `usage.ts` (headless child sessions only): Copilot → `--usage-output-file` JSON (`agentMetrics.main` + subagents → `{mainAgent,subagents}`); Claude → last stream-json `"type":"result"` event on stdout (`usage` + `modelUsage`); Vibe → `export.json` in `--output-dir` → `{allAgents}` (no subagent split). Unreported → `usage: null`. No reading of interactive session files exists today (peak.ts reads Copilot `events.jsonl` under a lane-chosen sessionId).
- Supported agents: `copilot`, `claude`, `vibe` only — `agentNames` in `implement-plan/scripts/agent.ts:9`, and `AGENTS` in `cli/src/config/agents.ts:14` (default copilot). No Codex agent (codex only as a Copilot review model).
- Writer: `appendRunMetric(record, ".yaawn/metrics/yaawn-runs.jsonl")` in `metrics.ts` — O_APPEND|O_NOFOLLOW single write. Line schema `RunMetric`: `timestamp, issue:number, state(done|failed|stopped), stage?, agent, debug, prototype, worktree, branch, sessions[{session (label /^[A-Za-z0-9._-]{1,100}$/), usage|null, peakContext|null}]`. No `step` field; every line is implicitly an implement-plan lane.
- Script invocation pattern in SKILL.md: `npx tsx .yaawn/skills/<skill>/scripts/<file>.ts <subcommand> <args>` (sometimes `NO_COLOR=1` prefix). Save-plan runs `save-plan.ts find|open-questions|answer|preview|save`; verify runs `verify.ts preflight|step|summary|finish|remove-worktree`. Prepare-plan has no scripts; create-plan only `issue-templates.test.ts`. Split-story has `create-issue.ts`.
- Step "finished its job" hooks: prepare/split → issue saved (split via `yaawn-split-story/scripts/create-issue.ts`), create → plan file written (no script), save → `save-plan.ts save`, verify → `verify.ts finish`.
- CLI reader: `readMetricsLog` → `LoggedRun{time, issue|undefined, branch, state, sessions[LoggedSession{label, usage: AgentUsage[]|undefined, hasPeakContext, peak}]}`; requires `state` ∈ done/failed/stopped (lines without a valid run are "unreadable", skipped). `buildReport` groups by issue+branch (`isSameIssue`), trend counts only issues with a `done` run; `hasTokenData` gates the "run /yaawn-implement-plan first" hint.
- #114 is NOT implemented: no `run-details.ts`, no picker/`Prompts.select` in `cli/src/metrics/`; `runMetrics` is one-shot, no TTY check. The `Prompts.select` seam exists in `cli/src/wizard/prompts.ts:35`.
- Contract: the JSONL log is the only interface between skills and CLI — no cross imports (CLI never imports `agents/`, agents scripts never import `cli/src`). Types are duplicated (`TokenCount` vs `AgentUsage`). Agent names duplicated in both domains.
- Docs mentioning the log: `.yaawn/metrics/README.md` + `packages/workflow/yaawn/metrics/README.md`, `packages/workflow/README.md` (§Metrics report ~l.118–130, tree l.36), `index.html` `#metrics` section (~l.1135–1200), header comment in `metrics.ts`, ADR package/0001 (calls log "appended by /yaawn-implement-plan").
<!-- end Domain -->

## Decisions

- Usage source: at each step's finish point the skill runs a recorder script that reads the running session's own log via its session-id env var — Copilot `COPILOT_AGENT_SESSION_ID` → `~/.copilot/session-state/<id>/events.jsonl` `session.usage_record` events (sub-agent calls included); Claude `CLAUDE_CODE_SESSION_ID` → `~/.claude/projects/<cwd-slug>/<id>.jsonl` per-message `usage`; Vibe → no data (no session-id env var, no token fields in its journal) — hooks fire at turn/session end, not at job finish; self-reports invent numbers
- Log shape: same `.yaawn/metrics/yaawn-runs.jsonl`, new `step` field (prepare|create|save|implement|verify), issue optional; lines without `step` read as implement, no migration (ADR installer/0003) — one log, one reader
- Script home: step recorder next to `metrics.ts`/`usage.ts` in `yaawn-implement-plan/scripts/`, called by the other skills by path with `npx tsx` — reuses `appendRunMetric` and the usage types
- Domain ownership: workflow skills own recording (four SKILL.md files call the recorder; writer in implement-plan scripts); installer CLI `packages/workflow/cli/src/metrics/` owns the report; the JSONL log is the only contract, no cross-imports, types stay duplicated — matches today's split
- Rollout strategy: Ship directly (no flag) — pre-1.0 CLI/skill tooling, yaawn has no flag provider; rollback is a revert (ADR installer/0003)
- Seam exploration: n/a — Ship directly uses no flag
- #114 dependency: plan #115 on top of #114 re-planned as an issue picker with the implement step; #115 adds prepare, create, save, verify to the issue details; #115 must not start before #114 is merged — per the settled dependency decision
- Security (A05): the recorder accepts the session id only if it matches a strict id pattern and resolves the log path under the agent's home dir with no `..` — the env var is untrusted input to a path
- Security (A09/A02): the recorder writes only token counts, issue, step, time, agent — never message content from the session log
- Security (A10): any read or parse failure in the recorder logs the step with usage "no data" and exits 0 — recording must never block or fail a workflow step
- Counting window: as its first action each of prepare, create, save, verify runs `step-usage start <step>`, which stores the start time in a temp marker keyed by session id; `step-usage finish <step> [--issue <n>]` sums usage from the start time to now, appends the line, and deletes the marker, so a second finish without a new start records nothing — later chat is not counted; a session closed mid-step leaves only a stale marker and logs nothing
- Finish points: every deliberate end of a skill records; only a session closed mid-step does not. Prepare: after the issue is saved (writer save or story step 5), after the split on the original story's issue, with no issue when it stops without saving. Create: after step 4's review, before hand-off (later change requests count as later chat). Save: after `save-plan.ts save` succeeds. Verify: after `verify.ts finish`, or when the skill stops on a failed pre-flight or a failed result — matches the AC "finishes its job" and "stops without saving"
- Test seams: (A) the step-usage script's exported functions with fixture Copilot/Claude session logs and a temp log file (mirror under packages/workflow/agents, Vitest); (B) `runMetrics()` in `packages/workflow/cli/src/metrics/index.ts`; (C) `run()` in `packages/workflow/cli/src/cli/run.ts` with #114's fake terminal and scripted picker — approved by the human in the grill
- Step line shape: `{timestamp, issue?, step, state:"done", agent, sessions:[{session:"<step>", usage|null}]}`, no worktree/branch (bulk) — enough for the report
- Implement lines: get `step:"implement"` from now on (bulk) — explicit beats implicit
- Log path: always the main copy's `.yaawn/metrics/yaawn-runs.jsonl` (via git worktree list), like implement-plan (bulk) — verify/create may run inside a worktree
- Agent detection: from the session-id env var; else `agent` in `.yaawn/yaawn-settings.json`; else "unknown" (bulk) — no new input surface
- Usage parsing: Copilot sums every `session.usage_record` in the window (main + sub-agents); Claude dedupes usage by `message.id`, includes sidechain lines and `<id>/subagents/*.jsonl`; both map to usage.ts's token shape (bulk) — Claude repeats usage per content block
- Report row for a step run: `<step> <YYYY-MM-DD HH:MM>` under the step subtotal (bulk) — repeats stay visible
- ADR package/0001: update its sentence "appended by /yaawn-implement-plan" in place to name all five steps (bulk) — keeps the ADR accurate
- Reopen check: no earlier decision reopened — the Maintainer confirmed all stand after two rounds of accepted recommendations
- Existing report and trend view: include all five steps, not only implement — the Maintainer wants the whole cost in the trend and limit views (details in follow-up decisions)
- Hint vs picker gate: the picker shows when any step has token data; today's hint only when no step has any; hint wording unchanged — a project may have prepare/create data before any implement run
- Implement step layout in issue details: implement subtotal → #114's stages (implement, summarize, review, fix, other) as indented subtotals → sessions, all runs merged — keeps #114's stage view inside the issue view
- Start marker storage: git-ignored marker inside the repo under the main copy's `.yaawn/metrics/` instead of the OS temp dir — the Maintainer prefers markers next to the log
- Trend rows: an issue's trend row is its total over all five steps (same number as its picker row); an issue enters the trend once it has a done implement run; total per plan step stays implement-only — half-finished issues must not look cheap; only implement has plan steps
- Step peak context: step lines also record `peakContext` (largest single call's prompt in the window), reusing peak.ts's safe reading for Copilot and the per-message usage for Claude; Vibe gets none; the limit check lists step runs labelled with their step — the limit check covers all steps
- Marker path: main copy `.yaawn/metrics/step-markers/<agent>-<sessionId>-<step>.json`, Vibe `vibe-<step>.json`; `metrics/step-markers/` ignored in `.yaawn/.gitignore` and `packages/workflow/yaawn/gitignore`; written with O_NOFOLLOW; no sweep — a stale marker is overwritten by the next start of the same step
- Grouping: step lines have no branch, so the CLI groups them by issue only (today's `isSameIssue` matches issue+branch) — otherwise step runs split from their implement runs
- Claude transcript lookup: find `~/.claude/projects/*/<sessionId>.jsonl` by the UUID-validated id instead of computing the cwd slug — the session may have started in another directory
- Skill copies: every SKILL.md and script change is made in `packages/workflow/agents/` and copied byte-identically to `.yaawn/` (ADR package/0001); `.github/skills` is a symlink to `.yaawn/skills`
- Scope: the trend and limit changes go beyond the ACs by the Maintainer's choice in round 3 — kept in this issue
- Verification: each AC proven at test seams A/B/C; the docs AC by a manual read; tracer bullet = a Copilot fixture session run through `start`/`finish` appends one step line, tested at seam A
- Files: new recorder `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.ts` + `step-usage.test.ts`; changed `metrics.ts`, `peak.ts`, `parallel.ts` in `packages/workflow/agents/skills/yaawn-implement-plan/scripts/`; SKILL.md of `yaawn-prepare-plan`, `yaawn-create-plan`, `yaawn-save-plan`, `yaawn-verify-executed-plan`; all mirrored under `.yaawn/skills/`; `.yaawn/.gitignore`, `packages/workflow/yaawn/gitignore`; CLI `packages/workflow/cli/src/metrics/log-reader.ts`, `report.ts`, `render.ts`, `index.ts`, `index.test.ts`, `run-details.ts` (#114's planned name), `packages/workflow/cli/src/cli/run.ts`, `run.test.ts`; docs `.yaawn/metrics/README.md`, `packages/workflow/yaawn/metrics/README.md`, `packages/workflow/README.md`, `index.html`, `.yaawn/adr/package/yaawn-0001-agent-payload-is-maintained-in-two-copies.adr.md` — derived from the decisions above
- Open question 2 (from issue) answered: each skill runs the step-usage recorder at start and at each finish point; it reads the session's own agent log via `COPILOT_AGENT_SESSION_ID` / `CLAUDE_CODE_SESSION_ID`; Vibe logs no data

## Questions

- Does #114's re-plan keep the issue details in `packages/workflow/cli/src/metrics/run-details.ts`, or must #115's Files to Change follow its new file names? — owner: Maintainer

- Files (full paths, review correction of the short-form Files entry):
  - `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.ts`
  - `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.test.ts`
  - `packages/workflow/agents/skills/yaawn-implement-plan/scripts/metrics.ts`
  - `packages/workflow/agents/skills/yaawn-implement-plan/scripts/peak.ts`
  - `packages/workflow/agents/skills/yaawn-implement-plan/scripts/parallel.ts`
  - `packages/workflow/agents/skills/yaawn-prepare-plan/SKILL.md`
  - `packages/workflow/agents/skills/yaawn-create-plan/SKILL.md`
  - `packages/workflow/agents/skills/yaawn-save-plan/SKILL.md`
  - `packages/workflow/agents/skills/yaawn-verify-executed-plan/SKILL.md`
  - `.yaawn/skills/yaawn-implement-plan/scripts/step-usage.ts`
  - `.yaawn/skills/yaawn-implement-plan/scripts/step-usage.test.ts`
  - `.yaawn/skills/yaawn-implement-plan/scripts/metrics.ts`
  - `.yaawn/skills/yaawn-implement-plan/scripts/peak.ts`
  - `.yaawn/skills/yaawn-implement-plan/scripts/parallel.ts`
  - `.yaawn/skills/yaawn-prepare-plan/SKILL.md`
  - `.yaawn/skills/yaawn-create-plan/SKILL.md`
  - `.yaawn/skills/yaawn-save-plan/SKILL.md`
  - `.yaawn/skills/yaawn-verify-executed-plan/SKILL.md`
  - `.yaawn/.gitignore`
  - `packages/workflow/yaawn/gitignore`
  - `packages/workflow/cli/src/metrics/log-reader.ts`
  - `packages/workflow/cli/src/metrics/report.ts`
  - `packages/workflow/cli/src/metrics/render.ts`
  - `packages/workflow/cli/src/metrics/index.ts`
  - `packages/workflow/cli/src/metrics/index.test.ts`
  - `packages/workflow/cli/src/metrics/run-details.ts`
  - `packages/workflow/cli/src/cli/run.ts`
  - `packages/workflow/cli/src/cli/run.test.ts`
  - `.yaawn/metrics/README.md`
  - `packages/workflow/yaawn/metrics/README.md`
  - `packages/workflow/README.md`
  - `index.html`
  - `.yaawn/adr/package/yaawn-0001-agent-payload-is-maintained-in-two-copies.adr.md`
