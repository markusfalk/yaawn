<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want the overnight run to keep working on each lane until it is done, repairing the problems it meets on the way, so that the night turns into finished work and I don't fix and relaunch lanes by hand in the morning.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** a lane's stage fails on a problem inside the project — in the issue's own work, or outside it, such as another test, a script, a setting, or a declared package that is not installed
  - [ ] **When** the run meets the failure
    - [ ] **then** it repairs the problem and tries the stage again instead of failing the lane
    - [ ] **then** the lane ends done once every stage has passed
- [ ] **Given** a lane fails on a problem that is already fixed on the shared main branch
  - [ ] **When** the run meets the failure
    - [ ] **then** it brings the issue's branch up to date with main, keeps every commit the branch already has unchanged, and tries again
- [ ] **Given** bringing the branch up to date with main runs into a conflict
  - [ ] **When** the run can resolve the conflict
    - [ ] **then** it resolves it and goes on
  - [ ] **When** the run cannot resolve the conflict
    - [ ] **then** the lane fails and its result summary names the conflicting files
- [ ] **Given** the run has repaired failures in a lane
  - [ ] **When** the lane ends
    - [ ] **then** no test was skipped, disabled, or deleted, no test checks less than before, and the project's verification commands are unchanged
- [ ] **Given** the run has repaired something outside the issue's own work
  - [ ] **When** the lane ends done
    - [ ] **then** the repair is part of the issue's branch and pull request
    - [ ] **then** the result summary names it in one line, such as "Also repaired outside this issue: a test that depended on the system language"
- [ ] **Given** a stage keeps failing
  - [ ] **When** each repair session makes progress — more plan steps checked off in implement, readable reports for more parts of the change in review, more fix steps checked off in fix, or in verify the first failing command comes later in the list or the same command reports fewer problems
    - [ ] **then** the run keeps repairing
  - [ ] **When** two repair sessions in a row make no progress
    - [ ] **then** the lane fails
  - [ ] **When** the stage has used 10 repair sessions
    - [ ] **then** the lane fails
- [ ] **Given** a verification command runs longer than its time limit — 60 minutes unless the project sets another
  - [ ] **When** the run meets it
    - [ ] **then** it stops the command and repairs it like any other failing command
- [ ] **Given** a coding-agent session runs longer than its time limit — 2 hours unless the project sets another
  - [ ] **When** the run meets it
    - [ ] **then** it stops the session and the stage tries again like after any other failed attempt
- [ ] **Given** the coding agent's usage limit is reached during the run
  - [ ] **When** a lane needs the agent
    - [ ] **then** the lane waits until the limit resets, however long that takes, and goes on where it was
- [ ] **Given** the network or the coding agent's service is down
  - [ ] **When** a lane needs it
    - [ ] **then** the lane tries again with growing pauses for up to about an hour and goes on once it is back
    - [ ] **then** the lane fails if it is still down after that hour
- [ ] **Given** a stage fails on a cause outside the project — a tool the project does not declare, an expired agent login, or a full disk
  - [ ] **When** the run meets it
    - [ ] **then** the lane fails without spending repair sessions on it
- [ ] **Given** a lane failed for any reason
  - [ ] **When** the Developer reads the result summary
    - [ ] **then** it ends with one line naming exactly what the Developer must do to unblock the lane, such as "log in to the coding agent again", "install the missing tool", or "plan step 3 cannot pass — rework the plan"
- [ ] **Given** a lane ended done after repairs
  - [ ] **When** the Developer reads the result summary
    - [ ] **then** it shows the outcome only, without details of the repairs made inside the issue
