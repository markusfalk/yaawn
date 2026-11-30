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

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | How does a lane report its current step and the finding titles to the launcher in a bounded, trusted way, given lane output is untrusted and only exact markers are accepted today? | /yaawn-grill-design |        |
| 2   | Where do the fix line's finding titles come from (the review report), and how is the uncapped list rendered without drowning parallel lanes? | /yaawn-grill-design |        |
| 3   | What agent, model, and effort tag does each supported agent print, including experimental ones? | /yaawn-grill-design |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Persona | Developer running overnight yaawn runs | The role file describes using the yaawn workflow as a scrum developer; today this developer interrupts the agent in chat to ask what a step is doing, which costs budget and distracts the agent. |
| 2   | The need | Reassurance the run is healthy and what it is working on | Chosen over early failure warning, live findings detail, or remaining-time estimates; the terminal alone should answer "is it okay and what is it doing". |
| 3   | Scope of the richer lines | Every stage line, in single-lane and parallel runs alike | The final summary, the keep-awake box, and the metrics report stay unchanged. |
| 4   | Output shape | Stage lines carry an agent/model/effort tag; implement, summarize, and verify add one bullet per started step in plain words; review lines keep perspective and cycle plus the tag; fix lines, nested under their review line, add findings and blocking counts plus one bullet per finding with a short note of the fix; mid-run failures add a one-line named cause with the unblock hint; parallel lanes stay interleaved with the issue-number prefix | Matches the template the product owner approved from the #181 run output. |
| 5   | Findings list length | Full list, no cap | The product owner explicitly accepted the terminal-flood trade-off over a capped list with a pointer. |
| 6   | Delivery | Whole template as one story, no split | One surface — the live progress output — completable in one sprint. |
| 7   | Cost of ownership | Accept the progress-line format as a stable, tested main surface of yaawn | The live output is yaawn's main surface during a run; tests, docs, and user expectations attach to it. |
| 8   | Value type | Efficiency | The developer stops interrupting the agent and digging through logs; progress is visible at a glance. |
| 9   | Rollout flag | flag: no | It changes yaawn's own terminal output, not the behavior of projects using yaawn — nothing user-facing to roll back. |
| 10  | Implement bullets | Carry the plan step number (Step N — text) | So each bullet lines up with the numbered steps in the progress log the developer can open alongside. |
| 11  | Fix line nesting | The fix line is indented under its review turn so the word fix aligns under the word review, and drops both the issue-number prefix and the repeated perspective title, keeping only the counts and the agent tag; the finding bullets sit one further level under the fix line | Shows that each fix session belongs to the review turn that produced its findings; the parent review line already carries the issue number and the perspective, so neither is repeated. Top-level stage lines keep the issue-number prefix in parallel runs. |
| 12  | Finding bullets | Finding title plus a short explanation of what the fix changes | So the developer sees not only what was found but what will be done about it, without opening the report. |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->
