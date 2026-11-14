# Progress: #130 — Move the feature flag decision from create-plan to prepare-plan

## Steps

- [x] Step 1 — prepare-plan SKILL.md: new `## Rollout flag` + `### Cleanup follow-up` sections, wired into Writer path steps 2–3 and Story path step 5 (payload copy only; `.yaawn/` twin left for Step 5's sync)
  - Decision is passed to the writer as an extra `- Rollout flag: flag: yes|no — <reason>` line in `## Decisions`; kept decision passes nothing, changed decision tells the writer to replace the row in place (writer otherwise appends rows on existing issues)
  - Not reused `yaawn-split-story/scripts/create-issue.ts` for the follow-up: it rejects the original as `--depends-on` and posts a "Split from" comment. Used `gh issue create --body-file` + `addBlockedBy` GraphQL mutation via `-f` variables instead
  - Follow-up has fixed title "Remove the feature flag of #N"; on flag yes→no it is found via #N's GraphQL `blocking` connection (no extra write to record its number), commented via `--body-file`, then closed
  - Malformed recorded row (choice not `flag: yes`/`flag: no`) → asked fresh in prepare-plan
  - Security: issue numbers digits-only from `gh` output; no user text interpolated into shell — fixed texts only, bodies/comments via `--body-file`
- [x] Step 2 — create-plan SKILL.md: new `### Rollout flag` subsection under step 2 (yes → ask BbA+flag vs flag-only, seam exploration runs; no/missing → ship directly with reason; malformed → re-ask once; codebase contradiction → PO-owned open question); Rollout strategy no longer must-ask; description, step-1 seeding, and seam-exploration trigger reworded (payload copy only)
  - Subsection placed after the grill-ending paragraph, before `### Prototypes`, so step 2's grill flow stays intact
  - Missing-row reason fixed text: "no feature flag decision recorded in /yaawn-prepare-plan"; contradiction → plan by the recorded decision, never re-decide
  - Security: prompt text only, no new shell commands; malformed row never guessed (secure default: ask)
- [x] Step 3 — create-plan references aligned: design-topics Rollout strategy conditional on `Rollout flag` row (Domain boundaries stays must-ask), decision-log seeds the row as settled input, exploration seam runs iff `flag: yes`, plan-template fills `Rollout strategy` from the recorded decision, plan-review adds conditional-rollout self-check (payload copies only)
  - design-topics lists the same five cases as SKILL.md `### Rollout flag` (yes/no/missing/malformed/contradiction) with identical missing-row reason text; table of three options kept, `flag: yes` presents only the two flag rows
  - plan-template: the `(from issue)` `Rollout flag` decision gets no separate Design Decisions row — the `Rollout strategy` row carries it
  - decision-log: malformed row logged as found, never corrected; step 2 re-asks
  - Security: prompt text only, no new shell commands; malformed row never guessed (secure default: ask)
- [x] Step 4 — glossary: `Rollout strategy`, `Seam`, `Branch by abstraction`, `Feature flag`, `Decision log` reworded — flag decided in `/yaawn-prepare-plan` as the issue's `Rollout flag` row, consumed by `/yaawn-create-plan` (payload copy only)
  - `Rollout strategy` and `Feature flag` skill columns now list `yaawn-prepare-plan`, `yaawn-create-plan`; no new `Rollout flag` glossary entry (out of step scope) — the term is explained inside `Rollout strategy`
  - Edited cells not re-padded to the table's column width (no formatter run per run rules)
  - Security: prompt text only, no shell commands added
- [x] Step 5 — `npm run sync:self` mirrored the payload into `.yaawn/`; exactly the 8 twins of Steps 1–4 changed, no `.yaawn/` file edited by hand
  - Checked before running: the script skips team state (`adr`, `plans`, `roles`, `metrics`, settings) and no other `.yaawn/` payload file had uncommitted changes to overwrite
  - Last step: every AC-1…AC-8 already has an `AC-<n>:` manual check (plan has a `No tests` row); drift check left to `npm test` in `/yaawn-verify-executed-plan`
  - Security: local file copy only, no new code or shell input
- [x] Fix 1 — Cleanup-follow-up command and instruction disagree on project assignment — `gh issue create` step now adds one quoted `--project` per template `projects` entry (none when empty); names with shell metacharacters are skipped and reported (secure default); applied to both SKILL.md copies

## AC → tests

- n/a — Prompt-text change in payload skill files — no unit under test; twin-copy drift is guarded by the existing `scripts/sync-self.test.ts` in `npm test`

## Manual checks (for the human, after the run)

- manual ui test — no UI changed (prompt text in payload skill files only); confirm it does not apply
- AC-1: in a `/yaawn-prepare-plan` run on a non-spike item, the approve step asks "Does this change need a feature flag?" with both cost lines
- AC-2: the answer and reason land as a `Rollout flag` row in the issue's `### Design Decisions` table
- AC-3: a `/yaawn-create-plan` run on an issue with a `Rollout flag` row never asks the flag question again
- AC-4: with `flag: yes`, planning asks only branch-by-abstraction + flag vs flag-only
- AC-5: with `flag: no`, the plan ships directly
- AC-6: with no `Rollout flag` row, planning does not ask and records ship directly with that reason
- AC-7: a re-prepare shows the recorded row and keeps it unless changed explicitly
- AC-8: when the recorded decision contradicts the codebase, planning records an open question owned by the PO
