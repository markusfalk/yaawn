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
