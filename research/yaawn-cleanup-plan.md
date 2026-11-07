# yaawn cleanup plan

Result of a full analysis of the yaawn workflow (skill chain, skill scripts, CLI, repository hygiene) and a grilling session on 2026-11-07. Each numbered item is sized as one future issue (type: refactor or other) for `/yaawn-prepare-plan`. Phases are ordered: later phases build on earlier ones.

Constraints agreed in the session:

- Breaking changes are allowed — there are no users yet.
- `packages/workflow/agents/` stays the source that is edited; `.yaawn/` stays a copy, because this maintainer repo uses the payload without installing the package.
- `.yaawn/plans/` history is kept for now (retention undecided, out of scope).
- ADR `workflow/yaawn-0001-the-plan-skill-is-the-only-contact-point` stays as is; standalone `grill-*`/`write-*` invocation stays allowed.

---

## Phase 1 — Hygiene and legacy removal

### 1.1 Automate the `.yaawn` copy of the payload

- **Problem:** The payload exists twice with no sync automation; 13 files already drifted (formatting only: Prettier ran on one copy). Evidence: `diff -rq .yaawn/instructions packages/workflow/agents/instructions` (9 files), `.yaawn/skills/yaawn-save-plan/scripts/save-plan.ts`, `yaawn-instructions/SKILL.md`, `yaawn-extract-learnings/SKILL.md`, `plan-body.test.ts`.
- **Change:** Add an npm script (e.g. `sync:self`) that copies `packages/workflow/agents/{skills,instructions,personas,output-styles,yaawn-*.md}` (and `lib/` once 2.1 lands) to `.yaawn/`; add a Vitest check that fails on any byte difference. Update ADR `package/yaawn-0001` to name the script.
- **Done means:** `npm test` fails when the copies differ; one command restores them.

### 1.2 Remove the shared metrics log

- **Problem:** Since commit `3d2d5f1` (per-issue logs), `.yaawn/metrics/yaawn-runs.jsonl` is only kept for 20 old runs. `appendRunMetric` still defaults to the shared path — a trap for any caller that forgets the path (`packages/workflow/agents/skills/yaawn-implement-plan/scripts/metrics.ts:29-33, 196-199`).
- **Change:** One-off migration of the 20 lines into `.yaawn/metrics/runs/yaawn-<issue>.jsonl`; delete the shared log, `metricsLogPath`, the default parameter, the CLI reader paths (`cli/src/metrics/log-reader.ts:6, 65-107`, `cli/src/metrics/index.ts:25-26, 184-188`) and their tests; update the `metrics` help text (`config/wizard.json:110`) and both metrics READMEs.
- **Done means:** `yaawn metrics` shows the same runs as before, read only from `runs/`.

### 1.3 Remove compatibility code

- `--package-root` old-launcher fallback (`cli/src/cli/package-root.ts:10`).
- Legacy role-file preservation for ≤0.8 installs (`sync/sync.test.ts:858`, `wizard/wizard.test.ts:326` and the production code they cover) and the ≤0.8 manual-cleanup note (`packages/workflow/README.md:145`).
- Removed `--yes` flag rejection (`cli/src/cli/args.ts:69-72`, `cli/src/cli/run.ts:98-103`).
- Legacy porcelain / old-format test fixtures (`worktrees.test.ts` `legacyPorcelain`, `metrics/index.test.ts:404, 458`).
- Delete `pnpm-lock.yaml` (re-added after commit "chore: remove pnpm"; npm is the documented and CI package manager, `.github/workflows/publish-workflow.yml`).

### 1.4 Small fixes

- `split-story/scripts/create-issue.ts:26-60`: reject unknown flags instead of silently ignoring typos.
- `implement-plan/scripts/step-usage.ts:115-127, 193-204`: print a warning when session discovery or parsing fails instead of silently recording nothing.
- Move `yaawn-create-plan/scripts/issue-templates.test.ts` (the only file in that folder) next to the issue templates, delete the empty `scripts/` folder.
- README drift: the uninstall inventory (`packages/workflow/README.md:109-116`) must match what `sync/uninstall.ts:16-60` derives; align the `--agent` wording between README line 16 and the help text in `config/wizard.json`.

---

## Phase 2 — Shared code

### 2.1 Introduce `packages/workflow/agents/lib/`

