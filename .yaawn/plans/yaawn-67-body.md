<!-- Who and Why. Talk about this during Refinement. -->

As a Developer planning a change, I want the planning session to open with the design discussion and to delay only the seam and domain exploration until the discussion needs it, so that I reach a shared understanding of the design without waiting for upfront exploration and without spending exploration effort on facts the plan never uses.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** I start a planning session for an issue
  - [ ] **When** the session begins
    - [ ] **then** the first design questions are asked without waiting for the seam and domain exploration to finish
- [ ] **Given** the discussion reaches a question about which part of the codebase owns the change
  - [ ] **When** the question is asked
    - [ ] **then** the domain exploration has already run, and the question is answered from its facts
- [ ] **Given** the chosen rollout strategy ships without a feature flag
  - [ ] **When** the plan is written
    - [ ] **then** the session never explored the codebase for seams and the plan introduces no seam or abstraction
- [ ] **Given** the chosen rollout strategy uses a feature flag
  - [ ] **When** the flag and the seam are planned
    - [ ] **then** the plan uses the project's existing way of checking flags, and the seam proposal names the candidate seams and the call sites they cover
- [ ] **Given** a previous planning session was interrupted
  - [ ] **When** I resume the session
    - [ ] **then** only the explorations that are still missing run

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

Think of planning a change like visiting a doctor. Today, the doctor runs every test before asking what hurts. After this change, the doctor asks what hurts first, then runs only the tests the answers call for.

#### What changes

The `/yaawn-create-plan` skill currently sends two scouts into the codebase upfront — one to map the domain, one to find seams — before the first design question is asked. The new order asks design questions first. Scouts go out only when a question needs their facts:

- **Domain scout** — goes out the first time the discussion asks "which part of the codebase owns this?"
- **Seam scout** — goes out only after you pick a rollout strategy that uses a feature flag. Ship directly, and the seam scout never leaves.

#### The new step order

1. **Load the issue** — read it, check for a previous session
2. **Grill** — discuss the design. Domain boundaries and rollout strategy are part of this discussion, not separate steps. Exploration runs just-in-time inside this step
3. **Write the plan** — build it from the decision log
4. **Review the plan** — self-check against the log
5. **Hand off** — the plan file is ready for `/yaawn-save-plan`

#### What stays the same

- The decision log at `.yaawn/plans/yaawn-<issue>-decisions.md` is still the source of truth
- The plan file at `.yaawn/plans/yaawn-<issue>-plan.md` is still the only handoff to `/yaawn-save-plan`
- Briefs still use end markers (`<!-- end Domain -->`, `<!-- end Seam -->`) so resume knows what's missing
- Skipped explorations get an `n/a` entry so resume does not re-run them

#### Files touched

Five files: the skill itself (working copy + published mirror), the glossary (working copy + published mirror), and the website. The website's Create stage swaps its first two bullets so "discuss the design" comes before "explore the codebase."

#### How it ships

Directly — no feature flag. This is a text change to skill instructions, not runtime code. If it goes wrong, a git revert undoes it.

#### How it's verified

Run `/yaawn-create-plan` on a real issue and watch the order: design questions first, scouts only when needed, no seam scout for ship-directly.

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
