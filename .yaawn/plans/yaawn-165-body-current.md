<!-- Who and Why. Talk about this during Refinement. -->

As a Maintainer, I want the metrics report to show why overnight lanes failed and how each coding agent fares, so that I can pick what to improve in yaawn next from evidence instead of reading every failed lane's result summary by hand.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** a lane of the overnight run fails on an issue
  - [ ] **When** the run records the issue's run in its run metrics
    - [ ] **then** the record names the failure cause — the same cause the issue's "To unblock:" line is written for
    - [ ] **then** the record names the stage the run failed in
    - [ ] **then** the record holds only the cause's name, with no error output or agent text
- [ ] **Given** a lane does not run its remaining issues because one of them failed on a cause outside the project
  - [ ] **When** the run records those remaining issues
    - [ ] **then** each one is recorded as not run, with that cause
  - [ ] **When** the Maintainer opens the metrics report
    - [ ] **then** the runs by state count those issues as "not run", apart from done, failed, and stopped
    - [ ] **then** none of them counts as a failure of that cause
- [ ] **Given** an issue's run ends done or is stopped
  - [ ] **When** the run records it
    - [ ] **then** no failure cause is recorded
- [ ] **Given** the run metrics hold failed lanes
  - [ ] **When** the Maintainer opens the metrics report
    - [ ] **then** the run statistics list each failure cause with the number of lanes that failed with it, most frequent first, the date of its latest failure, and whether it lies inside or outside the project
    - [ ] **then** for each cause they show how many of its failures happened in a stage run by each coding agent
    - [ ] **then** for each coding agent they show the share of the stages it ran that failed, counting only causes tied to that agent: causes inside the project, and the agent's own expired login or service outage
- [ ] **Given** the run metrics hold no failed lane
  - [ ] **When** the Maintainer opens the metrics report
    - [ ] **then** the run statistics say in one line that no lane has failed
- [ ] **Given** an issue with a failed or not-run run
  - [ ] **When** the Maintainer picks the issue in the report
    - [ ] **then** its details show each failed run's cause and the stage it failed in
    - [ ] **then** a run that was not run shows "not run" with its cause
- [ ] **Given** a failed lane without a cause from the list
  - [ ] **When** the report counts failure causes
    - [ ] **then** a lane logged before failure causes were recorded counts under "cause not recorded"
    - [ ] **then** a lane logged since then counts under "cause unknown"

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | How does the report tell a lane logged before failure causes were recorded from a newer lane without a cause? | /yaawn-grill-design |        |
| 2 | How are the stages each coding agent ran counted for its failure rate? | /yaawn-grill-design |        |
| 3 | How do the cause table and the agent comparison fit a narrow terminal? | /yaawn-grill-design |        |
| 4 | Which causes in #164's final cause list are tied to an agent (expired agent login, agent service outage)? | /yaawn-grill-design |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Persona | Maintainer | The metrics report serves the Maintainer, who improves yaawn |
| 2 | Goal | The metrics report shows why overnight lanes failed and how each coding agent fares | The run metrics cannot show failure causes today |
| 3 | Benefit | Pick the next yaawn improvement from evidence instead of reading every failed lane's result summary by hand | Today the Maintainer reads and counts failed lanes' result summaries by hand |
| 4 | Purpose | Pick the next improvement and compare coding agents | The two decisions the Maintainer wants to make from the counts |
| 5 | Problem | Failure causes are found only by reading result summaries by hand; 2 failed of 44 logged implement runs so far | After #164 the remaining failures are the problems yaawn cannot handle yet, and each one costs a morning |
| 6 | Scope | Overnight lanes only | Only the overnight run has #164's fixed cause list and "To unblock:" lines |
| 7 | Dependency | Blocked by #164 | #164 introduces the fixed failure-cause list and moved this story out (its Design Decision 21) |
| 8 | Log cleanup | Dropped from the story | PR #158 already removed the conflict markers from all 35 run-metrics logs; the stale local #150 worktree was fast-forwarded |
| 9 | Repairs | Problems the run repaired in lanes that ended done are not counted yet | Failed lanes first; what the run repairs can be a later story |
| 10 | Agent comparison | Counts per cause and agent plus a failure rate per agent, in the run statistics | Counts alone are unfair when agents run very different numbers of lanes; all failure figures stay in one place |
| 11 | Agent blame | Only causes inside the project plus the agent's own expired login or service outage count against an agent | A full disk, a gh login, or an undeclared tool say nothing about the agent |
| 12 | Time span | All logged runs, plus each cause's latest failure date | Shows whether a cause still occurs after a fix |
| 13 | Not-run issues | Counted once: issues a lane did not run after an outside cause are recorded as not run with that cause, under a new "not run" state next to done, failed, and stopped | One expired login must not look like several failures, and the failed count matches the cause counts |
| 14 | Missing cause | "cause not recorded" for lanes logged before this story, "cause unknown" for newer lanes without a listed cause | An unknown count above zero shows a gap in #164's cause list |
| 15 | Inside/outside mark | Kept | Shows which failures yaawn could repair itself and which need a check at launch |
| 16 | Empty state | One line saying no lane has failed | Like the limit check's below-90 % line |
| 17 | Record content | Only the cause's name, no error output or agent text | The run-metrics log never holds message content |
| 18 | Cause detail | Give-up and a plan step that cannot pass record only their cause and the stage (bulk) | Enough to pick the next improvement; the repair rules are not being tuned here |
| 19 | Issue picker | Rows unchanged; causes appear in the run statistics and the issue details (bulk) | Keeps the picker short |
| 20 | Not run in details | An issue that was not run shows "not run" with its cause in its issue details (bulk) | Consistent with the new not-run state |
| 21 | Cost of ownership | Accepted: every new cause must also appear in the report; the run statistics grow by a cause table and an agent comparison | The agent comparison drives real decisions |
| 22 | Split | Kept as one story | Recording a cause is only useful once the report shows it; all views read the same recorded cause |
| 23 | Value type | Efficiency | No more reading and counting failed lanes' result summaries by hand |
| 24 | Rollout flag | flag: no | Pre-1.0, revert is enough — yaawn is pre-1.0 and the change only adds to the metrics record and report; a flag would keep an old path alive for nothing |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->
