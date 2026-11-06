### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | Has #114 been re-planned so its picker lists issues instead of implement-plan runs, with the implement step merging all runs of the issue? | Maintainer (/yaawn-prepare-plan 114) | Yes — #114 re-planned as an issue picker; its implement step merges all runs of the issue |
| 2   | How can each supported agent report a step's token usage at the moment the step finishes its job in an interactive session? | /yaawn-grill-design | Each skill runs the step-usage recorder at its start and at each finish point. The recorder reads the running session's own agent log through `COPILOT_AGENT_SESSION_ID` (Copilot `events.jsonl`) or `CLAUDE_CODE_SESSION_ID` (Claude transcript). Vibe has no session id, so it logs "no data". |
| 3   | Does #114's re-plan keep the issue details in `packages/workflow/cli/src/metrics/run-details.ts`, or must #115's Files to Change follow its new file names? | Maintainer | Follow #114's new name: #114 renames run-details.ts to packages/workflow/cli/src/metrics/issue-details.ts, so #115 changes issue-details.ts instead of run-details.ts |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Rollout strategy | `Ship directly (no flag)` | Pre-1.0 CLI and skill tooling, and yaawn has no flag provider. Rollback is a revert (ADR installer/0003). |
| 2   | Domain access | Workflow skills own the recording: the prepare, create, save, and verify SKILL.md files call the recorder in `yaawn-implement-plan/scripts/`. The installer CLI owns the report in `packages/workflow/cli/src/metrics/`. | The JSONL log is the only contract. There are no cross-imports, and types stay duplicated as today. |
| 3   | Test seams | (A) the exported functions of `step-usage.ts`, with fixture Copilot/Claude session logs and a temp log file; (B) `runMetrics()` in `packages/workflow/cli/src/metrics/index.ts`; (C) `run()` in `packages/workflow/cli/src/cli/run.ts` with #114's fake terminal and scripted picker | Approved by the human in the grill |
| 4   | Usage source | The session's own agent log, read at the step's finish point: Copilot `session.usage_record` events (sub-agents included); Claude per-message `usage`, deduped by `message.id`, with sidechain lines and `<id>/subagents/*.jsonl`; Vibe gets "no data" | Hooks fire at turn or session end, not at job finish. Self-reports would invent numbers. |
| 5   | Counting window | `step-usage start <step>` writes a marker. `finish <step> [--issue <n>]` sums usage from the marker's time to now, appends the line, and deletes the marker. | Later chat isn't counted. A session closed mid-step logs nothing. |
| 6   | Finish points | Every deliberate end of a skill records. Prepare: issue saved, split (on the original story's issue), or stopped without saving (no issue). Create: after step 4's review. Save: after `save-plan.ts save` succeeds. Verify: after `verify.ts finish`, or on a failed pre-flight or failed result. | Matches "finishes its job" and "stops without saving" |
| 7   | Log shape | Same `.yaawn/metrics/yaawn-runs.jsonl` with a new `step` field. Step line: `{timestamp, issue?, step, state:"done", agent, sessions:[{session:"<step>", usage\|null, peakContext\|null}]}`. Implement lines get `step:"implement"`, and lines without `step` read as implement. | One log, one reader, no migration (ADR installer/0003) |
| 8   | Log and marker path | Always the main copy: the log `.yaawn/metrics/yaawn-runs.jsonl` and the markers `.yaawn/metrics/step-markers/<agent>-<sessionId>-<step>.json` (Vibe: `vibe-<step>.json`). The marker folder is git-ignored, and there's no sweep. | Verify and create may run inside a worktree. The next start overwrites a stale marker. |
| 9   | Agent detection | From the session-id env var, else `agent` in `.yaawn/yaawn-settings.json`, else "unknown" | No new input surface |
| 10  | Security | Session ids must be UUIDs. Log and marker files are opened with `O_NOFOLLOW` and lines are bounded (reusing `peak.ts`). Issue numbers and step names are validated. Only counts are written, never message content. Any read failure gives `usage: null` and exit 0. | The agent logs are untrusted input (A05, A09, A10), and recording must never block a step. |
| 11  | Step peak context | Step lines record `peakContext`, the largest single call's prompt in the window. The limit check lists step runs labelled with their step. | The limit check then covers all steps. |
| 12  | Trend view | An issue's trend row is its total over all five steps. An issue enters the trend once it has a done implement run. The per-plan-step total stays implement-only. | Half-finished issues mustn't look cheap, and only implement has plan steps. |
| 13  | Picker gate | The picker shows when any step has token data. The hint (unchanged wording) shows only when no step has any. | A project may have prepare/create data before any implement run. |
| 14  | Grouping | Step lines have no branch, so the CLI groups them with implement runs by issue only. | `isSameIssue` matches issue+branch today. |
| 15  | Issue details layout | Steps in the order prepare, create, save, implement, verify, each with a subtotal. Runs show as `<step> <YYYY-MM-DD HH:MM>`. Implement goes step → #114 stages → sessions, with all runs merged. | Keeps #114's stage view inside the issue view |
| 16  | #114 dependency | Build on #114 re-planned as an issue picker. #115 must not start before #114 is merged. | Avoids building a run picker and rebuilding it right after |
| 17  | Picker shape | The picker lists issues instead of runs. The issue details include the implement stages from #114. | One picker, one level (from issue) |
| 18  | Sessions without an issue | Recorded under a "no issue" entry | No tokens are lost (from issue) |
| 19  | Split | A prepare session that splits a story counts on the original story's issue | That is where the work was done (from issue) |
| 20  | Prototypes | `/yaawn-extract-learnings` is out of scope | Only the five plan workflow steps (from issue) |
| 21  | Recorded fields | Issue, step, date and time, agent; main agent and subagents added together | Same as the implement-plan runs (from issue) |
| 22  | Columns | Fresh, cached, output, and share of the issue total, as in #114 | One layout for all steps (from issue) |
| 23  | Gaps and no data | A step without records, or a session without usage, shows "no data" and is left out of totals and shares. | Never invent numbers (from issue) |
| 24  | Picker rows | Each issue's total over all five steps, plus a "no issue" entry | Spots the expensive issue at a glance (from issue) |
| 25  | Older logs and spikes | Issues logged before this change show only implement. Spikes show only prepare. Other steps show "no data". | No migration needed (from issue) |
| 26  | Docs | The metrics READMEs, website, package README, and ADR package/0001 explain that all five steps record usage and how the issue details show it. | Feature must be discoverable (from issue) |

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

### LLM Plan

1. **[workflow — metrics writer]** Tracer bullet: create `step-usage.ts` with `start <step>` and `finish <step> [--issue <n>]` for Copilot only. `start` writes the marker `.yaawn/metrics/step-markers/copilot-<sessionId>-<step>.json` in the main copy, resolved through git worktree list. `finish` sums the `session.usage_record` events of `COPILOT_AGENT_SESSION_ID`'s `events.jsonl` from the marker's time to now (main + sub-agents), maps them to usage.ts's token shape, and appends one step line through `appendRunMetric`. Add the optional `step` and optional `issue` to `RunMetric`. Prove it with a single test at test seam A, using a fixture `events.jsonl` and a temp main copy, and get it green before writing any further test. — `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.ts`, `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.test.ts`, `packages/workflow/agents/skills/yaawn-implement-plan/scripts/metrics.ts`
2. **[workflow — metrics writer]** Harden the recorder (seam A):
   - Finish without a marker logs nothing, and finish deletes the marker, so a second finish records nothing.
   - Start overwrites a stale marker.
   - A read or parse failure logs `usage: null` and exits 0.
   - The session id must be a UUID, the step must be one of prepare/create/save/verify, and the issue must be a positive integer.
   - Markers and logs are opened with `O_NOFOLLOW`, lines are bounded, and only counts are written.

   — `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.ts`, `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.test.ts`
3. **[workflow — metrics writer]** Add Claude and Vibe (seam A).
   - Claude: `CLAUDE_CODE_SESSION_ID`, find `~/.claude/projects/*/<sessionId>.jsonl` by the validated id, dedupe usage by `message.id`, and include sidechain lines and `<id>/subagents/*.jsonl`.
   - Vibe: marker `vibe-<step>.json`, `usage: null`.
   - Agent detection: from the session-id env var, else `agent` in `.yaawn/yaawn-settings.json`, else "unknown".

   — `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.ts`, `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.test.ts`
4. **[workflow — metrics writer]** Record `peakContext` per step run: the largest single call's prompt within the window. Reuse `peak.ts`'s safe Copilot reading with a time-window variant, and use Claude's per-message usage. Vibe gets none (seam A). — `packages/workflow/agents/skills/yaawn-implement-plan/scripts/peak.ts`, `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.ts`
5. **[workflow — implement-plan]** Write `step: "implement"` on every implement lane line. — `packages/workflow/agents/skills/yaawn-implement-plan/scripts/parallel.ts`
6. **[workflow — config]** Ignore `metrics/step-markers/` in both gitignore copies. — `.yaawn/.gitignore`, `packages/workflow/yaawn/gitignore`
7. **[workflow — skills]** Call the recorder from each skill: `npx tsx .yaawn/skills/yaawn-implement-plan/scripts/step-usage.ts start <step>` as the skill's first action, and `finish <step> [--issue <n>]` at every deliberate end.
   - Prepare: after the issue is saved (with its number), after a split (with the original story's issue), or when it stops without saving (no `--issue`).
   - Create: after step 4's review, before hand-off.
   - Save: after `save-plan.ts save` succeeds.
   - Verify: after `verify.ts finish`, or when it stops on a failed pre-flight or failed result.

   — `packages/workflow/agents/skills/yaawn-prepare-plan/SKILL.md`, `packages/workflow/agents/skills/yaawn-create-plan/SKILL.md`, `packages/workflow/agents/skills/yaawn-save-plan/SKILL.md`, `packages/workflow/agents/skills/yaawn-verify-executed-plan/SKILL.md`
8. **[installer CLI — metrics]** Reader: parse `step` (missing means implement), an optional issue, and step lines without a branch. Group step lines with implement runs by issue only (seam B). — `packages/workflow/cli/src/metrics/log-reader.ts`, `packages/workflow/cli/src/metrics/report.ts`, `packages/workflow/cli/src/metrics/index.test.ts`
9. **[installer CLI — metrics]** Build on #114's issue picker and issue details (seams B and C).
   - Picker: each row shows the issue's total over all five steps, plus a "no issue" entry. The picker shows when any step has token data; the hint shows only when no step has any.
   - Details: steps in the order prepare, create, save, implement, verify, each with a subtotal and its runs as `<step> <YYYY-MM-DD HH:MM>`. Implement goes step → stages → sessions, with all runs merged.
   - Every row shows fresh, cached, output, and its share of the issue total; "no data" is shown and left out of totals and shares. The details end with the issue total.

   — `packages/workflow/cli/src/metrics/run-details.ts`, `packages/workflow/cli/src/metrics/render.ts`, `packages/workflow/cli/src/metrics/index.ts`, `packages/workflow/cli/src/cli/run.ts`, `packages/workflow/cli/src/cli/run.test.ts`, `packages/workflow/cli/src/metrics/index.test.ts`
10. **[installer CLI — metrics]** Trend and limit (seam B):
    - The trend row is the issue's total over all five steps, and an issue enters the trend once it has a done implement run.
    - The per-plan-step total stays implement-only.
    - The limit check lists step runs with their peaks, labelled with their step.

    — `packages/workflow/cli/src/metrics/report.ts`, `packages/workflow/cli/src/metrics/render.ts`, `packages/workflow/cli/src/metrics/index.test.ts`
11. **[docs]** Explain that all five steps record their token usage, how the issue picker and issue details show them, and the `step` field and step markers. Update the sentence "appended by /yaawn-implement-plan" in ADR package/0001 in place. — `.yaawn/metrics/README.md`, `packages/workflow/yaawn/metrics/README.md`, `packages/workflow/README.md`, `index.html`, `.yaawn/adr/package/yaawn-0001-agent-payload-is-maintained-in-two-copies.adr.md`
12. **[workflow — payload copies]** Copy every changed file under `packages/workflow/agents/` byte-identically to `.yaawn/` (ADR package/0001), and check with `diff -r packages/workflow/agents .yaawn` that only the expected `Only in .yaawn` lines remain. — `.yaawn/skills/yaawn-implement-plan/scripts/step-usage.ts`, `.yaawn/skills/yaawn-implement-plan/scripts/step-usage.test.ts`, `.yaawn/skills/yaawn-implement-plan/scripts/metrics.ts`, `.yaawn/skills/yaawn-implement-plan/scripts/peak.ts`, `.yaawn/skills/yaawn-implement-plan/scripts/parallel.ts`, `.yaawn/skills/yaawn-prepare-plan/SKILL.md`, `.yaawn/skills/yaawn-create-plan/SKILL.md`, `.yaawn/skills/yaawn-save-plan/SKILL.md`, `.yaawn/skills/yaawn-verify-executed-plan/SKILL.md`
