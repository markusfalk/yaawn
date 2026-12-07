# Decisions: #203 — Workflow steps lose an issue's worktree after the issue is renamed

## Decisions

- Scope: Every workflow step that opens an issue's existing worktree, not only the overnight lane — A renamed issue must keep working end to end (from issue)
- Steps to reproduce: Start from a refined, designed, and documented issue; the worktree is created when refine ends — The overnight run only picks up a planned issue (from issue)
- Already-stuck issues: No migration; issues stuck today are fixed by hand — The developer already fixed the older runs (from issue)
- Names after a rename: Branch and worktree keep their names from before the rename — Settled by ADR git-0001: the name is fixed at creation (from issue)
- Missing local worktree: A step opens a worktree from the existing remote branch under its old name — Earlier work is never left behind (from issue)
- Two matches: A step stops and names every worktree or branch it found for the issue — Nothing is guessed (from issue)
- Unusable worktree at launch: Pre-flight skips that issue with one line naming the reason and what to do, before the walk-away banner; the other issues launch — The developer learns it while still at the keyboard, like a blocked issue (from issue)
- Title and Summary: Widened from the overnight lane to all workflow steps — They match the wider scope (from issue)
- Step 2 wording: The rename changes the start of the title, the part the branch name was built from (bulk) — States exactly what triggers the bug (from issue)
- Environment: System lists all workflow steps; version 1.0.1 and macOS 26.7.3 stay (bulk) — Matches the wider scope (from issue)
- Reproducibility: Reproduces every time (bulk) — Every relaunch fails the same way (from issue)
- Rollout flag: flag: no — Bug fix, revert is enough (from issue)

## Questions

- Do design, document, verify, and the step recorders also miss the worktree after a rename today? Settle it by trying the steps. — owner: /yaawn-grill-design (from issue)

## Decisions

- Rollout strategy: ship directly — flag: no, bug fix, revert is enough (from issue)
- Seam exploration: n/a — ship directly uses no flag
- Shared name: branch `yaawn/<n>-<slug>` and folder `yaawn-<n>-<slug>` share one name fixed at creation; never rename after creation; old slugless `yaawn/<n>` branches are not looked up — settled by yaawn-0001-issue-worktrees-live-inside-the-project.adr.md (from ADR)
- Step push: green steps commit and push the issue branch; the push never acts on the main copy or default branch — settled by yaawn-0002-green-steps-push-the-issue-branch-automatically.adr.md (from ADR)
- Taking in main: an existing issue worktree takes in main by merge, never rebase — settled by yaawn-0003-issue-branches-take-in-main-by-merge.adr.md (from ADR)
