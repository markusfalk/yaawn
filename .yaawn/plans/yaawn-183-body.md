<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want every run's result summary to always show, for each stage and each review perspective, which agent ran it, its start, end, and total time in one Time column, and its token usage — with the debug option removed — so that I can see in the morning where a run's time and tokens went and choose the agent and effort combination that implement my issues best.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** a run of an issue that ends done or failed
  - [ ] **When** its result is printed in the terminal and posted to the issue
    - [ ] **then** the Stages table has one row per stage plus a lane-total row, with columns for agent, time, and token usage, where the time cell shows start → end with the total in parentheses, filled for every stage that ran
- [ ] **Given** a stage that did not run
  - [ ] **When** the result is shown
    - [ ] **then** its row keeps its not-run state and reason and shows a dash in the agent, time, and token cells
- [ ] **Given** a run that included a review
  - [ ] **When** the Review perspectives section is shown
    - [ ] **then** each perspective's row shows agent, one time cell (start → end with the summed total in parentheses), and token usage alongside the per-cycle outcome cells
- [ ] **Given** a run that ends done or failed
  - [ ] **When** its result is shown
    - [ ] **then** the per-target token list and the lane's run-tokens total are always included
- [ ] **Given** a stopped run
  - [ ] **When** its minimal result is shown
    - [ ] **then** it stays minimal — no timing or token columns or lists
- [ ] **Given** the launch options of a run
  - [ ] **When** a user reads them
    - [ ] **then** no debug option exists and every result carries the timing and token data
- [ ] **Given** any run
  - [ ] **When** it ends
    - [ ] **then** every session's usage is still recorded in the run-metrics log exactly as before

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

#### What changes

Today, a run's result summary shows only which stages ran and how they ended. Timing and token details appear only when the run was launched with `--debug`. After this change, every run that ends done or failed always shows them, and the `--debug` option disappears from the launch options and the docs.

#### How it works

Every session of a run already writes a usage record to the run-metrics log — the file where a run records what happened. This change adds two optional fields to that record, the wall-clock start and end of the session, captured in one shared spot so every agent gets them automatically. When the run ends, the summary builder reads the session records and fills in two tables: the Stages table (one row per stage, plus a lane-total row) and the Review perspectives table. Both gain Agent, Time, and Tokens columns. A Time cell shows the local start, an arrow, the end, and the summed total in parentheses — for example `02:14:05 → 03:01:47 (47m 42s)`. A stage that never ran, or whose sessions carry no timing data yet, shows a dash instead. Every cell passes through the existing table-cell sanitizer, so nothing unsafe reaches the output.

#### The run flow

```mermaid
flowchart LR
    A[Run launched, no debug flag] --> B[Lanes run their stages]
    B --> C[Each session logs usage plus start and end time]
    C --> D{Run result}
    D -->|done or failed| E[Full tables: agent, time, tokens per stage and perspective, plus token totals]
    D -->|stopped| F[Minimal result, unchanged]
    E --> G[Same tables in the terminal and the issue comment]
```

#### From today to the new state

- Done and failed runs always print the per-target token list and the lane token total — no flag needed.
- `--debug` is still accepted on the command line but silently ignored, so old scripts keep working. New log lines record `debug: false`; the field stays in the log so historical records keep their meaning.
- Stopped runs keep their minimal result — no new columns or lists there.

#### Verification

