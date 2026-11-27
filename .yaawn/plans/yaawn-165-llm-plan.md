# #165 — Metrics report shows why overnight lanes failed

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

#### What changes

Today the overnight run logs a failed lane only as "failed". The log is the run-metrics file: one JSON line per run. After this change, each failed line also holds three short fields. `cause` is a cause id from a fixed list of ten, such as `agent-login` or `disk-full`. `stage` is the stage the lane failed in. `stageAgent` is the coding agent that the settings assign to that stage. The metrics report reads these fields and shows a cause table, an agent comparison, and a failures block in each issue's details. There is no "not run" state: a lane that fails on a cause outside the project counts as a failed lane, because one lane always runs exactly one issue.

#### How the pieces fit together

The workflow scripts write the line, and the CLI reads it. The line is the only contract between them.

```mermaid
flowchart LR
  subgraph run["Overnight run (workflow scripts)"]
    path["Failure path hands on a cause id"] --> unblock["'To unblock:' text looked up by the id"]
    path --> lanefile["Lane metric file: cause, stage, stageAgent"]
    lanefile --> parent["Parent run checks the values and writes the line"]
    dead["Lane died: parent's own cause, last stage, stage agent"] --> parent
  end
  parent --> log[("Run-metrics log")]
  subgraph report["Metrics report (CLI)"]
    reader["Log reader drops bad values"] --> views["Cause table, agent comparison, issue failures"]
  end
  log --> reader
```

#### Recording a cause

One file in the workflow scripts lists the ten cause ids. #164 adds the failure paths: the login and outage check, the verdict reader, the conflict path, the repair review, and give-up. Each of these hands on a cause id. The "To unblock:" line is looked up by that id, so the message and the logged cause can never disagree. The lane writes the cause, the stage, and the stage's agent into its lane metric file. The parent run reads that file as untrusted data. It keeps only a listed id (anything else becomes `unknown`), a known stage, and a known agent name. If the lane died before writing, the parent uses its own failed-lane cause, the last stage marker, and the agent the settings assign to that stage. Done and stopped lines never carry a cause.

#### Counting in the report

The log reader accepts each new field only as short, bounded text. A bad value is dropped, and the line is still read. For each cause, the report counts the failed lanes, shows the latest failure date, marks the cause inside or outside the project, and adds one line of counts per agent. The report prints only its own texts, never a raw id.

The agent comparison compares two numbers per agent. The first is the number of stages the agent ran. A stage counts once per run when at least one of its sessions names the agent, retries included. The second is the number of failures blamed on that agent.

```mermaid
flowchart TD
  line["Failed lane line"] --> haskey{"Has a cause key?"}
  haskey -- no --> nr["cause not recorded"]
  haskey -- yes --> listed{"A listed id?"}
  listed -- "no, or unknown" --> cu["cause unknown"]
  listed -- yes --> tied{"Inside the project, or the agent's own login or outage?"}
  tied -- yes --> blame["Counts against the stage's agent"]
  tied -- no --> noblame["Counts against no agent"]
  nr --> noblame
  cu --> noblame
```

When no lane has failed, both blocks are replaced by the single line "No lane has failed." Every row fits a 40-column terminal: the cause name is shortened first, never the count, date, or mark.

#### Keeping both sides in line

The CLI keeps its own copy of the cause table and never imports workflow code. A test compares the CLI table with the workflow's list of ids. It fails `npm test` when they differ, so a new cause cannot be missing from the report.

#### Order and verification

