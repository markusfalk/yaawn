Think of a taxi meter. Today only `/yaawn-implement-plan` has one: its token usage lands in `.yaawn/metrics/yaawn-runs.jsonl`. This change gives the other four steps — prepare, create, save, and verify — a meter of their own, and teaches `yaawn metrics` to add up all five per issue.

#### The meter: a small recorder script

A new script, `step-usage.ts`, does the counting. Each skill calls `start <step>` as its first action. That drops a marker file, a note that says "the meter started at this time". At every deliberate end of the skill — the issue is saved, the plan is reviewed, verify finishes or stops — the skill calls `finish <step>`, adding the issue number when there is one. The script then reads the agent's own session log, adds up only the tokens used since the marker, appends one line to the log, and deletes the marker. Chat after the finish is never counted, and a session closed mid-step records nothing. Copilot and Claude logs are read directly, sub-agents included. Vibe has no session id, so it records "no data" — numbers are never guessed. The new line also stores the step's peak context: the biggest single prompt in the window.

```mermaid
flowchart LR
  subgraph Skills["Plan workflow skills"]
    S["prepare · create · save · verify"]
    I["implement-plan"]
  end
  S -- "start / finish" --> R["step-usage recorder"]
  R -- "reads tokens since marker" --> A["Agent session log"]
  R -- "appends step line" --> L[("yaawn-runs.jsonl")]
  I -- "appends implement line" --> L
  L --> C["yaawn metrics: issue picker and issue details"]
```

#### One log, a new `step` field

All steps write to the same log in the main copy, even when a skill runs inside a worktree. Each line gains a `step` field; implement lines now say `step: "implement"`, and older lines without it are read as implement, so no migration is needed. Markers live in a git-ignored folder. The recorder treats the agent logs as untrusted: it checks session ids and issue numbers, refuses symlinks, writes only counts, and never blocks a skill — any read failure becomes "no data".

#### The report: from runs to whole issues

This builds on #114, which turns the picker into an issue picker. Each picker row now shows an issue's total over all five steps, plus a "no issue" entry for sessions that never got one. Opening an issue shows its steps in workflow order, each with a subtotal; implement keeps #114's stages and sessions underneath. The trend view also uses the five-step total, but only counts issues that have a finished implement run, so half-done issues don't look cheap.

```mermaid
flowchart TD
  T(["Issue total"]) --> P["prepare"]
  T --> C["create"]
  T --> S["save"]
  T --> I["implement"]
  T --> V["verify"]
  I --> G["stages from issue 114"]
  G --> N["sessions"]
```

#### Verification

The recorder is tested with sample Copilot and Claude logs and a temporary main copy. The report is tested through `runMetrics()` and `run()` with #114's fake terminal and scripted picker. The READMEs, website, and ADR are updated, and every changed payload file is copied byte-identically to `.yaawn/`.
