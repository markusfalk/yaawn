<!-- Who and Why. Talk about this during Refinement. -->

As a Developer running an overnight yaawn run, I want the run's live progress lines to name the agent working and the step it is on, and to show what each review turn found, so that I can tell from the terminal alone that the run is healthy and what it is working on — without interrupting the agent or opening log files.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** an overnight run is in progress, with a single lane or parallel lanes
  - [ ] **When** a lane enters a stage
    - [ ] **then** its progress line names the issue, the stage, and the coding agent running that stage, tagged with agent, model, and effort
- [ ] **Given** a lane is in the implement, summarize, or verify stage
  - [ ] **When** a step within the stage starts
    - [ ] **then** a bullet line under the stage line states in plain words what is being worked on right now — for implement the current plan step by its number and text (Step N — …), for verify the current verification command
- [ ] **Given** a lane is in the review stage
  - [ ] **When** a review perspective's turn starts
    - [ ] **then** the progress line names the perspective and the cycle, plus the agent tag
- [ ] **Given** a review perspective's turn has finished
  - [ ] **When** the lane enters the fix stage for that perspective
    - [ ] **then** the fix line states the number of findings and how many are blocking, followed by one bullet line per finding, each naming the finding and in a few words what the fix changes
- [ ] **Given** a lane is running
  - [ ] **When** a stage fails or stops mid-run
    - [ ] **then** a one-line note names the failure cause and the hint how to unblock the run
- [ ] **Given** the run has finished
  - [ ] **When** the final summary is printed
    - [ ] **then** the summary keeps its current shape — stage outcomes and review-perspective results only, with no per-step narration repeated

## Screenshots, Mockups

Live progress output of an overnight run, as approved during refinement (single lane shown; in parallel runs each line keeps its issue-number prefix and lanes interleave):

```text
#181 implement [claude / opus / high]
  * Step 3 — wiring the Antigravity agent into the setup wizard
  * Step 4 — adding its token usage to the metrics report
#181 summarize [claude / opus / high]
#181 review — Correctness & robustness (cycle 1 of 1) [claude / opus / high]
     fix (8 finding(s), 1 blocking) [claude / opus / high]
       * AC-3: setup still finishes without Antigravity installed or signed in — fix: add a pre-flight readiness check
       * …
#181 verify [claude / opus / high]
  * npm test
#181 done
```

The final summary after `#181 done` is unchanged: stage outcomes and review-perspective results only.

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

#### From today to the new state

Today an overnight run prints one bare line per stage — `#185 implement`, `#185 review` — so the developer cannot tell which agent is working or what it is doing without interrupting the agent or opening log files. After this change every stage line carries a tag naming the agent, model, and effort, like `[claude / opus / high]`; the implement, summarize, and verify stages print one bullet per step as it starts; a review's fix phase prints how many findings it found (and how many block) plus one bullet per finding; and a mid-run failure prints the cause and how to unblock. The final summary, the keep-awake box, and the metrics report stay exactly as they are.

#### How the pieces fit together

Each lane — one issue's work session — reports progress by writing small marked lines (`yaawn-step:`, `yaawn-fix:`, `yaawn-finding:`) to its own output, next to the existing stage markers. The launcher, the process that watches all lanes, reads those lines, checks every field against a strict bounded shape, and rebuilds each line from the checked fields before printing. The agent tag does not come from the lane at all: the launcher reads it from the trusted settings and adds it to every stage line. The work is built in slices — tag first, then the marker grammar, then step bullets, fix lines, and the failure note — with the tests for each slice green before the next starts.

```mermaid
flowchart LR
  lane["lane session"] -->|"bounded markers on its output"| parser["launcher parser"]
  settings["trusted main-copy settings"] -->|"agent, model, effort"| tag["agent tag"]
  parser -->|"checked and rebuilt fields"| render["render templates"]
  tag --> render
  render --> terminal["developer's terminal"]
```

#### How the lines nest on the terminal

