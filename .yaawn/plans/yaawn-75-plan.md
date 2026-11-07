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
