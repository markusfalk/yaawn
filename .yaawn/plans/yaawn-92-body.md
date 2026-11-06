<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want to be offered the removal of an issue's worktree right after its pull request is opened, so that finished worktrees don't pile up in my project folder.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** an issue verified from the main copy, with its own worktree holding no untracked files
  - [ ] **When** its pull request is opened, or found already open
    - [ ] **then** she is asked whether to remove the worktree, with removal as the suggested answer and keeping it one click away
    - [ ] **then** the question says the verification summary and logs go with it
    - [ ] **then** the question says the worktree can be brought back from the pushed branch
  - [ ] **When** she chooses to remove it
    - [ ] **then** the worktree's folder no longer exists in the project folder
    - [ ] **then** the issue's local branch is deleted
    - [ ] **then** the pushed branch and the pull request are unchanged
    - [ ] **then** she is told which folder and which local branch were removed
  - [ ] **When** she chooses to keep it
    - [ ] **then** the worktree and the local branch stay as they are
  - [ ] **When** the removal fails
    - [ ] **then** she is told why, and the worktree stays
- [ ] **Given** the issue's worktree holds untracked files
  - [ ] **When** its pull request is opened
    - [ ] **then** she is not asked, and is told the worktree stays and which untracked files block its removal
- [ ] **Given** her verification session runs inside the issue's own worktree
  - [ ] **When** its pull request is opened
    - [ ] **then** she is not asked
- [ ] **Given** the issue was verified in the main copy, with no worktree of its own
  - [ ] **When** its pull request is opened
    - [ ] **then** she is not asked, and the main copy stays
- [ ] **Given** the pull request cannot be opened
  - [ ] **When** the attempt fails
    - [ ] **then** she is not asked
- [ ] **Given** she removed the worktree and its local branch, and the pull request needs changes
  - [ ] **When** she picks the issue up again
    - [ ] **then** the work continues from the pushed branch, with all her pushed commits
- [ ] **Given** an issue's implementation has finished
  - [ ] **When** she is handed over to verification
    - [ ] **then** she is told to run verification from the main copy
    - [ ] **then** she is never told to switch into the issue's worktree to verify

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

Think of each issue's worktree as a borrowed desk. Today, when the work is handed in, nobody clears the desk. The plan adds a "clear the desk?" moment right after the pull request opens. It also makes sure a cleared desk can be set up again from the pushed branch.

#### How it fits together

- **The worktree toolbox learns three new things** (`worktrees.ts` in `yaawn-implement-plan`):
  - A **checker** looks at the worktree and says either "removable" or "stays, because …". It says "stays" when the session runs in the main copy or inside the worktree, or when there are untracked files (each one named), uncommitted changes, no upstream, or unpushed commits. Git-ignored files like `node_modules` never block.
  - A **remover** runs plain `git worktree remove` (never `--force`) and then `git branch -d yaawn/<issue>`. If git refuses, it reports why and nothing is forced.
  - A **start-point picker** for relaunches. If the local branch is gone, it looks on the remote. Found there: the new local branch tracks the pushed one. Not on the remote: it starts from `HEAD` as today. Remote unreachable: the lane fails with a clear reason. It never silently starts fresh.
- **`ensureWorktree` uses the picker**, so picking an issue up again continues from the pushed commits.
- **The hand-over text changes.** After implementing, she commits and pushes in the worktree. Then she opens a new session in the main copy and verifies there. She is never told to switch into the worktree.
- **Verification's `finish` step** opens or finds the pull request, then runs the checker and prints one line: removable, or stays with the reason. If the pull request could not be opened, it prints nothing about removal.
- **A new `remove-worktree <issue>` command** checks everything again, because things can change while she decides. It also refuses while a verification run or an agent session is still active. Then it removes the worktree and prints the folder, the deleted branch, and the restore command `git worktree add <path> yaawn/<issue>`.
- **The verify skill's step 7** turns the removable line into a question: Remove (suggested) or Keep. The question says the summary, logs, and ignored files go with it, and how to restore it. A "stays" line is just passed on, without a question.
- **Docs, website, and the published package copies** are updated to match.

#### Flow

```mermaid
flowchart TD
    A[Implementation done] --> B[Commit and push in worktree]
    B --> C[New session in main copy: verify]
    C --> D[finish: open or find PR]
    D -->|PR failed| X[No removal offer]
    D -->|PR open| E{Checker}
    E -->|stays + reason| F[Tell her why it stays]
    E -->|removable| G{Ask: Remove or Keep?}
    G -->|Keep| H[Worktree and branch stay]
    G -->|Remove| I[remove-worktree: re-check, then remove]
    I -->|ok| J[Report folder, branch, restore command]
    I -->|git refuses| K[Report reason, worktree stays]
    J -.->|PR needs changes| L[Relaunch: track pushed branch]
```

### Questions