- **Problem:** Helpers are implemented several times:
  - gh wrappers: `implement-plan/scripts/targets.ts:46-61`, `save-plan/scripts/save-plan.ts:247-249`, `split-story/scripts/create-issue.ts:22-24`
  - markdown section parsing: `targets.ts:256…`, `save-plan/scripts/plan-body.ts:45-101`, `save-plan.ts:286-312`
  - worktree / plan path resolution: `save-plan.ts:113-204`, `step-usage.ts:571-586`, `verify.ts:134-141`
  - token-usage parsing: `usage.ts:107-190` vs `step-usage.ts:326-389`
  - `verify` and `save-plan` already import from `implement-plan/scripts/`, making one skill a hidden library of others.
- **Change:** Create `packages/workflow/agents/lib/` (not under `skills/`, so Claude Code does not link it as a skill), add it to `config/install-tasks.json` and the 1.1 copy script, move each helper cluster there once, and make all skills import from it.
- **Done means:** each helper exists once; no skill imports from another skill's `scripts/`.

### 2.2 Keep only async APIs

- **Problem:** `targets.ts:46-71, 191-212, 242-254` and `parallel.ts` keep sync and async twins of gh calls, issue resolution, dependencies and git status.
- **Change:** Keep the async version, migrate callers, delete the sync twins (do this while moving them into `lib/`).

---

## Phase 3 — Split oversized modules

Split each by responsibility; split its test file along the same seams. One issue per file.

| # | File | Lines | Mixed responsibilities |
|---|------|-------|------------------------|
| 3.1 | `implement-plan/scripts/overnight.ts` | 1876 | prompting, session lifecycle, review parsing, usage/metrics, result files, CLI dispatch |
| 3.2 | `implement-plan/scripts/parallel.ts` | 1510 | arg parsing, lane resolution, preflight, worktree setup, concurrency, results |
| 3.3 | `implement-plan/scripts/worktrees.ts` | 1051 | git wrappers, porcelain parsing, layout, branch/upstream, sync, removal |
| 3.4 | `cli/src/metrics/issue-details.ts` | 676 | — |
| 3.5 | `cli/src/link/vibe.ts` | 588 | — |
| 3.6 | `cli/src/cli/run.test.ts` | 2167 | one test file for all of `run.ts` |

---

## Phase 4 — Workflow text

### 4.1 Fix the stale glossary

`packages/workflow/agents/yaawn-glossary.md`:

- "light grill" in writer skills (line ~52) — prepare-plan runs the full grills now.
- "five-skill pipeline" (lines ~138-140) — omits the spike stop and the prototype → extract-learnings branch.
- "each skill hands a file to the next" (line ~138) — handoffs are issue, plan file, issue body, progress artifacts.
- Label lifecycle (line ~148) — document all transitions: To Be Refined → Ready To Implement → removed by verify, plus group labels.

### 4.2 Remove write-user-story's own split step

`yaawn-write-user-story/SKILL.md:112-117` duplicates the split assessment that `yaawn-prepare-plan/SKILL.md:84-101` always delegates to split-story (and tells the writer to skip).

### 4.3 Centralize the writer mechanics

Move the approval, decisions/questions transfer, labels and `--body-file` save mechanics repeated in all six `yaawn-write-*` skills into a new shared doc `packages/workflow/agents/yaawn-issue-writing.md` (like `yaawn-grilling.md`); writers keep only their type-specific content.

### 4.4 Clean up yaawn-clean-code's leftovers

`yaawn-clean-code/SKILL.md:59-61` refers to a "Comments section of `AGENTS.md`" that does not exist and uses an Angular `$`-suffix Observable example from another project. Remove both or replace with a project-neutral rule.

### 4.5 Slim down create-plan

`yaawn-create-plan/SKILL.md` (301 lines) mixes orchestration, resume logic, grilling, design/rollout guidance, plan schema and review gates. Move the detail into `references/`, keep the SKILL.md as the procedure.

### 4.6 Continue after a story split

`yaawn-prepare-plan/SKILL.md:90-101` stops after creating the child issues. Instead offer to continue with prepare-plan on the first child.

---

## Out of scope / deferred

- Retention of `.yaawn/plans/` (413 tracked files of mostly closed issues) — undecided.
- Standalone `grill-*`/`write-*` invocation vs ADR workflow/0001 — left as is.
- Non-yaawn skills in `.agents/skills/` (grill, youtube-transcribe, instruction-review, skill-review) — personal tooling, untouched.
- Hard-coded agent lists (`cli/src/config/agents.ts:11-14`, `implement-plan/scripts/agent.ts:9-11`, `link/linker.ts:68-107`) — consistent today; revisit when adding an agent.
