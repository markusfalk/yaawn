# Review: #203 — Correctness & robustness, whole-change pass

## Verdict

blocking: 1
findings: 1
judged: yes
reviewed: all

Verification does not preserve the resolver's remote when opening a branch, so it can verify a newly created or unrelated branch instead of the issue's existing work. The three part reports were reviewed; the earlier review report does not exist.

## Findings

### 1. Open verification branches from the remote the resolver found

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-verify/scripts/verify.ts:221`
- **What is wrong:** The resolver searches the main copy's upstream, but verification passes only the path and branch to `ensureWorktree`, which selects a remote from the current checkout. When verification starts in another worktree with no upstream or a different upstream, a remote-only issue branch can be created from that checkout's HEAD or tracked from the wrong remote. Verification then runs against the wrong code, contrary to design decisions 6 and 9 and plan step 5.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-verify/scripts/verify.ts`, preserve the resolver's remote and open the found branch from that remote, failing if it is no longer available; cover verification launched from a checkout with a different or missing upstream.
