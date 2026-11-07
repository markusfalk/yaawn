<!-- Who and Why. Talk about this during Refinement. -->

As a developer running overnight plan-implementation runs, I want each stage of the run — implementation, review, summary, and fixes — to run in as many small sessions as the work requires, each under 150,000 tokens and picking up from the recorded progress, so that large issues complete overnight with the same artifacts, reliability, and output quality as small ones.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** an overnight run on a large issue
  - [ ] **When** the implementation stage's work does not fit in one session
    - [ ] **then** it runs as multiple smaller sessions, each resuming from the progress recorded in the run's log
    - [ ] **then** each session's token usage is reported separately in the run's result
    - [ ] **then** every session reports below 150,000 tokens — a single step that cannot fit may run oversized, and no session is ever failed for its size
- [ ] **Given** an overnight run
  - [ ] **When** a session is interrupted
    - [ ] **then** the next session resumes from the progress recorded in the run's log instead of repeating completed work
- [ ] **Given** an overnight run
  - [ ] **When** the review stage runs
    - [ ] **then** the review stays read-only and runs as one session per portion of the actual changes
    - [ ] **then** the per-portion findings are merged into a single review report
    - [ ] **then** the run fails closed — stopping and reporting — if any portion's report is missing, oversized, or unreadable
- [ ] **Given** an overnight run
  - [ ] **When** the summary stage runs
    - [ ] **then** the plain-language summary is produced in its own session, after the last implementation session, and includes the list of manual checks for the developer
- [ ] **Given** an overnight run with review findings
  - [ ] **When** the fix stage runs
    - [ ] **then** fixes run in two sessions, blocking findings first
    - [ ] **then** blocking fixes are complete even if the second session is interrupted
- [ ] **Given** an overnight run
  - [ ] **When** the run completes
    - [ ] **then** it produces the same artifacts as before (progress log, review report, summary)

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
|     |           |       |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Persona | Developer running overnight runs | The workflow's actual user, per the story's own framing — not the listed Product Owner role |
| 2   | Problem evidence | Oversized sessions occur regularly on large issues (e.g. #73) | They silently degrade output quality, not just risk hard failures; the measured quality cliff justifies the 150,000-token budget |
| 3   | Underlying need | Reliable, high-quality overnight runs on large issues | Splitting sessions is the means and the token budget the measurable proxy; doing nothing is the beaten alternative |
| 4   | Interruption behavior | Resume from the progress log | Never restart the stage and never fail on interruption |
| 5   | Single unfittable step | May run oversized | A session is never failed for its size |
| 6   | Chunk cap | Soft quality heuristic, not a hard limit | Never fail closed because of the chunk-session cap; existing fail-closed checks (missing, oversized, or unparseable reports) stay unchanged |
| 7   | Cost of ownership | Accepted: added orchestration and prompt variants | Worth it; the highest-value slice is chunking the implementation stage first |
| 8   | Benefit | Same artifacts, reliability, and output quality on large issues as on small ones | Output quality must not degrade past the 150,000-token cliff |
| 9   | Acceptance criteria | The six criteria above | Confirmed by the user after grilling |
| 10  | Value type | Efficiency | Prevents rework and degraded output, reducing the cost of delivery |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-save-plan. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->
