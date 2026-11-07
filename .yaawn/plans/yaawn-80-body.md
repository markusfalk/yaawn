<!-- Who and Why. Talk about this during Refinement. -->

As a developer verifying an executed plan with yaawn, I want to run `/yaawn-verify-executed-plan` from any worktree — the main copy or another issue's worktree — so that I can verify from where I already work.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** an issue that has its own worktree and a fully executed plan
  - [ ] **When** I run `/yaawn-verify-executed-plan` from any worktree — the main copy, another issue's worktree, or the issue's own
    - [ ] **then** the verification starts for that issue instead of stopping with a worktree error
- [ ] **Given** I run `/yaawn-verify-executed-plan` from a worktree that is not the issue's own
  - [ ] **When** the verification runs
    - [ ] **then** it checks the code in the issue's own worktree, not the worktree my session is in
- [ ] **Given** an issue that has no worktree of its own
  - [ ] **When** I run `/yaawn-verify-executed-plan` from any worktree
    - [ ] **then** it warns and verifies the main copy, as today
- [ ] **Given** the verification passes and I confirm the manual checks
  - [ ] **When** I finish the issue from any worktree
    - [ ] **then** the pull request opens for the issue's branch, same as when the skill runs in the issue's worktree

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

Think of it like a courier who used to refuse to deliver a package unless you met them at one specific depot. Now the courier looks up where the package actually lives and goes there instead.

#### What changes

`WorktreeCheck` in `worktrees.ts` stops caring where the session runs. Instead of failing when the session is not in the issue's worktree, it resolves the issue's worktree path and returns it. The result is `{status, path, message}`: `ok` when the issue has its own worktree, `warn` when it only has the main copy, and `fail` only when the target cannot be resolved at all (locked worktree, stale path, git error).

#### How it flows

`worktreeCheckPasses` in `overnight.ts` calls the updated check, prints the message, and `process.chdir`s into the resolved worktree. From that point on, preflight, run, and finish all operate in the issue's worktree — reading the progress log, listing uncommitted changes, checking branch state, and opening the PR for the issue's branch. The `run` command resolves and chdirs before it deletes the summary, loads suites, or spawns anything, so every artifact lands in the right place.

```mermaid
flowchart LR
    A[verify-executed-plan starts] --> B[resolve issue worktree]
    B -->|own worktree| C[chdir to issue worktree]
    B -->|no worktree| D[chdir to main copy]
    B -->|cannot resolve| E[fail with clear message]
    C --> F[preflight, run, finish in issue worktree]
    D --> F
```

#### Files touched

- `worktrees.ts` and its tests — new `WorktreeCheck` shape and resolution logic
- `overnight.ts` and its tests — chdir at the start of `worktreeCheckPasses` and `run`
- `yaawn-verify-executed-plan/SKILL.md` — docs updated to describe working from any worktree
- The same four files mirrored under `packages/workflow/agents/skills/`
- `index.html` — one bullet added to the Verify stage

#### Testing

Unit tests cover the new `classifyWorktree` return values. Integration tests cover that `worktreeCheckPasses` chdirs to the resolved path and that preflight fails with a clear message when the target cannot be resolved.

### Open Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
|     |           |       |        |

### Design Decisions

| #   | Decision         | Choice                                                             | Rationale                                                                                                          |
| --- | ---------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| 1   | Rollout strategy | Ship directly (no flag)                                            | Tooling change to yaawn's own workflow skills; no feature flag infrastructure exists in yaawn itself; rollback means reverting the commit or reinstalling the previous package version |
| 2   | Domain access    | `worktrees.ts` public API for worktree resolution                  | worktrees.ts already owns worktree layout and resolution; verify-executed-plan already imports from it; extend its public API rather than duplicating |
| 3   | Approach         | chdir to the resolved target worktree                              | Resolve the issue's worktree path at preflight; process.chdir there for preflight, run, and finish; relative paths and git commands resolve to the issue's worktree |
| 4   | Interface        | `WorktreeCheck` returns `{status, path, message}`                  | Path is the issue's worktree or main copy; no more fail from location mismatch; fail only when the target can't be resolved |
| 5   | Edge cases       | Fail with a clear message on unresolvable target                   | Locked worktree, stale path, or git failure is a FAIL naming the problem; the developer fixes it and reruns         |
| 6   | Check later      | Resolve the issue's worktree for the summary                       | Read the verification summary from the issue's worktree (or main copy), not the session's worktree                |
| 7   | Verification     | Unit + integration tests                                           | Update classifyWorktree tests for the new path return; add tests that preflight/run/finish resolve and chdir; test finish uses the issue's branch |