Stage lines stay at the top level with the issue-number prefix. Under an implement or verify stage line, one bullet appears per step as it starts — `Step N — …` for implement, the test command for verify. A fix line sits indented under its review line, with the finding and blocking counts and the agent tag, and one bullet per finding sits one level deeper, naming the finding and what the fix changes.

```mermaid
flowchart TD
  impl["#185 implement [agent / model / effort]"] --> s1["* Step 3 — …"]
  impl --> s2["* Step 4 — …"]
  review["#185 review — perspective (cycle 1 of 1) [tag]"] --> fix["fix (8 finding(s), 1 blocking) [tag]"]
  fix --> f1["* finding title — fix: what changes"]
  fix --> f2["* …"]
```

#### Why lane text is treated as untrusted

Lane output is not trusted, so every new marker field is checked against a strict pattern — numbers capped at nine digits, text limited to printable characters and capped in length — and the line is rebuilt from the checked fields and compared again before anything is printed. Control characters, escape sequences, and over-long text never match, so a hostile line is dropped, never displayed. Failure causes and unblock hints come from yaawn's own run results, not from the agent, and are capped to one line.

#### How it is verified

Every marker gets accept-and-reject tests, including control-character and over-length rejection. Rendering tests pin the tag on each stage line, the step bullets, the nested fix line with its full uncapped finding list, and the fallback when no counts arrive. The existing suites that pin the untouched surfaces — the walk-away banner, the final summary, the metrics report — must stay green without changes.

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | How does a lane report its current step and the finding titles to the launcher in a bounded, trusted way, given lane output is untrusted and only exact markers are accepted today? | /yaawn-grill-design | Extend the exact-marker protocol on lane stdout with `yaawn-step:` / `yaawn-fix:` / `yaawn-finding:` markers: bounded regex per field + exact-form rebuild, printable-only text fields capped at 240/400 chars, numeric fields ≤ 9 digits; malformed lines are ignored and never printed. |
| 2   | Where do the fix line's finding titles come from (the review report), and how is the uncapped list rendered without drowning parallel lanes? | /yaawn-grill-design | The lane reads its own review report at fix start and emits `yaawn-fix:` counts plus one `yaawn-finding:` per finding paired with its planned `Fix N — …` step; the launcher renders the full uncapped list nested under the fix line (7-space bullets, no repeated issue prefix) — attribution comes from the parent review line. |
| 3   | What agent, model, and effort tag does each supported agent print, including experimental ones? | /yaawn-grill-design | The launcher derives `[agent / model / effort]` per announced stage from the main-copy settings (readStageAgents + sessionModel + sessionEffort); every allow-listed agent prints its AgentName (`claude`, `vibe`, `codex`, `antigravity` — experimental included); agents with no effort setting (vibe) omit the last segment. |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Rollout strategy | Ship directly (no flag) | It changes yaawn's own terminal output, not the behavior of projects using yaawn — nothing user-facing to roll back. |
| 2   | Domain access | Workflow domain only; the exact-marker protocol in `stages.ts` is the launcher↔lane interface; tag derivation reuses `agent.ts` reads of the main-copy settings | All changes stay in `packages/workflow/agents/`; both processes share `stages.ts` from the same worktree copy (`runsOwnScript` fails closed on a mismatch); no cross-domain calls, no API extension. |
| 3   | Reporting channel | New bounded markers on lane stdout (`yaawn-step:`, `yaawn-fix:`, `yaawn-finding:`), parsed by the same `watchStages` readline path, announced from `sessions.ts` | Same trust channel as `yaawn-stage:` / `yaawn-review-turn:`; one parser owner in `stages.ts`; existing parsers ignore unknown lines, so the protocol only grows. |
| 4   | Lane-text trust | Strict bounded parse (regex + exact rebuild), printable-only text fields, caps 240/400 chars and 9 digits; the launcher renders fixed templates and never echoes a raw lane line; control/ANSI/bidi characters never match, so a hostile marker is dropped, not printed | Lane output is untrusted and now carries free text to the developer's terminal — terminal injection (A05/A02) fails closed; malformed input is ignored, never interpreted. |
| 5   | Agent tag | Launcher-derived per stage: `[agent / model / effort]` from `readStageAgents` + `sessionModel` + `sessionEffort`; AgentName for all four agents incl. experimental `antigravity`; vibe prints `[vibe / <model>]`; tag goes on stage lines and the nested fix line only — `started`/`done`/`failed` stay bare; rendering never throws (untagged fallback) | Trusted settings source — no new untrusted marker fields — and it always matches the settings the stage session started with. |
| 6   | Step bullets | Implement: `yaawn-step:` per chunk with `Step N — <text>` from the progress log's first unchecked checkbox (`nextChunk`, N = checkedStepCount+1); verify: `yaawn-step:` per suite with the current command from `loadSuites`; summarize: one fixed run-authored bullet `writing the change summary`; rendered at 2-space indent as `  * …` | The progress log is the single step source and can never disagree with the plan check; the verify command is exactly what the AC asks for. |
| 7   | Fix line | Lane emits `yaawn-fix: <issue> <findings> <blocking>` + one `yaawn-finding:` per finding (title paired with its planned `Fix N — …` text) from its own review report at fix start; launcher renders `     fix (N finding(s), M blocking) [tag]` (5 spaces, `fix` under `review`) and `       * <title> — fix: <text>` bullets (7 spaces); no issue prefix on nested lines; a fix stage without the counts marker falls back to the plain `fix` line | The report stays lane-owned (agent-written, untrusted to the launcher); the launcher parses only bounded markers; nesting shows each fix belongs to its review turn. |
| 8   | Failure line | `#<n> failed — <cause> — to unblock: <hint>`, both fields read from the run-authored lane result (`failedLaneCause`, `**To unblock:**` line), capped to one line and sanitized like the other new text | Run-authored, not agent-written, so printing it is safe once capped; satisfies the AC's cause + unblock hint on the terminal. |
| 9   | Live result file | Terminal only — the per-lane live result file keeps its `#<issue> running — stage …` shape | Final summary, keep-awake box, and metrics report stay unchanged (scope decision); the result file is their sibling record. |
| 10  | Scope of the richer lines | Every stage line, in single-lane and parallel runs alike | The final summary, the keep-awake box, and the metrics report stay unchanged. (from issue) |
| 11  | Output shape | Stage lines carry an agent/model/effort tag; implement, summarize, and verify add one bullet per started step in plain words; review lines keep perspective and cycle plus the tag; fix lines, nested under their review line, add findings and blocking counts plus one bullet per finding with a short note of the fix; mid-run failures add a one-line named cause with the unblock hint; parallel lanes stay interleaved with the issue-number prefix | Matches the template the product owner approved from the #181 run output. (from issue) |
| 12  | Findings list length | Full list, no cap | The product owner explicitly accepted the terminal-flood trade-off over a capped list with a pointer. (from issue) |
| 13  | Delivery | Whole template as one story, no split | One surface — the live progress output — completable in one sprint. (from issue) |
| 14  | Implement bullets | Carry the plan step number (Step N — text) | So each bullet lines up with the numbered steps in the progress log the developer can open alongside. (from issue) |
| 15  | Fix line nesting | The fix line is indented under its review turn so the word fix aligns under the word review, and drops both the issue-number prefix and the repeated perspective title, keeping only the counts and the agent tag; the finding bullets sit one further level under the fix line | Shows that each fix session belongs to the review turn that produced its findings; the parent review line already carries the issue number and the perspective, so neither is repeated. Top-level stage lines keep the issue-number prefix in parallel runs. (from issue) |
| 16  | Finding bullets | Finding title plus a short explanation of what the fix changes | So the developer sees not only what was found but what will be done about it, without opening the report. (from issue) |

