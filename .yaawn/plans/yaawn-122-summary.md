# Summary: #122 — Metrics report shows no data for Vibe interactive steps

## What was wrong

Think of the metrics log as a fuel receipt for each step. For Vibe, the receipt for the four interactive steps (prepare, create, save, verify) had the time on it, but the "fuel used" lines were blank. So the metrics report showed "no data" for Vibe's token usage and peak context.

- **Token usage** = how much text the AI read and wrote.
- **Peak context** = the biggest amount of text the AI had to hold in mind at once during the step.

## What changed

Like a meter reader visiting a logbook, the step recorder now reads Vibe's session log and writes the real numbers onto the step's line.

1. **Finds the right session.** `newestVibeSession` now looks in Vibe's newer folder layout (`logs/session/unified/<uuid>/`), not only the older one. A folder only counts as a session if it has a real `meta.json`, so helper folders like `continue-pointers` are ignored.
2. **Ties each step to one session.** The step's bookmark file is now named `vibe-<sessionId>-<step>.json`. If Vibe switches to a different session in the middle of a step, nothing is recorded, instead of mixing two sessions.
3. **Reads each AI call from the journal.** Every AI call leaves a `core_input` line in `journal/*.jsonl` with its token counts and a timestamp. Only calls inside the step's start–finish window count (both edges included).
4. **Counts each call once.** The same call can appear more than once in the log. Calls with the same `action_id` are counted only once — even across files and sessions.
5. **Includes subagents.** Sessions linked as children (via `parent_session_id` or `child_sessions` in `meta.json`) are added to the same total, because subagent work is part of the step's cost. The walk is capped at depth 4 and never loops.
6. **Records a real peak.** The largest single call in the window (input including cached tokens, children included) becomes the peak, marked `kind: "peak"`. This matches how Claude's peak already works.
7. **Shared helper.** A new `vibeTokens()` in `yaawn-tokens.ts` turns Vibe's usage into the common token format. It is now used both here and by the implement step's existing `vibeUsage`.

The result is written as one `{allAgents}` total plus a `kind: "peak"` peak — the format the metrics report already reads for Copilot and Claude. So the report itself did not change.

## What stays the same, on purpose

- **Older Vibe sessions** (the legacy layout) still record `usage: null` and the `lastTurn` peak. That format has no per-call records, so guessing would be wrong.
- **Safe reading.** The log is treated as untrusted. Symlinks are not followed, only regular files are read, and oversized or broken lines are skipped. If anything can't be read, the recorder prints a warning and records "no data". It never blocks the step.

## Tests and docs

- New tests in `step-usage.test.ts` and `peak.test.ts` cover: the full start/finish flow, `action_id` dedupe, window edges, an empty window, broken or oversized lines, an unreadable journal or child session, a mid-step session switch, child sessions in the total, and a child's larger call becoming the peak.
- Both copies of the metrics README (`.yaawn/metrics/README.md` and `packages/workflow/yaawn/metrics/README.md`) now explain how Vibe step lines are recorded. They were edited by hand rather than synced, because the two copies already differed on an unrelated line that a sync would have overwritten.
- Code changes are mirrored in both copies (`packages/workflow/agents/...` and `.yaawn/...`) via `npm run sync:self`.

## Changed files

- `packages/workflow/agents/lib/yaawn-tokens.ts` (+ `.yaawn/lib/` copy)
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.ts`, `peak.ts`, `usage.ts`, `step-usage.test.ts`, `peak.test.ts` (+ `.yaawn/skills/` copies)
- `.yaawn/metrics/README.md`, `packages/workflow/yaawn/metrics/README.md`

## Manual checks

- **manual ui test (Definition of Done)** — no UI code changed. Check that the metrics report shows real Vibe numbers for prepare/create/save/verify instead of "no data".
- **Vibe subagents** — confirm that Vibe subagent sessions really are the ones linked via `parent_session_id`/`child_sessions` (local data showed only 2 linked sessions, and every `child_sessions` was empty). Also confirm a subagent session never becomes the "newest" session during a step — if it did, the step would record nothing.
