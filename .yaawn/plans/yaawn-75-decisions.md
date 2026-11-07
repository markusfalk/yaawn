# Decisions: #75 — create-plan re-asks questions that prepare-plan already settled

## Decisions

## Facts: Domain

Bounded contexts this issue touches:

1. **Plan pipeline orchestration** — `.agents/skills/yaawn-prepare-plan/` — routes work items, runs grills, saves issues. Public API: calls grill skills and writer skills by step number; produces the saved issue.
2. **Plan creation** — `.agents/skills/yaawn-create-plan/` — reads the issue, grills the design, writes the plan file. Public API: reads issue via `gh issue view`; writes `.yaawn/plans/yaawn-<issue>-plan.md`.
3. **Grill skills** — `.agents/skills/yaawn-grill-{story,bug-report,refactor,spike,prototype,other}/` — stress-test work items. Public API: produce "refined content" (the Result); a calling skill may keep its own decision log.
4. **Writer skills** — `.agents/skills/yaawn-write-*/` — draft and save issues. Public API: save issue via `gh issue edit --body-file`. Hard rule: never touch `## Implementation Plan`.
5. **Published copies** — `packages/workflow/agents/skills/` — dual-copy of all skills (AGENTS.md rule).

Cross-domain access the change needs:
- prepare-plan must write to the issue's `## Implementation Plan` section (currently forbidden by writer skills' "never touch" rule — prepare-plan does this after the writer saves, so no conflict).
- create-plan must read from the issue's `## Implementation Plan` section (already reads the issue body).

<!-- end Domain -->

## Decisions

- Domain boundaries: all changes stay within the plan pipeline skills (prepare-plan, create-plan, grill skills) — no cross-domain access needed
- Rollout strategy: ship directly (no flag) — change to skill instructions, not runtime code; rollback is a git revert
- Seam exploration: n/a — ship directly uses no flag
- Approach: grill skills produce structured decisions — each grill skill's Result includes a `## Decisions` list and `## Open questions` list; prepare-plan collects them and fills the issue tables
- create-plan treatment: log saved decisions as settled (marked as coming from the issue), skip silently — the design grill never re-asks them
- Edge cases: empty tables = no prior decisions (grill as before); re-running prepare-plan updates tables (no duplicates); no open questions = empty table
- Verification: manual testing + existing test suite — no new automated tests for skill instruction changes
- Data flow: writer skills fill the tables — prepare-plan passes the grill's decisions and open questions to the writer skill, which fills `### Design Decisions` and `### Open Questions` during its single `gh issue edit` save. Writer skills' "never touch ## Implementation Plan" rule is relaxed to allow filling just those two tables when prepare-plan provides them.
- Scope (updated): (1) all 6 grill skills produce structured `## Decisions` and `## Open questions` in their Result, (2) all 6 writer skills accept decisions from prepare-plan and fill the two tables when saving, (3) prepare-plan collects decisions from the grill and passes them to the writer, (4) create-plan reads the tables and treats decisions as settled, (5) dual-copy in `packages/workflow/agents/skills/`
- Decision format: grill skills produce `- <topic>: <decision> — <reason>` and `- <question> — owner: <who>`; writer skills map these to the table columns (Decision=topic, Choice=decision, Rationale=reason; Questions=question, Owner=owner, Answer=empty)
- Security (A06): no trust boundary crossed — the issue body is the handoff artifact between sessions; filling tables with grill output is data persistence, not a security control. No secrets in decisions or open questions.
