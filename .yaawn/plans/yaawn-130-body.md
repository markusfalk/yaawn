<!-- Who and Why. Talk about this during Refinement. -->

As a Product Owner, I want to decide during the prepare-plan session whether each change ships behind a feature flag or ships directly, so that the rollback decision is made by me in the session I own — even when I don't attend the planning meeting.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** I prepare a work item of any type except a spike in the prepare-plan session
  - [ ] **When** the session settles the work item
    - [ ] **then** I am asked whether the change ships behind a feature flag or ships directly, with each answer's cost explained in plain language (flag: switchable off at runtime, needs a follow-up cleanup; no flag: rollback means a revert)
    - [ ] **then** my answer and reason are recorded on the issue as a settled decision
- [ ] **Given** an issue carries a recorded flag decision from prepare-plan
  - [ ] **When** its planning session runs
    - [ ] **then** planning never asks the flag question again
    - [ ] **then** "flag: yes" leaves planning the choice between branch-by-abstraction + flag and flag-only (both use a flag)
    - [ ] **then** "flag: no" means the plan ships directly
- [ ] **Given** an issue reaches planning with no recorded flag decision
  - [ ] **When** its planning session runs
    - [ ] **then** planning does not ask the flag question and the plan ships directly, recording that as the reason
- [ ] **Given** an issue goes through prepare-plan again with a decision already recorded
  - [ ] **When** the session runs
    - [ ] **then** it keeps the recorded decision unless I change it explicitly
- [ ] **Given** planning finds the recorded decision does not fit the codebase
  - [ ] **When** the planning session runs
    - [ ] **then** it records an open question owned by me instead of silently re-deciding

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

#### What changes

Today the rollout strategy — ship directly or sit behind a feature flag — is decided during planning, inside `/yaawn-create-plan`. This plan moves that decision earlier, into `/yaawn-prepare-plan`, the session where the product owner already owns the issue. Planning then reads the recorded decision instead of asking again.

#### The flag question

At the approve step, prepare-plan asks "Does this change need a feature flag?" and spells out the cost of each answer: `flag: yes` means the change can be switched off at runtime but needs a follow-up cleanup issue; `flag: no` means a rollback is a plain revert. Spikes skip the question because they never ship. If the issue already carries a recorded flag decision, prepare-plan asks keep-or-change instead of asking fresh.

#### Recording the decision

The answer is written as a `Rollout flag` row in the issue's `### Design Decisions` table, in the same write that saves the issue body — no second save. When the answer is `flag: yes`, prepare-plan also creates a follow-up refactor issue in the same session, for removing the flag and the old path once this issue is rolled out, with a native blocked-by link to this issue. Changing a recorded `flag: yes` to `flag: no` on a re-prepare closes that follow-up with an explanatory comment.

#### How the decision flows

```mermaid
flowchart TD
    A["prepare-plan: approve step"] --> B{"Does this change need a feature flag?"}
    B -- "flag: yes" --> C["Record Rollout flag row in the issue, create cleanup follow-up"]
    B -- "flag: no" --> D["Record Rollout flag row in the issue"]
    C --> E["create-plan: seed decision log from the issue"]
    D --> E
    E --> F{"Rollout flag row"}
    F -- "yes" --> G["Ask: branch by abstraction + flag, or flag only?"]
    F -- "no or missing" --> H["Ship directly, record the reason"]
    F -- "malformed" --> I["Re-ask in the session"]
```

#### Planning consumes the decision

Create-plan no longer asks the rollout strategy as an open question. When it seeds its decision log from the issue, it reads the `Rollout flag` row: `flag: yes` narrows the planning question to branch-by-abstraction plus flag versus flag-only, and the seam exploration still runs; `flag: no`, or no row at all, means ship directly and that is recorded as the reason. A recorded decision that contradicts the codebase becomes an open question owned by the product owner, and each split slice issue is asked the flag question fresh in its own prepare-plan session. The plan template's `Rollout strategy` row is filled from the recorded decision.

#### Files and verification

