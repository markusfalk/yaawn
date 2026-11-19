### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | How are the two agent-payload copies kept in sync for the rename (regenerate vs edit both, per package ADR yaawn-0001)? | /yaawn-grill-design | Edit `packages/workflow/agents/` only, then `npm run sync:self` regenerates `.yaawn/` (syncPayload rmSync+cpSync per payload entry, so renamed skill folders replace the old ones); drift guarded by the sync-self test in `npm test` |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Rollout strategy | Ship directly (no flag) | A rename is trivially revertable; flagging adds no safety (flag: no row recorded by /yaawn-prepare-plan); rollback is a git revert |
| 2   | Domain access | Payload edited only in `packages/workflow/agents/`, `.yaawn/` regenerated via `npm run sync:self` (sync-self public API); hand-mirrored pairs (`packages/workflow/yaawn/`, `packages/workflow/github/ISSUE_TEMPLATE/` vs `.yaawn/` and `.github/ISSUE_TEMPLATE/`) edited by hand in both places | Package ADR yaawn-0001; installer discovers skills by glob, so no installer code changes |
| 3   | Step names | yaawn-refine, yaawn-design, yaawn-document, yaawn-implement, yaawn-verify replace yaawn-prepare-plan, yaawn-create-plan, yaawn-save-plan, yaawn-implement-plan, yaawn-verify-executed-plan | All five in one change (from issue) |
| 4   | Old names | Hard rename — no aliases, no special old-name error | Consistent with installer ADR yaawn-0003: no backwards compatibility until 1.0.0 (from issue) |
| 5   | ADR scope | All four accepted ADRs that name old commands are reworded in place (workflow/yaawn-0001 neutrally, naming no command); filenames and numbers unchanged | Acceptance criterion: no living surface may instruct running an old name; AGENTS.md links the ADR by filename (from issue, extended in grill) |
| 6   | Metrics labels | RUN_STEPS renamed to refine/design/document/implement/verify (log-reader.ts, names.ts, messages.ts, wizard.json values, CLI tests); the 9 existing `.yaawn/metrics/runs/` logs with old step values are migrated in place (prepare→refine, create→design, save→document); log-reader accepts only the new labels afterward | jsonl logs are not in the issue's history exception; migration is reversible via git |
| 7   | Phrasing | `the yaawn pipeline` in living user-facing prose; glossary term Plan pipeline → Yaawn pipeline; `plan` stays only for the plan artifact (Implementation Plan section, .yaawn/plans/, plan-document references) | The word plan stays only for the plan artifact itself (from issue) |
| 8   | History | .yaawn/plans/, research notes, and past issue comments keep the old names | They are point-in-time records (from issue) |
| 9   | Surfaces | Every living surface in Files to Change: five skill folders + frontmatter (both payload copies), all SKILL.md descriptions, glossary, instructions, personas, lib strings, metrics README pair, issue-template pairs, wizard.json, CLI metrics code+tests, website, root READMEs, four ADRs | No living surface may instruct running an old name (from issue) |
| 10  | Verification | One-off grep gate over living surfaces + `npm test` + `npm run typecheck` + `npm run lint` | Old names may remain only under .yaawn/plans/, research/, and in past issue comments |

### Files to Change

