<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want the overnight run to review my whole change from several specialised perspectives and to choose which of them apply to my project, so that the problems a single general review lets through are found and fixed before I read the result, and I pay only for the reviews that earn their keep.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** an overnight run reaches the review of an issue's change, and every perspective is switched on
  - [ ] **When** the review runs
    - [ ] **then** Correctness & robustness, Security & privacy, and Maintainability & clean code each review the change
    - [ ] **then** API & contract design, Performance & scalability, and Accessibility each review the change only when it contains something they can judge
    - [ ] **then** the perspectives take their turn one after another in this order: Correctness & robustness, Security & privacy, API & contract design, Performance & scalability, Accessibility, Maintainability & clean code
    - [ ] **then** each perspective reviews in its own reviewer persona and reports only problems within its own subject
    - [ ] **then** each perspective judges the whole change, not a part cut by size
    - [ ] **then** Correctness & robustness also checks that the change follows the implementation plan
    - [ ] **then** the run result shows for each perspective whether it reviewed, had nothing to judge, or is switched off
- [ ] **Given** the perspectives have finished reviewing a change
  - [ ] **When** the Developer opens the review report
    - [ ] **then** all findings are in one report, blocking ones first, and every finding names the perspective that raised it
    - [ ] **then** a problem two perspectives reported at the same place appears as one finding that names both
- [ ] **Given** a perspective's review reported findings
  - [ ] **When** the review of that perspective ends
    - [ ] **then** its findings are fixed, blocking ones first, before the next perspective reviews
    - [ ] **then** the next perspective reviews the change including those fixes
- [ ] **Given** a later perspective reports a finding that reverses an earlier perspective's fix
  - [ ] **When** that finding is fixed
    - [ ] **then** it is applied like any other finding, so the later perspective decides
- [ ] **Given** the Developer set the number of review cycles to more than one
  - [ ] **When** a cycle ends in which at least one finding was raised
    - [ ] **then** the next cycle starts anew: every switched-on perspective reviews the whole change again, each followed by its fixes
    - [ ] **then** a perspective sits that cycle out when nothing changed since it last reviewed
    - [ ] **then** a perspective may raise a finding again that an earlier cycle already settled
  - [ ] **When** a full cycle raises no finding
    - [ ] **then** the review ends, even when fewer cycles ran than configured
  - [ ] **When** the configured number of cycles has run
    - [ ] **then** the review ends, also when the last cycle still raised findings
- [ ] **Given** an overnight review has ended
  - [ ] **When** the Developer reads the run result
    - [ ] **then** it says how many cycles ran and whether the review ended clean or at the configured number
- [ ] **Given** one perspective cannot deliver a readable review after its retries
  - [ ] **When** that perspective's turn ends
    - [ ] **then** the issue's lane fails and its to-unblock line names the perspective
- [ ] **Given** a change too large for a single review
  - [ ] **When** a perspective reviews it
    - [ ] **then** it reviews the change in parts, and every part is told what the whole change does
    - [ ] **then** the run result says the change was reviewed in parts
- [ ] **Given** a project is set up for the first time
  - [ ] **When** the Developer runs the setup wizard
    - [ ] **then** the wizard asks which review perspectives are relevant, with all six preselected
    - [ ] **then** the choice for Correctness & robustness says that switching it off also switches off the check against the plan
    - [ ] **then** the wizard asks how many review cycles to run, with 1 preset, and accepts any whole number from 1
- [ ] **Given** a project that has made no choice of perspectives or cycles
  - [ ] **When** the Developer updates yaawn
    - [ ] **then** all six perspectives are switched on
    - [ ] **then** the review runs one cycle
    - [ ] **then** the Developer is told once that the review now runs six perspectives and where to switch them off
- [ ] **Given** the Developer switched a perspective off in the settings
  - [ ] **When** the overnight review runs
    - [ ] **then** that perspective does not review the change
  - [ ] **When** the Developer asks for a review in a session
    - [ ] **then** the switched-off perspective can still be used
- [ ] **Given** the Developer switched every perspective off
  - [ ] **When** the overnight run reaches the review
    - [ ] **then** no review runs, the lane can still end done, and the run result says the review was not run because every perspective is switched off
- [ ] **Given** overnight runs have reviewed changes
  - [ ] **When** the Developer opens the metrics report
    - [ ] **then** it shows for each perspective the tokens and time its reviews and fixes cost
    - [ ] **then** it shows for each perspective how many blocking and non-blocking findings it raised
    - [ ] **then** it shows for each perspective how many of its findings the fix stage applied and how many it rejected
    - [ ] **then** it shows for each on-demand perspective how often it had nothing to judge
    - [ ] **then** it shows for each review cycle how many findings it raised
- [ ] **Given** the Developer asks for a review in a session
  - [ ] **When** the agent reviews
    - [ ] **then** it reviews in the perspectives that fit the request, without asking the Developer to choose
- [ ] **Given** an issue is ready to verify
  - [ ] **When** the Developer runs the verify step
    - [ ] **then** the agent works in the new Verifier persona
- [ ] **Given** this change is released
  - [ ] **When** the Developer looks up the agent personas
    - [ ] **then** there are the six perspective personas and a Verifier, and no general Reviewer
