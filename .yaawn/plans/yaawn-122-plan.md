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
