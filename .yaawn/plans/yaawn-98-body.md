<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want reversed architecture decisions to update the existing decision record in place, so that every session reads only one current record per topic and context size doesn't grow with each reversal.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** an accepted decision record exists for a topic
  - [ ] **When** a later decision contradicts it
    - [ ] **then** the existing record is updated in place instead of a new record being added
    - [ ] **then** the updated record carries the new date and accepted status
    - [ ] **then** exactly one record exists for that topic afterwards
- [ ] **Given** architecture decisions have been reversed several times
  - [ ] **When** a session prepares by reading the decision records
    - [ ] **then** the amount of record text it reads per topic stays constant, no matter how many reversals happened
- [ ] **Given** a decision record was updated in place
  - [ ] **When** someone wants to know what was decided earlier
    - [ ] **then** the earlier wording is recoverable from version history

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

Think of each architecture decision record (ADR) as a single whiteboard per topic in a team room. Today, when a decision changes, a new sheet is pinned over the old one and every old sheet stays readable — the pile grows with every reversal, so each session reads more text. After this change, the team instead erases the board and rewrites it in place: still exactly one board per topic, the rewrite carries the new date and `accepted` status, and the earlier wording lives on in the room's recording (git version history).

#### How the change rolls out

This is a docs-and-convention change, applied in one pass across four places:

1. **The rulebook** — `.agents/yaawn-adr.md` gets its "Superseding" section replaced by "Reversing": on a reversal, the existing record is edited in place after the user confirms, keeping the same file and number. The status vocabulary loses `superseded by …`, and the never-overwrite / next-number rule is scoped to brand-new topics only.
2. **The grilling skills** — the seven `yaawn-grill-*` SKILL.md files change "ask whether to supersede" to "ask whether to reverse / update in place"; `yaawn-grill-design`, the only skill allowed to reverse, learns that updating in place is the reversal path.
3. **The published mirror** — every edit above is mirrored identically under `packages/workflow/agents/`, the copy the installer ships to consumer projects, and verified with `diff -r`.
4. **The website** — `index.html` describes the lifecycle the same way: a contradicting answer now asks whether to reverse the record in place instead of superseding.

#### The flow at a glance

```mermaid
flowchart LR
    A[Grill session finds a contradiction] --> B{Reverse the existing record?}
    B -- yes --> C[Edit the ADR in place: same file and number, fresh date, accepted]
    B -- no --> D[A new topic gets a new ADR number]
    C --> E[One record per topic; earlier wording recoverable from git history]
```

#### How we know it worked

Verification is grep plus `diff -r`: no ADR-related "supersede" wording remains in either payload tree (the decision-log `(superseded)` marker in `yaawn-create-plan` is a different mechanism and stays), and `.agents/` and `packages/workflow/agents/` are byte-identical.

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |

### Design Decisions

| #   | Decision         | Choice                                                              | Rationale                                                                                          |
| --- | ---------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy | Ship directly (no flag)                                             | Docs/convention change with no runtime switch-off; rollback means a git revert                     |
| 2   | Reversal handling | Update the existing ADR record in place                            | One record per decision — no status bookkeeping; earlier wording stays in git version history (from issue) |
| 3   | Updated record   | Fresh date and `accepted` status, same file and number             | The record reads as the current decision; exactly one record exists per topic afterwards (from issue) |
| 4   | History          | Earlier wording recoverable from version history                    | Old citations pointing at changed content are accepted; version control is the source of truth (from issue) |
| 5   | Scope            | Convention for future reversals only; ADRs only                     | Existing stacked records stay as they are; the decision-log `(superseded)` marker in yaawn-create-plan is a different mechanism and stays append-only (from issue) |
| 6   | Terminology      | "reverse / update in place" replaces "supersede"                   | Matches the issue title; e.g. section "Reversing", "ask whether to reverse"                        |
| 7   | Status vocabulary | Drop `superseded by …` from the vocabulary                          | Reversals create no status; `accepted` stays the only constraining status; `proposed`/`deprecated` stay |
| 8   | Reversal procedure | Edit the existing ADR in place after user confirmation            | Only `/yaawn-grill-design` reverses; the never-overwrite/next-number rule applies only to new topics, not reversals |
| 9   | Domain access    | Both payload trees edited in one change                             | Every `.agents/` edit mirrored to `packages/workflow/agents/` and verified with `diff -r` per the AGENTS.md dual-copy rule; `index.html` updated as the website context |
| 10  | Verification     | Grep + `diff -r` steps in the LLM Plan                              | Docs-only change; proven by zero remaining ADR-"supersede" hits and a clean tree sync               |

### Files to Change

- `.agents/yaawn-adr.md`
- `.agents/skills/yaawn-grill-design/SKILL.md`
- `.agents/skills/yaawn-grill-story/SKILL.md`
- `.agents/skills/yaawn-grill-refactor/SKILL.md`
- `.agents/skills/yaawn-grill-spike/SKILL.md`
- `.agents/skills/yaawn-grill-bug-report/SKILL.md`
- `.agents/skills/yaawn-grill-prototype/SKILL.md`
- `.agents/skills/yaawn-grill-other/SKILL.md`
- `packages/workflow/agents/yaawn-adr.md`
- `packages/workflow/agents/skills/yaawn-grill-design/SKILL.md`
- `packages/workflow/agents/skills/yaawn-grill-story/SKILL.md`
- `packages/workflow/agents/skills/yaawn-grill-refactor/SKILL.md`
- `packages/workflow/agents/skills/yaawn-grill-spike/SKILL.md`
- `packages/workflow/agents/skills/yaawn-grill-bug-report/SKILL.md`
- `packages/workflow/agents/skills/yaawn-grill-prototype/SKILL.md`
- `packages/workflow/agents/skills/yaawn-grill-other/SKILL.md`
- `index.html`

### LLM Plan

1. **[.agents payload]** Rewrite the ADR lifecycle in `.agents/yaawn-adr.md` — replace the "Superseding" section with "Reversing": on reversal, edit the existing ADR in place after user confirmation (fresh date, `accepted` status, same file and number, one record per topic, earlier wording via git); drop `superseded by …` from the status vocabulary in "Reading"; scope the never-overwrite/next-number rule in "Writing" to new topics only; reword the who-does-what table and the surfacing rule to "reverse".
2. **[.agents payload]** Update the 7 grill SKILL.md files — change "ask whether to supersede" to "ask whether to reverse / update in place" in the yaawn-adr.md loading line of each concept grill, and in `.agents/skills/yaawn-grill-design/SKILL.md` change the writer rule to: on reversal, update the existing ADR in place; never overwrite applies only to new topics.
3. **[published mirror]** Apply the identical edits to the 8 mirror files under `packages/workflow/agents/` (AGENTS.md dual-copy rule).
4. **[website]** Update `index.html` — the yaawn-adr.md description (around line 1325) and any ADR lifecycle wording: settled decisions are cited, and a contradicting answer asks whether to reverse the record in place instead of superseding.
5. **[verification]** Grep both trees for remaining ADR-related "supersede" wording (expect zero hits; the `(superseded)` marker in yaawn-create-plan SKILL.md is the decision log, out of scope, and stays), run the AGENTS.md `diff -r` sync checks between `.agents/` and `packages/workflow/agents/`, and confirm they are clean.