- `.github/ISSUE_TEMPLATE/yaawn-bug-report.md`
- `.github/ISSUE_TEMPLATE/yaawn-other.md`
- `.github/ISSUE_TEMPLATE/yaawn-prototype.md`
- `.github/ISSUE_TEMPLATE/yaawn-refactor.md`
- `.github/ISSUE_TEMPLATE/yaawn-story.md`
- `.yaawn/adr/git/yaawn-0001-issue-worktrees-live-inside-the-project.adr.md`
- `.yaawn/adr/package/yaawn-0001-agent-payload-is-maintained-in-two-copies.adr.md`
- `.yaawn/adr/website/yaawn-0002-create-plan-keeps-the-website-in-sync.adr.md`
- `.yaawn/adr/workflow/yaawn-0001-the-plan-skill-is-the-only-contact-point.adr.md`
- `.yaawn/instructions/yaawn-personas.instructions.md`
- `.yaawn/lib/yaawn-labels.ts`
- `.yaawn/lib/yaawn-markdown.ts`
- `.yaawn/lib/yaawn-worktrees.ts`
- `.yaawn/metrics/README.md`
- `.yaawn/metrics/runs/yaawn-120.jsonl`
- `.yaawn/metrics/runs/yaawn-122.jsonl`
- `.yaawn/metrics/runs/yaawn-124.jsonl`
- `.yaawn/metrics/runs/yaawn-127.jsonl`
- `.yaawn/metrics/runs/yaawn-130.jsonl`
- `.yaawn/metrics/runs/yaawn-131.jsonl`
- `.yaawn/metrics/runs/yaawn-134.jsonl`
- `.yaawn/metrics/runs/yaawn-136.jsonl`
- `.yaawn/metrics/runs/yaawn-137.jsonl`
- `.yaawn/personas/yaawn-developer.md`
- `.yaawn/skills/yaawn-create-plan/`
- `.yaawn/skills/yaawn-extract-learnings/SKILL.md`
- `.yaawn/skills/yaawn-grill-bug-report/SKILL.md`
- `.yaawn/skills/yaawn-grill-design/SKILL.md`
- `.yaawn/skills/yaawn-grill-other/SKILL.md`
- `.yaawn/skills/yaawn-grill-prototype/SKILL.md`
- `.yaawn/skills/yaawn-grill-refactor/SKILL.md`
- `.yaawn/skills/yaawn-grill-spike/SKILL.md`
- `.yaawn/skills/yaawn-grill-story/references/concept-challenge.md`
- `.yaawn/skills/yaawn-grill-story/SKILL.md`
- `.yaawn/skills/yaawn-implement-plan/`
- `.yaawn/skills/yaawn-owasp-security/SKILL.md`
- `.yaawn/skills/yaawn-prepare-plan/`
- `.yaawn/skills/yaawn-save-plan/`
- `.yaawn/skills/yaawn-split-story/SKILL.md`
- `.yaawn/skills/yaawn-verify-executed-plan/`
- `.yaawn/skills/yaawn-write-bug-report/SKILL.md`
- `.yaawn/skills/yaawn-write-other/SKILL.md`
- `.yaawn/skills/yaawn-write-prototype/SKILL.md`
- `.yaawn/skills/yaawn-write-refactor/SKILL.md`
- `.yaawn/skills/yaawn-write-spike/SKILL.md`
- `.yaawn/skills/yaawn-write-user-story/SKILL.md`
- `.yaawn/yaawn-adr.md`
- `.yaawn/yaawn-glossary.md`
- `.yaawn/yaawn-grilling.md`
- `.yaawn/yaawn-issue-writing.md`
- `.yaawn/yaawn-worktrees.md`
- `index.html`
- `packages/workflow/agents/instructions/yaawn-personas.instructions.md`
- `packages/workflow/agents/lib/yaawn-labels.ts`
- `packages/workflow/agents/lib/yaawn-markdown.ts`
- `packages/workflow/agents/lib/yaawn-worktrees.ts`
- `packages/workflow/agents/personas/yaawn-developer.md`
- `packages/workflow/agents/skills/yaawn-create-plan/`
- `packages/workflow/agents/skills/yaawn-extract-learnings/SKILL.md`
- `packages/workflow/agents/skills/yaawn-grill-bug-report/SKILL.md`
- `packages/workflow/agents/skills/yaawn-grill-design/SKILL.md`
- `packages/workflow/agents/skills/yaawn-grill-other/SKILL.md`
- `packages/workflow/agents/skills/yaawn-grill-prototype/SKILL.md`
- `packages/workflow/agents/skills/yaawn-grill-refactor/SKILL.md`
- `packages/workflow/agents/skills/yaawn-grill-spike/SKILL.md`
- `packages/workflow/agents/skills/yaawn-grill-story/references/concept-challenge.md`
- `packages/workflow/agents/skills/yaawn-grill-story/SKILL.md`
- `packages/workflow/agents/skills/yaawn-implement-plan/`
- `packages/workflow/agents/skills/yaawn-owasp-security/SKILL.md`
- `packages/workflow/agents/skills/yaawn-prepare-plan/`
- `packages/workflow/agents/skills/yaawn-save-plan/`
- `packages/workflow/agents/skills/yaawn-split-story/SKILL.md`
- `packages/workflow/agents/skills/yaawn-verify-executed-plan/`
- `packages/workflow/agents/skills/yaawn-write-bug-report/SKILL.md`
- `packages/workflow/agents/skills/yaawn-write-other/SKILL.md`
- `packages/workflow/agents/skills/yaawn-write-prototype/SKILL.md`
- `packages/workflow/agents/skills/yaawn-write-refactor/SKILL.md`
- `packages/workflow/agents/skills/yaawn-write-spike/SKILL.md`
- `packages/workflow/agents/skills/yaawn-write-user-story/SKILL.md`
- `packages/workflow/agents/yaawn-adr.md`
- `packages/workflow/agents/yaawn-glossary.md`
- `packages/workflow/agents/yaawn-grilling.md`
- `packages/workflow/agents/yaawn-issue-writing.md`
- `packages/workflow/agents/yaawn-worktrees.md`
- `packages/workflow/cli/src/cli/run-metrics-picker.test.ts`
- `packages/workflow/cli/src/cli/run-metrics.test.ts`
- `packages/workflow/cli/src/config/messages.ts`
- `packages/workflow/cli/src/metrics/index.test.ts`
- `packages/workflow/cli/src/metrics/index.ts`
- `packages/workflow/cli/src/metrics/log-reader.ts`
- `packages/workflow/cli/src/metrics/names.ts`
- `packages/workflow/config/wizard.json`
- `packages/workflow/github/ISSUE_TEMPLATE/yaawn-bug-report.md`
- `packages/workflow/github/ISSUE_TEMPLATE/yaawn-other.md`
- `packages/workflow/github/ISSUE_TEMPLATE/yaawn-prototype.md`
- `packages/workflow/github/ISSUE_TEMPLATE/yaawn-refactor.md`
- `packages/workflow/github/ISSUE_TEMPLATE/yaawn-story.md`
- `packages/workflow/README.md`
- `packages/workflow/yaawn/metrics/README.md`
- `README.md`