### Files to Change

- `packages/workflow/agents/skills/yaawn-implement/scripts/stages.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/implement-stage.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/verify-stage.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/review-stage.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/review-report.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/progress-log.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/lane-results.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/stages.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`

### LLM Plan

1. **[workflow]** Agent tag on stage lines (vertical slice) — `agent.ts` + `parallel.ts` + `stages.ts`: add a never-throwing `agentTag(agent, kind)` helper in `agent.ts` (reads the main-copy settings via `sessionAgent`/`sessionModel`/`sessionEffort`, returns `[agent / model / effort]`, omits the effort segment for agents without one such as vibe, returns undefined on any failure); thread the stage→agent map (`readStageAgents`) into `LaneRun` in `parallel.ts`; render the tag in `logState`/`showStage`/`enterTurn` so every stage line and the fix line print `#<n> <stage…> [agent / model / effort]` while `started`/`done`/`failed` stay bare. Prove it with the `watchStages` rendering tests in `parallel.test.ts` (tag present per stage, correct agent/model/effort, vibe without effort, untagged fallback) and `stages.test.ts` — green before any further step.
2. **[workflow]** New marker grammar in `stages.ts` — emitters + parsers for `yaawn-step: <issue> <stage> <n> <text>`, `yaawn-fix: <issue> <findings> <blocking>`, `yaawn-finding: <issue> <n> <bullet text>`: bounded regex per field (issue/stage/counts ≤ 9 digits, text printable-only ≤ 240 chars for steps, ≤ 400 for finding bullets) plus exact-form rebuild and re-compare, exactly like `parseReviewTurnMarker`; renderers for the bullet and fix-line templates (2-space `  * …`, 5-space `     fix (N finding(s), M blocking) [tag]`, 7-space `       * …`). Accept/reject tests for every marker in `stages.test.ts`, including control-character and over-length rejection.
3. **[workflow]** Step bullets — `sessions.ts` + `implement-stage.ts` + `verify-stage.ts` + `target-run.ts` + `parallel.ts`: add `announceStep` next to `announceStage`/`announceReviewTurn` in `sessions.ts`; emit `yaawn-step:` from `implement-stage.ts` at each chunk start (N and text from `nextChunk` in `progress-log.ts`), from `verify-stage.ts` at each suite command start (N = index+1, command from `loadSuites`), and one fixed run-authored summarize bullet from `target-run.ts` at summarize stage start; extend `watchStages` in `parallel.ts` to parse and render the bullets under the current stage line. Rendering tests in `parallel.test.ts`.
4. **[workflow]** Fix lines — `review-stage.ts` + `review-report.ts` + `progress-log.ts` + `sessions.ts` + `parallel.ts`: at `fixTarget` start the lane reads its own report (`reviewCounts` for the counts, a finding-title reader added to `review-report.ts`) and pairs each finding number with its planned fix step text (`fixLinesOf` in `progress-log.ts`), then emits `yaawn-fix:` + one `yaawn-finding:` per finding; `parallel.ts` renders the nested fix line with counts and tag, then the finding bullets, falling back to the plain `fix` stage line when no counts marker arrives. Tests in `parallel.test.ts` (nesting, counts, full uncapped list, fallback).
5. **[workflow]** Failure note — `parallel.ts` + `lane-results.ts`: `finishLane` reads the run-authored result (cause via `failedLaneCause`, hint from the `**To unblock:**` line via a small extractor in `lane-results.ts`), caps each to one line, sanitizes like the marker text, and prints `#<n> failed — <cause> — to unblock: <hint>`; a lane without a readable result keeps the bare `#<n> failed`. Tests in `parallel.test.ts`.
6. **[workflow]** Unchanged-surface check — run the existing suites that pin the surfaces this issue must not touch (walk-away banner, final summary shape, run metrics) plus the full `yaawn-implement/scripts` test run; all green with no changes to the banner, the summary rendering, or the metrics writers.
