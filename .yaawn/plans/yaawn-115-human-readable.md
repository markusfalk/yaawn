Think of a taxi meter. Today only `/yaawn-implement-plan` runs one: when a run finishes, its token usage is appended to `.yaawn/metrics/yaawn-runs.jsonl`. This change gives the other four steps — prepare, create, save, and verify — a meter of their own, and teaches `yaawn metrics` to total all five per issue.

#### The meter: a small recorder script

A new script, `step-usage.ts`, does the counting. Each skill calls `start <step>` as its very first action, which drops a marker file — a note saying "the meter started at this time" — into a git-ignored folder in the main copy, even when the skill runs inside a worktree. At every deliberate end of the skill (the issue is saved, the plan review is done, the save succeeded, verify finished or stopped early), the skill calls `finish <step>`, passing the issue number when there is one. `finish` then finds the agent's newest session file, adds up only the tokens used between the marker and now, appends one line to the runs log, and deletes the marker. The line also records the step's wall-clock time from marker to finish — the same duration implement-plan already writes on its run lines — so the report's duration column covers all five steps; older log lines without a time simply show "-". Chat after the finish is never counted, a second finish without a new start records nothing, and a session closed mid-step logs nothing.

#### Who counts what

Copilot: every usage event in the window, main agent and sub-agents together, plus the biggest prompt in the window as peak context. Claude: per-message usage, each message counted once even when sub-agent transcripts repeat it. Vibe: no usage numbers exist yet, so the line says "no data" — peak context only when the session meta can be found. The agent is detected from the newest session file, falling back to the `agent` setting, then "unknown". The session files are treated as untrusted input: ids must be UUIDs, reads are bounded and refuse symlinks, only counts are ever written, and any failure just becomes "no data" with a clean exit — recording must never block a step.

#### One log, one new field

All five steps write to the same `.yaawn/metrics/yaawn-runs.jsonl` in the main copy. Each line gains an optional `step` field; implement lines are stamped `step: "implement"`, and older lines without the field are read as implement runs, so no migration is needed. The `issue` field becomes optional, which also gives sessions without an issue a "no issue" entry.

```mermaid
flowchart LR
  subgraph skills["The five workflow skills"]
    skill["each skill calls start, then finish"]
  end
  subgraph recorder["step-usage.ts"]
    rec["reads the agent's session window, appends one line"]
  end
  subgraph agents["Agent session files"]
    a["Copilot · Claude · Vibe"]
  end
  log[("yaawn-runs.jsonl — one log, all steps")]
  subgraph cli["yaawn metrics"]
    report["log-reader, report, issue-details"]
  end
  skill -->|"start writes a marker"| rec
  rec -->|"reads tokens since the marker"| a
  rec --> log
  log --> report
```

#### Reading it back: picker, details, trend

The metrics CLI parses the new field (missing means implement). The issue picker from #114 needs no change: its rows already group by issue, so each row now shows the issue's five-step total and duration. The issue details gain a step dimension above the old stages, in workflow order — prepare, create, save, implement, verify. Each step shows a subtotal and its runs with date and time; implement keeps #114's stages-and-sessions view underneath; a step without records shows "no data" and stays out of the totals. The trend only includes issues with a finished implement run, so the per-plan-step line stays implement-only while the trend total covers all five steps.

```mermaid
flowchart TD
  F["finish a step"] --> M{"marker exists?"}
  M -- "no" --> N["record nothing"]
  M -- "yes" --> D["find the agent's newest session file"]
  D --> A{"which agent?"}
  A -- "Copilot" --> C["sum usage events in the window"]
  A -- "Claude" --> H["sum per-message usage, counted once"]
  A -- "Vibe" --> V["no data; peak if locatable"]
  C --> W{"read went wrong?"}
  H --> W
  V --> W
  W -- "yes" --> Z["usage: null, still exit cleanly"]
  W -- "no" --> L["append the step line to the log"]
  Z --> L
  L --> X["delete the marker"]
```

#### Checking it works

The recorder is tested against sample Copilot and Claude session logs and a temporary copy of the main checkout, including the failure paths (no marker, unreadable log). The CLI side is tested through its existing harness with a fake terminal and the scripted issue picker. Every changed file under `packages/workflow/agents/` is copied byte-identically to its `.yaawn/` twin and the pair is diffed, and the READMEs, website, and the payload ADR are updated to describe the five-step recording.