### LLM Plan

1. **[agent payload]** Vertical slice: rename the five skill folders and the SKILL.md frontmatter `name:` in `packages/workflow/agents/skills/` (yaawn-prepare-plan→yaawn-refine, yaawn-create-plan→yaawn-design, yaawn-save-plan→yaawn-document, yaawn-implement-plan→yaawn-implement, yaawn-verify-executed-plan→yaawn-verify), run `npm run sync:self` (the .github/skills symlink follows automatically), and make the sync-self drift test in `npm test` green — the payload→.yaawn rename proven end to end at the sync-test boundary.
2. **[agent payload]** Sweep every remaining old-name and `plan pipeline` string inside `packages/workflow/agents/`: all SKILL.md descriptions and references (including the cross-skill `npx tsx .yaawn/skills/yaawn-implement-plan/scripts/…` invocations → `yaawn-implement` and the `start/finish` step arguments → refine/design/document), self-path strings in the renamed skills' scripts, `lib/yaawn-labels.ts`, `lib/yaawn-worktrees.ts`, `lib/yaawn-markdown.ts`, `personas/`, `instructions/`, and the `yaawn-*.md` docs incl. the glossary's Yaawn pipeline term; then run `npm run sync:self` again.
3. **[hand-mirrored copies]** Update both sides of each hand-mirrored pair in the same change: `.github/ISSUE_TEMPLATE/yaawn-*.md` + `packages/workflow/github/ISSUE_TEMPLATE/yaawn-*.md`, and `.yaawn/metrics/README.md` + `packages/workflow/yaawn/metrics/README.md` (incl. the step-usage.ts path and step labels); the issue-templates test in `npm test` guards the template pair.
4. **[installer/CLI]** Update `packages/workflow/config/wizard.json` (outro `/yaawn-prepare-plan`→`/yaawn-refine`, metricsNoData hint, metricsStep* keys+values), `packages/workflow/cli/src/metrics/log-reader.ts` RUN_STEPS, `names.ts` record keys, `config/messages.ts` key list, the hint comment in `metrics/index.ts`, and the CLI tests asserting old labels/hints.
5. **[metrics history]** Migrate the 9 `.yaawn/metrics/runs/yaawn-*.jsonl` logs that contain old step values, in place (prepare→refine, create→design, save→document).
6. **[website + root docs]** Update `index.html` (copy-command blocks, skill-tree anchors, skill-cell ids), `README.md`, and `packages/workflow/README.md`.
7. **[ADRs]** Reword the content of `.yaawn/adr/workflow/yaawn-0001-the-plan-skill-is-the-only-contact-point.adr.md` neutrally (refers to the first pipeline step without naming a command) and of `git/yaawn-0001`, `package/yaawn-0001`, `website/yaawn-0002`; all filenames and numbers unchanged.
8. **[verification]** Run the grep gate — no old skill name in any living surface (the plans directory, research notes, and past issue comments excepted) — then `npm test`, `npm run typecheck`, and `npm run lint` all green.