The four CLI steps can start before #164 is merged. The workflow steps need #164 merged first, and they start by checking whether #164's final failure paths match the planned ids. That check is open question 6. Each step adds tests through the existing report test harness. These tests cover the 40-column layout, the blame rule, older lines without a cause, and that the cause counts add up to the number of failed lanes.

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | How does the report tell a lane logged before failure causes were recorded from a newer lane without a cause? | /yaawn-grill-design | By key presence: every new failed line writes a `cause` key (a listed id or `unknown`); a failed line without the key reads "cause not recorded", `unknown` or an id the report does not know reads "cause unknown". No schema version, no migration |
| 2 | How are the stages each coding agent ran counted for its failure rate? | /yaawn-grill-design | From the sessions: a stage counts once per run for an agent when at least one of its sessions (retries included) names that agent; a failed stage that ran no session counts for its `stageAgent`; done, failed and stopped runs all count; runs logged before sessions named their agent count for no agent |
| 3 | How do the cause table and the agent comparison fit a narrow terminal? | /yaawn-grill-design | Rows, not agent columns: one row per cause (name, failed lanes, latest date, inside/outside; the name is shortened first) with one indented line of per-agent counts under it; one row per agent in the agent comparison. Fits 40 columns |
| 4 | Which causes in #164's final cause list are tied to an agent (expired agent login, agent service outage)? | /yaawn-grill-design | Expired agent login (`agent-login`) and agent service outage (`agent-outage`); #164's outage is split into `agent-outage` (in an agent session) and `github-outage` (in a gh call, tied to no agent) |
| 5 | May the story drop its two "not run" criteria and Design Decisions 13 and 20, since one lane always runs exactly one issue and "a lane's remaining issues" never exist? | product owner | Yes — drop them: no "not run" state; a lane failing on an outside cause is a failed lane. The two "not run" acceptance criteria still need removing from the story |
| 6 | Which of #164's merged failure paths hand on which cause id, and did #164 ship a cause this list lacks? | /yaawn-implement | By #164's `Blocker` kind: `outside` expired login → `agent-login` (agent) or `gh-login` (gh); `outside` lasting outage → `agent-outage` (agent) or `github-outage` (gh); `outside` full disk → `disk-full`; `outside` undeclared tool → `undeclared-tool`; `outside-verdict` expired login → `agent-login`, full disk → `disk-full`, undeclared tool → `undeclared-tool`; `conflict` → `main-conflict`; `weakened-test` → `weakened-test`; `blocked` → `blocked-step`; `gave-up` → `gave-up`; `stage-failed`, `lane-ended` and `lane-failed-after-result` → `unknown`. Usage limits and short outages are waited out and never become a cause. #164 shipped one cause the list lacks: `agent-not-ready` (a stage's agent not installed or signed out at stage start) — add `agent-not-ready` "agent not ready", outside, tied to the agent like `agent-login`, with a README row and a CLI table entry first (DD 17) |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Rollout strategy | Ship directly (no flag) | `flag: no` from /yaawn-refine: pre-1.0, revert is enough — the change only adds to the metrics record and report; a flag would keep an old path alive for nothing |
| 2 | Domain access | The JSONL line documented in the metrics README is the only contract between the workflow payload and the CLI | The payload (`packages/workflow/agents/skills/yaawn-implement/scripts/`) owns the cause ids, the To-unblock lookup and the recorder; the CLI (`packages/workflow/cli/src/metrics/`) owns the cause table (names, inside/outside, agent tie), the blame rule and every view; the CLI never imports from `agents/` outside a test |
| 3 | Not run | Dropped: no "not run" state is recorded or shown; a lane failing on an outside cause is a failed lane | One lane always runs exactly one issue (`resolveTargets` returns only the lane's issue), so "a lane's remaining issues" never exist; supersedes issue DD 13 and DD 20 (Question 5) |
| 4 | Cause source | One id drives both: `scripts/failure-causes.ts` lists the ids; failure paths hand on an id, the To-unblock text is looked up by it, the same id goes on the line | A cause cannot reach the line without its To-unblock text, or the other way round |
| 5 | Cause ids | Outside: `agent-login` "expired agent login", `gh-login` "expired gh login", `undeclared-tool` "undeclared tool", `disk-full` "full disk", `agent-outage` "agent service outage", `github-outage` "GitHub outage". Inside: `main-conflict` "unresolvable conflict with main", `weakened-test` "weakened test", `blocked-step` "blocked step", `gave-up` "gave up". Plus "cause unknown" and "cause not recorded" | #164's causes with its outage split in two, so only the agent's own outage counts against an agent |
| 6 | Failed line fields | `cause` (id or `unknown`), `stage` (the stage the lane failed in, the key stopped lines already use; left out when no stage started) and `stageAgent` (the agent the settings assign to that stage, read when the line is recorded) | The per-agent counts need the failed stage's agent even when that stage ran no session |
| 7 | Handover | The lane child adds `cause`, `stage`, `stageAgent` to its lane metric file; the parent reads them as untrusted data and writes them on the line; a dead lane falls back to the parent's failed-lane cause, its last stage marker and the settings' stage agent | The child knows the exact cause and stage; the parent already reads the lane file back with a size cap |
| 8 | Old lines | Key presence: failed line without `cause` = "cause not recorded"; `unknown` or an unlisted id = "cause unknown"; no migration | Same convention as `durationMs`; ADR installer-0003 rules out migrating logged lines pre-1.0 |
| 9 | Agent blame | Failures = failed lines whose `stageAgent` is the agent and whose cause is inside the project or `agent-login`/`agent-outage`; unknown and not-recorded causes count against no agent | The AC counts only causes tied to the agent |
| 10 | Layout | Cause rows (name, failed lanes, latest YYYY-MM-DD, inside/outside or "-") with an indented per-agent line ("claude 2 · codex 1"); agent rows (name, failed/ran, whole %); the cause name is shortened first, never the count, date or mark | Fits 40 columns without dropping the per-agent counts |
| 11 | Placement | Cause table ("Failed lanes: N") and agent comparison after the "Runs:" summary lines, before "Every run, newest first"; run list and issue picker unchanged | Failed workflow steps stay out (overnight lanes only), so the table shows its own total |
| 12 | Sorting | Causes by failed lanes, most first, ties by latest failure then name; agents by share, highest first, then name; every agent with a counted stage is listed | Most frequent causes first, as the AC asks |
| 13 | Empty state | With no failed lane both blocks collapse into one muted line "No lane has failed." | Like the limit check's below-90 % line |
| 14 | Issue details | A failures block under the header's runs line: one row per failed run — local date, stage ("-" when none), cause (shortened last) | Keeps the timeline unchanged and the cause readable on narrow terminals |
| 15 | Reader hardening | `cause` accepted only as bounded text, `stage` only as a known stage, `stageAgent` only as bounded agent text; an invalid value is dropped (cause becomes unknown) and the line stays readable; the report prints only its own cause texts, never the raw id; a cause on done or stopped lines is ignored | The log is untrusted input; one bad value must not hide a whole run |
| 16 | Contract check | A CLI test imports the payload's cause ids and fails `npm test` when the CLI cause table differs | Every new cause must also appear in the report (issue DD 21) |
| 17 | Building on #164 | Implementation starts after #164 is merged; each id is hung on #164's merged failure paths; a cause #164 shipped that the list lacks gets an id, a README row and a CLI table entry first | #164 introduces the causes and their To-unblock lines but plans no ids |
| 18 | Report texts | Every new text in `packages/workflow/config/wizard.json`, keys in `cli/src/config/messages.ts` | ADR installer-0002 |
| 19 | Payload copies | Edit only in `packages/workflow/agents/`, then `npm run sync:self`; both metrics READMEs kept in line by hand | ADR package-0001 |
| 20 | Scope | Overnight lanes only (implement lines) | Only the overnight run has #164's cause list and To-unblock lines |
| 21 | Agent comparison | Counts per cause and agent plus a failure rate per agent, in the run statistics | Counts alone are unfair when agents run very different numbers of lanes |
| 22 | Time span | All logged runs, plus each cause's latest failure date | Shows whether a cause still occurs after a fix |
| 23 | Inside/outside mark | Kept | Shows which failures yaawn could repair itself and which need a check at launch |
| 24 | Record content | Only the cause id, no error output, agent text or tool name | The run-metrics log never holds message content |
| 25 | Cause detail | Give-up and a plan step that cannot pass record only their cause and the stage | Enough to pick the next improvement |
| 26 | Repairs | Problems the run repaired in lanes that ended done are not counted | Failed lanes first; repairs can be a later story |
| 27 | Cost of ownership | Every new cause must also appear in the report | The agent comparison drives real decisions |

### Files to Change

- `packages/workflow/agents/skills/yaawn-implement/SKILL.md`
- `packages/workflow/agents/skills/yaawn-implement/scripts/failure-causes.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/failure-causes.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-files.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-files.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/prompts.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/prompts.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/lane-results.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-usage.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-usage.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/lane-metric.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/lane-metric.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/metrics.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/metrics.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`
- `.yaawn/skills/yaawn-implement/SKILL.md`
- `.yaawn/skills/yaawn-implement/scripts/failure-causes.ts`
- `.yaawn/skills/yaawn-implement/scripts/failure-causes.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/session-retry.ts`
- `.yaawn/skills/yaawn-implement/scripts/session-retry.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/session-files.ts`
- `.yaawn/skills/yaawn-implement/scripts/session-files.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/prompts.ts`
- `.yaawn/skills/yaawn-implement/scripts/prompts.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/target-run.ts`
- `.yaawn/skills/yaawn-implement/scripts/target-run.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/run-result.ts`
- `.yaawn/skills/yaawn-implement/scripts/run-result.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/lane-results.ts`
- `.yaawn/skills/yaawn-implement/scripts/session-usage.ts`
- `.yaawn/skills/yaawn-implement/scripts/session-usage.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/lane-metric.ts`
- `.yaawn/skills/yaawn-implement/scripts/lane-metric.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/metrics.ts`
- `.yaawn/skills/yaawn-implement/scripts/metrics.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/parallel.ts`
- `.yaawn/skills/yaawn-implement/scripts/parallel.test.ts`
- `packages/workflow/yaawn/metrics/README.md`
- `.yaawn/metrics/README.md`
- `packages/workflow/README.md`
- `packages/workflow/config/wizard.json`
- `packages/workflow/cli/src/config/messages.ts`
- `packages/workflow/cli/src/metrics/failure-causes.ts`
- `packages/workflow/cli/src/metrics/failure-causes.test.ts`
- `packages/workflow/cli/src/metrics/failures.ts`
- `packages/workflow/cli/src/metrics/failures-render.ts`
- `packages/workflow/cli/src/metrics/log-reader.ts`
- `packages/workflow/cli/src/metrics/report.ts`
- `packages/workflow/cli/src/metrics/render.ts`
- `packages/workflow/cli/src/metrics/issue-details.ts`
- `packages/workflow/cli/src/metrics/issue-details-render.ts`
- `packages/workflow/cli/src/cli/run-metrics-report.test.ts`
- `packages/workflow/cli/src/cli/run-metrics-picker.test.ts`
- `packages/workflow/cli/src/cli/run-metrics.test-harness.ts`

### LLM Plan

Precondition: #164 is merged into the default branch before step 5; steps 1–4 touch only the CLI and can start earlier.

1. **[cli]** Vertical slice — a failed lane's cause shows in the run statistics. Add the CLI cause table `metrics/failure-causes.ts`: the ten ids from Design Decision 5, each with its message key, its side (inside/outside) and whether it is tied to an agent (`agent-login`, `agent-outage`). In `metrics/log-reader.ts` `parseRun`, read `cause` on failed lines (bounded text; key absent = not recorded). Add `metrics/failures.ts` with `failureCausesOf(log)` that counts the failed implement lines per cause, and `metrics/failures-render.ts` that renders a "Failure causes" sub-header with "Failed lanes: N" and one row per cause (name, count). Hook it into `report.ts` `buildReport` and `render.ts` `renderStatistics` after the "Runs:" summary lines and before "Every run, newest first". Put the texts in `packages/workflow/config/wizard.json` with keys in `cli/src/config/messages.ts`. Prove it with one test in `cli/src/cli/run-metrics-report.test.ts` through the existing harness: a log with one failed implement line carrying `cause: "agent-outage"` prints the row "agent service outage" with count 1. Green before any further test. — `packages/workflow/cli/src/metrics/failure-causes.ts`, `packages/workflow/cli/src/metrics/failures.ts`, `packages/workflow/cli/src/metrics/failures-render.ts`
2. **[cli]** Full cause table and reader hardening. Add each cause's latest failure date (YYYY-MM-DD, local, like the run list) and its inside/outside mark; sort by failed lanes, most first, ties by latest failure, then name. A failed line without a `cause` key counts under "cause not recorded"; `unknown` or an id missing from the table counts under "cause unknown"; both show "-" as their mark. Failed workflow-step lines (refine, design, document, verify steps) stay out. In `parseRun` accept `stage` only as a known stage label and `stageAgent` only as bounded agent text, like the session agent; drop an invalid value (an invalid cause becomes unknown) and keep the line readable; ignore a cause on done and stopped lines. Under each cause print one indented line of its per-agent counts from `stageAgent` ("claude 2 · codex 1"), none when no line of the cause has one. Print only the table's own texts, never the raw id. Lay the rows out like the limit check: shorten the cause name first, never the count, date or mark, so every row fits 40 columns. Test each rule in `run-metrics-report.test.ts`, including a 40-column run and a sum of the cause counts equal to the failed implement lines. — `packages/workflow/cli/src/metrics/log-reader.ts`, `packages/workflow/cli/src/metrics/failures.ts`, `packages/workflow/cli/src/metrics/failures-render.ts`
3. **[cli]** Agent comparison and empty state. In `failures.ts`, count the stages each agent ran over all done, failed and stopped implement runs: a stage counts once per run for an agent when at least one of its sessions names that agent — the stage taken from the session label's stage prefix, retries included; a label whose stage cannot be told counts for no stage — and a failed stage that ran no session counts for its `stageAgent`; sessions without an agent count for none. An agent's failures are the failed lines whose `stageAgent` is that agent and whose cause is inside the project or tied to an agent; unknown and not-recorded causes count against no agent. Render an "Agent comparison" sub-header with one row per agent that ran a counted stage: name, failed/ran, whole percent, highest share first, then name. With no failed implement line, replace both blocks with one muted line "No lane has failed." Test in `run-metrics-report.test.ts`: the blame rule (`gh-login`, `disk-full`, `github-outage` and unknown never count against an agent; `agent-login` and `agent-outage` count only for their `stageAgent`), a failed stage without a session, an older run without session agents, the empty line, and 40 columns. — `packages/workflow/cli/src/metrics/failures.ts`, `packages/workflow/cli/src/metrics/failures-render.ts`, `packages/workflow/cli/src/metrics/render.ts`
4. **[cli]** Failures block in the issue details. In `issue-details.ts` collect the issue's failed implement runs (time, stage, cause); in `issue-details-render.ts` render a block under the header's runs line with one row per failed run, oldest first: local date, stage ("-" when none), cause name ("cause not recorded", "cause unknown"); shorten the cause last; show nothing for an issue without failed runs. Picker rows stay unchanged. Test in `cli/src/cli/run-metrics-picker.test.ts`: an issue with a failed run with cause and stage, an older failed run without a cause, and an issue without failed runs. — `packages/workflow/cli/src/metrics/issue-details.ts`, `packages/workflow/cli/src/metrics/issue-details-render.ts`
5. **[workflow]** Cause list and To-unblock lookup. Add `scripts/failure-causes.ts`: the ten ids as a `FailureCause` union and a `FAILURE_CAUSES` list, `unknown` for a failure no path names, and the To-unblock template per id (the tool name stays a template parameter, never part of the id). Make #164's failure paths hand on an id instead of picking a text: the classifier in `session-retry.ts` (login expiry → `agent-login` or `gh-login`; network/5xx/"overloaded" in an agent session → `agent-outage`, in a gh call → `github-outage`; full disk → `disk-full`), the verdict reader in `session-files.ts`/`prompts.ts` (`outside: expired login` → `agent-login`, `outside: undeclared tool <name>` → `undeclared-tool`, `outside: full disk` → `disk-full`, `blocked:` → `blocked-step`), the conflict path → `main-conflict`, the repair review → `weakened-test`, a give-up per stage → `gave-up`, and the agent-not-ready stop in `target-run.ts` as #164 classifies it. `run-result.ts` and `lane-results.ts` (`failedLaneResult` too) print the To-unblock line from the id. Answer Question 6 first: a cause #164 shipped that the list lacks gets an id, a CLI table entry and a README row before it is recorded. Test in `failure-causes.test.ts` that every id has a To-unblock text, and in `run-result.test.ts`, `session-retry.test.ts`, `session-files.test.ts`, `prompts.test.ts` and `target-run.test.ts` that the To-unblock line and the handed-on id name the same cause for each path. — `packages/workflow/agents/skills/yaawn-implement/scripts/failure-causes.ts`
6. **[workflow]** Record cause, stage and stageAgent. In `metrics.ts` add `cause?` (a `FailureCause` or `unknown`) and `stageAgent?` to `RunMetric` and allow `stage` on failed lines. The child's `session-usage.ts` `reportLaneMetric` adds `cause`, `stage` (from `StageRecorder`; left out when no stage started) and `stageAgent` (the settings' agent for that stage) to the lane metric file — on failed lanes only. The parent's `lane-metric.ts` `recordRunMetric` reads them with the existing untrusted read-back (1 MB cap): it keeps `cause` only when it is a listed id, else writes `unknown`; keeps `stage` only when it is a known stage and `stageAgent` only when it is a known agent name. When the child wrote nothing (the lane died), `parallel.ts` hands the cause its `failedLaneResult` picked to `recordRunMetric`, which uses it with the last stage marker (`run.stage`, left out when it is the lane-started label) and the stage's agent from `readStageAgents()`. Done and stopped lines never carry a cause. Test in `lane-metric.test.ts` (listed id kept, unlisted id → `unknown`, bad stage and agent dropped, dead-lane fallback, done/stopped without cause), `parallel.test.ts` (the failed-lane cause reaches the line of a dead lane), `session-usage.test.ts` and `metrics.test.ts`. — `packages/workflow/agents/skills/yaawn-implement/scripts/lane-metric.ts`, `packages/workflow/agents/skills/yaawn-implement/scripts/session-usage.ts`, `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts`
7. **[cli]** Contract test. Add `cli/src/metrics/failure-causes.test.ts`: it imports `FAILURE_CAUSES` from the payload's `scripts/failure-causes.ts` and fails when the CLI cause table does not hold exactly the same ids. The import lives only in this test; production CLI code never imports from `agents/`. — `packages/workflow/cli/src/metrics/failure-causes.test.ts`
8. **[workflow]** Docs and sync. In both metrics READMEs (`packages/workflow/yaawn/metrics/README.md`, `.yaawn/metrics/README.md`, kept in line by hand), document under "Implement lines" the new keys — `cause` (id or `unknown`) and `stageAgent` on failed lines, `stage` on failed and stopped lines, absent on older lines — and the id table with each cause's side and agent tie; under "Metrics report", "Issue details" the cause table, the agent comparison, "cause not recorded" vs "cause unknown", the no-failure line and the failures block. Update the Run metrics paragraph of `yaawn-implement/SKILL.md` and the metrics report description in `packages/workflow/README.md`. Run `npm run sync:self`. — `packages/workflow/yaawn/metrics/README.md`, `packages/workflow/agents/skills/yaawn-implement/SKILL.md`, `packages/workflow/README.md`

