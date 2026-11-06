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
