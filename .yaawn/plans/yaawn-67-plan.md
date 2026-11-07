### Open Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |

### Design Decisions

| #   | Decision         | Choice                                                                                     | Rationale                                                                                                                                                              |
| --- | ---------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy | Ship directly (no flag)                                                                    | The change is to skill instructions consumed by AI agents, not to application runtime behavior; there is no old/new code path to switch between; rollback means a git revert |
| 2   | Domain access    | Planning (create) bounded context owns the SKILL.md changes; shared docs (glossary, website) updated as part of the same change | The reorder touches only yaawn-create-plan's step structure; downstream skills are insulated by the plan file; glossary and website document the Planning context's behavior |

### Files to Change

- `.agents/skills/yaawn-create-plan/SKILL.md`
- `packages/workflow/agents/skills/yaawn-create-plan/SKILL.md`
- `.agents/yaawn-glossary.md`
- `packages/workflow/agents/yaawn-glossary.md`
- `index.html`

### LLM Plan

1. **[Planning (create)]** Restructure `.agents/skills/yaawn-create-plan/SKILL.md` — reorder steps so the Grill (step 2) comes before exploration; make Domain boundaries and Rollout strategy subsections of the Grill step; add just-in-time exploration triggers (domain exploration on first domain question, seam exploration after rollout choice if flag); update Resume, Decision log rules (drop the "## Decisions must come after both briefs" ordering rule), Token economy wording, self-check (update for optional briefs, add n/a verification), staleness check (check only existing briefs), and frontmatter description per the decision log
2. **[Planning (create)]** Mirror the identical change to `packages/workflow/agents/skills/yaawn-create-plan/SKILL.md` — the published copy must stay byte-identical to the working copy per AGENTS.md
3. **[Shared docs]** Update `.agents/yaawn-glossary.md` — change the "Decision log" entry from "Reconnaissance subagents append their facts" to "Exploration subagents append their facts just-in-time — domain exploration when the grill needs domain facts, seam exploration when the rollout strategy uses a flag"
4. **[Shared docs]** Mirror the identical glossary change to `packages/workflow/agents/yaawn-glossary.md` — the published copy must stay byte-identical per AGENTS.md
5. **[Shared docs]** Update `index.html` — swap the first two Create-stage bullets so "Works with you to decide how the change will be built and rolled out" comes first, then "Explores the codebase only when the discussion needs it"; update the /yaawn-create-plan skill cell description to say "discuss the design first, explore when needed"
6. **[Planning (create)]** Verify sync — run `diff .agents/skills/yaawn-create-plan/SKILL.md packages/workflow/agents/skills/yaawn-create-plan/SKILL.md` and `diff .agents/yaawn-glossary.md packages/workflow/agents/yaawn-glossary.md`; both must be identical
7. **[Planning (create)]** Manual walkthrough — run `/yaawn-create-plan` on a real issue and verify all acceptance criteria: (1) the first design questions are asked without waiting for exploration; (2) domain exploration runs when the discussion reaches a question about codebase ownership; (3) when the rollout strategy ships without a feature flag, the session never explored for seams; (4) when the rollout strategy uses a feature flag, the plan uses the project's existing flag checking and the seam proposal names candidates and call sites; (5) on resume, only missing explorations run
