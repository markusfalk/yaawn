# Decisions: #92 — Offer to remove the issue's worktree after its pull request is opened

## Decisions

- Persona: Developer — She runs verification and owns the worktrees; Developer is not yet in the user roles list (from issue)
- Problem: Finished worktrees pile up because she forgets to remove them — Reported by the user as today's pain (from issue)
- Solution: Ask right after the pull request opens — Preferred over offering removal after merge, a separate cleanup, or doing nothing (from issue)
- Untracked files: Removal is not offered, and the blocking files are named — Nothing that lives only in the worktree may be lost (from issue)
- Verification files: The question mentions that the summary and logs go with the worktree — They are the only record of the run (from issue)
- Local branch: Deleted along with the worktree; picking the issue up again continues from the pushed branch — Avoids leftover branches without losing pushed work (from issue)
- Session inside the worktree: Removal is not offered — Sessions are expected to run from the main copy (from issue)
- Review feedback: The question says the worktree can be brought back from the pushed branch — She knows removal is reversible (from issue)
- Handover: Verification is pointed to the main copy, never to the issue's worktree — Otherwise she would never be offered the removal (from issue)
- PR already open (rerun): She is asked too (bulk) — Same moment of finished work (from issue)
- Suggested answer: Remove is suggested, keep is one click away (bulk) — Matches the pile-up pain (from issue)
- After removal: She is told which folder and local branch are gone (bulk) — Clear confirmation of a destructive action (from issue)
- Failed removal: She is told why and the worktree stays (bulk) — No half-removed state goes unnoticed (from issue)

## Questions

- Should Developer be added to the product's user roles list? — owner: Product Owner (from issue)
- Does picking an issue up again already continue from the pushed branch when the local branch is gone? — owner: Developer (/yaawn-create-plan) (from issue)

## Facts: Domain

