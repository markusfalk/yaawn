---
status: accepted
date: 2026-11-26
---

# Issue branches take in main by merge, never by rebase

## Context and Problem Statement

Design, document, the implement step, and every overnight lane at its own start bring an issue's existing worktree up to date with the remote default branch, also when the issue branch already holds commits from earlier steps. Every green step pushes the issue branch (ADR git 0002), so its history is shared the moment a step ends. The question is how main's changes get into an issue branch that is already pushed.

## Considered Options

- Merge the remote default branch into the issue branch, and keep merges when the step push rebases once onto a remote issue branch that moved ahead (`git rebase --rebase-merges`)
- Rebase the issue branch onto the remote default branch, and force-push it
- Leave the issue branch behind until verify merges main before the pull request

## Decision Outcome

Chosen option: "Merge the remote default branch into the issue branch, and keep merges when the step push rebases", because a pushed issue branch is never rewritten, so no force-push is needed and no other clone loses work, and a merge keeps the branch's own commits and any uncommitted work, which is committed first, together with main's change in one place where a clash can be settled.

### Consequences

- Good, because pushed issue branches are never rewritten and never force-pushed.
- Good, because every settled clash sits in one merge commit whose body names each clashing file and how it was settled, ready for review.
- Bad, because issue branch history carries merge commits instead of a straight line.
- Bad, because the step push must rebase with `--rebase-merges`: a plain rebase would flatten the merge and replay main's commits onto the issue branch.
