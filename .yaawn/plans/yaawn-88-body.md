<!-- Who and Why. Talk about this during Refinement. -->

As a Product Owner or Developer using yaawn, I want to grill sessions that detect, read, and write Architecture Decision Records when the repository keeps them, so that settled architectural decisions constrain future work and significant new decisions are preserved permanently.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** a repository with ADR files in common locations
  - [ ] **When** I run a grill session (story, design, refactor, spike, bug report, prototype, or other)
    - [ ] **then** the grill detects and reads all existing ADRs before the first round
  - [ ] **When** a question in the grill touches a topic an ADR covers
    - [ ] **then** the grill surfaces the relevant ADR
  - [ ] **When** I propose something that contradicts an ADR
    - [ ] **then** the grill asks whether that ADR is being superseded
- [ ] **Given** a repository without ADR files
  - [ ] **When** I run a grill session
    - [ ] **then** ADRs are never mentioned — the feature stays invisible
- [ ] **Given** a decision in a grill session that passes all three ADR gates (hard to reverse, surprising without context, a real trade-off)
  - [ ] **When** the session ends
    - [ ] **then** concept grills record it as an ADR candidate in their result
    - [ ] **then** design grills write it as a new ADR file named `yaawn-<number>-<title>.adr.md`
    - [ ] **then** the ADR follows the repo's existing format, or the MADR template (title, status, context, decision, consequences) when none exist
    - [ ] **then** the ADR records one decision with its context, rationale, and consequences
- [ ] **Given** a decision that fails any ADR gate
  - [ ] **When** the session ends
    - [ ] **then** no ADR is created — the decision stays in the issue or decision log
- [ ] **Given** an ADR that a new decision supersedes
  - [ ] **When** the new ADR is written
    - [ ] **then** the old ADR is marked as superseded and linked from the new one — existing ADRs are never edited

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

Think of it like a team meeting where someone keeps a notebook of every big decision the team has already made. Today, yaawn's grill sessions walk in without that notebook. After this change, every grill session first checks the notebook, reminds you of decisions that are already settled, and — in design grills — adds new pages for decisions big enough to matter later.

#### How the pieces fit together

**A shared rulebook, written once.** A new file `.agents/yaawn-adr.md` becomes the single reference for everything ADR-related: how to find ADR files, how to read them, when to bring one up, which decisions are big enough to record, how to write a new one, and how to retire an old one without deleting it. All seven grill skills load this one file, so the rules exist in exactly one place.

**Grill sessions become ADR-aware.** Every grill skill — the six concept grills and the design grill — learns the same opening routine: figure out which domain the work belongs to, look for ADR files under `.yaawn/adr/<domain>/`, and read the relevant ones before the first question. If a question touches a topic an ADR already covers, the session surfaces that ADR instead of re-arguing a settled decision. If an answer contradicts an existing ADR, the session asks whether the old ADR should be superseded.

**Concept grills mark, design grills write.** The six concept grills never write ADRs. They only tag decisions that look ADR-worthy with an inline `[ADR]` marker in their results, so a later design grill or the plan pipeline can promote them. The design grill goes one step further: when a decision passes all three gates — hard to reverse, surprising without context, a real trade-off — the agent proposes writing an ADR and waits for your confirmation. On yes, it writes `.yaawn/adr/<domain>/yaawn-<number>-<title>.adr.md` in the standard MADR 4.x format. Superseding never edits an old ADR: the old file's status changes and both files link to each other.

**Silence when there is nothing to say.** If a repository keeps no ADRs, grill sessions behave exactly as today. The feature stays invisible — no mentions, no prompts.

**Same rules everywhere.** Everything above is mirrored into `packages/workflow/agents/`, the payload the published `@yaawn/workflow` package installs into consumer projects, so installed skills behave identically. The website's grill-skills section documents the new behaviour, and the project glossary gains the ADR term.

#### Flow at a glance

```mermaid
flowchart TD
    A[Grill session starts] --> B{ADR files in .yaawn/adr/domain?}
    B -- none --> C[Grill runs as today, ADRs stay invisible]
    B -- found --> D[Read relevant ADRs before round one]
    D --> E[Questions surface matching ADRs]
    E --> F{Answer contradicts an ADR?}
    F -- yes --> G[Ask: supersede the old ADR?]
    F -- no --> H[Grill continues]
    G --> H
    H --> I{Design grill: decision passes all three gates?}
    I -- yes, user confirms --> J[Write new ADR, link superseded one]
    I -- no --> K[Done]
```

