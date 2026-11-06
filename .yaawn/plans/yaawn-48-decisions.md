# Decisions: #48 — Remove sub-issue support from the yaawn workflow

## Facts (reconnaissance)

### Seam

Behavioural code paths (sub-issue fetch/list/close):
- FETCH/LIST: `.agents/skills/yaawn-implement-plan/scripts/targets.ts:139-151` `fetchImplementableSubIssues(parent)` — `gh api --paginate repos/{owner}/{repo}/issues/<parent>/sub_issues`, keeps open issues without label `Yaawn: Spike`. The only sub-issue query in the repo.
- CORE SEAM: `targets.ts:152-161` `resolveTargets(parent)` — returns the sub-issues when any exist, else `[fetchIssue(parent)]`. Call sites: `yaawn-implement-plan/scripts/parallel.ts:199` `resolvedLane` (lane targets for preflight/conflicts/group labels) and `yaawn-implement-plan/scripts/overnight.ts:625` `run()` (execution order); `yaawn-verify-executed-plan/scripts/overnight.ts:167` `preflight`, `:302` `run`, `:339` `finish`. Verify and save-plan import targets.js cross-skill via `../../yaawn-implement-plan/scripts/targets.js` (verify overnight.ts:14-25, save-plan.ts:5-8).
- OVERNIGHT RUN: `overnight.ts:625` runs each target (sub-issue) as a session; the parent itself is not a target when sub-issues exist. Reached from SKILL.md step 4 (`overnight.ts run <args>`, SKILL.md:108) and `parallel.ts:726-745` `startLaneProcess` spawning `overnight.ts lane <issue>` per lane.
- READY-RUN: `parallel.ts:177-196` `parentIssue()` (`gh api repos/{owner}/{repo}/issues/<n>/parent`) + `readyLaneIssues()` map every ready issue to its parent, so a ready sub-issue becomes a lane run for the parent. Used by `resolveLanes` (parallel.ts:210-213) and `readyLanes` (parallel.ts:509).
- VERIFY FINISH: `yaawn-verify-executed-plan/scripts/overnight.ts:339-343` `finish()` refuses with "#<issue> has sub-issues" when `!isSingleIssue(...)`; mode label printed at :119.
- CLOSE: no code closes sub-issues — it is prose. `yaawn-verify-executed-plan/SKILL.md:163-180` step 7 "Sub-issue mode: offer to close the sub-issues" tells the agent to run `gh issue close <target>` + `gh issue edit <target> --remove-label "Yaawn: Ready To Implement"` per target, then `overnight.ts reset-group-labels <issue>`.
- CREATE: nothing creates sub-issues. `yaawn-split-story/scripts/create-issue.ts:107-121` runs `gh issue create` with title/body/labels/projects only — no parent flag, no `gh sub-issue`, no GraphQL `addSubIssue` anywhere. Split slices are already standalone issues.

Candidate seams:
- `targets.ts` `resolveTargets` — single swap point: always return `[fetchIssue(parent)]`. Covers overnight run targets, lane resolution/preflight, verify preflight/run/finish; makes `isSingleIssue` (targets.ts:163) always true and the `finish()` refusal dead code.
- `parallel.ts` `readyLaneIssues`/`parentIssue` — drop the parent mapping so every ready issue is its own lane.
- `yaawn-verify-executed-plan/SKILL.md` step 7 sub-issue subsection — delete the prose close path.
- Dual-copy rule (AGENTS.md): every `.agents/` edit must be mirrored under `packages/agent-skills/agents/`; the installer's `removeFirst` (`yaawn-*` prefixes) deletes and re-copies those dirs on the consumer's next `npx @yaawn/agent-skills`, so republishing the package is the entire consumer-side rollout.
- Shared doc `.agents/yaawn-glossary.md:137,142` mentions sub-issues (read by all skills).

Feature-flag mechanism: NONE in yaawn itself. No flag keys, no config toggles; `process.env` appears only for NO_COLOR/FORCE_COLOR/TERM (parallel.ts:742, caffeinate.ts:21) and GITHUB_ACTIONS in `packages/agent-skills/release/release-installer.mjs:148`. Feature-flag text exists only as guidance for consumer projects (`yaawn-create-plan/SKILL.md:110-152`, `yaawn-glossary.md:117-120`). Rollout must be "ship directly (no flag)" — rollback is a revert; the change is tooling/docs, which create-plan's strategy table already classifies as flag-free.

