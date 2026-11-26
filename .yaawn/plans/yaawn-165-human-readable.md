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
