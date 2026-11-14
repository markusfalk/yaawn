# Decisions: #130 — Move the feature flag decision from create-plan to prepare-plan

## Decisions

- Persona: Product Owner — The PO owns the shipping/rollback decision and prepare-plan is their session (from issue)
- Goal: Decide in the prepare-plan session whether each change ships behind a feature flag or ships directly — The rollback decision belongs to the session the PO owns (from issue)
- Benefit: The PO decides even when absent from the planning meeting — Avoids rollout surprises where rollback meant a revert (from issue)
- Scope: Asked for every work item type except spikes (story, refactor, bug report, prototype, other change) — Every shipped change needs a rollback decision; spikes don't ship (from issue)
- Flag semantics: "flag: yes" settles the flag axis — planning picks between branch-by-abstraction + flag and flag-only; "flag: no" means ship directly — A feature flag does not require branch by abstraction; both flag-based rollouts honor the PO's yes (from issue)
- Legacy issues: No recorded decision means ship directly, recorded as the reason; planning never asks the flag question — No backwards compatibility; older issues are ignored (from issue)
- Re-prepare: Keep the recorded decision unless changed explicitly — A settled decision stays settled (from issue)
- Codebase contradiction: Record an open question owned by the PO — Planning must not silently re-decide the rollout (from issue)
- Value type: Efficiency — Avoids rework and rollout surprises (from issue)
- Cost: One extra question per prepare-plan session, permanently — Accepted as the price for PO-owned rollback decisions (from issue)

## Questions

- Which skill files, references, and glossary entries (including the packaged twin copies) must change to implement this — owner: /yaawn-grill-design (from issue)
- Exact plain-language wording of the flag question and the cost of each answer in the prepare-plan session — owner: /yaawn-grill-design (from issue)

## Decisions

- Flag decision recording: `Rollout flag` row in the issue's `### Design Decisions` table (Choice `flag: yes` / `flag: no`, Rationale = the PO's reason) — create-plan's existing `(from issue)` seeding already parses that table, so planning reads it without re-asking
- Flag question placement: asked at the approve step of both the writer path and the story path in prepare-plan; the answer is passed to the writer's step-3 save as an extra Design Decisions row, landing in the same `gh` write; skipped for spikes (spike template has no tables)
- Re-prepare mechanics: show the recorded `Rollout flag` row and ask keep or change — kept unless changed explicitly
- Flag question wording: "Does this change need a feature flag?" with answers `flag: yes` / `flag: no` and the acceptance criterion's cost lines — flag: switchable off at runtime, needs a follow-up cleanup; no flag: rollback means a revert

## Questions

- Exact plain-language wording of the flag question and the cost of each answer in the prepare-plan session — owner: /yaawn-grill-design (from issue) — answer: "Does this change need a feature flag?" plus the AC cost lines (resolved in grill)

## Decisions