scripts/ inventory (working copy `.agents/skills/…`, mirrored in `packages/agent-skills/agents/skills/…`):
- `yaawn-implement-plan/scripts/targets.ts` — shared gh/issue/label/target helpers incl. `resolveTargets` (the sub-issue seam).
- `yaawn-implement-plan/scripts/parallel.ts` — launch orchestrator: arg parsing, ready discovery (incl. parent mapping), lane preflight, worktree pool.
- `yaawn-implement-plan/scripts/overnight.ts` — CLI entry: preflight/run delegate to parallel.ts; `lane` runs one issue's targets in its worktree.
- `yaawn-implement-plan/scripts/agent.ts` — allow-listed agent CLI choice/spawn (copilot|claude|vibe).
- `yaawn-implement-plan/scripts/caffeinate.ts` — keep Mac awake + walk-away banner (shared with verify).
- `yaawn-implement-plan/scripts/groups.ts` — pure lane/conflict/implementation-group planning (unit tested).
- `yaawn-implement-plan/scripts/worktrees.ts` — bare-repo worktree create/check helpers (shared with verify).
- `yaawn-verify-executed-plan/scripts/overnight.ts` — verify CLI: preflight/run/finish/reset-group-labels.
- `yaawn-verify-executed-plan/scripts/pull-request.ts` — PR open/find + Ready/group label removal for finish.
- `yaawn-save-plan/scripts/save-plan.ts` — writes plan body via `gh issue edit`, sets Ready label, resets group labels.
- `yaawn-split-story/scripts/create-issue.ts` — creates a slice issue from a template + `## Dependencies`, comments on origin.
- Tests: `groups.test.ts`, `worktrees.test.ts`, `pull-request.test.ts`, `yaawn-create-plan/scripts/issue-templates.test.ts` (excluded from the published package via package.json `files: !agents/**/*.test.ts`).

Install script: `packages/agent-skills/scripts/install.js` (bin `agent-skills`, run by `npx @yaawn/agent-skills`) is only a shim — it resolves the per-platform optional dep `@yaawn/agent-skills-<platform>` and spawns its Go binary with `--package-root`. The real installer is the Go CLI in `packages/agent-skills/cli` (`internal/cli/install.go` → `internal/sync`). `config/install-tasks.json` defines 3 sync targets: `agents`→`.agents`, `yaawn`→`.yaawn`, `github`→`.github`. Apply (`internal/sync/apply.go` + `plan.go`): per target, `removeFirst` globs (all `yaawn-*` prefixed entries, excluding seed-only and user-owned) are `os.RemoveAll`'d, then every payload file is copied with O_TRUNC (overwrites; a symlink at the destination is replaced, never written through). seedOnly files (the 4 `.yaawn/yaawn-*.md` configs) are kept when the destination exists. It also merges project names into issue templates and links the payload for the chosen agent. Net: consumers get the no-sub-issue copy on their next install; no migration step needed.

Text surfaces mentioning sub-issues (each mirrored under `packages/agent-skills/agents/`): `yaawn-implement-plan/SKILL.md` (desc:3, :26, :34-37, :46, :94, :145, :170, :182), `yaawn-implement-plan/assets/review-prompt.md:28`, `yaawn-verify-executed-plan/SKILL.md` (desc:3, :17-20, :36, :163-180), `yaawn-save-plan/SKILL.md:53`, `yaawn-split-story/SKILL.md:179`, `.agents/yaawn-glossary.md:137,142`, `index.html:405,557`. Repo-root `copilot-session-*.md` and `.yaawn/plans/*` also mention sub-issues but are session artifacts (plans gitignored), not payload.
<!-- end Seam -->
### Domain

Bounded contexts (81 grep hits, 20 files = 10 payload files x2 mirrors + website + 1 transcript):

1. Skill yaawn-implement-plan (.agents/skills/yaawn-implement-plan/, mirror packages/agent-skills/agents/skills/yaawn-implement-plan/):
   - SKILL.md: frontmatter description L3; lanes bullet L26 (ready sub-issues share parent lane); targets/single/sub-issue mode L34-37 (L37 has a duplicated sentence); serial sub-issue ordering L46; ready-label/close sub-issues L94; "Depends on in the sub-issue body" L145; "list targets only when it has sub-issues" L170; done-lanes verify-and-close L182.
   - scripts/targets.ts: fetchImplementableSubIssues() calls `gh api issues/<n>/sub_issues` L139-150; resolveTargets() returns sub-issues else the issue L152-160; isSingleIssue() L163. Shared module: also imported by parallel.ts, overnight.ts, groups.ts, agent.ts, and CROSS-SKILL by verify-executed-plan/scripts/overnight.ts and save-plan/scripts/save-plan.ts.
   - scripts/parallel.ts: parentIssue() calls `gh api issues/<n>/parent` L177-189; readyLaneIssues() maps ready sub-issues to their parent lane L191-196; comment L202.
   - assets/review-prompt.md L28: sub-issue mode review scope. overnight.ts: run(parent) uses resolveTargets L623-625 ("parent" is just a param name).
