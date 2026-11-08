# Yaawn metrics — why Vibe records no step usage, and why that premise is outdated

Date: 2026-11-08
Method: code reading of the metrics writer/reader plus the decision trail (research doc, plan #115 decisions), verified against the real local session logs of Copilot, Claude and Vibe (`~/.vibe/logs/session/`). Analysis only — nothing implemented.
Status: findings. The "Vibe records usage null" behavior is a consequence of the legacy Vibe log format, not an intentional product decision; the current unified format exposes timestamped per-call usage, so the gap is closable.

## 1. Where the exclusion lives

- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.ts`, `windowRecord()`: a detected Vibe session yields `usage: null`; only `peakContext` is read, via `vibeSessionLastTurn` (`peak.ts`), marked `kind: "lastTurn"`.
- Test-enforced: `step-usage.test.ts:443-446` expects `usage: null, peakContext: { kind: "lastTurn" }` for a Vibe step.
- Documented: `.yaawn/metrics/README.md` — "Vibe reports no usage per step, so its `usage` is `null`".

Scope of the gap: only the four **interactive** steps (prepare, create, save, verify), recorded by the step recorder. The **implement** step already records Vibe usage via `--output-dir …/export.json` → `vibeUsage()` in `usage.ts` (`{ allAgents }`). **Duration** is recorded for Vibe on all five steps (marker/stopwatch based, agent-agnostic). The report reader (`packages/workflow/cli/src/metrics/log-reader.ts:302`) already parses the `allAgents` shape, so no reader or report change is needed once the writer emits numbers.

## 2. Decision trail — why Vibe was excluded

1. `research/yaawn-metrics-visualizer.md` (2026-11-06), §3: a real Vibe `~/.vibe/logs/session/<session>/meta.json` (legacy format) showed only session totals plus last-turn fields (`last_turn_prompt_tokens`, `context_tokens`) — no per-call records. Decision Q16: Vibe gets "last turn, not peak" for peak context.
2. `.yaawn/plans/yaawn-115-decisions.md:51`: "Vibe → no data (no session-id env var, **no token fields in its journal**)". Verified: legacy `messages.jsonl` lines have keys `role, content, injected, message_id, …` — no usage. Decision 4 / revision-grill decision 188: "Vibe step lines: usage always null".

Root cause: the step recorder is windowed — `start` drops a marker, `finish` sums usage records whose timestamps fall in [start, now]. Copilot has timestamped `session.usage_record` events in `~/.copilot/session-state/<uuid>/events.jsonl`; Claude has timestamped `assistant` messages in `~/.claude/projects/<proj>/<uuid>.jsonl`. The legacy Vibe format had no timestamped per-call usage, so there was nothing to window and the recorder logged `null`.

## 3. Evidence that the premise no longer holds (current Vibe, unified harness)

Current Vibe writes `~/.vibe/logs/session/unified/<uuid>/` with a `journal/*.jsonl`:

- `core_input` journal records carry per-call `usage` (`input_tokens`, `cached_input_tokens`, `output_tokens`, plus `cache_write_tokens`, `reasoning_tokens`) **and** `time_unix_ms`. In the sampled session (2026-11-08), 37 of 37 usage-bearing input records were timestamped, spanning 07:44–08:18 UTC.
- `action_result` records repeat the same usage for the same call — each model call must be counted once (dedupe by action/generation id, analogous to Claude's `message.id` dedupe).
- Therefore a timestamp-windowed sum — the same mechanism as Copilot and Claude — works, and a true per-call peak (max call input, `kind: "peak"`) becomes possible instead of `lastTurn`.
- Legacy format fallback: `meta.json` `stats` carries cumulative `session_prompt_tokens` / `session_completion_tokens` / `session_cached_tokens`, so a start/finish delta (marker stores the cumulative counts at `start`) also works on old Vibe versions. Unified `meta.json` has `stats: null`, but the journal is append-only, so a journal-sum delta works there too.
- Open point: subagent usage. No `subagents/` dirs exist under the sampled unified sessions (the legacy peak reader assumed `subagents/<id>/meta.json`). Unified child sessions appear to be separate `unified/<uuid>` dirs linked via `parent_session_id` in `meta.json`; subagent attribution would need that linkage. Main-agent usage is recoverable without it.

## 4. Additional finding: Vibe session detection is broken for the current format

`newestVibeSession` (`step-usage.ts`) scans only direct children of `~/.vibe/logs/session/`. On this machine (2026-11-08) the newest entries by its mtime rule are `continue-pointers` and `unified` — neither has a `meta.json` — so the detected "session" is not a session: `vibeSessionLastTurn` fails (peak `null`) and `detectAgent` can report `vibe` based on a non-session directory. Real sessions live one level deeper at `unified/<uuid>/`.

## 5. What closing the gap involves (proposed, not implemented)

1. `newestVibeSession`: also scan `logs/session/unified/<uuid>/` (UUID-named dirs), keep legacy `session_*` support; include the session id in the Vibe marker name so a mid-step session switch records nothing (consistent with Copilot/Claude markers).
2. `step-usage.ts` Vibe branch: at `finish`, sum deduped `core_input` journal records with `time_unix_ms` in the marker window, mapped to `{ allAgents: { inputTokens, cachedTokens, outputTokens } }` with input including cached (same semantics as `vibeUsage`); optionally record a true windowed peak. Legacy fallback: cumulative-delta of `meta.json` stats snapshotted into the marker at `start`. Same untrusted-input rules as the existing readers (O_NOFOLLOW, bounded lines/files, UUID-validated path segments).
3. Update `step-usage.test.ts` (the `usage: null` expectation), `.yaawn/metrics/README.md` ("Vibe reports no usage per step"), and this research trail.

## 6. What already works (no gap)

| Concern | Status for Vibe |
| --- | --- |
| Duration, all five steps | Recorded (marker delta on steps, stopwatch on implement sessions) |
| Token usage, implement step | Recorded via `--output-dir` `export.json` → `{ allAgents }` |
| Token usage, prepare/create/save/verify | **Missing** — `usage: null` (the gap above) |
| Peak context | Last turn only (`kind: "lastTurn"`), and currently `null` due to the detection issue in §4 |
| Report display | Ready: reader parses `allAgents`, agent shown per issue; rows currently render "no data" for Vibe steps |