#### What changes from today to the new state

- Today: grill sessions start with no memory of past decisions. New: they detect and read the project's ADRs before the first round and surface them when relevant.
- Today: a settled decision can be re-argued in every session. New: the session shows the ADR that settled it and asks before contradicting it.
- Today: significant decisions made during a design grill vanish with the session. New: decisions that pass the three gates are written to permanent ADR files, and concept grills tag candidates with `[ADR]` for later promotion.
- Today: ADR rules would need to live in every skill. New: one shared reference file holds all ADR logic; skills just load it.

#### How it is verified

Manual tests in a scratch repo: one run with ADRs present (detection, surfacing, superseding prompts, `[ADR]` marking, ADR writing), one run without ADRs (the feature stays invisible), and one run checking that decisions failing any gate produce no ADR while gated decisions produce ADRs only after confirmation.

### Questions

| #   | Questions                                                                                 | Owner          | Answer                             |
| --- | ----------------------------------------------------------------------------------------- | -------------- | ---------------------------------- |
| 1   | How does this story relate to existing issue #6 "Gated ADRs for lasting decisions"?       | Product Owner  | #88 subsumes #6; close #6 as duplicate |

### Design Decisions

| #   | Decision              | Choice                                                              | Rationale                                                                                          |
| --- | --------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy      | Ship directly (no flag)                                             | Change to skill definitions (markdown), no runtime switch-off; rollback means git revert           |
| 2   | Domain access         | Grill skills load shared `.agents/yaawn-adr.md` for all ADR logic   | Single source of truth; no duplication across 7 skills                                             |
| 3   | ADR storage           | `.yaawn/adr/<domain>/`                                              | Domain-scoped so only relevant ADRs load during a grill session                                    |
| 4   | ADR reference         | `.agents/yaawn-adr.md` with full ADR lifecycle sections             | Detection, reading, surfacing, gates, writing, superseding, candidate marking in one place         |
| 5   | ADR naming            | `yaawn-<number>-<title>.adr.md`                                     | Identifiable as yaawn-created for later reference                                                  |
| 6   | ADR format            | Standard MADR 4.x (title, status, context, decision, consequences)  | Proven minimal structure; respects MADR conventions                                                |
| 7   | ADR superseding       | Status field + two-way link                                         | Old ADR marked "Superseded by yaawn-<n>-<title>" with link; new ADR links back                    |
| 8   | ADR candidates        | Inline `[ADR]` marker in concept grill decisions                    | Lightweight; promoted to actual ADRs by design grills or plan pipeline                             |
| 9   | Domain detection      | Infer from plan/session/request/files; ask user if inference fails  | Most users don't know the domain upfront                                                           |
| 10  | ADR surfacing         | Keyword/topic matching with agent judgment                          | Agent reads ADR title/context and surfaces it when a question touches the same topic               |
| 11  | ADR gate judgment     | Agent proposes, user confirms                                       | Agent identifies decisions passing all three gates and asks before writing                         |
| 12  | Edge cases            | Fail silently, stay invisible                                       | No ADRs found → grill continues without mentioning ADRs; malformed ADRs skipped with log note      |
| 13  | Persona               | Both Product Owner and Developer                                    | Both run grills and benefit from ADR support                                                       |
| 14  | Goal                  | Grill sessions detect, read, and write ADRs when the repository keeps them | Prevents re-arguing settled decisions and preserves significant new ones                    |
| 15  | Benefit               | Settled architectural decisions constrain future work; significant new decisions are preserved permanently | Teams stop re-litigating settled topics and future developers know why decisions were made |
| 16  | Acceptance criteria   | Seven criteria covering detection, reading, surfacing, superseding, writing, no-ADR invisibility, and ADR immutability | Each criterion is testable and outcome-focused                                          |
| 17  | Value type            | Future Value + Efficiency Value                                     | Preserves architectural knowledge and saves time by avoiding re-arguing                            |
| 18  | ADR immutability      | Supersede, never edit existing ADRs                                 | Preserves decision history; links maintain traceability                                            |

### Files to Change

