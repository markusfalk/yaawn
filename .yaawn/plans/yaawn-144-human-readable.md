#### What changes

Today, after an overnight run finishes, each issue's result block prints the summary plus separate one-line results for the review and verification steps, and the summary file itself carries a list of failure notes and manual checks. After this change, each issue's block ends with a `## Stages` table instead: one row per run stage (implement, summarize, review, fix, verify), each row showing only that stage's final state — passed, failed with its unresolved problems, or not run with the reason. The separate review and verification one-liners disappear because their content moves into the table, the failure-notes and manual-checks sections leave the summary file, and the run-level result line, the block title, the one-line intro, and the next-steps part stay exactly as they are.

#### How the pieces fit together

Each issue is handled by its own lane, a parallel worker that walks the stages one after another. While the lane works, it records every stage's progress in the run outcome — a per-issue record that says, for each stage, either how the stage ended or why it never ran (the target was skipped, verification is not configured, the work was already done at launch, or the lane failed in that stage). At the end of the run, a new stage-overview module turns that record, plus the stage artifacts (the summary file, the review report, the overnight verification record), into the table. The table builder walks the run's stage list at runtime, so a stage added to the run later appears as a row automatically. If a lane died before writing its summary, a fallback in the lane-results code still builds a minimal table from the stage list and the lane's last-stage marker, so the failed stage shows as unresolved next to its failure details. With `--debug`, each stage's row gains an extra column with its token count and wall-clock time, added up from the lane's per-session usage records.

```mermaid
flowchart TD
    subgraph lane["One issue's lane"]
        IMP["implement"] --> SUM["summarize"] --> REV["review"] --> FIX["fix"] --> VER["verify"]
    end
    lane -->|"each stage records how it ended, or why it did not run"| RO[("run outcome")]
    ART["stage artifacts: summary file, review report, verification record"] --> TAB["build the Stages table: one row per stage, final state only"]
    RO --> TAB
    TAB --> BLOCK["per-issue result block: header, summary, stage table, failure tail"]
    lane -.->|"lane fails in a stage"| FB["minimal table from the last stage marker"]
    FB --> BLOCK
```

#### Keeping the table trustworthy

Every cell that comes from a stage artifact is sanitized before it is printed: control characters are collapsed and pipe characters are escaped, so a stage that wrote a crafted artifact cannot forge extra rows or break the table. If an artifact is missing or malformed when it should exist, that stage's row is marked unreadable and the rest of the block still renders — the table fails closed row by row instead of breaking the whole result.

#### How it is verified

Each step of the change is proven by tests: a done target's block shows the header, the summary verbatim, and the five-row table; every not-run reason is covered; each row's content and its sanitization are tested; the failed-lane fallback renders the minimal table; and the debug column appears only with `--debug`. Alongside the code, the summary prompt loses its failure-notes and manual-checks sections, and the project glossary gains a "Stage overview" term.
