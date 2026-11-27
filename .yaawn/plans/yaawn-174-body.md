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

#### What changes

Today the overnight run reviews a change once, with one general reviewer that checks three things at the same time. After this change, up to six reviewers look at the change one after another. Each of them is called a perspective and judges one subject only: correctness, security, API design, performance, accessibility, or maintainability. Each rule set (the OWASP rules, the clean-code rules, the project's instruction files, the plan with its acceptance criteria) is read by one perspective only, so nothing is paid for twice.

#### How one review runs

A review runs in cycles. In a cycle, every switched-on perspective takes one turn in a fixed order: it reviews the whole change, then its findings are fixed before the next perspective starts. Findings that must be fixed (blocking) come first. So a later perspective also reviews the fixes of the earlier ones. Three perspectives — API design, performance, and accessibility — first decide whether the change holds anything in their subject, and stop with "nothing to judge" when it does not.

```mermaid
flowchart TD
    start(["Review starts"]) --> nextTurn{"Another switched-on perspective in this cycle?"}
    nextTurn -->|"yes"| sameChange{"Change the same as at its last review?"}
    sameChange -->|"yes"| sitOut["It sits this cycle out"] --> nextTurn
    sameChange -->|"no"| review["It reviews the whole change"]
    review --> hasFindings{"Findings?"}
    hasFindings -->|"none, or nothing to judge"| nextTurn
    hasFindings -->|"yes"| fix["Its findings are fixed, blocking ones first"] --> nextTurn
    nextTurn -->|"no, cycle is over"| raised{"Did this cycle raise a finding?"}
    raised -->|"no"| doneClean(["Ends: clean"])
    raised -->|"yes"| atNumber{"Configured number of cycles reached?"}
    atNumber -->|"yes"| doneNumber(["Ends: at the configured number"])
    atNumber -->|"no"| allSitOut{"Would every perspective sit the next cycle out?"}
    allSitOut -->|"yes"| doneSame(["Ends: nothing changed since the last review, N findings rejected"])
    allSitOut -->|"no, next cycle"| nextTurn
```

All findings go into one report. A finding keeps its number through all perspectives and cycles. When a later perspective finds a problem that is already in the report, it marks its finding "same as #N", and the run merges the two into one finding that names both perspectives.

A change that is too large for one review session (more than about 1,000 changed lines) is cut into parts along whole files. Each part is reviewed in its own session and adds a short digest of what the part does. Then one more session of the same perspective reads all digests and findings and judges what only shows across the parts.

After every step the run stores where the review stands. When a run is started again after a failure, the review continues at the first turn that is not finished. If the stored position is missing or invalid, the review starts again from cycle 1 — more review, never less. A perspective that delivers no readable report makes the run for that issue fail; a missing review never counts as passed.

#### How the pieces fit together

The installer, the overnight run, and the metrics report never call each other. They meet only through shared files:

```mermaid
flowchart LR
    subgraph sharedFiles["Shared files"]
        perspectiveList["Perspective list: order, names, persona files"]
        settingsFile["Settings file: perspectives on or off, number of cycles"]
        metricLine["Run-metrics line: turns and finding counts"]
    end
    personaFiles["Persona files: one mindset per perspective"]
    installer["Installer wizard"] -->|"writes"| settingsFile
    overnightRun["Overnight run"] -->|"reads"| settingsFile
    overnightRun -->|"writes"| metricLine
    metricsReport["Metrics report"] -->|"reads"| metricLine
    perspectiveList --> installer
    perspectiveList --> overnightRun
    perspectiveList --> metricsReport
    personaFiles -->|"read by each review session"| overnightRun
```

The installer asks two new questions: which perspectives to run, and how many review cycles. An invalid value in the settings never switches a review off: the run uses the default (perspective on, 1 cycle) and prints one warning. The metrics report gets a new "Review perspectives" view. It shows for each perspective the tokens and time it used, its findings, and how many of them were applied or rejected, so the Developer can decide which perspectives to keep.

#### From today to the new state

The general Reviewer persona is deleted. Six perspective personas replace it, and a new Verifier persona takes over `/yaawn-verify` and the check for weakened tests. For a review asked for in a session, the agent picks the one or two perspectives that fit best.

A project without the new settings gets all six perspectives and one cycle; there is no migration code. This costs more tokens than today, so the installer says it once, on the next update, right above the perspectives question.

The run result gets a table with one row per perspective and one column per cycle, and the progress lines name the perspective and the cycle.

#### Order of the work

The first step is a thin working slice: all six perspectives review in order and the report names them, while one fix stage still fixes everything as today. The next steps add, one at a time: the persona files, the one report with stable numbers, the new review prompt, parts with the whole-change pass, a fix after every perspective, the settings, the cycles, the stored position, the run result, and the metrics line. Then come the metrics report view, the installer questions, and last the docs and the website.

#### Verification

Every step adds its own tests. At the end, `npm run sync:self` copies the changed agent files, and `npm test` proves that both copies match.

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | How does an on-demand perspective decide that a change has something it can judge? | /yaawn-grill-design | The perspective decides itself: its review session first checks whether the change contains anything in its subject — its persona file says what counts — and otherwise reports "nothing to judge" and stops; when in doubt it reviews |
| 2 | How large is "too large for one review", and how is such a change cut into parts? | /yaawn-grill-design | Above today's limit of a 100 KB estimate (about 1,000 changed lines); cut along whole files, packed in path order; every part reports its findings and a digest, then a whole-change pass of the same perspective judges across the parts |
| 3 | Do the perspectives review one after another or at the same time? | /yaawn-grill-design | One after another: review and fix alternate per perspective, in the order of the `Order` decision |
| 4 | Which perspective applies the project's own instruction files, the clean-code rules, and the OWASP rules? | /yaawn-grill-design | OWASP rules: Security & privacy. Clean-code rules and the project's instruction files: Maintainability & clean code. Plan and acceptance criteria: Correctness & robustness |
| 5 | How are two findings recognised as the same problem? | /yaawn-grill-design | The later reviewer gets the findings already in the report and marks its finding "same as #N"; the run checks that the number exists and merges the two |
| 6 | Where and how is the Developer told once, after an update, that the review now runs six perspectives? | /yaawn-grill-design | In the installer, as a note right above the perspectives question, when the project is already installed and has no saved perspective choice; that run saves the choice, so the note never shows again |
| 7 | Which persona does the repair review (the check for weakened tests) use once the general Reviewer is gone? | /yaawn-grill-design | The new Verifier persona |
| 8 | How do the stage overview, the progress lines, and the repair budget treat review and fix now that they alternate per perspective and can repeat in cycles? | /yaawn-grill-design | Review and fix stay two rows that sum up all perspectives and cycles, followed by a table with one row per perspective; progress lines name the perspective and the cycle; every perspective's review and every perspective's fix gets a fresh repair budget |
| 9 | What happens when the settings hold an invalid number of review cycles? | /yaawn-grill-design | The run uses 1 cycle and prints one warning that names the key and the value; the wizard accepts only whole numbers from 1 |
| 10 | May the run result name a third ending — "nothing changed since the last review, N findings rejected" — next to "clean" and "at the configured number"? | product owner | Yes — decided in the design grill |
| 11 | May Correctness & robustness judge the change against every acceptance criterion in addition to the implementation plan? | product owner | Yes — decided in the design grill |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Rollout strategy | Ship directly (no flag) | Settings are the switch: every perspective can be switched off in the settings, so a flag adds nothing |
| 2 | Domain access | The three parts meet only through the perspective list in `packages/workflow/agents/lib/`, the settings file (written by the installer, read by the run's own reader), and the run-metrics line (written by the run, read by the metrics report) | Production CLI code never imports from `agents/`; it reads lib data files at runtime |
| 3 | Domain ownership | Overnight run: order, cycles, sit-out, turns, parts and whole-change pass, the report, the stored position, run result, stage overview, markers, lane metric. Shared lib: the perspective list. Personas and instructions: the mindsets and the persona picker. Installer: settings keys, wizard questions, update note. Metrics report: the perspective view | Every rule lives in the part that owns it |
| 4 | Perspectives | Six: Correctness & robustness, Security & privacy, Maintainability & clean code, API & contract design, Performance & scalability, Accessibility | "Clean code & best practices" and "Maintainability & consistency" are merged because they would flag the same lines |
| 5 | Always on and on demand | Correctness, Security, and Maintainability review every change; API & contract design, Performance & scalability, and Accessibility review only when the change has something they can judge | Avoids reviews with nothing to say |
| 6 | On-demand applicability | The perspective decides itself: its review session first checks whether the change contains anything in its subject and otherwise reports "nothing to judge" and stops; when in doubt it reviews; the three always-on perspectives never get that choice | No extra session, no rules tied to a tech stack |
| 7 | On-demand control | On or off only, no "always" choice | Keeps the settings simple |
| 8 | Subjects | Correctness & robustness: wrong or missing behaviour, edge cases, error handling, races, data loss, missing tests for changed behaviour, the plan, the acceptance criteria. Security & privacy: OWASP Top 10, secrets, personal data, access checks, unsafe input handling, risky dependencies. API & contract design: public interfaces (HTTP, CLI, exported code, config and file formats, database schema, events) with naming, breaking changes, error contracts; has something when the change adds or changes one. Performance & scalability: needless work, slow queries, blocking calls, memory, behaviour under growing data or load; has something when the change adds or changes code that runs per item, per request, or on a hot path. Accessibility: what people perceive and operate (markup, keyboard use, contrast, labels, motion, terminal output); has something when the change adds or changes user-facing output or controls. Maintainability & clean code: naming, structure, duplication, complexity, dead code, test readability, the project's instruction files. Border rules: an error path that leaks data or fails open belongs to Security, every other error handling to Correctness; a missing test belongs to Correctness, a hard-to-read test to Maintainability | Reports do not overlap by design |
| 9 | Remit | Each perspective reports only problems within its own subject | Reports do not overlap by design |
| 10 | Rule sets | OWASP rules: Security & privacy. Clean-code rules and all of the project's instruction files: Maintainability & clean code. Implementation plan and acceptance criteria: Correctness & robustness. Switching Maintainability off also switches off the check against the instruction files | Every rule set is read by one perspective only, nothing is paid for twice |
| 11 | Plan check | Correctness & robustness checks that the change follows the implementation plan and judges the change against every acceptance criterion, mapped test or not; it reads the criteria, labelled `AC-<n>`, from `.yaawn/plans/yaawn-<target>-llm-plan.md`; switching Correctness off switches off both checks | `/yaawn-verify` only checks that each criterion has a mapped test or a manual check and never judges whether the test proves it |
| 12 | Whole change | Each perspective reviews the whole change; a change is reviewed in parts only when it is too large for one review, and every part is told what the whole change does | Judgement needs the whole picture; parts cut by size separate what belongs together |
| 13 | Parts | The limit stays at the 100 KB estimate (about 1,000 changed lines), whole files only, packed in path order. A larger change is reviewed in parts plus a whole-change pass: each part session gets the summary's gist line and the list of all changed files with their part, and reports its findings plus a short digest; then one whole-change session of the same perspective reads all digests and findings, not the diffs, judges what only shows across parts, and may open single files. The run's own sessions do this, not agent subagents | The whole change is judged and no session exceeds the context limit; it works with every agent, and every session is measured, retried, and guarded as today |
| 14 | Part size evidence | The limit is not lowered | Reviews of small single-part changes peak almost as high as parts at the limit (dytab 103k vs 115k tokens, yaawn 75k vs 76k), so smaller parts would not lower the peak; each perspective session reads one rule set where today's review reads three |
| 15 | Lean review sessions | The review prompt tells every session to read the diff of its files and to open surrounding code only where a finding depends on it | Context is filled by exploring, not by the size of the part |
| 16 | Review size guard | None | As decided in the issue: no cost limit. dytab never had a review above 6 parts in 12 reviewed lanes, yaawn had two outliers in 31; the run result names the parts and the metrics report the cost |
| 17 | Parts named | The run result says when a change was reviewed in parts | The Developer sees how the review ran |
| 18 | Personas | One reviewer persona per perspective; the general Reviewer persona is removed. Seven new files: `yaawn-reviewer-correctness.md`, `yaawn-reviewer-security.md`, `yaawn-reviewer-api.md`, `yaawn-reviewer-performance.md`, `yaawn-reviewer-accessibility.md`, `yaawn-reviewer-maintainability.md`, `yaawn-verifier.md`; `yaawn-reviewer.md` is deleted, and the installer deletes it from projects on their next update. The ids `correctness`, `security`, `api`, `performance`, `accessibility`, `maintainability` are also the settings keys | One set of review mindsets everywhere |
| 19 | Persona handover | One review prompt for all perspectives; it names the perspective and tells the session to read `.yaawn/personas/<persona file>` first. The persona file holds the subject, what it leaves to which other perspective, the rule sets it reads, and for an on-demand perspective when it has something to judge | The same file serves reviews asked for in a session |
| 20 | Reviews asked for in a session | The agent picks the one or two perspectives that fit the change or the request best; a request that names a subject uses only the fitting one(s); it never asks the Developer to choose | The general Reviewer is gone; the user never picks a persona; cheapest in a session |
| 21 | Verify persona | `/yaawn-verify` works in the new Verifier persona | The perspective personas review; verify proves the acceptance criteria |
| 22 | Repair review persona | The Verifier persona | It guards the proof the verify step relies on; every judging session of the run then has a persona |
| 23 | Settings | All six on by default; the Developer chooses in the setup wizard and the settings; every perspective can be switched off, and with all off no review runs and the result says so | The Developer decides what is relevant for the project |
| 24 | Settings shape | `"reviewPerspectives": { "<id>": true \| false, … }` and `"reviewCycles": <whole number>` in `.yaawn/yaawn-settings.json`; a missing key or a missing id counts as on, a missing `reviewCycles` as 1 | Mirrors the per-stage maps (agents, models) and shows every switch when editing by hand |
| 25 | Settings code | Installer side: `reviewPerspectives` and `reviewCycles` join `ProjectSettings`, its allow-list, its ordered write, and `Config`'s previous/save pairs, and all six ids are written on save. Run side: one reader next to `readLaneTimeouts` returns the switched-on ids, the cycle number, and the warnings. `/yaawn-verify`'s own settings reader is unchanged | The installer drops every key missing from its allow-list on its next save |
| 26 | Settings reach | The choice steers the overnight run only; a review asked for in a session may use a switched-off perspective | The choice is about the overnight run's cost |
| 27 | Invalid settings value | Default plus one warning, as the timeout settings do today: an invalid `reviewCycles` (not a safe whole number from 1) runs 1 cycle, an invalid perspective entry (unknown id, wrong type) counts as switched on, and the run prints one warning naming key and value | A typo never silently switches a review off and never stops a night's run |
| 28 | Update notice | A project without a choice gets all six on and one cycle. The Developer is told once: a note right above the perspectives question in the installer, shown when the project counts as installed (the check the mode menu uses) and no perspective choice is saved. It says the overnight review now runs six perspectives one after another, that this costs more tokens, and that they are switched off here or in `.yaawn/yaawn-settings.json`. No marker file | The review's cost rises with the update; the wizard asks every question on every run anyway, and saving the choice ends the note |
| 29 | Wizard questions | Two new sections right after the section with id `stage-choices`: which perspectives (all six preselected, none required) and how many review cycles (typed, 1 preset, whole numbers from 1). The Correctness choice says switching it off also switches off the check against the plan and the acceptance criteria; the Maintainability choice says the same for the project's instruction files | The Developer sees what each switch costs |
| 30 | Wizard code | Two new section kinds: `options-multiselect`, whose options (value, label, hint) come from `wizard.json` and whose values are checked against the perspective list on load, and `number`, an input that accepts whole numbers from 1 | Both existing multi-select kinds are single-purpose and no number kind exists |
| 31 | Cost | No limit; the metrics report shows per perspective the tokens and time of its reviews and fixes, findings raised, findings applied versus rejected, and how often an on-demand perspective had nothing to judge, and per review cycle the findings raised | The Developer decides from the numbers which perspectives and how many cycles to keep |
| 32 | Metrics view | A new "Review perspectives" view in the main metrics report, summed over all logged runs: one row per perspective and one row per cycle number; the issue details list each perspective's sessions; runs logged before this change show no perspective numbers | The Developer compares perspectives across runs |
| 33 | Lane metric line | A new `review` object: configured cycles, cycles run, ending, parts, the switched-off ids, and one entry per turn with cycle, perspective, state, blocking, non-blocking, applied, rejected; validated on write, read leniently by the report; a lane that fails mid-review still records its finished turns | Tokens and time come from the session labels; the counts have no other carrier |
| 34 | Session labels | `review-<id>-c<cycle>-<part>`, `review-<id>-c<cycle>-whole`, `fix-<id>-c<cycle>-blocking`, `fix-<id>-c<cycle>-non-blocking`, retries with ` retry <r>` as today; the old labels `review-<n>` and `fix-session-*` stay readable in the metrics report | Labels are the only key that ties a session's tokens and time to a perspective and cycle |
| 35 | Failure | A perspective that cannot deliver a readable review fails the lane. The to-unblock line reads "To unblock: the <perspective name> review (cycle <c>, part <i> of <n>) has no readable report — check the review agent's output in the session log, then relaunch the lane"; for the whole-change pass it reads "whole-change pass" where the part is named | A missing review never passes silently |
| 36 | Duplicates | The same problem at the same place from two perspectives is one finding that names both. The later review session marks its finding "same as #N"; the run checks that #N exists, adds the perspective, takes the higher severity, clears the earlier action, and writes a new fix-step, so this turn's fix handles it again; a mark with an unknown number is kept as a new finding | It is fixed once; works when two reviewers name slightly different lines |
| 37 | Conflicts | A later perspective's finding that reverses an earlier perspective's fix is applied like any other finding; the order decides | Simple rule; the last perspective in the order has the final word |
| 38 | Models | All perspectives use the review stage's agent, model, and thinking effort | A choice per perspective can be a later story |
| 39 | Custom perspectives | Out of scope: only the six shipped perspectives | Own perspectives can be a later story |
| 40 | Review and fix alternate | Each perspective reviews, then its findings are fixed, blocking ones first, before the next perspective reviews. A turn's review is one session for a change within the limit, else one session per part plus the whole-change pass | Findings never point at code that has moved; later perspectives also review the earlier fixes; fix sessions stay small |
| 41 | Fix per perspective | Per perspective one session fixes its blocking findings, a second its non-blocking ones, as today; the check for weakened tests runs after each perspective's fix that needed repair sessions | A weakened test fails the lane early |
| 42 | Order | Correctness & robustness, Security & privacy, API & contract design, Performance & scalability, Accessibility, Maintainability & clean code | Correctness fixes change the most and are reviewed by all later perspectives; Maintainability cleans up what earlier fixes left behind, and the verify stage's tests guard its changes |
| 43 | Review cycles | The number of review cycles is a setting chosen in the setup wizard and the settings: default 1, any whole number from 1, no upper limit; each further cycle runs every switched-on perspective and its fixes again on the whole change | Fixes get reviewed too; the Developer carries the cost |
| 44 | Early stop | The review ends "clean" as soon as a full cycle raises no finding, and "at the configured number" after the configured cycles; a perspective sits a cycle out when the change is the same as when it last reviewed | No cost for cycles that cannot find anything new |
| 45 | Empty cycle | When a cycle raised findings but the fix rejected all of them, every perspective would sit the next cycle out; the review then ends without starting it, and the run result reads "nothing changed since the last review, N findings rejected" | "Clean" must not hide rejected findings |
| 46 | Settled findings | A later cycle may raise a finding again that an earlier cycle already settled | Every cycle reviews from scratch; a finding the fix keeps rejecting, or two perspectives that disagree, repeat in every cycle |
| 47 | Sit-out fingerprint | The snapshot from `treeSnapshot` and `snapshotsMatch` in `review-diff.ts`, limited to the reviewed files, recorded when a perspective starts its review | The read-only session guard already takes it |
| 48 | Relaunch | The run stores the review's position in `.yaawn/plans/yaawn-<t>-review-state.json` in the issue's worktree, after every step. A relaunch keeps the cycle count and continues at the first perspective turn that is not finished, with the settings as they are then; a lane that failed in verify reruns only verify. A missing, invalid, or report-contradicting file restarts the review from cycle 1 with one warning; a lane whose review finished before this update has no stored position and is reviewed again | Saves the cost of the finished turns after a late failure; fail safe: more review, never less; no migration code |
| 49 | Nothing changed at all | When the issue's change holds no changed file, no perspective session runs and the run result says "nothing to review" | As today's empty report without a session |
| 50 | Review report | One report `.yaawn/plans/yaawn-<t>-review.md` for the whole review. A finding keeps its number through all perspectives and cycles. Two sections: blocking findings first, then non-blocking. Every finding names its perspective(s), cycle, location, what is wrong, the suggested change, and what the fix did. Review sessions write only their own part report; the run writes numbers, perspective and cycle lines; fix sessions add the `Action:` line. `fixed` counts as applied, `unresolved` or no line as rejected | One place to read; numbers stay valid for the fix-steps; a session never renumbers or relabels findings |
| 51 | Part report format | Today's format plus a `judged: yes \| nothing` verdict line (`nothing` only from an on-demand perspective), a `## Digest` section in reviews in parts, and an optional `- **Same as:** #<n>` line per finding; parsed strictly, counts cross-checked | The run can tell "nothing to judge" from "no findings" and can merge duplicates |
| 52 | Stage overview and progress lines | Review and fix stay two stages and two rows of `## Stages` that sum up all turns. After it a `## Review perspectives` table: one row per perspective, one column per cycle run (findings with applied and rejected, no findings, nothing to judge, sat out, switched off), one line with cycles run and the ending, and one line "reviewed in N parts plus a whole-change pass" when it applies. Progress lines read "#<issue> <stage> — <perspective name> (cycle c of n)" | The overview stays short, the detail has its own table |
| 53 | Markers | The stage marker stays as it is; a second marker line `yaawn-review-turn:` names issue, perspective id, cycle, and configured cycles before each turn's review and fix. The launcher accepts it only for an id from the list and two whole numbers | Lanes run their worktree's own copy of the scripts, so launcher and lane can differ in version; an older lane shows the plain stage |
| 54 | Repair budget | Every perspective's review and every perspective's fix gets its own give-up budget (2 without progress, 10 in total) | A stubborn perspective cannot use up the retries of the ones after it |
| 55 | Shared list file | `packages/workflow/agents/lib/yaawn-review-perspectives.json`, an array in review order of `{ id, name, onDemand, persona }`; the scripts read it through a typed reader next to it, the CLI through `packages/workflow/cli/src/config/review-perspectives.ts`, built like `model-defaults.ts`; both validate strictly on load | One source for order, names, and persona files |
| 56 | Payload location | Personas, skills, instructions, lib, and shared docs are edited only in `packages/workflow/agents/`, then `npm run sync:self` | Settled by yaawn-0001-agent-payload-is-maintained-in-two-copies.adr.md |
| 57 | Website | This issue changes concepts (personas, review stage, settings), so `index.html` changes with it | Settled by yaawn-0002-create-plan-keeps-the-website-in-sync.adr.md |
| 58 | Wizard config | The new wizard questions and every user-facing message are data in `packages/workflow/config/wizard.json`, validated strictly on load | Settled by yaawn-0002-installer-config-is-json-read-at-runtime.adr.md |
| 59 | No migration | A project without the new settings gets defaults at read time; no migration code for older settings files | Settled by yaawn-0003-no-backwards-compatibility-or-migration-until-1-0-0.adr.md |
| 60 | Terminal only | The wizard questions and the update note appear only in the interactive installer; no flags, no headless path | Settled by yaawn-0001-terminal-input-only-from-interactive-installer.adr.md |
| 61 | Entry point | The perspectives get no user-facing skill of their own; they run under the hood of the overnight run and of session reviews | Settled by yaawn-0001-the-plan-skill-is-the-only-contact-point.adr.md |
| 62 | Security: ids and names | Perspective ids from the settings file, the stored position, and the marker line are only ever matched against the shipped list; labels, file names, and prompts are built from the list's own ids, never from text read out of settings, reports, or session output | No path, label, or prompt injection (OWASP A05) |
| 63 | Security: session-written files | Part reports, the one report, and the stored position are read through the existing guarded file reader `readSessionFile` (no symlink, size cap), parsed strictly, counts cross-checked; "same as" is accepted only for an existing number; findings and digests reach later sessions only as files to read under the untrusted-data contract, never pasted into a prompt | Session output is untrusted data (OWASP A08) |
| 64 | Security: failing closed | An unreadable review fails the lane; invalid settings and an invalid stored position fall back to more review; the read-only guard covers every perspective session and the whole-change pass; every fallback prints one warning through `shownSetting`, which bounds the shown value | A missing review never passes silently (OWASP A10, A09) |

### Files to Change

- `packages/workflow/agents/lib/yaawn-review-perspectives.json`
- `packages/workflow/agents/lib/yaawn-review-perspectives.ts`
- `packages/workflow/agents/lib/yaawn-review-perspectives.test.ts`
- `packages/workflow/agents/personas/yaawn-reviewer-correctness.md`
- `packages/workflow/agents/personas/yaawn-reviewer-security.md`
- `packages/workflow/agents/personas/yaawn-reviewer-api.md`
- `packages/workflow/agents/personas/yaawn-reviewer-performance.md`
- `packages/workflow/agents/personas/yaawn-reviewer-accessibility.md`
- `packages/workflow/agents/personas/yaawn-reviewer-maintainability.md`
- `packages/workflow/agents/personas/yaawn-verifier.md`
- `packages/workflow/agents/personas/yaawn-reviewer.md`
- `packages/workflow/agents/instructions/yaawn-personas.instructions.md`
- `packages/workflow/agents/yaawn-glossary.md`
- `packages/workflow/agents/skills/yaawn-verify/SKILL.md`
- `packages/workflow/agents/skills/yaawn-implement/SKILL.md`
- `packages/workflow/agents/skills/yaawn-implement/assets/review-prompt.md`
- `packages/workflow/agents/skills/yaawn-implement/assets/review-whole-prompt.md`
- `packages/workflow/agents/skills/yaawn-implement/assets/fix-prompt.md`
- `packages/workflow/agents/skills/yaawn-implement/assets/repair-review-prompt.md`
- `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/review-stage.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/review-report.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/review-report.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/review-turns.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/review-turns.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/review-state.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/review-state.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/review-diff.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/review-diff.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-specs.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-files.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-files.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/prompts.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/progress-log.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/progress-log.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/repair-review.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/repair-review.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/stages.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/stages.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/lane-results.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/stage-progress.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/unblock.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/unblock.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/failure-causes.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/failure-causes.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/metrics.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/metrics.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/lane-metric.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/lane-metric.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-usage.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-usage.test.ts`
- `.yaawn/lib/yaawn-review-perspectives.json`
- `.yaawn/lib/yaawn-review-perspectives.ts`
- `.yaawn/lib/yaawn-review-perspectives.test.ts`
- `.yaawn/personas/yaawn-reviewer-correctness.md`
- `.yaawn/personas/yaawn-reviewer-security.md`
- `.yaawn/personas/yaawn-reviewer-api.md`
- `.yaawn/personas/yaawn-reviewer-performance.md`
- `.yaawn/personas/yaawn-reviewer-accessibility.md`
- `.yaawn/personas/yaawn-reviewer-maintainability.md`
- `.yaawn/personas/yaawn-verifier.md`
- `.yaawn/personas/yaawn-reviewer.md`
- `.yaawn/instructions/yaawn-personas.instructions.md`
- `.yaawn/yaawn-glossary.md`
- `.yaawn/skills/yaawn-verify/SKILL.md`
- `.yaawn/skills/yaawn-implement/SKILL.md`
- `.yaawn/skills/yaawn-implement/assets/review-prompt.md`
- `.yaawn/skills/yaawn-implement/assets/review-whole-prompt.md`
- `.yaawn/skills/yaawn-implement/assets/fix-prompt.md`
- `.yaawn/skills/yaawn-implement/assets/repair-review-prompt.md`
- `.yaawn/skills/yaawn-implement/scripts/agent.ts`
- `.yaawn/skills/yaawn-implement/scripts/agent.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/review-stage.ts`
- `.yaawn/skills/yaawn-implement/scripts/review-report.ts`
- `.yaawn/skills/yaawn-implement/scripts/review-report.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/review-turns.ts`
- `.yaawn/skills/yaawn-implement/scripts/review-turns.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/review-state.ts`
- `.yaawn/skills/yaawn-implement/scripts/review-state.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/review-diff.ts`
- `.yaawn/skills/yaawn-implement/scripts/review-diff.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/session-specs.ts`
- `.yaawn/skills/yaawn-implement/scripts/session-files.ts`
- `.yaawn/skills/yaawn-implement/scripts/session-files.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/prompts.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/progress-log.ts`
- `.yaawn/skills/yaawn-implement/scripts/progress-log.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/repair-review.ts`
- `.yaawn/skills/yaawn-implement/scripts/repair-review.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/target-run.ts`
- `.yaawn/skills/yaawn-implement/scripts/target-run.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/stages.ts`
- `.yaawn/skills/yaawn-implement/scripts/stages.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/sessions.ts`
- `.yaawn/skills/yaawn-implement/scripts/sessions.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/parallel.ts`
- `.yaawn/skills/yaawn-implement/scripts/parallel.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/lane-results.ts`
- `.yaawn/skills/yaawn-implement/scripts/stage-progress.ts`
- `.yaawn/skills/yaawn-implement/scripts/stage-overview.ts`
- `.yaawn/skills/yaawn-implement/scripts/stage-overview.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/run-result.ts`
- `.yaawn/skills/yaawn-implement/scripts/run-result.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/unblock.ts`
- `.yaawn/skills/yaawn-implement/scripts/unblock.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/failure-causes.ts`
- `.yaawn/skills/yaawn-implement/scripts/failure-causes.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/metrics.ts`
- `.yaawn/skills/yaawn-implement/scripts/metrics.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/lane-metric.ts`
- `.yaawn/skills/yaawn-implement/scripts/lane-metric.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/session-usage.ts`
- `.yaawn/skills/yaawn-implement/scripts/session-usage.test.ts`
- `packages/workflow/README.md`
- `packages/workflow/config/wizard.json`
- `packages/workflow/yaawn/metrics/README.md`
- `packages/workflow/cli/src/config/agents.ts`
- `packages/workflow/cli/src/config/config.ts`
- `packages/workflow/cli/src/config/config.test.ts`
- `packages/workflow/cli/src/config/index.ts`
- `packages/workflow/cli/src/config/wizard.ts`
- `packages/workflow/cli/src/config/review-perspectives.ts`
- `packages/workflow/cli/src/wizard/build.ts`
- `packages/workflow/cli/src/wizard/wizard.ts`
- `packages/workflow/cli/src/wizard/wizard.test.ts`
- `packages/workflow/cli/src/wizard/prompts.ts`
- `packages/workflow/cli/src/wizard/prompts.test.ts`
- `packages/workflow/cli/src/wizard/section.ts`
- `packages/workflow/cli/src/wizard/section.test.ts`
- `packages/workflow/cli/src/cli/install.ts`
- `packages/workflow/cli/src/cli/run-install.test.ts`
- `packages/workflow/cli/src/cli/run-metrics-report.test.ts`
- `packages/workflow/cli/src/cli/run-metrics-picker.test.ts`
- `packages/workflow/cli/src/metrics/log-reader.ts`
- `packages/workflow/cli/src/metrics/names.ts`
- `packages/workflow/cli/src/metrics/issue-details.ts`
- `packages/workflow/cli/src/metrics/failures.ts`
- `packages/workflow/cli/src/metrics/report.ts`
- `packages/workflow/cli/src/metrics/render.ts`
- `packages/workflow/cli/src/metrics/perspectives.ts`
- `packages/workflow/cli/src/metrics/perspectives-render.ts`
- `packages/workflow/cli/src/metrics/perspectives.test.ts`
- `packages/workflow/cli/src/metrics/index.test.ts`
- `.yaawn/metrics/README.md`
- `.yaawn/yaawn-project-glossary.md`
- `index.html`

### LLM Plan

Short paths in the steps: `scripts/…` and `assets/…` are under `packages/workflow/agents/skills/yaawn-implement/`; `lib/…`, `personas/…`, and `instructions/…` are under `packages/workflow/agents/`; `cli/…` is `packages/workflow/cli/src/…`. Edit payload files only under `packages/workflow/agents/` and end every step that changed one with `npm run sync:self`, which writes the `.yaawn/` copies.

1. **[overnight run]** Vertical slice — every perspective reviews in order and the report names it. Add `lib/yaawn-review-perspectives.json`: six entries in review order (Design Decision 42), each `{ id, name, onDemand, persona }` with the ids and names of Design Decisions 4 and 18, `onDemand: true` for `api`, `performance`, `accessibility`, and `persona` `yaawn-reviewer-<id>.md`. Add the typed reader `lib/yaawn-review-perspectives.ts` with `reviewPerspectives()`: it validates strictly on load (id lower-case letters only and unique, persona exactly `yaawn-reviewer-<id>.md`, name a bounded non-empty text) and throws naming the entry. In `scripts/session-files.ts` add the review label `review-<id>-c<cycle>-<part>` and the part report path `.yaawn/plans/yaawn-<t>-review-<id>-c<cycle>-<part>.md`, and map the new label to the review stage in `sessionStages` / `stageOfSession`. In `scripts/session-specs.ts` let `reviewSession` and `reviewRetrySession` take the perspective and the cycle and fill two new placeholders in `reviewPlaceholders`, `<perspective-name>` and `<persona-file>`; `assets/review-prompt.md` opens with "read `.yaawn/personas/<persona-file>` first and review only as the <perspective-name> perspective". In `scripts/review-stage.ts` make `reviewTarget` run today's chunk review once per perspective in list order (cycle 1); in `scripts/review-report.ts` write the one report with a run-written `- **Perspective:** <name>` line per finding, numbered across perspectives. The existing single fix stage still fixes from the one report. One test, in `scripts/target-run.test.ts`: a lane with a small change and default settings starts six review sessions labelled `review-correctness-c1-1` to `review-maintainability-c1-1` in list order, and a finding returned by the security session appears in `yaawn-<t>-review.md` with `Perspective: Security & privacy`.
2. **[personas]** Persona files, persona picker, Verifier. Add the six files `personas/yaawn-reviewer-<id>.md` from Design Decision 8, each with: when to wear it; `## Subject` (what it judges); `## Not my subject` (what goes to which other perspective, with the border rules); `## Rule sets` per Design Decision 10 — Security: the `yaawn-owasp-security` skill; Maintainability: the `yaawn-clean-code` skill plus every instruction file whose `applyTo` matches a changed file — both with the paths today's `assets/review-prompt.md` names for them; Correctness: the implementation plan and the acceptance criteria where the task has them; the others: none; for the three on-demand ones `## Has something to judge when` with "when in doubt, review"; `## Mindset` and `## Avoid` carried over from today's Reviewer (flag only what matters, name file and line, explain the impact, propose a concrete fix, rank by severity, say when it is good enough; never rewrite the change, no vague remarks). Add `personas/yaawn-verifier.md`: worn by `/yaawn-verify` and the check for weakened tests; it proves every acceptance criterion with evidence, never weakens or skips a check, reports failures plainly, and neither fixes nor reviews code. Delete `personas/yaawn-reviewer.md`. In `instructions/yaawn-personas.instructions.md` set `/yaawn-verify` to the Verifier and replace the review row by Design Decision 20: the six files with a one-line subject each, pick the one or two that fit best, never ask the user, the project settings do not apply in a session. Point Step 0 of `packages/workflow/agents/skills/yaawn-verify/SKILL.md` at `.yaawn/personas/yaawn-verifier.md`, let `assets/repair-review-prompt.md` read the Verifier persona first, and replace "Reviewer" in the "Agent persona" entry of `packages/workflow/agents/yaawn-glossary.md` and in `packages/workflow/README.md`. Tests in `lib/yaawn-review-perspectives.test.ts`: the reader accepts the shipped list and rejects a bad id, a duplicate id, and a persona name with a path separator; every persona file the list names exists under `packages/workflow/agents/personas/`, `yaawn-verifier.md` exists, `yaawn-reviewer.md` does not; the personas instruction names all seven files.
3. **[overnight run]** The one report: stable numbers, sections, duplicates. In `scripts/review-report.ts` replace the per-chunk merge (`mergeReviewReports`, `writeReviewReport`) by a report that grows turn by turn, per Design Decision 50: `## Verdict` keeps its `blocking: N` and `findings: N` lines so `reviewCounts` still reads it; `## Blocking findings`, then `## Non-blocking findings`; each finding `### <n>. <title>` with the run-written `- **Perspective:**` (one or more names) and `- **Cycle:**` lines, then Severity, Location, What is wrong, Suggested change, and the fix's `- **Action:**` line. Numbers are given once, in the order raised, and never change. A part-report finding with `- **Same as:** #<n>` follows Design Decision 36: it adds its perspective to finding n, takes the higher severity, removes n's Action line, and counts as raised by this turn; an unknown number makes it a new finding. Export per-turn counts: raised blocking and non-blocking, and after the fix applied (`Action: fixed`) and rejected (`unresolved` or no line; `unresolvedFindings` stays the reader). Keep `readSessionFile` and the 256 KB cap. Tests in `scripts/review-report.test.ts`: numbers survive a second turn, blocking findings come first, a same-as mark merges and reopens, an unknown mark stays a finding, applied and rejected are counted per turn.
4. **[overnight run]** Review prompt and part report: subject, rule sets, nothing to judge. Rewrite `assets/review-prompt.md`: the three fixed axes go; the session reads only the rule sets its persona names; it names the plan file `.yaawn/plans/yaawn-<target>-llm-plan.md` with its steps and its criteria labelled `AC-<n>` for the perspective whose persona names plan and criteria (Design Decision 11); it names the one report as the earlier findings to read as data, with the same-as rule and the rule that an earlier finding may be raised again when the problem is still there (Design Decision 46); it carries the lean reading rule (Design Decision 15) and the untrusted-data contract; a new placeholder `<judging-rule>` is filled by the run with one of two fixed texts — on demand: decide first, and when nothing in the change belongs to the subject write `judged: nothing` with `findings: 0` and stop; always on: always write `judged: yes`. In `scripts/review-report.ts` `parseChunkReport` requires exactly one `judged:` line and accepts `nothing` only from an on-demand id and only with zero findings (Design Decision 51). Fill the placeholder in `reviewPlaceholders` in `scripts/session-specs.ts`. Tests in `scripts/review-report.test.ts` and `scripts/prompts.test.ts`: both verdicts parse, `nothing` from an always-on perspective or with findings is unreadable, every placeholder of the prompt is filled.
5. **[overnight run]** Parts and the whole-change pass (Design Decision 13). In `scripts/review-stage.ts`: a change within the limit is one session per perspective, without a digest. A larger change keeps today's cut; each part's prompt gets a new placeholder `<all-parts>` — the list of all changed files with their part, built from the validated file names like `<chunk-files>` today — and the path of `.yaawn/plans/yaawn-<target>-summary.md` to read as data, and must add a `## Digest` section of at most 20 lines (what the part does, what it offers to and expects from the rest). Then a new builder `reviewWholeSession` in `scripts/session-specs.ts` (prompt `assets/review-whole-prompt.md`, label `review-<id>-c<cycle>-whole`, a read-only session through `runReadOnlySession`) reads the part reports' digests and findings as data, judges what only shows across parts, may open single files, and writes `.yaawn/plans/yaawn-<t>-review-<id>-c<cycle>-whole.md` in the part-report format without a digest. An on-demand perspective whose parts all say `judged: nothing` has nothing to judge and runs no whole-change pass. Every session of a turn runs in that turn's own `runRepairLoop` with a `freshRepairBudget` (Design Decision 54); an unreadable part or whole report reruns as an unreadable chunk does today. In `scripts/unblock.ts` the `review-chunk` `StuckPoint` gains the perspective, the cycle, and part or whole-change pass; the text in `gaveUpTexts` of `scripts/failure-causes.ts` follows Design Decision 35. Add the labels and paths in `scripts/session-files.ts`. Tests: `scripts/target-run.test.ts` (a change in three parts runs three part sessions and one whole-change session per perspective; an on-demand perspective with three `nothing` verdicts runs none), `scripts/review-report.test.ts` (digest parsed and capped), `scripts/unblock.test.ts`, `scripts/failure-causes.test.ts`, `scripts/prompts.test.ts`, `scripts/session-files.test.ts`.
6. **[overnight run]** Fix after every perspective (Design Decisions 40 and 41). In `scripts/target-run.ts` `reviewAndFix` runs, for each perspective in order, its review and then — when it raised findings — `fixTarget` for that turn, before the next perspective reviews. `assets/fix-prompt.md` gets a placeholder `<fix-numbers>` with the turn's finding numbers: it appends fix-steps only for these numbers — a number that already has a fix-step gets a new line — fixes only these, and applies a finding that undoes an earlier fix like any other (Design Decision 37). In `scripts/progress-log.ts` `firstOpenFix` and `hasUncheckedBlockingFix` take the turn's numbers and read the latest fix-step line per number. In `scripts/review-stage.ts` the fix sessions are labelled `fix-<id>-c<cycle>-blocking` and `fix-<id>-c<cycle>-non-blocking`, each fix turn gets a fresh repair budget, and `reviewStageRepairs` in `scripts/repair-review.ts` runs after each fix turn that saved repair diffs, with a label and a report of its own per turn (`fix-<id>-c<cycle>-repair-review`). Map the new labels in `scripts/session-files.ts`. Tests: `scripts/progress-log.test.ts` (open fix-steps of a set of numbers, latest line wins), `scripts/target-run.test.ts` (the next perspective's review starts only after the previous fix; a finding that reverses an earlier fix is handed to the fix like any other), `scripts/repair-review.test.ts`, `scripts/session-files.test.ts`.
7. **[overnight run]** Settings: which perspectives, how many cycles (Design Decisions 24, 25, 27). In `scripts/agent.ts` add `readReviewSettings()` next to `readLaneTimeouts`: `reviewPerspectives` is a map, a missing key or id counts as on, an unknown id or a value that is not a boolean counts as on with a warning; `reviewCycles` missing is 1, anything but a safe whole number from 1 is 1 with a warning; warnings show the value through `shownSetting`. It returns the switched-on ids in list order, the cycle number, and the warnings. `scripts/target-run.ts` prints the warnings where it prints the timeout warnings and reviews only with the switched-on perspectives. Tests in `scripts/agent.test.ts` (defaults, each invalid shape with its warning, a switched-off id) and `scripts/target-run.test.ts` (a switched-off perspective starts no session).
8. **[overnight run]** Cycles, sitting out, endings (Design Decisions 43 to 47 and 49). Move the cycle and turn run into a new `scripts/review-turns.ts`, called from `reviewAndFix` in `scripts/target-run.ts`: per cycle every switched-on perspective takes its turn in list order; a perspective sits out when `snapshotsMatch` says the `treeSnapshot` of the reviewed files (from `scripts/review-diff.ts`) equals the one recorded when it last started a review; a cycle that raised no finding ends the review "clean"; after the configured cycles it ends "at the configured number"; before a further cycle, when every perspective would sit out, it ends "nothing changed since the last review, N findings rejected". With every perspective switched off, review and fix are skipped with a new `notRunReasons` text "every perspective is switched off" in `scripts/stage-progress.ts` and verify still runs. A change without a changed file runs no session and is "nothing to review". The `StageRecorder` starts review and fix again for every turn; when the review ends, review reads passed, and fix reads passed or `not run — no findings` when no turn raised one. Prototypes still skip review, fix, and verify. Tests in `scripts/review-turns.test.ts` with a fake session handle: order, sitting out, clean after a cycle without findings although more are configured, the end at the configured number, the unchanged ending with its rejected count, a finding raised again in a later cycle, every perspective off, no changed file; in `scripts/review-diff.test.ts` the snapshot ignores `.yaawn/plans` and `.yaawn/metrics`; in `scripts/target-run.test.ts` the prototype path.
9. **[overnight run]** Stored position and relaunch (Design Decision 48). Add `scripts/review-state.ts`: it writes `.yaawn/plans/yaawn-<t>-review-state.json` after every step of a turn — the cycle, per turn its perspective, state (reviewed, nothing to judge, sat out), parts, counts, the snapshot it reviewed, whether it is finished, and the ending once the review ended — and reads it back through `readSessionFile` with strict validation (known ids only, whole numbers, bounded size). In `scripts/target-run.ts` `alreadyDone` treats a review as finished when the ending is stored. A relaunch continues in the stored cycle at the first turn that is not finished, with the settings as they are then: a perspective switched off meanwhile is skipped, a lower cycle number ends the review. A missing, invalid, or report-contradicting file prints one warning, runs `removeStaleReviewReports`, and starts the review from cycle 1. Tests in `scripts/review-state.test.ts` (round trip, each invalid shape, a state that names a finding number the report lacks) and `scripts/target-run.test.ts` (a lane that failed in the fourth perspective's review continues there; a lane with a stored ending reruns only verify; a lane with an old report and no state reviews again).
10. **[overnight run]** Run result, stage overview, progress lines (Design Decisions 17, 52, 53). In `scripts/stage-overview.ts` the review and fix rows sum up all turns, and a new `## Review perspectives` table follows `## Stages`: one row per perspective, one column per cycle run, the line with cycles run and ending, and "reviewed in N parts plus a whole-change pass" when it applies; with every perspective off the review row reads `not run — every perspective is switched off`. `targetResult` in `scripts/run-result.ts` appends it. In `scripts/stages.ts` add the builder and the strict parser of the marker line `yaawn-review-turn: <issue> <id> <cycle> <cycles>`; `scripts/sessions.ts` prints it next to `announceStage` before each turn's review and fix; `watchStages` in `scripts/parallel.ts` accepts it only for an id from the list and two whole numbers, prints "#<issue> <stage> — <perspective name> (cycle c of n)", and `saveRunningResult` in `scripts/lane-results.ts` shows the same in the live result; a lane that prints no such line shows the plain stage. Tests: `scripts/stage-overview.test.ts` (each cell text, two cycles, switched off, in parts), `scripts/run-result.test.ts`, `scripts/stages.test.ts` (parse accepts the built line and rejects an unknown id, a non-number, and extra text), `scripts/parallel.test.ts`, `scripts/sessions.test.ts`.
11. **[overnight run]** Lane metric (Design Decision 33). In `scripts/metrics.ts` add the `review` object to `LaneMetric` and `RunMetric` with its validation; the lane writes it from the stored position through `scripts/session-usage.ts`, also when the lane fails mid-review; `recordRunMetric` in `scripts/lane-metric.ts` reads it back as untrusted data and keeps only valid turns with ids from the list. Tests in `scripts/metrics.test.ts`, `scripts/lane-metric.test.ts`, and `scripts/session-usage.test.ts`: a finished review, a failed lane with two finished turns, an entry with an unknown id is dropped.
12. **[metrics report]** The "Review perspectives" view (Design Decisions 31, 32, 34). Add `cli/config/review-perspectives.ts`, built like the CLI's reader of the model defaults: it reads `yaawn-review-perspectives.json` from the bundled lib directory and validates it strictly; export it in `cli/config/index.ts`. In `cli/metrics/log-reader.ts` read the `review` object leniently — a missing or malformed one means no perspective numbers. In `cli/metrics/names.ts` name the new labels in `sessionNameOf`, and map them to their stage in `STAGE_OF` (`cli/metrics/issue-details.ts`) and in `SESSION_STAGES` / `STAGE_PREFIXED_LABELS` (`cli/metrics/failures.ts`); the old labels keep working. Add `cli/metrics/perspectives.ts` — per perspective the tokens and time of its review and fix sessions from the labels, the blocking and non-blocking findings, applied, rejected, and for the on-demand ones "nothing to judge" as n of m turns; per cycle number the findings raised — and `cli/metrics/perspectives-render.ts`; include the view after the run statistics in `buildReport` (`cli/metrics/report.ts`) and `renderReport` (`cli/metrics/render.ts`), with its texts as `metricsPerspective*` messages in `packages/workflow/config/wizard.json`. Tests: `cli/metrics/perspectives.test.ts` (the sums over two runs, a run without the object, and a contract test that the CLI reader returns the same ids in the same order as the payload's list), `cli/cli/run-metrics-report.test.ts` (the view prints), `cli/cli/run-metrics-picker.test.ts` (the issue details name a perspective's sessions), `cli/metrics/index.test.ts`.
13. **[installer]** Settings keys (Design Decisions 24 and 25). In `cli/config/agents.ts` add `SETTING_REVIEW_PERSPECTIVES` and `SETTING_REVIEW_CYCLES`, both to `ProjectSettings`, to `allowListed` (unknown ids, non-boolean values, and a cycle number that is not a safe whole number from 1 are left out), and to `orderedSettings`, plus `writeReviewPerspectivesSetting` and `writeReviewCyclesSetting`, which throw a `TypeError` on a wrong shape like their siblings. In `cli/config/config.ts` add `previousReviewPerspectives` / `saveReviewPerspectives` and `previousReviewCycles` / `saveReviewCycles` to `Config`; export what the wizard needs in `cli/config/index.ts`. Tests in `cli/config/config.test.ts`: a round trip of both keys, an unknown id and an invalid cycle number are dropped on read, a write keeps the other keys and their order.
14. **[installer]** Wizard questions and the update note (Design Decisions 28, 29, 30). In `cli/config/wizard.ts` add the kinds `options-multiselect` and `number` with their validation — option values are checked against the perspective list on load, neither kind joins `SINGLETON_KINDS`. In `packages/workflow/config/wizard.json` add the sections `review-perspectives` and `review-cycles` right after the section with id `stage-choices`, the six options with label and hint, and the message `reviewPerspectivesUpdateNote`. Build them in `cli/wizard/build.ts` (`buildWizard`, `previousChoices`: saved values, else all six selected and 1), hold their state in `cli/wizard/section.ts`, ask them in `cli/wizard/prompts.ts` — `Prompts.checkbox` with nothing required, `Prompts.input` with a `validate` that accepts whole numbers from 1 — and add both to `WizardResult` in `cli/wizard/wizard.ts`. `Installer.linkAndSave` in `cli/cli/install.ts` saves both and writes all six ids; the note shows above the perspectives question when `Uninstaller.findInstalled()` reports the project as installed and `previousReviewPerspectives` holds no choice. Tests: `cli/wizard/wizard.test.ts`, `cli/wizard/section.test.ts`, `cli/wizard/prompts.test.ts` (0, -2, 1.5, and "three" are refused, 3 is accepted), `cli/cli/run-install.test.ts` (a first install asks both questions with all six preselected and 1 preset and shows no note; an update without a saved choice shows the note once; a second update shows none; switching every perspective off is saved).
15. **[docs]** Docs, glossary, website. Rewrite the Review, Fix, and Repairs text of `packages/workflow/agents/skills/yaawn-implement/SKILL.md` for perspectives, turns, cycles, parts with the whole-change pass, the stored position, and the new labels. Document the two settings and the personas in `packages/workflow/README.md`. Document the `review` object, the new session labels, and the "Review perspectives" view in `packages/workflow/yaawn/metrics/README.md` and, by hand, in `.yaawn/metrics/README.md`. Update the entries Stage, Stage overview, Give-up rule, and Repair session in `.yaawn/yaawn-project-glossary.md`; the new terms are already there. In `index.html` replace the Reviewer card by the six perspective personas and the Verifier, update the persona picker text, the review stage text, and the settings section. Run `npm run sync:self`; `npm test` then proves the two payload copies match.
