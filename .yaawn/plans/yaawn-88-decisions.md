# Decisions: #88 — Grill sessions detect, read, and write ADRs

## Decisions

- Persona: Both Product Owner and Developer — Both run grills and benefit from ADR support (from issue)
- Goal: Grill sessions detect, read, and write ADRs when the repository keeps them — Prevents re-arguing settled decisions and preserves significant new ones (from issue)
- Benefit: Settled architectural decisions constrain future work; significant new decisions are preserved permanently — Teams stop re-litigating settled topics and future developers know why decisions were made (from issue)
- Acceptance criteria: Seven criteria covering detection, reading, surfacing, superseding, writing, no-ADR invisibility, and ADR immutability — Each criterion is testable and outcome-focused (from issue)
- Value type: Future Value + Efficiency Value — Preserves architectural knowledge and saves time by avoiding re-arguing (from issue)
- Concept challenge: Passed all gates — problem is real and frequent — Need is re-arguing settled decisions; grill-time support is the right approach (from issue)
- Edge cases: Superseded ADRs are the main edge case in scope — Other edge cases (false positives, missing directory) are handled implicitly (from issue)
- Cost of ownership: Worth the permanent cost — Value of not re-arguing outweighs maintenance burden (from issue)
- Quick win: Reading + writing together — Both halves needed from day one (from issue)
- ADR file naming: `yaawn-<number>-<title>.adr.md` — Identifiable as yaawn-created for later reference (from issue)
- ADR format: Follow repo conventions, or MADR template when none exist — Respects existing conventions; MADR provides a proven minimal structure (from issue)
- ADR immutability: Supersede, never edit existing ADRs — Preserves decision history; links maintain traceability (from issue)

## Questions

- How does this story relate to existing issue #6 "Gated ADRs for lasting decisions"? — owner: Product Owner (from issue) — answer: #88 subsumes #6; close #6 as duplicate

## Decisions

- ADR support location: Shared reference file `.agents/yaawn-adr.md` loaded by all grill skills — single source of truth, no duplication across 7 skills
- ADR storage location: `.yaawn/adr/<domain>/` — domain-scoped so only relevant ADRs load during a grill session
- ADR naming pattern: `*.adr.md` only — simple, consistent suffix

## Decisions

- Existing repo ADRs: Only detect ADRs in `.yaawn/adr/<domain>/` — yaawn manages its own ADRs; repo ADRs are the repo's business
- ADR surfacing: Keyword/topic matching — agent reads ADR title/context and surfaces it when a grill question touches the same topic, using judgment

## Facts: Reference (mattpocock/skills)

- grill-with-docs delegates to "grilling" + "domain-modeling" skills
- domain-modeling uses GLOSSARY-MAP.md at repo root to detect multiple contexts; each context has its own docs/adr/
- ADR gates: hard to reverse + surprising without context + real trade-off
- ADRs created lazily — only when first needed
- ADR format reference: ADR-FORMAT.md (not fetched)
<!-- end Reference -->

## Decisions

- Domain detection: Ask the user at grill session start which domain(s) the issue touches — explicit, works standalone and under create-plan; mirrors mattpocock's GLOSSARY-MAP approach but simpler (superseded)

## Decisions

- ADR writing location: `.yaawn/adr/<domain>/yaawn-<number>-<title>.adr.md` with MADR template (title, status, context, decision, consequences)
- ADR superseding: Status field + two-way link — old ADR's status changes to "Superseded by yaawn-<n>-<title>" with link; new ADR links back with "Supersedes yaawn-<n>-<title>"
- ADR candidates (concept grills): Inline `[ADR]` marker in the existing `## Decisions` section of the result

## Decisions

- Domain boundaries: Grill skills own ADR reading, surfacing, candidate marking, and writing. Shared `.agents/yaawn-adr.md` defines format, gates, and conventions. `.agents/yaawn-grilling.md` gets a one-line pointer. Plan pipeline skills are ADR-aware only through the grill skills they invoke.
- Rollout strategy: Ship directly (no flag) — change to skill definitions (markdown), no runtime switch-off; rollback means git revert
- Seam exploration: n/a — ship directly uses no flag
- Edge cases: Fail silently, stay invisible — if no ADRs found (empty dir, missing domain, malformed files), grill continues without mentioning ADRs; malformed ADRs skipped with note in decision log

## Decisions

- Verification: Manual test scenarios — each criterion verified by running a grill session in a test repo with known ADR files; test scenarios documented in plan steps, no automated tests for markdown skills
- ADR reference file: Full ADR lifecycle — `.agents/yaawn-adr.md` contains sections for detection, reading, surfacing, ADR gates, writing (MADR template + naming), superseding, and candidate marking
- Issue #6 relationship: Resolved — #88 subsumes #6; grill-time ADR support covers what #6 wanted; close #6 as duplicate
- Domain exploration: n/a — skills-only repo; bounded contexts already mapped (grill skills, shared methodology, plan pipeline, published package)

## Decisions

- Domain detection timing: Infer from plan/session/request/files-to-be-changed first; ask the user only if inference fails — most users don't know the domain upfront
- ADR gate judgment: Agent identifies decisions passing all three gates and asks user to confirm before writing the ADR — agent proposes, user decides
- MADR template: Standard MADR 4.x — # Title, ## Status, ## Context, ## Decision, ## Consequences (positive, negative, neutral)

## Decisions

- Website update: `index.html` — AGENTS.md requires website sync when the user-facing concept of a skill changes; grill sessions now detect, read, surface, and write ADRs
- Project glossary: Add ADR term to `.yaawn/yaawn-project-glossary.md` — new project term introduced by this feature