| #   | Questions                                                                                                                                                                                              | Owner                          | Answer                                                                                                                                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Should Developer be added to the product's user roles list?                                                                                                                                            | Product Owner                  | Yes — add Developer to the user roles list |
| 2   | Does picking an issue up again already continue from the pushed branch when the local branch is gone?                                                                                                  | Developer (/yaawn-create-plan) | No — `ensureWorktree` branches from `HEAD` when the local branch is missing. This plan makes it remote-aware and names the restore command after removal. |
| 3   | Has the acceptance criterion "with its own worktree holding no untracked files besides the verification files" been reworded to "with its own worktree holding no untracked files" (agreed in /yaawn-create-plan: every untracked file blocks removal)? | @markusfalk                    | Yes — both ACs reworded in the issue on 2026-10-29 |

### Design Decisions

| #   | Decision                    | Choice                                                                                                                                                       | Rationale                                                                                                                       |
| --- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy            | `Ship directly (no flag)`                                                                                                                                    | CLI tooling and skill prose; the project has no flag mechanism, removal is opt-in per question (keep is one click), rollback means a revert |
| 2   | Domain access               | `yaawn-implement-plan` `worktrees.ts` public API for removal eligibility, worktree removal, and local branch deletion                                         | implement-plan already owns creating, naming, and finding issue worktrees; verify's `finish` and `remove-worktree` call it       |
| 3   | Interaction                 | `finish` prints an eligibility line; the agent asks with its ask tool in verify step 7; new `overnight.ts remove-worktree <issue>` re-checks and removes      | `finish` runs non-interactively; the ask tool gives a click answer; reuses the existing CLI subcommand pattern                   |
| 4   | Untracked files             | Every untracked file blocks removal, and the blocking files are named                                                                                         | Nothing that lives only in the worktree may be lost; verify files under a gitignored `.yaawn/plans/` are ignored, so never block  |
| 5   | Ignored files               | Do not block; the question says git-ignored files (node_modules, build output, .env) go with the worktree                                                    | Blocking would almost always block on node_modules                                                                              |
| 6   | Removal mechanics           | Plain `git worktree remove <path>` (never `--force`), then `git branch -d yaawn/<issue>`                                                                      | Fail closed: a locked or dirty worktree and an unmerged branch are refused by git and reported                                   |
| 7   | Re-checks before removal    | Own worktree resolved, session not inside it, no untracked or uncommitted files, upstream set, nothing unpushed, no active verification run or agent session | State can change between `finish` and the answer                                                                                |
| 8   | Session inside the worktree | Not asked; one line says to run from the main copy to be offered                                                                                              | Matches the AC and explains the missing offer                                                                                   |
| 9   | Pick-up after removal       | Confirmation names `git worktree add <path> yaawn/<issue>`; `ensureWorktree` tracks `<remote>/yaawn/<issue>` when the local branch is gone                     | A relaunch must never silently fork away from pushed commits                                                                    |
| 10  | Relaunch remote             | Remote of the main copy's upstream; `git ls-remote --exit-code` — found → track, absent (exit 2) → `HEAD`, unreachable → lane fails                           | Fail closed; the launch's main copy sync already needs the remote                                                               |
| 11  | Handover                    | Commit and push in the lane's worktree, then a new session in the main copy runs `/yaawn-verify-executed-plan <issue>`                                        | Otherwise she would never be offered the removal                                                                                |
| 12  | Persona                     | Developer                                                                                                                                                    | She runs verification and owns the worktrees (from issue)                                                                       |
| 13  | Solution                    | Ask right after the pull request opens, or is found already open                                                                                             | Preferred over offering removal after merge, a separate cleanup, or doing nothing (from issue)                                  |
| 14  | Question content            | Remove suggested, keep one click away; says summary and logs go with it and that it can be restored from the pushed branch                                   | Matches the pile-up pain; she knows removal is reversible (from issue)                                                          |
| 15  | After removal / failure     | Told which folder and local branch were removed; on failure told why and the worktree stays                                                                  | Clear confirmation of a destructive action; no half-removed state goes unnoticed (from issue)                                   |

### Files to Change

