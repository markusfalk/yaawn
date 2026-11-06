<!-- Who and Why. Talk about this during Refinement. -->

As a Maintainer, I want every implement-plan run to record, for each session, the largest context a single model call reached, so that I can learn whether yaawn's sessions cross the ~120k tokens where agents reportedly work less well, and tune the workflow on data instead of guesses.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** a Maintainer runs /yaawn-implement-plan with GitHub Copilot CLI or Claude Code
  - [ ] **When** a lane ends (done, failed, or stopped)
    - [ ] **then** every session of the run (implement, summarize, review, and fix) shows its peak context in the metrics log: the input of its largest single model call, cached tokens included, from the main agent or a subagent
    - [ ] **then** each peak is marked as a true peak
    - [ ] **then** for a lane that ended early, the peak covers the calls made until it ended
- [ ] **Given** a Maintainer runs /yaawn-implement-plan with Mistral Vibe
  - [ ] **When** a lane ends
    - [ ] **then** every session shows the context of its last turn, marked "last turn, not peak"
- [ ] **Given** a session whose per-call data is missing or can't be read
  - [ ] **When** a lane ends
    - [ ] **then** that session's peak shows "not recorded", and its session total is never shown in its place
    - [ ] **then** the run is still logged, with its session totals unchanged
- [ ] **Given** metrics log lines written before this change
  - [ ] **When** a new lane is logged
    - [ ] **then** the older lines stay unchanged, and no peak is filled in for them afterwards
- [ ] **Given** the metrics log documentation
  - [ ] **When** a Maintainer reads it
    - [ ] **then** it explains what peak context is, why it differs from session totals, and the Vibe "last turn, not peak" caveat

**Value type:** Future (primary)

Background: `research/yaawn-metrics-visualizer.md` (Issue A). The metrics view that reads these peaks is a separate story (Issue B).

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | Is the ~120k quality drop real for yaawn sessions? (to be answered by the recorded data) | Maintainer | |
| 2 | How does a lane find a Copilot session's per-call event log, which lives outside the worktree (session ID or a lane-owned copy), and how is it read safely as untrusted input? | /yaawn-grill-design | The lane generates a UUID and starts Copilot with `--session-id <uuid>`, then reads `$COPILOT_HOME` (default `~/.copilot`) `/session-state/<uuid>/events.jsonl` as untrusted input: streamed line by line, O_NOFOLLOW, regular file only, no total size cap, lines over 1 MiB skipped; only `session.usage_record` lines are parsed and each `inputTokens` must be a finite non-negative number; the peak is the max. Subagent calls are in the same file. Any failure gives "not recorded" (see Design Decisions 17–18) |
| 3 | Does Vibe's export carry the last-turn context fields, or must its session meta file be read? | /yaawn-grill-design | No: `export.json` `usage` holds only session totals. Vibe copies the session journal into the lane's `--output-dir`, so the lane reads its own copy `<output-dir>/session/meta.json` → `stats.last_turn_prompt_tokens` (cached included), plus each `subagents/<id>/meta.json`; never `~/.vibe` (see Design Decision 19) |
| 4 | What is the name and position of the peak value and its "true peak / last turn" marker in each logged session, so older lines stay readable? | /yaawn-grill-design | A sibling of `usage` in each `sessions[]` entry: `"peakContext": {"tokens": n, "kind": "peak" \| "lastTurn"}`, or `null` when not recorded; a missing key means the line predates this change (see Design Decision 20) |
| 5 | How is Claude Code's per-call peak read from its stream-json stdout (`assistant` events' `message.usage`), including subagent calls? | /yaawn-create-plan | |
| 6 | Which test seams do the tests live at? | /yaawn-create-plan | |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Persona | Maintainer | The Maintainer measures and tunes the yaawn workflow itself |
| 2 | Goal | Record per session the largest context of a single model call | Session totals are summed over all turns, overstate context, and cannot answer the ~120k question |
| 3 | Benefit | Learn whether sessions cross ~120k and tune the workflow (e.g. plan-step size) on data | The quality drop is an industry claim not yet observed in yaawn |
| 4 | Problem evidence | Industry claim, not yet observed in yaawn | The story is a measurement to find out |
| 5 | Alternatives | None beats recording the peak | Totals overstate context; nothing else gives a measured value per session |
| 6 | Split | No split | Small enough for one story; Vibe part is thin and the metrics view needs all agents covered; the source questions are design questions for /yaawn-grill-design |
| 7 | Peak definition | Largest single model call, cached input included, main agent or subagent; no attribution to which side (bulk) | One number per session answers the limit question |
| 8 | Session coverage | Every session of the run (implement, summarize, review, fix) gets a peak (bulk) | Any session can cross the limit |
| 9 | Vibe | Record last-turn context, marked "last turn, not peak" | Vibe exposes no per-call data |
| 10 | Failed or stopped lanes | Record the peak of the calls made so far | The run state already shows it ended early |
| 11 | Unreadable per-call data | Show "not recorded"; never use the session total in its place | Totals would overstate context many times over |
| 12 | Older log lines | Keep unchanged, no backfill | Keeps history; no migration, in the spirit of installer ADR 0003 |
| 13 | Per-model context window | Not recorded; one fixed limit, set in the metrics view story | Copilot-only and no consumer yet |
| 14 | Value before the metrics view | Peak visible in the log and explained in the docs | The metrics view is a separate story |
| 15 | Documentation | Explain peak vs totals and the Vibe caveat (bulk) | Readers must not mistake totals or last turn for peak |
| 16 | Value type | Future (primary) | The measurement is groundwork for workflow tuning and the metrics view |
| 17 | Copilot per-call source | `--session-id <uuid>` chosen by the lane; read `session-state/<uuid>/events.jsonl` after the session | The lane knows the path up front; a lane-owned `COPILOT_HOME` loses login and config, guessing the newest session dir races between parallel lanes, and the `--share` transcript has no token data |
| 18 | Reading the Copilot event log | Untrusted, streamed line by line, O_NOFOLLOW, regular file only, no total size cap, lines over 1 MiB skipped, failures give "not recorded" | Real logs reach ~5 MB, above the 1 MiB usage-file cap; the per-line limit bounds memory without capping the file |
| 19 | Vibe last-turn source | The lane's own `<output-dir>/session/meta.json` and `subagents/<id>/meta.json` → `stats.last_turn_prompt_tokens`, largest of root and subagents, bounded read (8 MiB) | `export.json` has no last-turn fields; the copied journal lives inside the lane's usage path; subagents count as in decision 7 |
| 20 | Log field | `peakContext: {tokens, kind: "peak" \| "lastTurn"} \| null` next to `usage`; missing key = logged before this change | Independent of `usage`, which can be null on its own; lets the metrics view tell "not recorded" apart from "logged before peaks" |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-save-plan. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->
