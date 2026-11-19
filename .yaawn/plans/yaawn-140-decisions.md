# Decisions: #140 — Rename the five yaawn pipeline steps to refine, design, document, implement, verify

## Decisions

- Persona: Maintainer — The role whose stated goal is developing and improving the yaawn workflow (from issue)
- Need: Precision, not brevity — The current names mislead about what a step does (from issue)
- Step names: yaawn-refine, yaawn-design, yaawn-document, yaawn-implement, yaawn-verify replace yaawn-prepare-plan, yaawn-create-plan, yaawn-save-plan, yaawn-implement-plan, yaawn-verify-executed-plan — All five in one change [ADR] (from issue)
- Old names: Hard rename — no aliases, no special old-name error — Consistent with installer ADR yaawn-0003: no backwards compatibility until 1.0.0 (from issue)
- ADR workflow-yaawn-0001: Reworded neutrally — refers to the first pipeline step without naming a command — Not reversed; the entry-point rule itself still holds (from issue)
- Phrasing: "the yaawn pipeline" instead of "the plan pipeline" in living user-facing text — The word plan stays only for the plan artifact itself (from issue)
- History: .yaawn/plans/, research notes, and past issue comments keep the old names — They are point-in-time records (from issue)
- Surfaces: All living surfaces: five skill folders and frontmatter names, skill descriptions, glossary, instructions, root docs, issue templates, website, both agent-payload copies — No living surface may instruct running an old name (from issue)
- Value type: Efficiency — Less misleading wording and less cognitive load when running the workflow (from issue)
- Rollout flag: flag: no — A rename is trivially revertable; flagging adds no safety (from issue)

## Questions