- [ ] **Given** a prototype lane
  - [ ] **When** one of the stages it runs fails
    - [ ] **then** the same repair rules apply as for any other lane

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | How does the run tell a problem inside the project from one outside it, and whether a problem is already fixed on the shared main branch? | /yaawn-grill-design |        |
| 2   | How does the run notice the coding agent's usage limit and its reset time, for each supported coding agent? | /yaawn-grill-design |        |
| 3   | After a repair, does a stage rerun only the failed session or the whole stage (verify: all commands from the first)? | /yaawn-grill-design |        |
| 4   | How does the run resolve a conflict with main, and under which guardrails? | /yaawn-grill-design |        |
| 5   | During the run, where does the latest main come from: the main copy or the remote (#163 keeps the main copy current only at step start)? | /yaawn-grill-design |        |
| 6   | Write the Maintainer story for failure causes in the run metrics, including the cleanup of the 35 run-metrics logs with leftover conflict markers | Product Owner |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Persona | Developer | Runs the overnight run and continues failed lanes by hand in the morning |
| 2   | Goal | The overnight run keeps working on each lane until it is done, repairing the problems it meets on the way | The run does not use the time it is given while the Developer is away |
| 3   | Benefit | The night turns into finished work; no manual fix and relaunch in the morning | The Developer's stated pain: continuing failed lanes by hand when back |
| 4   | Problem | Lanes fail on problems the run could repair, and the Developer must fix and relaunch them by hand | Evidenced by the Developer's own runs; the run metrics cannot show failure causes yet |
| 5   | Done | A done lane: every stage passed, the branch is pushed, and the issue waits for /yaawn-verify | The human check stays with /yaawn-verify |
| 6   | Stages | Implement, review, fix, and verify all repair and keep going; prototype lanes follow the same rules for the stages they run | The whole implement-review-fix cycle must deliver a shippable result, not only verify |
| 7   | Boundary | Problems inside the project (the issue's code, other code, tests, scripts, settings, declared packages) are repaired; causes outside it (a tool the project does not declare, an expired agent login, a full disk) end the lane | The run cannot fix what lives outside the project |
| 8   | Behind main | A failure already fixed on the shared main branch brings the issue's branch up to date with main and the run tries again; the branch's history is never rewritten | The branch is pushed after every green step, so rewriting it would force a force-push; covers a stale base without a separate merge at lane start |
| 9   | Conflicts with main | The run resolves the conflict itself; only if it cannot does the lane fail, naming the conflicting files | A conflict alone should not cost the night |
| 10  | Out-of-scope repairs | Go into the issue's own branch and pull request, named in one line of the result summary | The reviewer is not surprised by files outside the plan; a separate pull request would need a new flow [ADR] |
| 11  | Guardrails | A repair never skips, disables, or deletes a test, never weakens what a test checks, and never changes the project's verification commands | The Developer's goal: software built with an AI agent without compromise in quality |
| 12  | Duplicate repairs | Two lanes repairing the same out-of-scope failure in one night is accepted | The second merge is trivial and both reviews see the repair |
| 13  | Give-up rule | A stage gives up after 2 repair sessions in a row without progress, or after 10 repair sessions | Keeps going while repairs pay off; the cap guards cost and a plan that cannot pass |
| 14  | Progress | Implement: more plan steps checked off; review: readable reports for more parts of the change; fix and verify: the first failing command is later in the list, or the same command reports fewer problems | One rule that fits test runners as well as lint, build, and type checks |
| 15  | Cap scope | 10 repair sessions per stage, not per lane | The Developer chose more room per stage over a tighter cost guard (worst case about 40 extra sessions per issue) |
| 16  | Usage limit | Lanes wait until the coding agent's usage limit resets, however long that takes, then go on where they were | The night stays usable; waiting beats a failed lane |
| 17  | Outages | Network or agent-service outages are retried with growing pauses for up to about an hour, then the lane fails | Short outages should not end a lane |
| 18  | Named action | Every failed lane's result summary ends with one line naming exactly what the Developer must do | The morning starts with the fix, not a diagnosis |
| 19  | Visibility | Only the result summary counts: no repair details, waiting status, or repair counts are shown | Developers are not interested in yaawn's inner workings |
| 20  | Out of scope | The morning reporting step, a separate merge of main at lane start, and stopped lanes | The run itself must finish the work; the behind-main repair covers a stale base; the Developer sees failed lanes, not stopped ones |
| 21  | Failure causes in run metrics | Moved out to a separate Maintainer story, together with the cleanup of the run-metrics logs | The metrics report serves the Maintainer, and 35 logs hold leftover conflict markers |
| 22  | Split | Kept as one story; the INVEST "Small" risk is noted | One outcome: the overnight run finishes each lane |
| 23  | Cost of ownership | Accepted: more tokens per night and pull requests that can carry repairs outside the issue | Finished lanes are worth more than the extra cost; the guardrails keep quality |
| 24  | Value type | Customer | The overnight run delivers what it promises to the Developers who use yaawn |
| 25  | Rollout flag | flag: no | Pre-1.0, revert is enough — yaawn is pre-1.0 and runs on the Developer's own machine; a flag would keep the old fail-early path alive for nothing |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->