- Rollout strategy: Ship directly (no flag) — no feature-flag mechanism exists in this repo (precedent #120, #122, #124, #126, #127); the change is prompt text in the payload skill files with no runtime to switch off, so no switch-off is needed; rollback is a revert (or reinstalling the previous package version); reason recorded in the plan's Rollout strategy row
- Seam exploration: n/a — ship directly uses no flag
## Facts: Domain

- Rollout/flag must-ask lives in create-plan: `.yaawn/skills/yaawn-create-plan/SKILL.md:72` makes "Rollout strategy" (with "Domain boundaries") a must-ask topic from `references/design-topics.md:15` (3-option table lines 21-23: branch-by-abstraction+flag / flag-only / ship directly; log format line 25; paths lines 27-56; flag rules 58+); SKILL.md:3,29,74,76,93 also mention rollout/flag.
- Other create-plan references: `references/decision-log.md:11` (record rollout strategy + seam + flag key under `## Decisions`); `references/plan-template.md:14,20-21,39,43` (flag-provider question row, `Rollout strategy` row always first, `(from issue)` decision fills the fixed row); `references/plan-review.md:9-10,15`; `references/exploration.md:3,8,15` (seam exploration runs iff strategy uses a flag); `references/resume.md` has no rollout/flag mention.
- Issue→log consumption: `references/decision-log.md` "Settled in the issue" — create-plan step 1 parses the issue's `### Design Decisions`/`### Questions` tables and seeds the log as `- <Decision>: <Choice> — <Rationale> (from issue)`; SKILL.md:74 says a settled rollout strategy with a flag still triggers seam exploration, never re-asked.
- Writer save path: `.yaawn/yaawn-issue-writing.md` "Saving the issue" (lines 11-39) builds the body in a `mktemp` file and saves with one `gh issue create/edit --body-file`; "Decisions and open questions" (lines 41-49): prepare-plan passes the grill's `## Decisions`/`## Questions`, the writer fills the issue's `### Design Decisions`/`### Questions` tables in the same body file and same single gh write (rows numbered from 1, continued on existing issues, `|` escaped). Writer skills step 7: yaawn-write-user-story/SKILL.md:133, yaawn-write-refactor:57, yaawn-write-bug-report:50, yaawn-write-prototype:57, yaawn-write-other:54 all say "together with the decisions and open questions `/yaawn-prepare-plan` passes from the grill"; yaawn-write-spike:57 — spike template has no tables, decisions not saved. prepare-plan SKILL.md step 5 passes the grill sections as-is into the writer's save.
- Other skills touching rollout/flag: `yaawn-implement-plan/assets/session-prompt.md:48-51` reads the issue "Design Decisions" `Rollout strategy` row and stops if absent; `yaawn-save-plan/SKILL.md:49,53` (flag-provider open question) + `scripts/plan-body.test.ts:83,283,296` fixtures; `.yaawn/lib/yaawn-markdown.test.ts:194,203` (openQuestions flag fixture); `yaawn-grill-design/references/design-checklist.md:29` `## Rollout` (switch-off/rollback + migration; create-plan step 2 says design-topics' Rollout strategy answers the switch-off part). yaawn-verify-executed-plan, yaawn-extract-learnings, yaawn-split-story: no rollout/flag references (only unrelated CLI `--flags`).
- Glossary: `packages/workflow/agents/yaawn-glossary.md:121-124,126` = `.yaawn/yaawn-glossary.md` — terms **Rollout strategy** (121, "chosen by the user in `/yaawn-create-plan`"), **Seam** (122), **Branch by abstraction** (123), **Feature flag** (124), **Decision log** (126, seam exploration when rollout strategy uses a flag); all sourced `yaawn-create-plan`.
- Issue templates: `.github/ISSUE_TEMPLATE/` and `packages/workflow/github/ISSUE_TEMPLATE/` (6 `yaawn-*` files each) contain no rollout/flag text; they carry the `### Design Decisions`/`### Questions` placeholders (e.g. yaawn-story.md:42) that writer skills fill.
- Twin copies: `scripts/sync-self.mjs` mirrors every top-level entry of `packages/workflow/agents/` into `.yaawn/` (team state adr/, plans/, roles/, metrics/, yaawn-settings.json, .gitignore protected); `package.json` script `sync:self` = `node scripts/sync-self.mjs`; `scripts/sync-self.test.ts` asserts `findDrift(payloadDir, selfDir)` is empty (byte-identical) — verified today: glossary and yaawn-create-plan dirs diff-identical. `packages/workflow/yaawn/yaawn-project-glossary.md` is a separate hand-curated copy (differs from `.yaawn/yaawn-project-glossary.md`, not covered by sync-self) with no rollout/flag terms.
- Tests: only `scripts/sync-self.test.ts` asserts skill-file/glossary content (byte-identity); `packages/workflow/issue-templates.test.ts` asserts both template dirs have no Definition-of-Done heading; `yaawn-save-plan/scripts/plan-body.test.ts` and `.yaawn/lib/yaawn-markdown.test.ts` use `Rollout strategy`/flag-question rows only as parse fixtures. `npm test` = vitest over packages/workflow/agents, cli, issue-templates, scripts/sync-self.
- Precedent (workflow-tooling changes): `.yaawn/plans/yaawn-120-plan.md:15`, `yaawn-122-plan.md:12`, `yaawn-124-plan.md:11`, `yaawn-126-llm-plan.md:66`, `yaawn-127-plan.md:11` all record `Rollout strategy | Ship directly (no flag)` with reason "no feature-flag mechanism exists in this repo … rollback is a revert".
<!-- end Domain -->

## Decisions

- Domain boundaries: payload skills own the change — prepare-plan SKILL.md owns asking/recording, create-plan SKILL.md + its references own consuming; the cross-skill contract is the `Rollout flag` row in the issue's `### Design Decisions` table, written through the existing writer-save fill (yaawn-issue-writing.md "Decisions and open questions") in the same gh write and read by create-plan's existing `(from issue)` seeding; no writer-skill, save-plan, or implement-plan changes; glossary rewording stays in the payload glossary
- ADR for flag semantics: No ADR — user declined writing yaawn-0002; the flag-semantics decision stays as the issue's [ADR]-marked design decision row only

## Decisions

- Files to change: packages/workflow/agents/skills/yaawn-prepare-plan/SKILL.md; packages/workflow/agents/skills/yaawn-create-plan/SKILL.md; packages/workflow/agents/skills/yaawn-create-plan/references/design-topics.md; .../references/decision-log.md; .../references/exploration.md; .../references/plan-template.md; .../references/plan-review.md; packages/workflow/agents/yaawn-glossary.md — the .yaawn/ twins are generated by npm run sync:self, never edited by hand (resolves open question 1)
- Edge cases in create-plan: absent `Rollout flag` row (legacy issue) → ship directly with that reason recorded; malformed row → planning re-asks the user in-session instead of guessing; resumed session whose log predates the row does not re-ask; recorded decision contradicting the codebase → open question owned by the PO (from issue)
- Verification: no new tests — prompt-text change in payload skill files; twin-copy drift is guarded by the existing scripts/sync-self.test.ts in npm test; the acceptance criteria are proven by manual /yaawn-prepare-plan and /yaawn-create-plan session runs (manual checks); the plan gets a No tests row

## Questions

- Which skill files, references, and glossary entries (including the packaged twin copies) must change to implement this — owner: /yaawn-grill-design (from issue) — answer: the 8 payload files listed in the Files to change decision above; .yaawn/ twins via npm run sync:self (resolved in grill)

## Decisions

- Split slices: each slice issue is asked the flag question fresh in its own prepare-plan session — slices are created from the bare template and carry no `Rollout flag` row; no inheritance machinery, no split-story change; each work item gets its own rollback decision

## Decisions

- Security (A05): the `Rollout flag` row is parsed as data only — cells are never interpolated into shell commands (the writer save uses `gh --body-file` and escapes `|` as `\|` in table cells), so issue-body text cannot steer planning or the shell — prompt-injection and command-injection resistance
- Grill frontier empty: scope, approach, data flow, domain, failure/edge cases, rollout, and verification all resolved; both issue questions answered; plan file is written in this same turn

## Decisions

- Files to change (verbatim paths): `packages/workflow/agents/skills/yaawn-prepare-plan/SKILL.md`, `packages/workflow/agents/skills/yaawn-create-plan/SKILL.md`, `packages/workflow/agents/skills/yaawn-create-plan/references/design-topics.md`, `packages/workflow/agents/skills/yaawn-create-plan/references/decision-log.md`, `packages/workflow/agents/skills/yaawn-create-plan/references/exploration.md`, `packages/workflow/agents/skills/yaawn-create-plan/references/plan-template.md`, `packages/workflow/agents/skills/yaawn-create-plan/references/plan-review.md`, `packages/workflow/agents/yaawn-glossary.md`

## Decisions

- Change request (user, after plan review): when the recorded flag decision is `flag: yes`, a follow-up refactor issue must actually be created (flag + old-path removal) — grilling owner/timing, flag-key reference, yes→no handling, and linking before updating the plan

## Decisions

- Follow-up owner/timing: when prepare-plan records `flag: yes`, prepare-plan itself creates the follow-up refactor issue in the same session, right after the work item is saved — `gh issue create --body-file` from the refactor template (label `Yaawn: Refactor`), goal "remove the feature flag and the old path once #N is rolled out"; every work item type except spikes — the session that owns the rollback decision owns its cleanup
- Flag-key reference: the follow-up body references the flag key named in #N's plan — the key does not exist at prepare time, so no cross-issue edit and no fixed key convention
- Re-prepare yes→no: if a re-prepare changes `flag: yes` to `flag: no`, prepare-plan closes the follow-up issue with an explanatory comment (issues are never deleted)
- Linking: the follow-up is marked blocked by #N with a native GitHub blocking link (precedent #127, same mechanism split-story's create-issue.ts uses) plus a body reference — it only becomes ready once #N closes
- Files to change unchanged: the follow-up creation is prompt text in prepare-plan SKILL.md; no new file, no template change (the refactor template is reused as-is)
