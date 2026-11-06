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
- `packages/workflow/README.md`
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