## Acceptance Criteria

Numbered by the overnight run: AC-1 to AC-15, in issue order. Map every one in the progress log.

- [ ] **Given** a lane of the overnight run fails on an issue
  - [ ] **When** the run records the issue's run in its run metrics
    - [ ] **AC-1** **then** the record names the failure cause — the same cause the issue's "To unblock:" line is written for
    - [ ] **AC-2** **then** the record names the stage the run failed in
    - [ ] **AC-3** **then** the record holds only the cause's name, with no error output or agent text
- [ ] **Given** a lane does not run its remaining issues because one of them failed on a cause outside the project
  - [ ] **When** the run records those remaining issues
    - [ ] **AC-4** **then** each one is recorded as not run, with that cause
  - [ ] **When** the Maintainer opens the metrics report
    - [ ] **AC-5** **then** the runs by state count those issues as "not run", apart from done, failed, and stopped
    - [ ] **AC-6** **then** none of them counts as a failure of that cause
- [ ] **Given** an issue's run ends done or is stopped
  - [ ] **When** the run records it
    - [ ] **AC-7** **then** no failure cause is recorded
- [ ] **Given** the run metrics hold failed lanes
  - [ ] **When** the Maintainer opens the metrics report
    - [ ] **AC-8** **then** the run statistics list each failure cause with the number of lanes that failed with it, most frequent first, the date of its latest failure, and whether it lies inside or outside the project
    - [ ] **AC-9** **then** for each cause they show how many of its failures happened in a stage run by each coding agent
    - [ ] **AC-10** **then** for each coding agent they show the share of the stages it ran that failed, counting only causes tied to that agent: causes inside the project, and the agent's own expired login or service outage
- [ ] **Given** the run metrics hold no failed lane
  - [ ] **When** the Maintainer opens the metrics report
    - [ ] **AC-11** **then** the run statistics say in one line that no lane has failed
- [ ] **Given** an issue with a failed or not-run run
  - [ ] **When** the Maintainer picks the issue in the report
    - [ ] **AC-12** **then** its details show each failed run's cause and the stage it failed in
    - [ ] **AC-13** **then** a run that was not run shows "not run" with its cause
- [ ] **Given** a failed lane without a cause from the list
  - [ ] **When** the report counts failure causes
    - [ ] **AC-14** **then** a lane logged before failure causes were recorded counts under "cause not recorded"
    - [ ] **AC-15** **then** a lane logged since then counts under "cause unknown"
