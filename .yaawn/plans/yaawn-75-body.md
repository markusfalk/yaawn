## Summary

`/yaawn-create-plan` re-asks questions that `/yaawn-prepare-plan` already settled during grilling, because prepare-plan does not save the grill's decisions and open questions on the issue.

## Steps to reproduce

1. Run `/yaawn-prepare-plan` on a new idea or existing issue
2. Go through the grilling session — answer questions about the work item (persona, goal, benefit, acceptance criteria, etc.)
3. Approve and save the issue
4. Start a new session and run `/yaawn-create-plan <issue>`
5. Observe the design grill asking questions that overlap with what was already settled in step 2

## What is the current behavior?

The decisions and open questions from the prepare-plan grilling session exist only in the conversation. When the session ends, they are lost. The `### Design Decisions` and `### Open Questions` tables in the issue body remain empty. `/yaawn-create-plan` starts fresh with no record of what was already settled, so its design grill re-asks questions the user already answered.

## What is the expected behavior?

After grilling, `/yaawn-prepare-plan` fills the `### Design Decisions` and `### Open Questions` tables in the issue body (under `## Implementation Plan`) with the grill's decisions and open questions. `/yaawn-create-plan` reads those tables before grilling and treats the decisions as settled — it does not re-ask them, and it carries the open questions forward into the plan.

## Relevant logs and/or screenshots

## Environment

- System: yaawn workflow skills
- App-Version: current main branch
- OS: any
- Browser: n/a
- Browser-Version: n/a
- Screen Resolution: n/a

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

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

### Open Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
|     |           |       |        |

### Design Decisions

| #   | Decision         | Choice                                                              | Rationale                                                                                             |
| --- | ---------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy | Ship directly (no flag)                                             | Change to skill instructions, not runtime code; rollback is a git revert                              |
| 2   | Approach         | Grill skills produce structured decisions in their Result           | Each grill skill's Result includes `## Decisions` and `## Open questions`; explicit, not implicit     |
| 3   | Data flow        | Writer skills fill the tables during their single save              | prepare-plan passes the grill's decisions to the writer; one `gh issue edit` call instead of three    |
| 4   | Domain access    | All changes stay within the plan pipeline skills                    | No cross-domain access needed — prepare-plan, create-plan, grill skills, and writer skills are one bounded context |

### Files to Change

- `.agents/skills/yaawn-grill-story/SKILL.md`
- `.agents/skills/yaawn-grill-bug-report/SKILL.md`
- `.agents/skills/yaawn-grill-refactor/SKILL.md`
- `.agents/skills/yaawn-grill-spike/SKILL.md`
- `.agents/skills/yaawn-grill-prototype/SKILL.md`
- `.agents/skills/yaawn-grill-other/SKILL.md`
- `.agents/skills/yaawn-write-user-story/SKILL.md`
- `.agents/skills/yaawn-write-bug-report/SKILL.md`
- `.agents/skills/yaawn-write-refactor/SKILL.md`
- `.agents/skills/yaawn-write-spike/SKILL.md`
- `.agents/skills/yaawn-write-prototype/SKILL.md`
- `.agents/skills/yaawn-write-other/SKILL.md`
- `.agents/skills/yaawn-prepare-plan/SKILL.md`
- `.agents/skills/yaawn-create-plan/SKILL.md`
- `packages/workflow/agents/skills/yaawn-grill-story/SKILL.md`
- `packages/workflow/agents/skills/yaawn-grill-bug-report/SKILL.md`
- `packages/workflow/agents/skills/yaawn-grill-refactor/SKILL.md`
- `packages/workflow/agents/skills/yaawn-grill-spike/SKILL.md`
- `packages/workflow/agents/skills/yaawn-grill-prototype/SKILL.md`
- `packages/workflow/agents/skills/yaawn-grill-other/SKILL.md`
- `packages/workflow/agents/skills/yaawn-write-user-story/SKILL.md`
- `packages/workflow/agents/skills/yaawn-write-bug-report/SKILL.md`
- `packages/workflow/agents/skills/yaawn-write-refactor/SKILL.md`
- `packages/workflow/agents/skills/yaawn-write-spike/SKILL.md`
- `packages/workflow/agents/skills/yaawn-write-prototype/SKILL.md`
- `packages/workflow/agents/skills/yaawn-write-other/SKILL.md`
- `packages/workflow/agents/skills/yaawn-prepare-plan/SKILL.md`
- `packages/workflow/agents/skills/yaawn-create-plan/SKILL.md`

### LLM Plan

1. **[Grill skills]** Add `## Decisions` and `## Open questions` sections to the Result of all 6 grill skills. Each grill skill's Result should list the key settled aspects of the work item as `- <topic>: <decision> — <reason>` and any unresolved points as `- <question> — owner: <who>`. The decisions per type: story (persona, goal, benefit, acceptance criteria, value type), bug report (summary, steps to reproduce, current behavior, expected behavior, environment), refactor (goal, why now, done means, value type), spike (question, why it blocks, timebox, exit criteria), prototype (goal, success criteria, what will be built), other (goal, why now, done means). — `.agents/skills/yaawn-grill-{story,bug-report,refactor,spike,prototype,other}/SKILL.md`

2. **[Writer skills]** Update all 6 writer skills to accept decisions and open questions from prepare-plan and fill the `### Design Decisions` and `### Open Questions` tables when saving the issue. Relax the "never touch `## Implementation Plan`" rule to allow filling just those two tables when prepare-plan provides them. Map grill decisions (`- <topic>: <decision> — <reason>`) to table rows (Decision=topic, Choice=decision, Rationale=reason) and open questions (`- <question> — owner: <who>`) to table rows (Questions=question, Owner=owner, Answer=empty). When used standalone (no prepare-plan), leave the tables empty. — `.agents/skills/yaawn-write-{user-story,bug-report,refactor,spike,prototype,other}/SKILL.md`

3. **[prepare-plan]** Update prepare-plan to collect the decisions and open questions from the grill's Result after the grill step, and pass them to the writer skill when saving. In the writer path, pass them to the writer's step 4 (saving the issue). In the story path, pass them to `/yaawn-write-user-story` step 8. — `.agents/skills/yaawn-prepare-plan/SKILL.md`

4. **[create-plan]** Update create-plan step 1 (Load the issue) to parse the `### Design Decisions` and `### Open Questions` tables from the issue body after reading the issue. Log each decision as settled in the decision log, marked as coming from the issue. Carry the open questions forward. Update step 2 (Grill) to not re-ask questions that are already settled in the issue's `### Design Decisions` table. Update step 3 (Write the plan) to carry the open questions from the issue forward into the plan's `### Open Questions` table. Handle empty tables gracefully (issue created before this fix): treat as no prior decisions and grill as before. — `.agents/skills/yaawn-create-plan/SKILL.md`

5. **[Dual-copy]** Apply the identical changes to all 14 files under `packages/workflow/agents/skills/` (mirroring the `.agents/skills/` changes). After editing, verify the two trees are in sync with `diff -r .agents/skills packages/workflow/agents/skills` (the only expected output is `Only in .agents/skills: …` for skills without the `yaawn-` prefix).
