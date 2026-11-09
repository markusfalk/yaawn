## Summary

When one of the four interactive workflow steps (prepare, create, save, verify) runs in Mistral Vibe, the metrics report shows no data for that step's token usage and peak context, so per-step token cost cannot be compared across Copilot, Claude, and Vibe.

## Steps to reproduce

1. Start a fresh Mistral Vibe session in the yaawn main copy using the yaawn skill.
2. Run one of the four interactive workflow steps (prepare, create, save, or verify) for an existing issue and let it finish.
3. Open the metrics report and pick that issue.
4. Look at the row for the step that ran in Vibe.

## What is the current behavior?

The step's token usage is recorded as null and the metrics report renders "no data" for that step; its peak context is missing, so the session also never appears in the limit check. Duration is still recorded. The implement step is unaffected. This reproduces on every run in a current Vibe session, on any platform.

## What is the expected behavior?

The step's token usage, including usage by subagents spawned during the step, is recorded and shown in the metrics report the same as for Copilot and Claude steps, and the step's peak context is shown as well.

## Relevant logs and/or screenshots

Extracts from `research/yaawn-vibe-step-usage.md` (2026-11-08) — problem and evidence only; the doc's proposed-fix section is left to planning.

```markdown
Status: findings. The "Vibe records usage null" behavior is a consequence of the legacy Vibe log format, not an intentional product decision; the current unified format exposes timestamped per-call usage, so the gap is closable.

## 1. Where the exclusion lives

- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.ts`, `windowRecord()`: a detected Vibe session yields `usage: null`; only `peakContext` is read, via `vibeSessionLastTurn` (`peak.ts`), marked `kind: "lastTurn"`.
- Test-enforced: `step-usage.test.ts:443-446` expects `usage: null, peakContext: { kind: "lastTurn" }` for a Vibe step.
- Documented: `.yaawn/metrics/README.md` — "Vibe reports no usage per step, so its `usage` is `null`".

Scope of the gap: only the four **interactive** steps (prepare, create, save, verify), recorded by the step recorder. The **implement** step already records Vibe usage via `--output-dir …/export.json` → `vibeUsage()` in `usage.ts` (`{ allAgents }`). **Duration** is recorded for Vibe on all five steps (marker/stopwatch based, agent-agnostic). The report reader (`packages/workflow/cli/src/metrics/log-reader.ts:302`) already parses the `allAgents` shape, so no reader or report change is needed once the writer emits numbers.

## 2. Root cause

The step recorder is windowed — `start` drops a marker, `finish` sums usage records whose timestamps fall in [start, now]. Copilot has timestamped `session.usage_record` events in `~/.copilot/session-state/<uuid>/events.jsonl`; Claude has timestamped `assistant` messages in `~/.claude/projects/<proj>/<uuid>.jsonl`. The legacy Vibe format had no timestamped per-call usage, so there was nothing to window and the recorder logged `null`.

## 3. Evidence that the premise no longer holds (current Vibe, unified harness)

Current Vibe writes `~/.vibe/logs/session/unified/<uuid>/` with a `journal/*.jsonl`:

- `core_input` journal records carry per-call `usage` (`input_tokens`, `cached_input_tokens`, `output_tokens`, plus `cache_write_tokens`, `reasoning_tokens`) **and** `time_unix_ms`. In the sampled session (2026-11-08), 37 of 37 usage-bearing input records were timestamped, spanning 07:44–08:18 UTC.
- `action_result` records repeat the same usage for the same call — each model call must be counted once (dedupe by action/generation id, analogous to Claude's `message.id` dedupe).
- Therefore a timestamp-windowed sum — the same mechanism as Copilot and Claude — works, and a true per-call peak (max call input, `kind: "peak"`) becomes possible instead of `lastTurn`.
- Legacy format fallback: `meta.json` `stats` carries cumulative `session_prompt_tokens` / `session_completion_tokens` / `session_cached_tokens`, so a start/finish delta (marker stores the cumulative counts at `start`) also works on old Vibe versions. Unified `meta.json` has `stats: null`, but the journal is append-only, so a journal-sum delta works there too.
- Open point: subagent usage. No `subagents/` dirs exist under the sampled unified sessions. Unified child sessions appear to be separate `unified/<uuid>` dirs linked via `parent_session_id` in `meta.json`; subagent attribution would need that linkage. Main-agent usage is recoverable without it.

## 4. Additional finding: Vibe session detection is broken for the current format

`newestVibeSession` (`step-usage.ts`) scans only direct children of `~/.vibe/logs/session/`. On this machine (2026-11-08) the newest entries by its mtime rule are `continue-pointers` and `unified` — neither has a `meta.json` — so the detected "session" is not a session: `vibeSessionLastTurn` fails (peak `null`) and `detectAgent` can report `vibe` based on a non-session directory. Real sessions live one level deeper at `unified/<uuid>/`.

## 6. What already works (no gap)

| Concern | Status for Vibe |
| --- | --- |
| Duration, all five steps | Recorded (marker delta on steps, stopwatch on implement sessions) |
| Token usage, implement step | Recorded via `--output-dir` `export.json` → `{ allAgents }` |
| Token usage, prepare/create/save/verify | **Missing** — `usage: null` (the gap above) |
| Peak context | Last turn only (`kind: "lastTurn"`), and currently `null` due to the detection issue in §4 |
| Report display | Ready: reader parses `allAgents`, agent shown per issue; rows currently render "no data" for Vibe steps |
```

**Recorded run metrics (proof the issue exists)**

- Run-metrics log of this very issue, recorded live during the prepare run in Vibe (issue worktree `yaawn-122-metrics-report-shows-no-data-for-vibe-in`, branch `yaawn/122`), `.yaawn/metrics/runs/yaawn-122.jsonl`:

  ```json
  {"timestamp":"2026-11-08T09:33:26.769Z","issue":122,"step":"prepare","state":"done","agent":"vibe","durationMs":2488378,"sessions":[{"session":"prepare","usage":null,"peakContext":null,"durationMs":2488378}]}
  ```

  `agent: "vibe"` with `usage: null` and `peakContext: null`, while `durationMs` is recorded — the report therefore renders "no data" for this step.
- Contrast, same log format, main copy `.yaawn/metrics/runs/yaawn-120.jsonl` (Copilot, issue #120, 2026-11-07), step `prepare`:

  ```json
  {"timestamp":"2026-11-07T15:01:22.822Z","issue":120,"step":"prepare","state":"done","agent":"copilot","durationMs":1600708,"sessions":[{"session":"prepare","usage":{"allAgents":{"inputTokens":1355509,"cachedTokens":1217198,"outputTokens":15470}},"peakContext":{"tokens":88788,"kind":"peak"},"durationMs":1600708}]}
  ```

  Interactive steps recorded with real usage and peak context when the agent is Copilot.

## Environment

- System: yaawn workflow, main copy
- App-Version: main @ eea7af5 (2026-11-07)
- OS: any — observed on macOS 27.2.0 (Darwin, arm64)
- Browser:
- Browser-Version:
- Screen Resolution:

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

#### From "no data" to real numbers

Today, when a Vibe run finishes one of the four interactive steps (prepare, create, save, verify), the metrics log records the step's duration but leaves token usage and peak context empty, so the metrics report renders "no data" for Vibe. After this change, the same step line carries real usage and a peak context value, in exactly the shape the report already reads for Copilot and Claude.

#### How the pieces fit together

Think of it like a meter reader visiting the session's logbook. The recorder first finds the right Vibe session folder (the new unified-session layout, with the older layout still supported), then reads the session's journal lines, where each AI call records its token usage. Because the same call can show up more than once in the log, repeated entries are recognized by their action id and counted only once. Only entries inside the step's time window are kept, and sessions spawned by subagents are folded into the same total, since subagent work is part of the step's cost. A parallel reader does the same walk but keeps the highest context size seen during the window, which becomes the peak. The result lands in the step's log line as one combined total plus a peak — the same format the metrics report already understands, so the report itself needs no changes.

```mermaid
flowchart LR
    A["Vibe session logs: unified session plus child sessions"] --> B["Usage reader: dedupe by action id, keep only the step's time window"]
    B --> C["Step log line: combined token total plus peak context"]
    C --> D["Metrics report shows real Vibe numbers instead of 'no data'"]
```

#### What stays safe

Legacy-format Vibe sessions keep showing "no data" instead of guessing from a format that has no per-call records, and a session switch in the middle of a step records nothing. Reads stay defensive: symlinks are not followed, only regular files are read, oversized or malformed lines are skipped, and any read problem warns and records "no data" rather than blocking the step.

#### Verification

The tests start from a faked unified Vibe session that makes one start/finish test green, then cover the dedupe, window boundaries, an empty window, malformed or oversized lines, an unreadable journal, a mid-step session switch, child-session totals, and the peak calculation. The metrics README is updated to say Vibe interactive steps now record windowed usage and a peak like the other agents.

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | How should legacy-format Vibe sessions (before the unified session logs) be handled — keep showing no data, or fall back to cumulative session totals? | /yaawn-grill-design | Keep showing no data; unified session format only |
| 2   | How is subagent (child session) token usage attributed to the step that spawned it? | /yaawn-grill-design | Child sessions linked via `parent_session_id`/`child_sessions` are walked and their windowed journal usage is summed into `allAgents` |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Rollout strategy | Ship directly (no flag) | Internal tooling reading local session logs — no runtime switch-off to protect; rollback is a revert |
| 2   | Domain access | Writer-only in `packages/workflow/agents/skills/yaawn-implement-plan/scripts/` | `cli/src/metrics` log-reader already parses `{allAgents}` and `kind: "peak"`; the cross-domain contract is the unchanged jsonl log schema |
| 3   | Vibe usage source | `core_input` journal records, deduped by `action_id`, windowed by `payload.input.determinism.time_unix_ms` | `action_result` repeats the same usage per action_id; every usage-bearing record was timestamped in a live session |
| 4   | Peak context | Windowed per-call peak, `kind: "peak"` | Replaces `lastTurn` for unified sessions; the reader already accepts `kind: "peak"` |
| 5   | Session detection | Scan `unified/<uuid>/` dirs with a real `meta.json` plus legacy children; marker `vibe-<sessionId>-<step>.json` | Non-session dirs (`unified`, `continue-pointers`) must not be detected; a mid-step session switch records nothing |
| 6   | Legacy Vibe sessions | No data (`usage: null`) | Unified session format only; legacy `meta.json` has no per-call records |
| 7   | Subagent usage | Included in the step total via a `parent_session_id`/`child_sessions` walk | Subagents are part of the step's cost (from issue) |
| 8   | Scope of the bug | Token usage and peak context for Vibe interactive steps (from issue) | The single user-visible defect is "no data" in the metrics report |
| 9   | Affected steps | All four interactive steps (prepare, create, save, verify) (from issue) | The implement step already records Vibe usage via `export.json` |

### Files to Change

- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/peak.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.test.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/peak.test.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/usage.ts`
- `packages/workflow/agents/lib/yaawn-tokens.ts`
- `.yaawn/metrics/README.md`

### LLM Plan

1. **[agents scripts — tracer bullet]** Add a faked unified Vibe session (`logs/session/unified/<uuid>/meta.json` plus `journal/*.jsonl` with `core_input` usage records) to `step-usage.test.ts` and make one `startStep`/`finishStep` test green: the step line carries real `{allAgents}` usage and `peakContext { tokens, kind: "peak" }`, replacing the `usage: null` expectation (~`step-usage.test.ts:443-446`) — `step-usage.ts`, `peak.ts`, `step-usage.test.ts`
2. **[agents scripts]** Fix `newestVibeSession` to also scan `logs/session/unified/<uuid>/` dirs that contain a real `meta.json` (legacy direct children still supported), and name the Vibe marker `vibe-<sessionId>-<step>.json` so a mid-step session switch records nothing — `step-usage.ts`
3. **[agents lib + scripts]** Add `vibeTokens()` to `yaawn-tokens.ts` (snake_case usage → `TokenCount`, input includes cached), reuse it in `vibeUsage` (`usage.ts`), and add the journal line parser plus `vibeWindowPeak` to `peak.ts`: read `core_input` lines via `forEachSafeLine`, take usage from `payload.input.command.result.usage` and the timestamp from `payload.input.determinism.time_unix_ms`, dedupe by `action_id`, window via `isInWindow` — `yaawn-tokens.ts`, `usage.ts`, `peak.ts`
4. **[agents scripts]** Add `vibeWindowUsage(sessionDir, from, to)` in `step-usage.ts`: sum the deduped in-window `core_input` usage over the session's `journal/*.jsonl` and over each child session linked via `parent_session_id`/`child_sessions` in `meta.json` (UUID-validated path segments, bounded depth) into one `{allAgents}` total — `step-usage.ts`
5. **[agents scripts]** Wire the Vibe branch of `windowRecord()` to the new readers, keeping the untrusted-input rules (O_NOFOLLOW, regular files only, bounded reads and lines, malformed records skipped) and `orWarn`, so a read failure warns and records "no data" without blocking the step; legacy sessions keep `usage: null` — `step-usage.ts`
6. **[agents scripts]** Extend the tests: `action_id` dedupe, window boundaries, empty window → `null`, malformed/oversized lines skipped, unreadable journal or child session → "no data", mid-step session switch records nothing, child session included in the total, and `vibeWindowPeak` cases — `step-usage.test.ts`, `peak.test.ts`
7. **[docs]** Update `.yaawn/metrics/README.md`: Vibe interactive steps now record windowed usage (`{allAgents}`) and a `kind: "peak"` peak like Copilot and Claude — `.yaawn/metrics/README.md`
