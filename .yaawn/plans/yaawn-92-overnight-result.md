--- summary

#92 done
# Summary: #92 — Offer to remove the issue's worktree after its pull request is opened

Think of each issue's worktree as a borrowed desk. Until now, nobody cleared the desk after the work was handed in. Now, right after the pull request opens, yaawn asks: "Clear the desk?" And if you need the desk again later, it is set up from the work you already pushed.

## What changed

- **A checker** (`classifyRemoval` / `checkRemoval` in `worktrees.ts`) looks at the worktree. A worktree is a second checkout of the repo in its own folder. The checker says "removable" or "stays, because …". It says "stays" when you run from the main copy or from inside the worktree, or when there are untracked files (each one named), uncommitted changes, no upstream, or unpushed commits. Git-ignored files like `node_modules` never block.
- **A remover** (`removeIssueWorktree`) runs plain `git worktree remove` and then `git branch -d yaawn/<issue>`. It never forces. If git says no, you are told why, and nothing is forced.
- **Relaunch from the pushed branch.** If the local branch is gone, `ensureWorktree` looks on the remote. Found: the new branch tracks the pushed one. Not there: it starts from `HEAD` as before. Remote unreachable: the lane fails with the reason. It never quietly starts over.
- **New hand-over.** After implementing, commit and push in the worktree. Then open a new session in the main copy and run `/yaawn-verify-executed-plan <issue>`.
- **`finish` prints one line** after the pull request opens: `worktree removal: removable — …` or `worktree removal: stays — <reason>`. If the pull request could not be opened, it says nothing about removal.
- **New command** `overnight.ts remove-worktree <issue>`. It checks everything again. It refuses while a verification run or an agent session is still active. On success it prints the folder, the deleted branch, and how to get it back: `git worktree add <path> yaawn/<issue>`.
- **The verify skill's step 7** asks Remove (recommended) or Keep. It warns that the summary, the logs, and git-ignored files go with the worktree.
- **The docs, the website, and the published package copies** are updated and in sync.

## Decisions made on your behalf

- Prototype worktrees are never offered for removal. Their `prototype/…` branches are never merged, so removing them would be risky.
- If the main copy has no upstream remote, a relaunch starts from `HEAD`, as before.
- The restore command puts the path in single quotes when the path has spaces or other special characters.

## Manual checks for you

- manual ui test (Definition of Done). Only the website copy in `index.html` changed, so look over the three updated skill cards.
- Run the tests (`worktrees.test.ts`, `overnight.test.ts`) and the type-check. Nothing was run overnight.
- End-to-end: verify an issue from the main copy and look for the `worktree removal:` line after the pull request opens. Choose Remove. Check that the folder and the local branch are gone and that the restore command works.
- Relaunch an issue whose worktree was removed. The new branch should track `<remote>/yaawn/<issue>`. With the remote unreachable, the lane should fail and say why.
- Confirm you want prototype worktrees left out of the removal offer.
- The answer to question 1 says to add Developer to the product's user roles list. That change is outside this plan's steps, so make it if it is not done yet.
### Review

# Review: #92

## Verdict

blocking: 0
findings: 0

The working-tree changes align with the #92 implementation plan (including design decisions and question answers), follow the applicable clean-code/instruction rules, and do not introduce security issues under the loaded OWASP references for this scope.

## Findings

No findings.

run result: all 1 targets done

worktree: /Users/markusfalk/Projekte/yaawn/yaawn-92-offer-to-remove-the-issue-s-worktree-aft

branch: yaawn/92
