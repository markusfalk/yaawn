# Review: #203 — API & contract design, part 1 of 3

## Verdict

blocking: 0
findings: 0
judged: yes
reviewed: all

The branch lookup and worktree check contracts in this part are good enough to ship from the API and contract design perspective.

## Findings

No findings.

## Digest

This part defines issue branch queries, matching and ref patterns, and collects matching porcelain checkouts with their state.
It derives a worktree folder from a found branch and exposes an `open` worktree check result containing the branch, path and remote.
Removal classification treats a branch without a checkout as having nothing to remove.
The rest of the change supplies resolution results and must open an `open` result before using its path as a checkout.
