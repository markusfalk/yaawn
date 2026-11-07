# Decisions: #98 — Update decision records in place when a decision is reversed, instead of superseding

## Decisions

- Persona: Developer — The context cost is paid by whoever runs the sessions, not by the listed Product Owner role (from issue)
- Benefit: Flat context cost per topic — The need is lean context, not the update mechanism itself (from issue)
- Reversal handling: Update the existing record in place — One record per decision — no status bookkeeping; chosen over skipping history-marked records and over summarizing (from issue)
- Updated record: Fresh date and accepted status — The record reads as the current decision (from issue)
- History: Earlier wording recoverable from version history — Old citations pointing at changed content are accepted; version control is the source of truth (from issue)
- Scope: Convention for future reversals only — Existing stacked records stay as they are (from issue)
- Value type: Efficiency — Saves time and tokens in every future session (from issue)

## Questions
## Facts: Domain

Bounded contexts this change touches:

1. Root payload `.agents/` (owner: repo root) — skills + shared docs agents read. ADR convention lives in `.agents/yaawn-adr.md`: line 30 (only `accepted` constrains; `superseded by …` is history), lines 96-99 ("ADRs are immutable — supersede, never edit"; only /yaawn-grill-design supersedes, edits only old `status` line). Referenced by `.agents/yaawn-grilling.md:17`, all 7 grill SKILL.md files (load it, "ask whether to supersede"), and `.agents/skills/yaawn-grill-design/SKILL.md:43` (only ADR writer/superseder; writes `.yaawn/adr/<domain>/yaawn-<n>-<title>.adr.md`, never overwrites).
2. Published mirror `packages/workflow/agents/` — byte-identical copy of every file above; AGENTS.md dual-copy rule: edit both trees and verify with `diff -r`. Shipped via npm `files: ["agents/", ...]` in `packages/workflow/package.json`.
3. Installer `packages/workflow/` — `config/install-tasks.json` maps source `agents` -> target `.agents`; sync engine in `cli/src/sync/{plan,install,apply,uninstall}.ts` copies the payload verbatim into consumer projects on `npx @yaawn/workflow` install/update. Installer owns only `.yaawn` settings (`cli/src/config/agents.ts`, PROJECT_DIR=".yaawn"); it never creates or reads `.yaawn/adr/` (no adr refs in cli/src) — ADRs are created by /yaawn-grill-design (index.html:1800). Changed yaawn-adr.md reaches consumers only via publish + reinstall; no installer code change needed.
4. Website `index.html` (repo root) — documents ADR behavior at lines 289, 826/838, 1073, 1314-1328 (yaawn-adr.md cell: "ask whether to supersede it"), 1796-1800 (tree: `adr/` created by /yaawn-grill-design), 1956-1958 (changelog). AGENTS.md website-sync rule applies in /yaawn-create-plan: the user-facing supersede concept changes, so index.html belongs in Files to Change.
5. `.yaawn/adr/<domain>/` — runtime decision records (gitignored plans dir is separate). Domains present: `installer/yaawn-0001-terminal-input-only-from-interactive-installer.adr.md` (accepted 2026-10-29) and `website/yaawn-0001-changelog-shows-only-latest-release-expanded.adr.md` (accepted 2026-10-31). Neither constrains reversal handling; no ADR governs the ADR lifecycle — that convention lives only in yaawn-adr.md. Issue decision #6 scopes the change to future reversals; existing ADR files stay untouched.

"supersed" mentions (grep, excluding node_modules and .yaawn/plans): ADR-related — `.agents/yaawn-adr.md` (lines 3,7,30,36,96,99), 7 grill SKILL.md files, `index.html:1325`, and all mirror copies under `packages/workflow/agents/`. Non-ADR use — `.agents/skills/yaawn-create-plan/SKILL.md:121,221`: the `(superseded)` marker in the plan decision log, a different mechanism, out of scope.

Candidate Files to Change: `.agents/yaawn-adr.md`, `.agents/yaawn-grilling.md`, `.agents/skills/yaawn-grill-design/SKILL.md`, the 6 concept-grill SKILL.md files, their 9 mirrors under `packages/workflow/agents/`, and `index.html`. Not the installer CLI, not existing `.yaawn/adr/**` files.
<!-- end Domain -->

## Decisions