- [ ] **Given** an issue labelled as a prototype
  - [ ] **When** the overnight run handles it
    - [ ] **then** no perspective reviews it, as today

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | How does an on-demand perspective decide that a change has something it can judge? | /yaawn-grill-design |  |
| 2 | How large is "too large for one review", and how is such a change cut into parts? | /yaawn-grill-design |  |
| 3 | Do the perspectives review one after another or at the same time? | /yaawn-grill-design | One after another: review and fix alternate per perspective, in the order of decision 26 |
| 4 | Which perspective applies the project's own instruction files, the clean-code rules, and the OWASP rules? | /yaawn-grill-design |  |
| 5 | How are two findings recognised as the same problem? | /yaawn-grill-design |  |
| 6 | Where and how is the Developer told once, after an update, that the review now runs six perspectives? | /yaawn-grill-design |  |
| 7 | Which persona does the repair review (the check for weakened tests) use once the general Reviewer is gone? | /yaawn-grill-design |  |
| 8 | How do the stage overview, the progress lines, and the repair budget treat review and fix now that they alternate per perspective and can repeat in cycles? | /yaawn-grill-design |  |
| 9 | What happens when the settings hold an invalid number of review cycles? | /yaawn-grill-design |  |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Persona | Developer | the role that runs the overnight run and reads its review result; its goal is quality without compromise |
| 2 | Problem | Real problems slipped past the single general review | found later by hand in the product owner's own runs |
| 3 | Alternative | A separate review per perspective instead of a longer checklist in the one review | a review with one job digs deeper; the higher cost is accepted |
| 4 | Perspectives | Six: Correctness & robustness, Security & privacy, Maintainability & clean code, API & contract design, Performance & scalability, Accessibility | "Clean code & best practices" and "Maintainability & consistency" are merged because they would flag the same lines |
| 5 | Always on and on demand | The first three review every change; API & contract design, Performance & scalability, and Accessibility review only when the change has something they can judge | avoids reviews with nothing to say |
| 6 | On-demand control | On or off only, no "always" choice | keeps the settings simple |
| 7 | Plan check | The check against the implementation plan is part of Correctness & robustness and is switched off with it | one switch; the settings choice says so |
| 8 | Whole change | Each perspective reviews the whole change; a change is reviewed in parts only when it is too large for one review, and every part is told what the whole change does | judgement needs the whole picture; parts cut by size separate what belongs together |
| 9 | Personas | One reviewer persona per perspective; the general Reviewer persona is removed | one set of review mindsets everywhere |
| 10 | Reviews asked for in a session | The agent reviews in the perspectives that fit the request and never asks the Developer to choose | the general Reviewer is gone; the user never picks a persona |
| 11 | Verify persona | `/yaawn-verify` works in a new Verifier persona | the perspective personas review; verify proves the acceptance criteria |
| 12 | Settings | All six on by default; the Developer chooses in the setup wizard and the settings; every perspective can be switched off, and with all off no review runs and the result says so | the Developer decides what is relevant for the project |
| 13 | Settings reach | The choice steers the overnight run only; a review asked for in a session may use a switched-off perspective | the choice is about the overnight run's cost |
| 14 | Update | A project without a choice gets all six on and is told once where to switch them off | the review's cost rises with the update |
| 15 | Cost | No limit; the metrics report shows per perspective the tokens and time of its reviews and fixes, findings raised, findings applied versus rejected, and how often an on-demand perspective had nothing to judge, and per review cycle the findings raised | the Developer decides from the numbers which perspectives and how many cycles to keep |
| 16 | Failure | A perspective that cannot deliver a readable review fails the lane, and the to-unblock line names it | a missing review never passes silently |
| 17 | Duplicates | The same problem at the same place from two perspectives is one finding that names both | it is fixed once |
| 18 | Conflicts | A later perspective's finding that reverses an earlier perspective's fix is applied like any other finding; the order decides | simple rule; the last perspective in the order has the final word |
| 19 | Models | All perspectives use the review stage's agent, model, and thinking effort | a choice per perspective can be a later story |
| 20 | Custom perspectives | Out of scope: only the six shipped perspectives | own perspectives can be a later story |
| 21 | Remit (bulk) | Each perspective reports only problems within its own subject | reports do not overlap by design |
| 22 | Parts named (bulk) | The run result says when a change was reviewed in parts | the Developer sees how the review ran |
| 23 | Value type (bulk) | Customer | makes the workflow more useful to its existing users |
| 24 | Rollout flag | flag: no | Settings are the switch: every perspective can be switched off in the settings, so a flag adds nothing |
| 25 | Review and fix alternate | Each perspective reviews, then its findings are fixed, blocking ones first, before the next perspective reviews | findings never point at code that has moved; later perspectives also review the earlier fixes; fix sessions stay small |
| 26 | Order | Correctness & robustness, Security & privacy, API & contract design, Performance & scalability, Accessibility, Maintainability & clean code | Correctness fixes change the most and are reviewed by all later perspectives; Maintainability cleans up what earlier fixes left behind, and the verify stage's tests guard its changes |
| 27 | Review cycles | The number of review cycles is a setting chosen in the setup wizard and the settings: default 1, any whole number from 1, no upper limit; each further cycle runs every switched-on perspective and its fixes again on the whole change | fixes get reviewed too; the Developer carries the cost |
| 28 | Early stop | The review ends as soon as a full cycle raises no finding; a perspective sits a cycle out when nothing changed since it last reviewed | no cost for cycles that cannot find anything new |
| 29 | Settled findings | A later cycle may raise a finding again that an earlier cycle already settled | every cycle reviews from scratch; known consequence: a finding the fix keeps rejecting, or two perspectives that disagree, repeat in every cycle, so such a run uses all configured cycles |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->
