## Goal

The coding-agent choice recorded by setup is private to each developer's machine. It is still remembered from one setup run to the next, but it never travels through version control — so teammates on the same project can each use a different agent without one developer's choice reaching another's clone or being overwritten by a later setup run.

**Why now:** Today the record is committed with the project: on any multi-developer project, one developer's choice is pushed into every teammate's clone, and each teammate's setup run overwrites the shared record. Teams that mix agents hit this today — the cost of waiting is recurring overwritten choices and version-control noise on every such project.

**Done means:**

- Setup still records the chosen agent and still offers it as the remembered choice on the next run on the same machine.
- The record never travels through version control: one developer's setup run leaves no trace in a teammate's working copy, and a fresh clone contains no recorded choice — a new teammate starts from the default and picks their own agent.
- Records already committed — this repository's included — are no longer tracked by version control.
- No behavior change for users of the workflow: the installed skills, instructions, and commands are exactly what they are today, and the setup questions are unchanged.

**Value type:** Efficiency — the refactor smoothens other work: developers on mixed-agent teams stop overwriting each other's recorded choice and stop carrying version-control noise from a record that was never meant to be shared.

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Open Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
|     |           |       |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
|     |          |        |           |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-save-plan. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->