The wording lives in eight payload files: the prepare-plan and create-plan skill files, five create-plan references, and the shared glossary. After editing, `npm run sync:self` mirrors the changes into the `.yaawn/` working copies, and an existing sync test keeps the two copies identical — no `.yaawn/` payload file is edited by hand. Because this is prompt text, there is no unit under test; the behavior is proven by manual `/yaawn-prepare-plan` and `/yaawn-create-plan` session runs.

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | Which skill files, references, and glossary entries (including the packaged twin copies) must change to implement this? | /yaawn-grill-design | The 8 payload files listed under Files to Change; the `.yaawn/` twins are generated by `npm run sync:self`, never edited by hand |
| 2   | What exact plain-language wording asks the flag question, and the cost of each answer, in the prepare-plan session? | /yaawn-grill-design | "Does this change need a feature flag?" — flag: switchable off at runtime, needs a follow-up cleanup; no flag: rollback means a revert |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Rollout strategy | Ship directly (no flag) | No feature-flag mechanism exists in this repo (precedent #120, #122, #124, #126, #127); the change is prompt text in payload skill files with no runtime to switch off — rollback is a revert |
| 2   | Domain access | Payload skills own the change; the `Rollout flag` row in the issue's `### Design Decisions` table is the cross-skill contract | Written by prepare-plan through the existing writer-save fill in the same `gh` write, read by create-plan's existing `(from issue)` seeding; no writer-skill, save-plan, or implement-plan changes |
| 3   | No tests | Prompt-text change in payload skill files — no unit under test | Twin-copy drift is guarded by the existing `scripts/sync-self.test.ts` in `npm test`; acceptance criteria are proven by manual `/yaawn-prepare-plan` and `/yaawn-create-plan` session runs |
| 4   | Scope | Asked for every work item type except spikes (story, refactor, bug report, prototype, other change) | Every shipped change needs a rollback decision; spikes don't ship (from issue) |
| 5   | Flag semantics | "flag: yes" settles the flag axis — planning picks between branch-by-abstraction + flag and flag-only; "flag: no" means ship directly | A feature flag does not require branch by abstraction; both flag-based rollouts honor the PO's yes (from issue) |
| 6   | Flag question and recording | "Does this change need a feature flag?" with the cost lines (flag: switchable off at runtime, needs a follow-up cleanup; no flag: rollback means a revert); asked at the approve step of both prepare-plan paths, skipped for spikes; recorded as a `Rollout flag` row in `### Design Decisions` through the writer's save in the same `gh` write | The PO owns the rollback decision in the session they own; planning never re-asks |
| 7   | Legacy and malformed rows | No recorded row → ship directly with that reason recorded; malformed row → planning re-asks in-session; a resumed session does not re-ask | No backwards compatibility for legacy issues; never guess a malformed decision (from issue + grill) |
| 8   | Re-prepare | Show the recorded `Rollout flag` row and ask keep or change — kept unless changed explicitly | A settled decision stays settled (from issue) |
| 9   | Codebase contradiction | Record an open question owned by the PO | Planning must not silently re-decide the rollout (from issue) |
| 10  | Split slices | Each slice issue is asked the flag question fresh in its own prepare-plan session | Slices are created from the bare template and carry no flag row; each work item gets its own rollback decision |
| 11  | Follow-up on `flag: yes` | prepare-plan creates a follow-up refactor issue in the same session — refactor template, goal "remove the feature flag and the old path once #N is rolled out", body naming the flag key from #N's plan, native blocked-by link to #N; a re-prepare changing `flag: yes` to `flag: no` closes that follow-up with a comment | The session that owns the rollback decision owns its cleanup; the flag key only exists after planning, so the follow-up references #N's plan instead |

### Files to Change

- `packages/workflow/agents/skills/yaawn-prepare-plan/SKILL.md`
- `packages/workflow/agents/skills/yaawn-create-plan/SKILL.md`
- `packages/workflow/agents/skills/yaawn-create-plan/references/design-topics.md`
- `packages/workflow/agents/skills/yaawn-create-plan/references/decision-log.md`
- `packages/workflow/agents/skills/yaawn-create-plan/references/exploration.md`
- `packages/workflow/agents/skills/yaawn-create-plan/references/plan-template.md`
- `packages/workflow/agents/skills/yaawn-create-plan/references/plan-review.md`
- `packages/workflow/agents/yaawn-glossary.md`

### LLM Plan

1. **[prepare-plan]** Add the flag question to the approve step of both the writer path and the story path in `packages/workflow/agents/skills/yaawn-prepare-plan/SKILL.md`: wording "Does this change need a feature flag?" with answers `flag: yes` / `flag: no`, each with its plain-language cost line, plus the PO's reason; on an issue that already carries a `Rollout flag` row, ask keep-or-change first; pass the answer as an extra Design Decisions row to the writer's step-3 save so it lands in the same `gh --body-file` write; skip for spikes (the spike template has no tables). When the answer is `flag: yes`, also create the follow-up refactor issue in the same session: `gh issue create --body-file` from the refactor template (label `Yaawn: Refactor`), goal "remove the feature flag and the old path once #N is rolled out", body naming the flag key from #N's plan, plus a native blocked-by link to #N; when a re-prepare changes `flag: yes` to `flag: no`, close that follow-up issue with an explanatory comment. — `packages/workflow/agents/skills/yaawn-prepare-plan/SKILL.md`
2. **[create-plan]** Make the Rollout strategy must-ask conditional in `packages/workflow/agents/skills/yaawn-create-plan/SKILL.md` step 2: when seeding the decision log, read the `Rollout flag` row from the issue's `### Design Decisions` table — `flag: yes` → ask only branch-by-abstraction + flag vs flag-only (the seam exploration still triggers); `flag: no` or no row → ship directly and record that as the reason; malformed row → re-ask in-session; a recorded decision that contradicts the codebase → open question owned by the PO. — `packages/workflow/agents/skills/yaawn-create-plan/SKILL.md`
3. **[create-plan references]** Rewrite the Rollout strategy section of `packages/workflow/agents/skills/yaawn-create-plan/references/design-topics.md` to the conditional form (Domain boundaries stays the unconditional must-ask); align `references/decision-log.md` (seeding recognizes the `Rollout flag` row), `references/exploration.md` (seam exploration runs iff `flag: yes`), `references/plan-template.md` (the `Rollout strategy` row is filled from the recorded flag decision), and `references/plan-review.md` (self-check for the conditional rollout). — `packages/workflow/agents/skills/yaawn-create-plan/references/design-topics.md`, `packages/workflow/agents/skills/yaawn-create-plan/references/decision-log.md`, `packages/workflow/agents/skills/yaawn-create-plan/references/exploration.md`, `packages/workflow/agents/skills/yaawn-create-plan/references/plan-template.md`, `packages/workflow/agents/skills/yaawn-create-plan/references/plan-review.md`
4. **[glossary]** Reword the `Rollout strategy`, `Seam`, `Branch by abstraction`, `Feature flag`, and `Decision log` entries in `packages/workflow/agents/yaawn-glossary.md` that name `/yaawn-create-plan` as where the rollout strategy is chosen — it is now decided in `/yaawn-prepare-plan` and consumed by `/yaawn-create-plan`. — `packages/workflow/agents/yaawn-glossary.md`
5. **[payload sync]** Run `npm run sync:self` so the payload edits are mirrored into the `.yaawn/` working copies; the existing sync test in `npm test` guards that the copies stay identical — no `.yaawn/` payload file is edited by hand.