### Files to Change

- `.agents/skills/yaawn-implement-plan/scripts/worktrees.ts`
- `.agents/skills/yaawn-implement-plan/scripts/worktrees.test.ts`
- `.agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts`
- `.agents/skills/yaawn-verify-executed-plan/scripts/overnight.test.ts`
- `.agents/skills/yaawn-verify-executed-plan/SKILL.md`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/worktrees.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/worktrees.test.ts`
- `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts`
- `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/overnight.test.ts`
- `packages/workflow/agents/skills/yaawn-verify-executed-plan/SKILL.md`
- `index.html`

### LLM Plan

1. **[yaawn-implement-plan]** Change `WorktreeCheck` to `{status: "ok"|"warn"|"fail", path: string|null, message: string}` and update `classifyWorktree` to resolve the target worktree path instead of failing on location mismatch. When the issue has its own registered worktree, return `{status: "ok", path: <issue's worktree>, message: "verifying in the issue's worktree <path>"}` regardless of where the session runs. When the issue has no worktree, return `{status: "warn", path: <main copy>, message: "#<issue> has no git worktree of its own — verifying the main copy"}`. Remove `currentToplevel` from `WorktreeLayout` (no longer needed for classification). Update `checkWorktree` to catch git errors (listPorcelain, currentToplevel failures) and return `{status: "fail", path: null, message: "could not resolve the worktree: <error>"}`. — `.agents/skills/yaawn-implement-plan/scripts/worktrees.ts`

2. **[yaawn-implement-plan]** Update `classifyWorktree` tests: location mismatch now returns `ok` with the resolved path; no-worktree returns `warn` with the main copy path; remove `fail` expectations for location mismatch; remove `currentToplevel` from the test layout helper. — `.agents/skills/yaawn-implement-plan/scripts/worktrees.test.ts`

3. **[yaawn-verify-executed-plan]** Update `worktreeCheckPasses` in overnight.ts to call `checkWorktree(number, labels, title)` with the full issue data, print the status message, and `process.chdir(path)` to the resolved target worktree. Return false only when `status === "fail"` or `path === null`. — `.agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts`

4. **[yaawn-verify-executed-plan]** Update the `run` command to resolve and chdir at the start: call `resolveTargets(issue)` then `worktreeCheckPasses(targets[0])` before deleting the summary, loading suites, or spawning any suite — so the summary, suites, and logs all operate in the issue's worktree. — `.agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts`

5. **[yaawn-verify-executed-plan]** Verify that `preflight` and `finish` operate correctly after the chdir in `worktreeCheckPasses`: preflight reads the progress log and lists uncommitted changes in the issue's worktree; finish checks branch state (currentBranch, upstream, ahead count) in the issue's worktree and opens the PR for the issue's branch. No changes needed beyond the chdir — confirm by reading the code paths. — `.agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts`

6. **[yaawn-verify-executed-plan]** Update SKILL.md: (a) pre-flight section — replace the FAIL-on-wrong-worktree bullets with the resolve-and-chdir behavior (ok when the issue has its own worktree, warn when it has none, fail only when the target can't be resolved); (b) "check later" logic — resolve the issue's worktree (or main copy) and read the summary from there; (c) introduction — state that the skill works from any worktree; (d) step 7 — state that finish works from any worktree and opens the PR for the issue's branch. — `.agents/skills/yaawn-verify-executed-plan/SKILL.md`

7. **[yaawn-verify-executed-plan]** Add tests for the new resolution and chdir behavior: test that `worktreeCheckPasses` chdirs to the resolved path (mock `checkWorktree` or use a temp directory); test that preflight fails with a clear message when the target can't be resolved. — `.agents/skills/yaawn-verify-executed-plan/scripts/overnight.test.ts`

8. **[website]** Add a bullet to the Verify stage (stage 05) in index.html: "Works from any worktree — the main copy or another issue's worktree." — `index.html`

9. **[dual-copy]** Apply the identical changes to the four files under `packages/workflow/agents/skills/` (mirroring the `.agents/skills/` changes for worktrees.ts, worktrees.test.ts, overnight.ts, and SKILL.md). After editing, verify the two trees are in sync with `diff -r .agents/skills/yaawn-implement-plan packages/workflow/agents/skills/yaawn-implement-plan` and `diff -r .agents/skills/yaawn-verify-executed-plan packages/workflow/agents/skills/yaawn-verify-executed-plan`.
