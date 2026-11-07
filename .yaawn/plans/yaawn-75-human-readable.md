Think of it like a meeting where someone takes notes but throws them away when the meeting ends. The next meeting starts from scratch and asks the same questions again.

That is what happens today: `/yaawn-prepare-plan` grills you about a work item, but the decisions live only in the chat. When the session ends, they are gone. `/yaawn-create-plan` then starts fresh and re-asks what you already answered.

The fix makes the notes stick. Four things change:

#### Grill skills learn to write things down

Each of the 6 grill skills (story, bug report, refactor, spike, prototype, other) gets two new sections in its Result: `## Decisions` and `## Open questions`. Instead of decisions floating away in conversation, they land in a structured list — what was decided and why, plus anything still unresolved.

#### Writer skills save the notes to the issue

Each of the 6 writer skills learns to fill two tables on the issue when it saves: `### Design Decisions` and `### Open Questions`. The writer reads the grill's structured output and turns it into table rows. One `gh issue edit` call does the whole save — no extra round trips.

#### prepare-plan connects the two

`/yaawn-prepare-plan` collects the grill's decisions after the grilling step and hands them to the writer skill. The writer then fills the tables as part of its normal save.

#### create-plan reads the notes before asking again

`/yaawn-create-plan` now reads the `### Design Decisions` and `### Open Questions` tables from the issue before it starts grilling. Decisions already in the table are treated as settled — the grill skips them. Open questions carry forward into the plan. If the tables are empty (older issues), it behaves exactly as before.

#### Everything is mirrored

All 14 skill files exist in two copies: `.agents/skills/` (what agents use in this repo) and `packages/workflow/agents/skills/` (what gets published). Every change is applied to both, and a `diff -r` check confirms they stay in sync.

```mermaid
flowchart LR
    A[prepare-plan] --> B[Grill skill]
    B -->|"## Decisions<br/>## Open questions"| C[Writer skill]
    C -->|"gh issue edit"| D[(Issue body<br/>Design Decisions<br/>Open Questions)]
    D --> E[create-plan]
    E -->|"reads tables,<br/>skips settled"| F[Design grill]
    F --> G[Plan file]
```
