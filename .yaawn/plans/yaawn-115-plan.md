### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | Has #114 been re-planned so its picker lists issues instead of implement-plan runs, with the implement step merging all runs of the issue? | Maintainer (/yaawn-prepare-plan 114) | Yes — and #114 is now merged (PR #116) as an issue picker; #115 builds directly on its `issue-details.ts` |
| 2   | How can each supported agent report a step's token usage at the moment the step finishes its job in an interactive session? | /yaawn-grill-design | The step-usage recorder discovers the running session by newest-file in the agents' session locations (Copilot `session-state/*/events.jsonl`, Claude `projects/*/*.jsonl`, Vibe session log dir), UUID-validated. Copilot sums `session.usage_record` events in the window (main + subagents); Claude sums per-message usage deduped by `message.id`; Vibe logs usage "no data" and peak only when its session meta is locatable |
| 3   | Does #114's re-plan keep the issue details in `packages/workflow/cli/src/metrics/run-details.ts`, or must #115's Files to Change follow its new file names? | Maintainer | Re-verified on main: the details live in `packages/workflow/cli/src/metrics/issue-details.ts`; #115 changes that file (plus `names.ts`), not `run-details.ts` |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Rollout strategy | `Ship directly (no flag)` | Pre-1.0 CLI and skill tooling, and yaawn has no flag provider; #114/#117 merged without introducing one. Rollback is a revert (ADR installer/0003). Reconfirmed in the revision grill. |
| 2   | Domain access | Workflow skills own recording: the prepare, create, save, and verify SKILL.md files call the recorder in `yaawn-implement-plan/scripts/`, and `parallel.ts` stamps `step:"implement"`. The installer CLI owns the report in `packages/workflow/cli/src/metrics/`. | The JSONL log is the only contract. There are no cross-imports, and types stay duplicated as today. The CLI side builds directly on the merged #114 issue picker (`index.ts` `pickIssues`) and `issue-details.ts`. |
| 3   | Test seams | (A) the exported functions of `step-usage.ts`, with fixture Copilot/Claude session logs, a fixture Vibe session dir, and a temp main copy; (B) `runMetrics()` in `packages/workflow/cli/src/metrics/index.ts` via the `index.test.ts` harness (temp projectRoot fixture log, scripted `pickingThenQuitting` picker); (C) `run(["metrics"])` in `packages/workflow/cli/src/cli/run.test.ts` with the scripted-picker terminal fake | Approved by the human in the grill |
| 4   | Usage source | Newest-file discovery in the agents' session locations: Copilot `$COPILOT_HOME\|~/.copilot/session-state/*/events.jsonl`, Claude `~/.claude/projects/*/*.jsonl`, Vibe session log dir under `$VIBE_HOME\|~/.vibe/logs/session/`; the newest file's owner is the agent. Copilot sums every `session.usage_record` in the window (main + subagents); Claude dedupes per-message `usage` by `message.id`, including sidechain and subagent transcripts; Vibe records usage null | The repo contains no session-id env vars, so discovery needs no env var; the two-concurrent-sessions race is accepted. Hooks fire at turn or session end, not at job finish; self-reports would invent numbers. |
| 5   | Counting window | `step-usage start <step>` writes a marker; `finish <step> [--issue <n>]` sums usage and duration from the marker's time to now, appends the line, and deletes the marker | Later chat isn't counted. A session closed mid-step logs nothing. A second finish without a new start records nothing. |
| 6   | Finish points | Every deliberate end of a skill records. Prepare: issue saved, split (on the original story's issue), or stopped without saving (no `--issue`). Create: after step 4's review, before hand-off. Save: after `save-plan.ts save` succeeds. Verify: after `verify.ts finish`, or on a failed pre-flight or failed result | Matches "finishes its job" and "stops without saving" |
| 7   | Log shape | Same `.yaawn/metrics/yaawn-runs.jsonl`. `RunMetric.issue` becomes optional and a `step` field is added (optional). Step line: `{timestamp, issue?, step, state:"done", agent, durationMs?, sessions:[{session:"<step>", usage\|null, peakContext\|null, durationMs?}]}` — no worktree/branch/debug/prototype. Implement lines are stamped `step:"implement"`; lines without `step` read as implement | One log, one reader, no migration (ADR installer/0003). `durationMs` at run and session level (marker → finish) makes #117's duration column cover steps; old lines without it read "-". |
| 8   | Log and marker path | Always the main copy: the log `.yaawn/metrics/yaawn-runs.jsonl` and the markers `.yaawn/metrics/step-markers/<agent>-<sessionId>-<step>.json` (sessionId = id of the discovered session file; Vibe: `vibe-<step>.json`). The marker folder is git-ignored in both gitignore copies, opened with `O_NOFOLLOW`, no sweep | Verify and create may run inside a worktree. The next start overwrites a stale marker. |
| 9   | Agent detection | The owner of the newest session file; else `agent` in `.yaawn/yaawn-settings.json`; else "unknown" | No new input surface |
| 10  | Step peak context | Copilot: max `session.usage_record` input tokens in the window (reusing `peak.ts`). Claude: max per-message usage in the window. Vibe: `stats.last_turn_prompt_tokens` from the session meta.json when locatable, else omitted | The limit check then covers all five steps and all agents where data exists |
| 11  | Reader | `log-reader.ts` parses one new optional `step` on `LoggedRun` (validated against prepare/create/save/implement/verify; missing = implement) | The only reader change — issue, branch, agent, and durationMs are already optional and parsed |
| 12  | Trend and grouping | `report.ts`: a branchless step line matches the same issue's runs (any branch) in `isSameIssue`; `isTrendIssue` requires a done run whose step is implement-or-missing; `perStepRow`/`totalPerPlanStep` excludes non-implement runs | The trend row's totals then automatically equal the issue's total over all five steps; an issue enters the trend only via a finished implement run; the per-plan-step line stays implement-only |
| 13  | Issue details layout | `issue-details.ts` + `names.ts` get a step dimension above the stages, in the fixed order prepare, create, save, implement, verify. A non-implement step shows a subtotal plus one row per run labelled `<step> <YYYY-MM-DD HH:MM>`. Implement keeps the merged stages→sessions view from #114. A step without records shows a "no data" row excluded from totals and shares. Existing columns (fresh, cached, output, total, share, duration) are reused | Keeps #114's stage view inside the issue view and gives each step its subtotal |
| 14  | Picker | No code change: `issuesOf`/`totalOf` already group by issue only and sum all runs, so picker rows (five-step total, duration, "no issue" entry) and the `hasTokenData` gate come free. The hint wording is unchanged. `run.ts` is untouched | #114 is merged (PR #116); #115 builds directly on the issue picker |
| 15  | #114 dependency | Satisfied — #114 merged as PR #116 (issue picker in `index.ts`, details in `issue-details.ts`, `names.ts`) | The blocking dependency from the first plan is gone; #115 builds on it directly |
| 16  | Sessions without an issue | Recorded under a "no issue" entry | No tokens are lost (from issue) |
| 17  | Split | A prepare session that splits a story counts on the original story's issue | That is where the work was done (from issue) |
| 18  | Prototypes | `/yaawn-extract-learnings` is out of scope | Only the five plan workflow steps (from issue) |
| 19  | Recorded fields | Issue, step, date and time, agent, duration; main agent and subagents added together | Same as the implement-plan runs (from issue) |
| 20  | Columns | Fresh, cached, output, share of the issue total, and duration | One layout for all steps, as in #114/#117 (from issue) |
| 21  | Gaps and no data | A step without records, or a session without usage, shows "no data" and is left out of totals and shares | Never invent numbers (from issue) |
| 22  | Older logs and spikes | Issues logged before this change show only implement; spikes show only prepare; pre-#117 lines show "-" for duration | No migration needed (from issue, ADR installer/0003) |
| 23  | Security | Session ids must be UUIDs before becoming path segments; session dirs resolve only under the agent's home/log root; every read is `O_NOFOLLOW\|O_NONBLOCK` and bounded; only counts, issue, step, time, agent, and duration are written — never message content; any read or parse failure logs `usage: null` and exits 0 | The session logs are untrusted input (A05, A09/A02, A10), and recording must never block a workflow step |
| 24  | Payload copies | Each file changed under `packages/workflow/agents/` is copied byte-identically to its `.yaawn/` twin and verified with a per-file diff of exactly those pairs | ADR package/0001; the whole-tree `diff -r` check is dropped because 18 unrelated files already drifted in formatting |
| 25  | Docs | The metrics READMEs, website, package README, and ADR package/0001 explain that all five steps record usage, the `step` field and step markers, durationMs on step lines, and the issue-details step dimension | Feature must be discoverable (from issue) |

### Files to Change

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
- `packages/workflow/cli/src/metrics/issue-details.ts`
- `packages/workflow/cli/src/metrics/names.ts`
- `packages/workflow/cli/src/metrics/index.test.ts`
- `packages/workflow/cli/src/cli/run.test.ts`
- `.yaawn/metrics/README.md`
- `packages/workflow/yaawn/metrics/README.md`
- `packages/workflow/README.md`
- `index.html`
- `.yaawn/adr/package/yaawn-0001-agent-payload-is-maintained-in-two-copies.adr.md`

### LLM Plan

1. **[workflow — metrics writer]** Tracer bullet: create `step-usage.ts` with `start <step>` and `finish <step> [--issue <n>]` for Copilot only. `start` discovers the newest `$COPILOT_HOME|~/.copilot/session-state/*/events.jsonl` (UUID-validated id) and writes the marker `.yaawn/metrics/step-markers/copilot-<sessionId>-<step>.json` in the main copy, resolved through `git worktree list`. `finish` sums the `session.usage_record` events from the marker's time to now (main + subagents), maps them to usage.ts's token shape, takes the window's peak and the duration, and appends one step line through `appendRunMetric`. Add the optional `step` and make `issue` optional on `RunMetric`. Prove it with a single test at test seam A, using a fixture `events.jsonl` and a temp main copy, and get it green before writing any further test. — `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.ts`, `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.test.ts`, `packages/workflow/agents/skills/yaawn-implement-plan/scripts/metrics.ts`
2. **[workflow — metrics writer]** Harden the recorder (seam A):
   - Finish without a marker logs nothing, and finish deletes the marker, so a second finish records nothing.
   - Start overwrites a stale marker.
   - A read or parse failure logs `usage: null` and exits 0.
   - Session ids must be UUIDs, the step must be one of prepare/create/save/verify, and the issue must be a positive integer.
   - Markers and the log are opened with `O_NOFOLLOW`, reads are bounded, and only counts are written.

   — `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.ts`, `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.test.ts`
3. **[workflow — metrics writer]** Add Claude and Vibe (seam A).
   - Claude: newest `~/.claude/projects/*/*.jsonl`, per-message `usage` deduped by `message.id`, including sidechain lines and subagent transcripts, summed over the marker window.
   - Vibe: newest session dir under `$VIBE_HOME|~/.vibe/logs/session/`; `usage: null`, `peakContext` from the session meta.json's `stats.last_turn_prompt_tokens` when present, else omitted; marker `vibe-<step>.json`.
   - Agent detection: the newest session file's owner, else `agent` in `.yaawn/yaawn-settings.json`, else "unknown".
   - Windowed peak helpers live next to `peak.ts`'s existing safe readers.

   — `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.ts`, `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.test.ts`, `packages/workflow/agents/skills/yaawn-implement-plan/scripts/peak.ts`
4. **[workflow — implement-plan]** Stamp `step: "implement"` on every implement line in `recordRunMetric`. — `packages/workflow/agents/skills/yaawn-implement-plan/scripts/parallel.ts`
5. **[workflow — config]** Ignore `metrics/step-markers/` in both gitignore copies. — `.yaawn/.gitignore`, `packages/workflow/yaawn/gitignore`
6. **[workflow — skills]** Call the recorder from each skill: `npx tsx .yaawn/skills/yaawn-implement-plan/scripts/step-usage.ts start <step>` as the skill's first action, and `finish <step> [--issue <n>]` at every deliberate end.
   - Prepare: after the issue is saved (with its number), after a split (with the original story's issue), or when it stops without saving (no `--issue`).
   - Create: after step 4's review, before hand-off.
   - Save: after `save-plan.ts save` succeeds.
   - Verify: after `verify.ts finish`, or when it stops on a failed pre-flight or failed result.

   — `packages/workflow/agents/skills/yaawn-prepare-plan/SKILL.md`, `packages/workflow/agents/skills/yaawn-create-plan/SKILL.md`, `packages/workflow/agents/skills/yaawn-save-plan/SKILL.md`, `packages/workflow/agents/skills/yaawn-verify-executed-plan/SKILL.md`
7. **[installer CLI — metrics]** Reader: parse the optional `step` on a run (validated against the five steps; missing = implement) (seam B). — `packages/workflow/cli/src/metrics/log-reader.ts`, `packages/workflow/cli/src/metrics/index.test.ts`
8. **[installer CLI — metrics]** Trend and grouping in `report.ts` (seam B): a branchless step line matches the same issue's runs in `isSameIssue`; `isTrendIssue` requires a done run with step implement-or-missing; `perStepRow` excludes non-implement runs so the per-plan-step line stays implement-only — the trend row then shows the total over all five steps. — `packages/workflow/cli/src/metrics/report.ts`, `packages/workflow/cli/src/metrics/index.test.ts`
9. **[installer CLI — metrics]** Issue details: add the step dimension above the stages in `issue-details.ts` with step names/order in `names.ts` — fixed order prepare, create, save, implement, verify; a non-implement step shows a subtotal and its runs as `<step> <YYYY-MM-DD HH:MM>`; implement keeps the merged stages→sessions view; a step without records shows "no data" excluded from totals and shares; picker rows, "no issue" entry, and the hint gate need no change (seams B and C). — `packages/workflow/cli/src/metrics/issue-details.ts`, `packages/workflow/cli/src/metrics/names.ts`, `packages/workflow/cli/src/metrics/index.test.ts`, `packages/workflow/cli/src/cli/run.test.ts`
10. **[docs]** Explain that all five steps record their token usage, the `step` field and step markers, durationMs on step lines, and how the issue picker and issue details show them. Update the sentence "appended by /yaawn-implement-plan" in ADR package/0001 in place. — `.yaawn/metrics/README.md`, `packages/workflow/yaawn/metrics/README.md`, `packages/workflow/README.md`, `index.html`, `.yaawn/adr/package/yaawn-0001-agent-payload-is-maintained-in-two-copies.adr.md`
11. **[workflow — payload copies]** Copy every changed file under `packages/workflow/agents/` byte-identically to its `.yaawn/` twin (ADR package/0001), and verify each changed pair with `diff` — the whole-tree `diff -r` is not clean anymore (18 pre-existing drift files), so only the pairs this issue touches must be identical. — `.yaawn/skills/yaawn-implement-plan/scripts/step-usage.ts`, `.yaawn/skills/yaawn-implement-plan/scripts/step-usage.test.ts`, `.yaawn/skills/yaawn-implement-plan/scripts/metrics.ts`, `.yaawn/skills/yaawn-implement-plan/scripts/peak.ts`, `.yaawn/skills/yaawn-implement-plan/scripts/parallel.ts`, `.yaawn/skills/yaawn-prepare-plan/SKILL.md`, `.yaawn/skills/yaawn-create-plan/SKILL.md`, `.yaawn/skills/yaawn-save-plan/SKILL.md`, `.yaawn/skills/yaawn-verify-executed-plan/SKILL.md`
