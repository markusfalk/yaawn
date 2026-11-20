<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want the overnight run's summary to show a stage overview with each stage's final state — including whether problems found during the run were fixed — instead of a list of historical failure notes, so that I understand the run's outcome at a glance in the morning without asking an agent or reconstructing it from the logs.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** an overnight run has finished for an issue
  - [ ] **When** I read that issue's summary in the run result
    - [ ] **then** it contains a stage overview with one row per run stage (implement, summarize, review, fix, verify), each row showing that stage's final state
- [ ] **Given** a stage found problems during the run
  - [ ] **When** I read the stage overview
    - [ ] **then** each problem appears only with its final state — resolved or still open — and no historical intermediate notes are listed
- [ ] **Given** a stage never ran for the issue
  - [ ] **When** I read its row in the stage overview
    - [ ] **then** the row says the stage did not run and why
- [ ] **Given** a lane failed before its summary was written
  - [ ] **When** I read the run result
    - [ ] **then** that lane still shows a stage overview with the failed stage marked unresolved, alongside its failure details
- [ ] **Given** the verification step already covers the manual checks
  - [ ] **When** I read the summary
    - [ ] **then** it no longer repeats a manual-checks list
- [ ] **Given** I read the summary
  - [ ] **When** I compare it with the previous format
    - [ ] **then** the title, the one-line intro, and the next-steps part are unchanged
- [ ] **Given** the run prints per-issue result blocks
  - [ ] **When** a lane is done
    - [ ] **then** the separate review and verification one-line results no longer print — their information appears as rows in the stage overview — and the run-level result line (e.g. "all lanes done") still prints

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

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

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | How is the stage table produced for lanes that never reached the summarize stage (no summary file exists)? | /yaawn-grill-design | Run-computed from the recorded stage progress (RunOutcome) plus the per-stage artifacts, not from the summary file. A lane whose process wrote a result file gets the full table; a lane that died before writing one gets a minimal table from the parent fallback (lane-results.ts, STAGES + last stage marker). No summary file is required. |
| 2   | Should stage rows be derived from the run's stage list at runtime so future stages appear automatically? | /yaawn-grill-design | Yes — the table builder iterates the run's STAGES list, so a stage added there later appears automatically as a row. |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Rollout strategy | Ship directly (no flag) | `flag: no` recorded in /yaawn-refine: ships directly — it only changes the workflow's own summary output, no runtime switch needed |
| 2   | Domain access | workflow/implement bounded context: new `stage-overview.ts` + `run-result.ts` render the table, `target-run.ts` records stage progress in RunOutcome, `lane-results.ts` owns the failed-lane fallback, `assets/summarize-prompt.md` owns the summary shape | Per-stage artifacts are already exposed via the review-report reader, the lib verify-record reader, and the session-files paths — no new cross-domain API |
| 3   | Stage overview placement | Run-computed at run end, appended to each per-issue result block in `targetResult` | The summarize agent runs before review/fix/verify and cannot know their final states; console and lane result file stay identical |
| 4   | Stage state source | Per-target stage progress recorded in RunOutcome as the stages run | Not-run reasons (prototype skips review, verification not configured, already done at launch, target skipped, lane failed in a stage) live in the run's logic, not in artifacts |
| 5   | Stage rows | All five stages always; rows derived by iterating the run's STAGES list at runtime; a not-run row carries the reason | Stable shape (from issue); future stages appear automatically |
| 6   | Row content | Final-state problems only: review row lists unresolved findings, fix row shows all-fixed vs unresolved, verify row names the failed step and command | The morning reader wants the end state, not the history (from issue) |
| 7   | Problem status | Final state only — "passed — all fixed" when resolved, "failed — unresolved" when open | (from issue) |
| 8   | Deviations and deliberate stops | A short note on the stage's row | A deliberate stop is final state, not history (from issue) |
| 9   | Block composition | `#<issue> <state>`, optional debug tokens, summary file verbatim, then the `## Stages` table, then the failure tail when failed; the separate review/verification one-liners are removed; the run-level result line stays | Result lines fold into the table; title, one-line intro, and next steps unchanged (from issue) |
| 10  | Debug column | With `--debug` one extra column per stage: compact token count + wall-clock duration aggregated from the lane's per-session usage records | Requested in the design session |
| 11  | Failed lanes | Full table from RunOutcome when the lane wrote a result file; minimal table from STAGES + the last stage marker in the lane-results fallback when it did not | Final state must be visible even when no summary was written (from issue) |
| 12  | Skipped targets | Five "not run — target skipped: <reason>" rows | Stable five-row shape (from issue) |
| 13  | Malformed or missing artifacts | Fail closed per row: the affected stage's row is marked unreadable, the rest of the block still renders | A10; the bounded readers already refuse symlinks and oversized files |
| 14  | Manual checks | Dropped from the summary; they stay in the progress log and are surfaced by the verify step | The verification phase already covers them (from issue) |
| 15  | Section name | `## Stages` | Matches the glossary term "Stage" (from issue) |
| 16  | Multi-lane runs | One stage table per issue, inside that issue's summary block in the run result | The summary is per target (from issue) |
| 17  | Rendering | A compact markdown table | The need is glanceability, not the table itself (from issue) |
| 18  | Unchanged parts | Title, one-line intro, and next steps stay as they are | Explicitly out of scope (from issue) |
| 19  | Security | Table cells are sanitized (control chars collapsed, `\|` escaped); artifacts are read fail-closed | A05/A10 — agent-written artifacts are untrusted input |
| 20  | Persona | Developer — the morning reader of the run summary | (from issue) |
| 21  | Need | Final state of each stage at a glance; the table is one rendering, not the need | (from issue) |
| 22  | Value type | Efficiency | Saves the developer a reconstruction session every morning (from issue) |
| 23  | Glossary | Add a "Stage overview" term to the project glossary (done by /yaawn-implement) | The design session may only write under `.yaawn/plans/` |