- `.agents/yaawn-adr.md`
- `.agents/yaawn-grilling.md`
- `.agents/skills/yaawn-grill-story/SKILL.md`
- `.agents/skills/yaawn-grill-design/SKILL.md`
- `.agents/skills/yaawn-grill-refactor/SKILL.md`
- `.agents/skills/yaawn-grill-spike/SKILL.md`
- `.agents/skills/yaawn-grill-bug-report/SKILL.md`
- `.agents/skills/yaawn-grill-prototype/SKILL.md`
- `.agents/skills/yaawn-grill-other/SKILL.md`
- `packages/workflow/agents/yaawn-adr.md`
- `packages/workflow/agents/yaawn-grilling.md`
- `packages/workflow/agents/skills/yaawn-grill-story/SKILL.md`
- `packages/workflow/agents/skills/yaawn-grill-design/SKILL.md`
- `packages/workflow/agents/skills/yaawn-grill-refactor/SKILL.md`
- `packages/workflow/agents/skills/yaawn-grill-spike/SKILL.md`
- `packages/workflow/agents/skills/yaawn-grill-bug-report/SKILL.md`
- `packages/workflow/agents/skills/yaawn-grill-prototype/SKILL.md`
- `packages/workflow/agents/skills/yaawn-grill-other/SKILL.md`
- `index.html`
- `.yaawn/yaawn-project-glossary.md`

### LLM Plan

1. **[Grill infrastructure]** Create `.agents/yaawn-adr.md` — shared ADR reference with sections for: ADR detection (finding `*.adr.md` files in `.yaawn/adr/<domain>/`), ADR reading (parsing MADR format), ADR surfacing (keyword/topic matching), ADR gates (hard to reverse, surprising without context, real trade-off), ADR writing (MADR 4.x template, `yaawn-<number>-<title>.adr.md` naming), ADR superseding (status field + two-way link), and ADR candidate marking (`[ADR]` inline marker)
2. **[Grill infrastructure]** Modify `.agents/yaawn-grilling.md` — add a one-line pointer instructing all grill sessions to load `.agents/yaawn-adr.md` and infer the domain from plan/session/request/files before the first round
3. **[Concept grill skills]** Modify all 6 concept grill skills (`yaawn-grill-story`, `yaawn-grill-refactor`, `yaawn-grill-spike`, `yaawn-grill-bug-report`, `yaawn-grill-prototype`, `yaawn-grill-other`) — load the ADR reference, infer the domain, detect and read ADRs from `.yaawn/adr/<domain>/` before the first round, surface relevant ADRs when a question touches a covered topic, ask whether an ADR is being superseded on contradiction, and mark ADR-worthy decisions with `[ADR]` in the `## Decisions` result section
4. **[Design grill skill]** Modify `yaawn-grill-design/SKILL.md` — load the ADR reference, infer the domain, detect and read ADRs, surface relevant ADRs, ask about superseding on contradiction, and write ADR files for decisions passing all three gates (agent proposes, user confirms) to `.yaawn/adr/<domain>/yaawn-<number>-<title>.adr.md` using the MADR 4.x template; handle superseding by marking the old ADR's status and adding two-way links
5. **[Published package]** Mirror all changes in `packages/workflow/agents/` — create `yaawn-adr.md`, update `yaawn-grilling.md`, and update all 7 grill skill `SKILL.md` files with identical content
6. **[Website]** Update `index.html` — document ADR detection, surfacing, and writing in grill sessions under the grill skills section
7. **[Project glossary]** Add ADR term to `.yaawn/yaawn-project-glossary.md` — "Architecture Decision Record: a permanent document capturing one significant architectural decision with its context, rationale, and consequences"
8. **[Verification]** Manual test with ADRs: create a test repo with `.yaawn/adr/<domain>/` containing ADR files, run each grill type, verify ADR detection before the first round, surfacing of relevant ADRs during questioning, superseding prompts on contradiction, `[ADR]` candidate marking in concept grills, and ADR file writing in design grills
9. **[Verification]** Manual test without ADRs: run a grill session in a repo without `.yaawn/adr/`, verify the feature stays invisible — no ADR mentions appear
10. **[Verification]** Manual test ADR gates: verify decisions failing any gate produce no ADR, and decisions passing all three gates produce ADRs only after user confirmation