- How are the two agent-payload copies kept in sync for the rename (regenerate vs edit both, per package ADR yaawn-0001)? — owner: /yaawn-grill-design (from issue)
## Facts: Domain
- Issue #140 (labels: Yaawn: Story, Yaawn: To Be Refined): hard rename, no aliases — yaawn-prepare-plan→yaawn-refine, yaawn-create-plan→yaawn-design, yaawn-save-plan→yaawn-document, yaawn-implement-plan→yaawn-implement, yaawn-verify-executed-plan→yaawn-verify; living surfaces use "the yaawn pipeline"; history keeps old names; .yaawn/adr/workflow/yaawn-0001 is reworded to name no command (issue decisions 3–8).
- Contexts touched (owning dir): (1) agent payload packages/workflow/agents/{skills,lib,instructions,personas,output-styles,yaawn-*.md}; (2) maintainer copy .yaawn/ (same tree); (3) hand-mirrored, NOT payload: packages/workflow/yaawn/ (seedOnly per config/install-tasks.json: yaawn-definition-of-done.md, yaawn-verification-commands.md, yaawn-project-glossary.md, metrics/README.md, gitignore→.gitignore) and packages/workflow/github/ISSUE_TEMPLATE/yaawn-*.md → .github/ISSUE_TEMPLATE/ (install removeFirst glob "ISSUE_TEMPLATE/yaawn-*"; packages/workflow/issue-templates.test.ts reads both dirs); (4) installer/CLI packages/workflow/cli/src + packages/workflow/config/{install-tasks.json,settings.json,wizard.json}, package @yaawn/workflow ships files dist/, config/, agents/, yaawn/, github/, bin workflow=dist/cli/main.js (dist/ is build output of npm run build:workflow); (5) CLI metrics packages/workflow/cli/src/metrics/* + cli/run-metrics*.test.ts; (6) website index.html (deployed by .github/workflows/deploy-pages.yml — no old names there); (7) root docs README.md, AGENTS.md (only ADR links lines 16–17, incl. ADR filenames containing old names); (8) ADRs under .yaawn/adr/.
- Payload mechanism: scripts/sync-self.mjs exports payloadDir=packages/workflow/agents, selfDir=.yaawn, payloadEntries, findDrift, syncPayload; `npm run sync:self` runs syncPayload which fs.rmSync(target,{recursive,force:true}) + cpSync per top-level payload entry — renaming skill folders replaces .yaawn/skills wholesale; TEAM_STATE={adr,plans,roles,metrics,yaawn-settings.json,.gitignore} throws on clash and is never touched; only importer of these exports is scripts/sync-self.test.ts (drift test in root `npm test`). .github/skills and .github/instructions/yaawn are symlinks into .yaawn/, so they follow the rename automatically.
- Old names as identifiers/paths (both payload copies unless noted): 5 skill folders + SKILL.md frontmatter `name:`; all 24 skills' descriptions cross-reference pipeline siblings (write-*, grill-*, split-story, extract-learnings, owasp-security); self-path tsx strings in yaawn-implement-plan/scripts/{overnight.ts:33, parallel.ts:70, session-specs.ts:66-74 assets, target-run.test.ts:185, verify-stage.test.ts:80, parallel.test.ts:11,21} + its SKILL.md commands, save-plan/scripts/{save-plan.ts:62, plan-body.test.ts:89}, verify-executed-plan/scripts/{verify.ts:116, verify.test.ts:225,235}; step-usage.ts + issue-worktree.ts live under yaawn-implement-plan/scripts and are invoked by the other four SKILL.mds (cross-skill path dependency); lib yaawn-labels.ts:25 (value-label description), yaawn-worktrees.ts:22-24, yaawn-markdown.ts:155; cli/src/metrics/index.ts:74 comment, cli/run-metrics.test.ts:140,152 assert hint "/yaawn-implement-plan", run-metrics.test-harness.ts; config/wizard.json:141 outro "/yaawn-prepare-plan", :221 metricsNoData "/yaawn-implement-plan"; install-tasks.json uses globs only (skills/yaawn-*), installer scans dirs (link/linker.ts), Vibe via skill_paths ".yaawn/skills" (link/vibe-skill-paths.ts) — no hardcoded skill names; metrics data model unaffected: RUN_STEPS=["prepare","create","save","implement","verify"] (cli/src/metrics/log-reader.ts:16), jsonl "step" values unchanged.
- Docs surfaces: .yaawn/yaawn-glossary.md (Plan pipeline row :138, owner cells), yaawn-grilling.md:99, yaawn-issue-writing.md, yaawn-worktrees.md, instructions/yaawn-personas.instructions.md:12-16 (skill→persona table), personas/yaawn-developer.md:3, .yaawn/metrics/README.md + packages/workflow/yaawn/metrics/README.md (incl. step-usage.ts path), packages/workflow/README.md, README.md:7, index.html (copy-command blocks, skill tree anchors + skill-cell ids skill-yaawn-*), .github/ISSUE_TEMPLATE/yaawn-{story,refactor,bug-report,prototype,other}.md "/yaawn-save-plan" comment line, yaawn-create-plan/references/{decision-log,design-topics,exploration,plan-review,plan-template,resume}.md.
- History that must NOT change: .yaawn/plans/**, research/**, .yaawn/metrics/runs/*.jsonl, past issue comments; ADRs git/yaawn-0001, package/yaawn-0001, website/yaawn-0002 keep old names as historical record; only workflow/yaawn-0001 is reworded (issue decision 5).
- Public API surface: sync-self exports above (sole consumer scripts/sync-self.test.ts); installer reads config/*.json at runtime (installer ADR yaawn-0002); package publishes agents/, yaawn/, github/, config/, dist/; beyond markdown and the tsx path/hint strings listed, no code treats the five names as load-bearing.
<!-- end Domain -->

## Decisions

- Rollout strategy: Ship directly (no flag) — A rename is trivially revertable; flagging adds no safety (from the issue's Rollout flag: flag: no row)
- Seam exploration: n/a — rollout strategy "ship directly" uses no flag
- Payload sync (answer to open question from issue): Edit packages/workflow/agents/ only, then run `npm run sync:self` — syncPayload rmSync+cpSync per top-level payload entry, so renamed skill folders replace the old ones in .yaawn/; drift guarded by scripts/sync-self.test.ts in `npm test`; hand-mirrored copies (packages/workflow/yaawn/, packages/workflow/github/ISSUE_TEMPLATE/ and their .yaawn/ + .github/ counterparts) are edited by hand in both places in the same change — per accepted package ADR yaawn-0001; template mirror guarded by packages/workflow/issue-templates.test.ts

## Questions

- How are the two agent-payload copies kept in sync for the rename (regenerate vs edit both, per package ADR yaawn-0001)? — owner: /yaawn-grill-design (from issue) — answer: edit packages/workflow/agents/ only, regenerate .yaawn/ with `npm run sync:self` (per package ADR yaawn-0001)

## Decisions

- Domain boundaries: 8 owning contexts confirmed — payload source packages/workflow/agents/ edited directly, maintainer copy .yaawn/ regenerated only via `npm run sync:self` (sync-self public API), hand-mirrored pairs (packages/workflow/yaawn/, packages/workflow/github/ISSUE_TEMPLATE/ vs .yaawn/ and .github/ISSUE_TEMPLATE/) edited by hand in both places in the same change, plus installer/CLI/config, CLI metrics, website index.html, root docs, ADRs — cross-context sync only via sync-self or the hand-mirrored pairs
- ADR scope: reword ALL accepted ADRs that name old commands — workflow/yaawn-0001 (neutrally, no command name, per issue decision 5), git/yaawn-0001, package/yaawn-0001, website/yaawn-0002 — consistent with acceptance criterion "no living surface tells me to run an old name"
- Verification: grep gate over living surfaces (old names allowed only in .yaawn/plans/, research/, .yaawn/metrics/runs/, past issue comments) + existing test suites updated to new names run via `npm test` + typecheck + lint
- Security (A02/A06): rename changes no trust boundary, endpoint, or runtime behavior — strings, file names, and docs only; installer skill discovery uses globs (skills/yaawn-*) so no installer code changes; no new dependencies, no secrets touched

## Decisions

- Metrics labels: renamed — RUN_STEPS becomes ["refine","design","document","implement","verify"] in packages/workflow/cli/src/metrics/log-reader.ts; step-usage.ts start/finish arguments, SKILL.md command examples, and metrics docs use the new labels; ALL existing .yaawn/metrics/runs/*.jsonl logs are migrated one-time in place (prepare→refine, create→design, save→document; implement/verify unchanged) so committed history reads under the new labels — the jsonl logs are not in the issue's history exception (plans/, research notes, past issue comments), and log-reader accepts only the new labels afterward; migration is reversible via git
- Order of operations: step 1 renames the five skill folders + SKILL.md frontmatter name: in packages/workflow/agents/skills/ (yaawn-prepare-plan→yaawn-refine, yaawn-create-plan→yaawn-design, yaawn-save-plan→yaawn-document, yaawn-implement-plan→yaawn-implement, yaawn-verify-executed-plan→yaawn-verify), then `npm run sync:self` + scripts/sync-self.test.ts green as the vertical slice (payload→.yaawn rename proven at the sync-test boundary); then payload string sweep + resync, hand-mirrored pairs, website/root docs/glossary/ADRs, then grep gate + `npm test` + typecheck + lint
- ADR files: content reworded in place for workflow/yaawn-0001 (neutrally, no command name), git/yaawn-0001, package/yaawn-0001, website/yaawn-0002; all ADR filenames and numbers unchanged (AGENTS.md links by filename)
- Phrasing: "the yaawn pipeline" in living user-facing prose; glossary term "Plan pipeline" → "Yaawn pipeline" with new command names; "plan" stays only for the plan artifact (issue's "Implementation Plan" section, .yaawn/plans/ files, plan-document references inside skills)

## Decisions

- Grep gate: one-off command in the final LLM Plan step over living surfaces; no committed gate script added (bulk)
- Folder rename scope: only the five pipeline skill folders rename; all other yaawn-* skills keep their folders, only description strings referencing pipeline siblings are updated (bulk)
- packages/workflow/dist/: untracked build output, regenerated by npm run build:workflow at publish — excluded from Files to Change (bulk)
- Website: index.html in Files to Change (copy-command blocks, skill tree anchors, skill-cell ids); styles.css untouched per website ADR yaawn-0002 (bulk)
- jsonl migration: one-time in-place rewrite of .yaawn/metrics/runs/*.jsonl step values, reversible via git, no runtime migration (bulk)
- Pre-rename worktrees: issue worktrees/branches created before the merge carry the old payload copy — after rebasing onto renamed main they re-run npm run sync:self; the sync-self drift test catches stale copies (bulk)

## Decisions

- Label ripple: renaming RUN_STEPS touches packages/workflow/cli/src/metrics/log-reader.ts (RUN_STEPS), names.ts (Record<RunStep,string> keys), config/messages.ts (message key list), packages/workflow/config/wizard.json (metricsStep* keys+values prepare/create/save→refine/design/document; implement/verify unchanged), and CLI tests (metrics/index.test.ts, cli/run-metrics-picker.test.ts, cli/run-metrics.test.ts) — message keys renamed consistently, not just values; .yaawn/skills/yaawn-split-story/scripts/create-issue.ts's "create" is the gh subcommand, not a label — unchanged

## Decisions

- Plan review (step 4): self-check passed — Questions phrased as questions; every path in the LLM Plan steps covered by Files to Change (100 entries, repo-relative, renamed skill folders as folder entries); Rollout strategy first, ship directly with recorded reason, no flag key anywhere; all plan paths/symbols verbatim in this log; no No tests row and step 1 is the vertical slice; no Learnings row (not a prototype); seam caller check skipped (not branch by abstraction); seam exploration n/a logged. Corrections applied to the plan: step 8 reworded to avoid naming exception paths as change paths; three stray backticks fixed