### Files to Change

- `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/lane-results.ts`
- `packages/workflow/agents/skills/yaawn-implement/assets/summarize-prompt.md`
- `.yaawn/skills/yaawn-implement/scripts/stage-overview.ts`
- `.yaawn/skills/yaawn-implement/scripts/stage-overview.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/run-result.ts`
- `.yaawn/skills/yaawn-implement/scripts/run-result.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/target-run.ts`
- `.yaawn/skills/yaawn-implement/scripts/target-run.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/lane-results.ts`
- `.yaawn/skills/yaawn-implement/assets/summarize-prompt.md`
- `.yaawn/yaawn-project-glossary.md`

### LLM Plan

1. **[workflow/implement]** Vertical slice — create `scripts/stage-overview.ts` exporting a table builder that renders the `## Stages` section as a markdown table with one row per stage from the run's STAGES list, and wire it into `targetResult` in `run-result.ts` right after the summary text. Prove it with a single green test in `run-result.test.ts`: a done target's block contains the `#<issue> <state>` header, the summary verbatim, and the five-row stage table — before any further test is written.
2. **[workflow/implement]** Record stage progress — extend `RunOutcome` in `target-run.ts` with per-target stage progress (per stage: ran with its outcome, or not run with the reason — prototype skips review, no verification commands configured, already done at launch, target skipped because blocked or the run stopped, lane failed in that stage), set as the stages start and finish in `runTarget`/`runInOrder`, and passed through `reportFinalResult` into `targetResult`. Cover the reasons in `target-run.test.ts`.
3. **[workflow/implement]** Fill the rows from artifacts — in `stage-overview.ts`, derive each row: implement from the recorded progress, summarize from the summary file's presence, review from the review report (unresolved findings listed with their final note, findings marked fixed dropped), fix (all-fixed vs unresolved from the report's Action lines, "not run — no findings" when the review had none), verify from the overnight record (passed, or failed with the step, command, and cause). Sanitize every cell rendered from an artifact: collapse control characters and escape `|` as `\|` so an untrusted session cannot forge or break rows; fail closed per row when an artifact is missing but should exist or malformed. Test all of this in `stage-overview.test.ts`.
4. **[workflow/implement]** Failed-lane fallback — in `lane-results.ts`, when no worktree result file exists, `laneResult` renders the minimal stage table from STAGES and the lane's last stage marker (`run.stage`): the stage the lane was in marked unresolved, later stages "not run — lane failed in <stage>", earlier stages by state — alongside the existing failure tail. Test in `target-run.test.ts`.
5. **[workflow/implement]** Debug column — when `--debug` is set, `stage-overview.ts` adds one column per stage with the compact token count and wall-clock duration aggregated from the lane's per-session usage records (session label maps to its stage), reusing the existing usage-formatting helpers. Test in `stage-overview.test.ts`.
6. **[workflow/implement]** Summarize prompt — in `assets/summarize-prompt.md` remove the `## Failures` and `## Manual checks` sections and their rules (including the "say so plainly under Failures" and "the manual checks are the human's" sentences); the summary file keeps the title, the one-line gist, and the next-steps part; no stage table is written into the summary file — the run appends it to the printed result block only.
7. **[workflow/implement]** Result-block tests — update `run-result.test.ts`: the stage table appears in the per-issue block, the separate review and verification one-liners are gone, the run-level result line is unchanged, a missing summary file (ENOENT) still yields a full table, and a failed target keeps its failure tail after the table.
8. **[workflow/implement]** Docs and dual copy — add the "Stage overview" term to `.yaawn/yaawn-project-glossary.md`; edit the `packages/workflow/agents/...` sources and run `npm run sync:self` so the `.yaawn/skills/...` mirror matches (guarded by the existing sync test) — do not hand-edit the mirror.