Each step lands with a green test in its matching test file. The first test renders the full Stages table straight from session records; the others cover timing capture, the always-on result, the perspective columns, and removing the flag. The skill instructions and the metrics README drop every `--debug` mention.

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | How are per-stage and per-perspective start/end computed from the session records? | /yaawn-grill-design | Record optional `startedAt`/`endedAt` (ISO) per session in the shared `recordUsage` path; a row's Time cell = min(startedAt) → max(endedAt) in local wall-clock with the summed `durationMs` total in parentheses. |
| 2 | What does a cell show when only some of a row's sessions carry timing (older records without duration)? | /yaawn-grill-design | Compute the cell over the sessions that carry the data; a dash when none do; not-run rows always show a dash in Agent, Time, and Tokens. |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Rollout strategy | Ship directly (no flag) | Recorded `flag: no` — no old path to protect; the change only alters what the run report shows; rollback is a revert. |
| 2 | Domain access | yaawn-implement scripts own all changes; the run-metrics JSONL schema shared with the cli metrics reader stays additive | Only optional `startedAt`/`endedAt` are added; both parsers pick known fields and ignore unknown ones, so old and new log lines both parse and the cli reader needs no change. |
| 3 | Timing recording | Optional `startedAt`/`endedAt` (ISO) per session, captured in the shared `recordUsage` path | The log recorded only `durationMs`, so the settled start → end (total) cell needs wall-clock start/end; one capture point covers every agent, including #181's Antigravity. |
| 4 | Partial timing | Cells compute over the sessions that carry the data; dash when none | Older records lack timing and must still render; not-run rows always dash. |
| 5 | Stages table | `Stage \| State \| Agent \| Time \| Tokens` plus a lane-total row appended | One row per stage filled for every stage that ran; the lane-total row matches the run-tokens total line. |
| 6 | Time column | One Time cell: local start → end with the compact summed total in parentheses, e.g. 02:14:05 → 03:01:47 (47m 42s) | Matches the machine's clock the Developer reads in the morning; one column keeps the table narrow. |
| 7 | Agent column | Both tables; all agents of the row's sessions in run order, read from each session record's registry-validated `agent` field | Never a hard-coded list, so #181's Antigravity is labeled correctly once it merges; needed to choose agent/effort per stage and perspective. |
| 8 | Perspective row | `Agent \| Time \| Tokens` added alongside the per-cycle outcome cells; a perspective's sessions are its `review-<id>-…` and `fix-<id>-…` turn sessions | First turn start → last turn end, total = summed session durations; agents in run order. |
| 9 | Flag scope | `--debug` still parsed but silently ignored; removed from launch-options text and user-facing docs; the run-metrics `debug` field stays and new lines record `false` | A user reading the launch options sees no debug option; legacy scripts keep working; historical metrics stay meaningful. |
| 10 | Stopped runs | Stay minimal — the `stoppedResult` path is untouched | Done and failed runs get the full columns and always-on token lists; a stopped run keeps its minimal result. |
| 11 | Output surfaces | Same tables in terminal and posted issue comment | One format, posted verbatim as today. |
| 12 | Security (A05/A09/A10) | Every new cell passes the existing `tableCell` sanitization; timing fields are optional and strictly parsed; malformed records fail closed to a dash | Session records are lane-written and strictly parsed; no new external input; no parser detail reaches the result. |

### Files to Change

- `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/lane-results.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/launch-request.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/overnight.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-files.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-usage.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/metrics.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/lane-metric.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/launch-request.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/overnight.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-usage.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/metrics.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/SKILL.md`
- `packages/workflow/yaawn/metrics/README.md`

### LLM Plan

1. **[workflow scripts]** Vertical slice — `stage-overview.ts`: extend `StageRow`/`StageSession` with agent, `startedAt`, `endedAt` and render the Stages table as `Stage | State | Agent | Time | Tokens` with a lane-total row appended (dashes for not-run rows and missing data, every cell through `tableCell`), proven by one green test in `stage-overview.test.ts` that renders the full table from session records before any further step.
2. **[workflow scripts]** Record timing — `sessions.ts` captures start/end wall-clock around each session attempt; `session-usage.ts` `recordUsage` stores optional ISO `startedAt`/`endedAt` on the lane session record (one shared path, every agent); `metrics.ts` adds the optional fields to `LaneSession` and parses them strictly in `sessionOf` so lines written before them still parse; `lane-metric.ts` flows them through otherwise unchanged. Tests: `session-usage.test.ts`, `metrics.test.ts`.
3. **[workflow scripts]** Always-on result — `run-result.ts`: drop the `debug` parameter from `targetResult`, `runLines`, and `reportFinalResult`; the per-target `tokens:` list and the lane `run tokens:` total are always rendered for done/failed runs; sessions are always passed to `stageOverview`. Tests: `run-result.test.ts`.
4. **[workflow scripts]** Perspectives columns — `stage-overview.ts` `PerspectivesTable` gains `Agent | Time | Tokens` columns per perspective row; `session-files.ts` adds a `perspectiveOfSession` label parser beside `stageOfSession` matching `review-<id>-c…` and `fix-<id>-c…` labels; Time = first turn start → last turn end with the summed total. Tests: `stage-overview.test.ts`.
5. **[workflow scripts]** Drop the flag — `launch-request.ts` still parses `--debug` but ignores it; `overnight.ts` removes it from the usage lines and stops forwarding it to lanes; `parallel.ts` stops appending `debugFlag` and drops `LaneRun.debug`; `target-run.ts` `run()` drops the parameter; `lane-metric.ts` records `debug: false` on new run lines (the field stays in the schema). Tests: `launch-request.test.ts`, `overnight.test.ts`, `parallel.test.ts`.
6. **[workflow scripts]** Parent-side tables — `lane-results.ts`: the lane-failed-without-result table follows the new `stageTable` shape, with dashes where the parent holds no session data; the stopped-run result (`stoppedResult`) stays minimal and untouched.
7. **[docs]** Remove every `--debug` mention from `packages/workflow/agents/skills/yaawn-implement/SKILL.md` and `packages/workflow/yaawn/metrics/README.md`, and document that done/failed results always carry agent, time, and tokens per stage and perspective while the run-metrics log keeps its `debug` field.
