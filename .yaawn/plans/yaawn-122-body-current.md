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

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | How should legacy-format Vibe sessions (before the unified session logs) be handled — keep showing no data, or fall back to cumulative session totals? | /yaawn-grill-design |        |
| 2   | How is subagent (child session) token usage attributed to the step that spawned it? | /yaawn-grill-design |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Scope of the bug | One bug covering token usage and peak context for Vibe interactive steps | The single user-visible defect is "no data" in the metrics report |
| 2   | Affected steps | All four interactive steps (prepare, create, save, verify) | The implement step already records Vibe usage, so it is unaffected |
| 3   | Vibe versions in scope | Current unified session format only | Legacy-format handling is left open for the design grill |
| 4   | Why now | The Maintainer cannot compare per-step token cost across agents | The metrics report shows "no data" for Vibe steps |
| 5   | Repro scope | Every run in a current Vibe session, platform-independent | Confirmed against real session logs on 2026-11-08 |
| 6   | Subagent usage | Included in the step total | Subagents are part of the step's cost |
| 7   | Start state | Fresh Vibe session using the yaawn skill in the main copy, with an existing issue | That is the state the steps to reproduce begin from |
| 8   | Environment | Platform-independent; observed on macOS 27.2.0 arm64; browser fields not applicable | The log format issue is not OS-specific |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-save-plan. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->