2. Skill yaawn-verify-executed-plan (mirrored): SKILL.md frontmatter L3; single/sub-issue mode bullets L17-18; out-of-scope label handling L20; "Sub-issue mode skips this check" L36; section "Sub-issue mode: offer to close the sub-issues" L163-180 (gh issue close + reset-group-labels). scripts/overnight.ts imports resolveTargets/isSingleIssue from ../../yaawn-implement-plan/scripts/targets.js L17-27; prints mode "sub-issues" L119; finish refuses when issue has sub-issues L339-341. scripts/pull-request.ts: clean.
3. Skill yaawn-save-plan (mirrored): SKILL.md L53 "For a sub-issue, pass its parent issue…". scripts/save-plan.ts imports dependsOnLine + removeGroupLabels from implement-plan/scripts/targets.js — both survive (Depends-on and group labels are not sub-issue features).
4. Skill yaawn-split-story (mirrored): SKILL.md L179 "plan or sub-issues" in Reconsider-before-replacing. scripts/create-issue.ts creates PLAIN issues via `gh issue create` and injects a `## Dependencies` section (`**Depends on:**`) — it never calls the sub_issues API; sibling-dependency ordering is separate from sub-issues and stays.
5. Shared docs: .agents/yaawn-glossary.md (mirror packages/agent-skills/agents/yaawn-glossary.md) L137 "Reconsider before replacing" and L142 "Verification commands" mention sub-issues. yaawn-grilling.md, yaawn-worktrees.md, instructions/, output-styles/, personas/: clean.
6. Website: index.html L405 ("Verifies a split issue once, for all its sub-issues.") and L557 ("created as sub-issues once you approve" — also factually wrong, see #4). styles.css and README.md: clean. Website documents the 5-stage pipeline and lists every skill as a skill-cell; AGENTS.md requires index.html + styles.css in the plan whenever the workflow changes.
7. Install payload packages/agent-skills/: agents/ is the byte-identical mirror of .agents/ (all 10 affected files verified IN SYNC via diff). scripts/install.js is only a shim spawning a per-platform Go binary; the binary reads config/install-tasks.json syncTargets: agents→.agents (removeFirst yaawn-* then copy all), yaawn→.yaawn (seedOnly: definition-of-done, verification-commands, user-roles, project-glossary), github→.github (ISSUE_TEMPLATE/yaawn-*). package.json "files" ships scripts/, config/, agents/, yaawn/, github/ and excludes agents/**/*.test.ts. No sub-issue logic in installer or cli/ Go code — cleaning the payload cleans installs.
8. .github/ISSUE_TEMPLATE/ (mirrored at packages/agent-skills/github/ISSUE_TEMPLATE/): no sub-issue or Depends-on mentions. .yaawn/ runtime config (definition-of-done, verification-commands, user-roles, project-glossary, settings.json): no mentions. Tests (groups.test.ts, worktrees.test.ts, issue-templates.test.ts, pull-request.test.ts): no sub-issue mentions; groups.test.ts imports type Issue from targets.js.

Cross-area access the change needs:
- targets.ts is a shared module across three skills — edit implement-plan, verify-executed-plan, and save-plan in lockstep.
- implement-plan SKILL.md L94/L182 describes verify's close-sub-issues behavior; verify SKILL.md must change in the same pass.
- Every edit must be mirrored under packages/agent-skills/agents/ (AGENTS.md dual-copy rule); verify with diff -r after editing.
- index.html documents both affected behaviors; per AGENTS.md it belongs in the plan's Files to Change.

Flags / out of scope:
- copilot-session-163c9433-774e-4cdc-b924-59463475f550.md (repo root, TRACKED, not gitignored) is a past session transcript full of sub-issue mentions — not workflow payload; decide whether to delete or leave.
- .yaawn/plans/ (gitignored) holds yaawn-remove-sub-issues-body.md and -split-comment.md — runtime leftovers, not payload.
- "target"/"lane" wording in single-issue paths is not sub-issue-specific and can stay.

AC-to-code mapping: overnight implements only the issue → resolveTargets always [fetchIssue(parent)], delete fetchImplementableSubIssues; ready-runs treat issues standalone → delete parentIssue mapping in readyLaneIssues; verification never closes sub-issues → delete sub-issue mode from verify SKILL.md and the finish guard at overnight.ts L339-341.
<!-- end Domain -->

## Decisions
- Rollout strategy: ship directly (no flag) — no feature-flag mechanism exists in yaawn itself (no flag keys/config toggles; only NO_COLOR/TERM/GITHUB_ACTIONS env reads), and this is a tooling/docs sweep; rollback is a revert.
- Domain ownership: per-area owners — each yaawn-* skill owns its SKILL.md + scripts/ + assets/; the shared-docs context owns `.agents/yaawn-glossary.md`; the website context owns `index.html`/`styles.css`; every `packages/agent-skills/agents/` mirror follows its `.agents/` working copy per the AGENTS.md dual-copy rule (not separately owned).
- Scope (session transcript): `copilot-session-163c9433-774e-4cdc-b924-59463475f550.md` at the repo root is left untouched — tracked session artifact, not workflow payload; the acceptance criteria don't cover it.
- Scope (Depends-on): split-story's `**Depends on:**` sibling-ordering mechanism stays — it creates plain issues (`gh issue create`, no parent flag, no addSubIssue anywhere); it is not sub-issue support.
- Approach: minimal removal — `resolveTargets()` always returns `[fetchIssue(parent)]`; delete `fetchImplementableSubIssues` (targets.ts:138-151), `isSingleIssue` (targets.ts:163-165), `parentIssue` (parallel.ts:177-189) and the parent mapping in `readyLaneIssues` (parallel.ts:191-196), and the `finish()` refusal (verify overnight.ts:339-343); simplify the three `isSingleIssue` call sites (`titledLane` parallel.ts:202-207, preflight verify overnight.ts:167-168, `printTargets` verify overnight.ts:117-125). "Target"/"lane" wording in single-issue paths stays.
- Website: rewrite both index.html lines — :405 "Verifies a split issue once, for all its sub-issues." becomes per-issue verification wording; :557 "created as sub-issues once you approve" becomes standalone slice issues with a `**Depends on:**` note, matching what split-story actually does.
- Migration: no migration step — the installer's removeFirst deletes `yaawn-*` payload entries and re-copies them on the consumer's next `npx @yaawn/agent-skills`; existing real sub-issues become ordinary standalone issues (that is AC 2-4); reversible by reverting the commit.
- Verification: grep sweep (zero sub-issue matches in `.agents/`, `packages/agent-skills/agents/`, `index.html`, `styles.css`) + project verification commands (`npm ci`, `npm run typecheck`, `npm run lint`, `npm test` — vitest runs against the package mirror) + package smoke test (`npm pack` or install into a temp dir, grep the installed copy) + manual read of the changed website lines.
- Code cleanup (re-verified in main session): `spikeLabel` (targets.ts:23) is used only by `fetchImplementableSubIssues` → deleted with it; `isNotFound` (parallel.ts:172-175) is used only by `parentIssue` → deleted with it; `toIssueNumber` (parallel.ts:143) is also used at :168 and :315 → stays.
- Interfaces: `resolveTargets` keeps its signature `(parent: number): Issue[]` → no caller breaks; verify's cross-skill import of `targets.js` drops `isSingleIssue`; save-plan's import (`dependsOnLine`, `removeGroupLabels`) is untouched.
- Failure/edge cases: an issue that has sub-issues is now implemented, picked up, and verified as a standalone issue (AC 2-4); deleting `parentIssue` removes its HTTP-404 error path; no new error paths are introduced.
- Glossary rows stay, mentions removed (bulk) — `Reconsider before replacing` (:137) and `Verification commands` (:142) define real workflow terms; only the sub-issue mentions inside them go.
- Duplicated sentence at yaawn-implement-plan SKILL.md:37 fixed in the same edit (bulk).
- `mode:` line in verify's `printTargets` dropped; targets list stays (bulk).
- No new unit tests (bulk) — the deleted functions have no test coverage today (no test references `resolveTargets`/`isSingleIssue`/`parentIssue`/`readyLaneIssues`); the existing vitest suite plus the grep sweep proves the change.

## Open questions

- Has a new version of `@yaawn/agent-skills` been published with the cleaned payload? AC 5 (installed package contains no sub-issue mentions) only becomes true for consumers once a version with this change is published — owner: @markusfalk.
- Answered (save-plan session): "Has a new version of `@yaawn/agent-skills` been published with the cleaned payload?" — No — not yet. Publishing a new version happens after this change is implemented and verified; consumers then get the clean payload on their next `npx @yaawn/agent-skills`. Answered by @markusfalk; recorded in the plan file's Open Questions Answer cell.