- `.agents/skills/yaawn-implement-plan/scripts/worktrees.ts`
- `.agents/skills/yaawn-implement-plan/scripts/worktrees.test.ts`
- `.agents/skills/yaawn-implement-plan/scripts/parallel.ts`
- `.agents/skills/yaawn-implement-plan/SKILL.md`
- `.agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts`
- `.agents/skills/yaawn-verify-executed-plan/scripts/overnight.test.ts`
- `.agents/skills/yaawn-verify-executed-plan/SKILL.md`
- `.agents/yaawn-worktrees.md`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/worktrees.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/worktrees.test.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/parallel.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/SKILL.md`
- `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts`
- `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/overnight.test.ts`
- `packages/workflow/agents/skills/yaawn-verify-executed-plan/SKILL.md`
- `packages/workflow/agents/yaawn-worktrees.md`
- `index.html`

### LLM Plan

1. **[yaawn-implement-plan]** Add a pure removal-eligibility classifier to the worktree public API: given the `checkWorktree` result (status `ok` = own worktree, `warn` = main copy), the session's toplevel, the untracked and uncommitted files, the upstream state, and the unpushed count, return `removable` (worktree path + `yaawn/<issue>` branch) or `stays` with a reason — main copy, session inside the worktree, the blocking untracked files named, uncommitted changes, no upstream, unpushed commits. Every untracked file blocks; git-ignored files do not. Unit-test each outcome — `.agents/skills/yaawn-implement-plan/scripts/worktrees.ts`, `.agents/skills/yaawn-implement-plan/scripts/worktrees.test.ts`
2. **[yaawn-implement-plan]** Add the removal operation to the worktree public API: run from the main copy, plain `git worktree remove <path>` (never `--force`), then `git branch -d yaawn/<issue>`. Return what was removed, or the failure reason from git: worktree refusal → nothing removed; branch refusal → the worktree is gone and the local branch stays. Use the existing `git` helper with argument arrays only; build the branch name from the validated issue number — `.agents/skills/yaawn-implement-plan/scripts/worktrees.ts`
3. **[yaawn-implement-plan]** Add a pure start-point decision for relaunch: local branch exists → reuse; remote branch found → track `<remote>/yaawn/<issue>`; remote definitely lacks it (`git ls-remote --exit-code` exit 2) → `HEAD`; remote unreachable → fail with a clear reason. Unit-test each case — `.agents/skills/yaawn-implement-plan/scripts/worktrees.ts`, `.agents/skills/yaawn-implement-plan/scripts/worktrees.test.ts`
4. **[yaawn-implement-plan]** Make `ensureWorktree` remote-aware with that decision: resolve the remote of the main copy's upstream, look up `refs/heads/yaawn/<issue>` there, fetch it and create the local branch tracking it when found, and fail the lane with the reason when the remote cannot be reached — `.agents/skills/yaawn-implement-plan/scripts/parallel.ts`
5. **[yaawn-implement-plan]** Rewrite the done-lane handover: commit and push the `yaawn/<issue>` branch in the lane's worktree, then start a new session in the main copy and run `/yaawn-verify-executed-plan <issue>` — never tell her to switch into the worktree to verify. Update the worktree doc likewise — `.agents/skills/yaawn-implement-plan/SKILL.md`, `.agents/yaawn-worktrees.md`
6. **[yaawn-verify-executed-plan]** In `finish`, capture `currentToplevel()` before `worktreeCheckPasses` changes directory; after `openOrFindPullRequest` succeeds, classify eligibility and print one line: removable (worktree path and local branch) or stays with the reason (untracked files named; session inside the worktree with the hint to run from the main copy; main copy stays). Print nothing about removal when the pull request could not be opened. Test the wiring with injected git — `.agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts`, `.agents/skills/yaawn-verify-executed-plan/scripts/overnight.test.ts`
7. **[yaawn-verify-executed-plan]** Add the `remove-worktree <issue>` subcommand (extend the usage string): re-resolve the issue's worktree and re-run the eligibility classifier, refuse while `isRunActive` is true or the implement skill's agent-session scan `findLeftoverAgentSessions` finds an agent session in the worktree, then run the removal operation. Print the removed folder, the deleted local branch, and the restore command `git worktree add <path> yaawn/<issue>`; on failure print a `FAIL` line with the reason and exit non-zero. Test refusals and the success output with injected git — `.agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts`, `.agents/skills/yaawn-verify-executed-plan/scripts/overnight.test.ts`
8. **[yaawn-verify-executed-plan]** Extend step 7 of the skill: on a removable line, ask with the ask tool "Remove worktree <path> and local branch yaawn/<issue>?" — say the verification summary and logs and git-ignored files (node_modules, build output, .env) go with it, and that it can be restored from the pushed branch with `git worktree add <path> yaawn/<issue>`; options Remove (recommended) and Keep. On Remove run `remove-worktree <issue>` and relay its output; on Keep say the worktree and local branch stay. On a stays line relay the reason without asking. Note that verification sessions run from the main copy — `.agents/skills/yaawn-verify-executed-plan/SKILL.md`
9. **[website]** Update the verify, implement, and worktrees sections (`#skill-yaawn-verify-executed-plan`, `#skill-yaawn-implement-plan`, `#skill-yaawn-worktrees`): verification runs from the main copy, and removal of the issue's worktree is offered after the pull request opens — `index.html`
10. **[mirrors]** Apply every change of steps 1–8 identically under `packages/workflow/agents/` and confirm the two trees match with the repository's `diff -r` sync check — `packages/workflow/agents/skills/yaawn-implement-plan/scripts/worktrees.ts`, `packages/workflow/agents/skills/yaawn-implement-plan/scripts/worktrees.test.ts`, `packages/workflow/agents/skills/yaawn-implement-plan/scripts/parallel.ts`, `packages/workflow/agents/skills/yaawn-implement-plan/SKILL.md`, `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts`, `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/overnight.test.ts`, `packages/workflow/agents/skills/yaawn-verify-executed-plan/SKILL.md`, `packages/workflow/agents/yaawn-worktrees.md`