- **Verify owner/interface:** `.agents/skills/yaawn-verify-executed-plan/`; CLI `overnight.ts {preflight|run|finish|reset-group-labels} <issue>` (line 82). `finish` calls `openPullRequestUrl` (`pull-request.ts:86-93`, `gh pr list --head ... --state open`) then `createPullRequest` (`:105-119`, `gh pr create`); missing URL throws. `finish` reports FAIL and stops on preflight/state/PR errors (`SKILL.md:171-173`); PR logic is TypeScript, not prose.
- `SKILL.md:122-124,134-145` documents summary/log outputs and resolution; `overnight.ts:166-178` `worktreeCheckPasses` uses shared `gitWorktreeSwitch.check` and `chdir`, so main-copy and in-worktree sessions are detected/resolved (shared `worktrees.ts` logic), with no separate “inside” flag.
- **Implement owner/interface:** `.agents/skills/yaawn-implement-plan/`; CLI `scripts/parallel.ts` (`preflight|run`, plus ready) and `scripts/overnight.ts` (`questions|preflight|run`); exports shared `worktrees.ts` functions (`branchName`, `worktreeName`, `worktreePathFor`, issue-worktree lookup) consumed by verify.
- Worktrees are siblings inside project: `<project>/yaawn-<issue>-<slug>`; branch `yaawn/<issue>`; slug is normalized title, max 40 (`worktrees.ts:93-147`, `SKILL.md:25`). Prototype exception is under `<project>/prototype/`.
- `parallel.ts:287-302` `branchExists`/`ensureWorktree`: existing registered checkout is reused; otherwise `git worktree add <path> <branch>` if local branch exists, else `git worktree add -b <branch> <path> HEAD`. No worktree-removal code found.
- Verification summary and per-suite logs are relative to the resolved worktree: `.yaawn/plans/yaawn-<issue>-verify-summary.md` and `...verify-step-<n>.log` (`verify SKILL.md:90,124`); implement progress/results likewise live in lane worktree (`implement SKILL.md:25,187).
- Handover currently says to `cd <worktree path>` and run verification there: `.agents/skills/yaawn-implement-plan/SKILL.md:187` (also `yaawn-worktrees.md:22`).
- Picking up after local branch deletion is **not** remote-aware: `ensureWorktree` checks only `refs/heads/<branch>` and otherwise creates a new branch from `HEAD`; it does not use `origin/<branch>` (`parallel.ts:287-302`).
- Tests: verify `pull-request.test.ts`, `overnight.test.ts`; implement `overnight`, `keep-awake`, `stages`, `targets`, `worktrees`, `groups`, `processes` tests. Runner is Vitest (`package.json:11,23`), invoked through npm test.
- `index.html` has sections `#skill-yaawn-implement-plan`, `#skill-yaawn-verify-executed-plan`, and `#skill-yaawn-worktrees` (lines 920-933, 1333-1361); it documents worktree layout and verification, not the requested handover detail.
- Mirrored copies exist under `packages/workflow/agents/skills/yaawn-implement-plan/` and `.../yaawn-verify-executed-plan/`, plus `packages/workflow/agents/yaawn-worktrees.md`; identical behavioral changes must be mirrored there.
<!-- end Domain -->

## Decisions

- Fact (main session): `finish` in `.agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts` runs `worktreeCheckPasses` (chdir into the issue's worktree or main copy), `summaryGuardFailures`, `branchFailures`, then `openOrFindPullRequest` (prints `pull request opened: <url>` / `pull request already open: <url>`); SKILL.md step 7 relays it. PR wiring in `scripts/pull-request.ts` (`openPullRequestUrl`, `createPullRequest`).
- Fact (main session): `classifyWorktree`/`checkWorktree` in `.agents/skills/yaawn-implement-plan/scripts/worktrees.ts` return status `ok` (issue's own worktree) or `warn` (main copy, no own worktree); `runsInOwnWorktree(issue, title, labels)` and `currentToplevel()` exist there; `git` helper exported.
- Fact (main session): relaunching `/yaawn-implement-plan` needs the `Yaawn: Ready To Implement` label (`parallel.ts` `readyLabel`), which `finish` removes; `ensureWorktree` (`parallel.ts:296-302`) branches from `HEAD` when `refs/heads/<branch>` is missing — so issue question 2 is answered "No" today.
- Fact (main session): handover to verify lives in `.agents/skills/yaawn-implement-plan/SKILL.md:187` ("start a new session inside the lane's worktree (`cd <worktree path>`) … run `/yaawn-verify-executed-plan <issue>` there"); `.agents/yaawn-worktrees.md` documents the worktree layout.
- Fact (main session): `git worktree remove` deletes ignored files (node_modules, .env) silently and refuses untracked/modified files without `--force`; `git branch -d` refuses an unmerged branch.
- Domain ownership: removal logic (eligibility check, worktree removal, local branch deletion) lives in `yaawn-implement-plan` `scripts/worktrees.ts` as public API; `yaawn-verify-executed-plan` `finish` and a new subcommand call it — implement-plan already owns creating, naming and finding issue worktrees
- Interaction: `finish` prints an eligibility line (removable worktree path + branch, or "stays" with blocking files/reason); the agent asks via its ask tool in verify SKILL.md step 7; a new `overnight.ts remove-worktree <issue>` re-checks everything and removes — finish runs non-interactively, the ask tool gives the click-answer UX
- Rollout strategy: Ship directly (no flag) — CLI tooling and skill prose; the project has no flag mechanism, removal is opt-in per question (keep is one click), rollback means a revert
- Seam exploration: n/a — Ship directly uses no flag
- Untracked files: every untracked file blocks removal (no exemption, not even under `.yaawn/plans/`) — chosen by the user over exempting `.yaawn/plans/`; verification files under a gitignored `.yaawn/plans/` are ignored, not untracked, so they never block
- Ignored files: do not block removal; the question names that git-ignored files (e.g. node_modules, build output, .env) go with the worktree — blocking would almost always block on node_modules
- Pick-up after removal: both — the removal confirmation names the restore command (`git worktree add <path> yaawn/<issue>`, which git turns into a branch tracking `origin/yaawn/<issue>`), and `ensureWorktree` in `parallel.ts` becomes remote-aware so a relaunch never silently branches from HEAD when `origin/<branch>` exists
- AC vs untracked rule: keep the strict rule (every untracked file blocks); the AC "no untracked files besides the verification files" is reworded to "no untracked files" — /yaawn-create-plan must not edit the issue, so the rewording is carried as an open question for the developer to apply by hand
- Relaunch remote lookup: when `refs/heads/yaawn/<issue>` is missing, `ensureWorktree` asks the remote; found → fetch and create the local branch tracking `<remote>/yaawn/<issue>`; definitely absent → branch from HEAD as today; remote unreachable → the lane fails with a clear reason (fail closed) — branching from HEAD could silently fork away from pushed commits; the launch's main copy sync already needs the remote

## Questions

- Has the acceptance criterion "with its own worktree holding no untracked files besides the verification files" been reworded to "with its own worktree holding no untracked files" (agreed in /yaawn-create-plan: every untracked file blocks removal)? — owner: @markusfalk

## Decisions

- Session inside worktree: `finish` captures the session's toplevel (`currentToplevel()`) before `worktreeCheckPasses` chdirs; when it equals the issue's own worktree, she is not asked and one line says why (run from the main copy to be offered) (bulk) — matches AC, explains the missing offer
- Remove-worktree re-checks: `remove-worktree <issue>` re-resolves the issue's own worktree (status `ok`), refuses when the session runs inside it, when any untracked or uncommitted file exists, when the branch has no upstream or unpushed commits — any failure → told why, nothing removed (bulk) — state can change between finish and the answer
- No force: plain `git worktree remove <path>` (never `--force`); a locked or dirty worktree → git's refusal reason is reported, worktree stays (bulk) — fail closed
- Local branch: `git branch -d yaawn/<issue>` run after the worktree is removed; on failure she is told the worktree is gone but the local branch stays, and why (bulk) — `-d` refuses unmerged work
- Question wording: "Remove worktree <path> and local branch yaawn/<issue>?" — says the verification summary and logs and git-ignored files go with it, and that it can be restored from the pushed branch with `git worktree add <path> yaawn/<issue>`; options Remove (recommended) / Keep (bulk) — covers the AC texts
- After removal: prints the removed folder, the deleted local branch, and the restore command (bulk) — clear confirmation of a destructive action
- Relaunch remote: the remote of the main copy's upstream (as main copy sync uses `@{u}`), looked up with `git ls-remote --exit-code <remote> refs/heads/<branch>` (exit 2 = absent) (bulk) — one remote source of truth
- Handover: done lanes commit and push the `yaawn/<issue>` branch in the lane's worktree (a terminal there), then start a new session in the main copy and run `/yaawn-verify-executed-plan <issue>`; `.agents/yaawn-worktrees.md` updated likewise (bulk) — sessions run from the main copy, so the offer is reachable
- Prototypes: n/a — prototype issues never run `finish` (`/yaawn-extract-learnings` replaces verification) (bulk)
- Verification: Vitest — pure removal-eligibility classifier and remote start-point decision in `.agents/skills/yaawn-implement-plan/scripts/worktrees.test.ts`; `finish`/`remove-worktree` wiring with injected git in `.agents/skills/yaawn-verify-executed-plan/scripts/overnight.test.ts` (bulk)
- Website: update `index.html` sections `#skill-yaawn-verify-executed-plan`, `#skill-yaawn-implement-plan`, `#skill-yaawn-worktrees` — the user-facing concept changes (offer after PR, verify from main copy) (bulk)
- Mirrors: every change under `.agents/skills/yaawn-implement-plan/`, `.agents/skills/yaawn-verify-executed-plan/` and `.agents/yaawn-worktrees.md` is applied identically under `packages/workflow/agents/` — AGENTS.md dual-copy rule
- Glossary: added "Issue worktree" to `.yaawn/yaawn-project-glossary.md` (bulk)
- Security (A10): `remove-worktree` fails closed — re-checks state, refuses while a verification run for the issue is active (`isRunActive`) or an agent session runs in the worktree (`findLeftoverAgentSessions` from `processes.ts`), never forces, reports git's reason — no half-removed state goes unnoticed
- Security (A05): all git/gh calls via argument arrays (`execFileSync`/`git` helper), never a shell string; the branch name is built only from the validated issue number (`/^[1-9]\d*$/`) — no command injection from titles
- Security (A08): relaunch never creates a branch from HEAD when the remote holds the issue's branch, and fails when the remote can't be reached — pushed commits are never silently forked
- Scope: every part traces to an AC or settled decision; nothing beyond the story (re-pickup made remote-aware because deleting local branches makes the HEAD-fork path reachable)
- Approach: alternatives weighed in round 1 (finish prompting on stdin, agent running raw git) — agent ask tool + subcommand reuses the existing CLI pattern
- Data migration: n/a — no persisted data changes
- Domain exploration: ran (brief above)
- Plan review: steps 7 and 10 refer to the agent-session scan and the mirror `diff -r` check by symbol/description instead of naming read-only files (`processes.ts`, `AGENTS.md`) absent from Files to Change — keeps the Files-to-Change check exact
- AC rewording applied: the developer allowed editing the issue; both ACs now read "no untracked files" / "holds untracked files" (without "besides the verification files") — answers the open question