- Domain ownership: root `.agents/` payload and its mirror `packages/workflow/agents/` owned by the workflow payload; `index.html` owned by the website context; every `.agents/` edit mirrored to `packages/workflow/agents/` in the same change and verified with `diff -r` per AGENTS.md dual-copy rule — one change, both trees plus the website
- Rollout strategy: Ship directly (no flag) — docs/convention change with no runtime switch-off; rollback means a git revert, recorded as the reason in the Rollout strategy row
- Scope: ADRs only — reversal updates in place apply to ADR records in `.yaawn/adr/`; the plan decision-log `(superseded)` marker in yaawn-create-plan (SKILL.md:121,221) is a different mechanism and stays append-only
- Seam exploration: n/a — rollout strategy (ship directly) uses no flag
- Security: n/a — docs-only convention change; no endpoints, input handling, or trust boundaries touched (OWASP lens scanned, nothing to mitigate)

## Questions

## Decisions

- Terminology: "reverse / update in place" replaces "supersede" in the ADR convention docs — e.g. section "Reversing" instead of "Superseding", "ask whether to reverse" in the grill skills (matches the issue title)
- Status vocabulary: `superseded by …` leaves the vocabulary — reversals create no status; earlier wording is recoverable from git version history. `accepted` stays the only constraining status; `proposed`/`deprecated` stay as-is
- File set: all 19 files (superseded) — `.agents/yaawn-adr.md`, `.agents/yaawn-grilling.md`, the 7 grill SKILL.md files, their 9 mirrors under `packages/workflow/agents/`, and `index.html`; no installer code, no existing `.yaawn/adr/` files, yaawn-create-plan SKILL.md untouched (decision-log marker out of scope)

## Questions

## Decisions

- Reversal procedure: "Reversing" replaces "Superseding" in yaawn-adr.md — on reversal, /yaawn-grill-design edits the existing ADR in place after user confirmation: fresh date, status `accepted`, same file and number, exactly one record per topic; earlier wording recoverable from git. The never-overwrite/next-number rule stays but applies only to new topics, not reversals
- Verification: grep + diff steps in the LLM Plan — grep both trees for remaining ADR-"supersede" wording (expect zero), run the AGENTS.md `diff -r` sync checks between `.agents/` and `packages/workflow/agents/`, confirm `index.html` no longer instructs superseding; no automated docs test added
- File set: 17 files — `.agents/yaawn-adr.md`, the 7 grill SKILL.md files, their 8 mirrors under `packages/workflow/agents/`, and `index.html` (re-verified: yaawn-grilling.md contains no "supersede" wording — grep rc=1 — and yaawn-create-plan SKILL.md's `(superseded)` marker is the decision log, out of scope; no installer code, no existing `.yaawn/adr/` files)

## Questions

## Decisions

- Concurrent reversals: two sessions reversing the same ADR produce a git merge conflict on one file, resolved by hand at merge; earlier wording always stays in git history — no extra convention needed (bulk)
- Glossary: `.yaawn/yaawn-project-glossary.md` ADR entry ("a permanent document…") stays unchanged — the record stays permanent, only its wording updates in place (bulk)
- Approach: no new files, abstractions, or mechanisms — in-place edits within the existing docs structure, mirrored per the dual-copy rule (bulk)
- Data flow and interfaces: n/a — docs-only change; the interface is markdown text read by agents and humans, no code callers to break (bulk)
- Failure and edge cases: malformed-ADR skip rule in yaawn-adr.md unchanged; only real edge case is the concurrent reversal above (bulk)
- Domain exploration: ran — `## Facts: Domain` brief present above with end marker

## Questions

## Decisions

- Files to Change (verbatim, 17 paths): `.agents/yaawn-adr.md`, `.agents/skills/yaawn-grill-design/SKILL.md`, `.agents/skills/yaawn-grill-story/SKILL.md`, `.agents/skills/yaawn-grill-refactor/SKILL.md`, `.agents/skills/yaawn-grill-spike/SKILL.md`, `.agents/skills/yaawn-grill-bug-report/SKILL.md`, `.agents/skills/yaawn-grill-prototype/SKILL.md`, `.agents/skills/yaawn-grill-other/SKILL.md`, `packages/workflow/agents/yaawn-adr.md`, `packages/workflow/agents/skills/yaawn-grill-design/SKILL.md`, `packages/workflow/agents/skills/yaawn-grill-story/SKILL.md`, `packages/workflow/agents/skills/yaawn-grill-refactor/SKILL.md`, `packages/workflow/agents/skills/yaawn-grill-spike/SKILL.md`, `packages/workflow/agents/skills/yaawn-grill-bug-report/SKILL.md`, `packages/workflow/agents/skills/yaawn-grill-prototype/SKILL.md`, `packages/workflow/agents/skills/yaawn-grill-other/SKILL.md`, `index.html`

## Questions
