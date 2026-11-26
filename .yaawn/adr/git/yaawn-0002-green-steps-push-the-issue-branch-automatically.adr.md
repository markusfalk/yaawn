---
status: accepted
date: 2026-11-25
---

# Green workflow steps push the issue branch automatically

## Context and Problem Statement

Work done in an issue worktree stayed local until the developer committed and pushed it by hand, and developers forget that manual step — work got lost and the team never saw current progress. Agents were barred by rule from committing, pushing, or rebasing. The question is who commits and pushes an issue's worktree, and when.

## Considered Options

- The developer commits and pushes by hand; agents never touch git history
- The workflow commits and pushes at the end of every workflow step that finished without errors; agents stay barred from git
- The workflow commits and pushes at the end of every green workflow step, and the rules barring agents from committing, pushing, or rebasing are dropped

## Decision Outcome

Chosen option: "The workflow commits and pushes at the end of every green workflow step, and the rules barring agents from committing, pushing, or rebasing are dropped", because work is never lost and the remote branch always shows current progress without a git command from the developer. Refine, design, document, and verify commit all worktree changes and push at their green end; overnight lanes that end done do the same. A failed step commits and pushes only its metrics line. The automatic push never acts on the main copy or the default branch, rebases once onto a remote branch that moved ahead, and otherwise reports one line and keeps the changes local. An overnight lane's result is part of its pushed commit: the run writes the result's `step-push:` line before committing, without a commit id (`step-push: pushed implement for #<n> to <branch>`); a failed commit or push rewrites it to `step-push: not pushed — <cause>; changes kept in <worktree>`, which after a failed push is the only change left in the worktree.

### Consequences

- Good, because the issue's branch on the remote always holds the latest green state, without manual git.
- Good, because the remote branch reads as a timeline of steps, one `chore(yaawn): <step> step for #<n>` commit each.
- Bad, because every refined issue gets a remote branch, even one that is never built.
- Bad, because with the rules dropped, an agent may push a step's state before the step fails, and may push to the default branch outside the automatic push — the green gate and the main-copy guard cover only the automatic push.
- Bad, because pushed history cannot be taken back the way an uncommitted change can.
