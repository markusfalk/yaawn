# Review: #164 — chunk 9 of 17

## Verdict

blocking: 2
findings: 2

The main-merge helper can fetch an outdated default branch and accept an unresolved conflict marker. Both need correction before the merge workflow can reliably apply the plan's safeguards.

## Findings

### 1. Cached remote HEAD takes precedence over the actual default branch

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-main-merge.ts:218`
- **What is wrong:** Plan step 11 and Question 5 require fetching the remote's default branch. `refs/remotes/<remote>/HEAD` is a local symbolic ref and is not automatically updated when the server changes its default branch. Because it is preferred over the advertised HEAD, a renamed or changed default branch makes the run fetch the old branch, or skip the merge if that branch was deleted; fixes on the current default branch are missed.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-main-merge.ts`, discover the advertised remote HEAD before relying on the cached symbolic ref, and handle failure to determine the current default without treating a stale ref as authoritative.

### 2. Diff3 ancestor markers pass the conflict scan

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-main-merge.ts:93`
- **What is wrong:** The marker pattern recognizes `<<<<<<<`, `=======`, and `>>>>>>>`, but omits Git's `|||||||` ancestor marker used by diff3 and zdiff3 conflict styles. If a conflict session removes the other markers but leaves the ancestor marker, `checkResolution` reports the file clean and the run commits it. This violates plan steps 11 and 12, which require checking that no conflict markers remain.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-main-merge.ts`, include `|||||||` in the conflict-marker scan and reject a resolution containing that marker.
