--- summary

#54 done
# Summary: #54 — Overnight runs start every lane from the latest main copy

## What changed, in plain words

Think of the main copy as a master recipe book. Each lane gets a photocopy of it, and that photocopy is a worktree, meaning a separate folder holding its own checkout of the repo. Before this change, an outdated master book meant every photocopy was outdated too. Now the overnight run checks the supplier for new recipes and updates the master book once. Only then does it make any photocopies.

- **`worktrees.ts`**: gets new helpers.
  - `fetchMainCopy` downloads the latest state from the remote. It never changes your files.
  - `syncMainCopy` moves the main copy forward with `git merge --ff-only`. A "fast-forward" only adds the new commits on top and never mixes histories. It only runs when the main copy is behind and has no uncommitted edits.
  - Small pure helpers sort git's numbers into four cases and turn them into messages: `parseAheadBehind`, `classifyMainCopyState`, `describeMainCopyState` and `blockedUpdateReason`. The four cases are behind, up to date, ahead, and diverged.
- **`parallel.ts`**: uses those helpers.
  - **`preflight`** fetches and reports where the main copy stands, for example "3 commits behind — the launch will bring it up to date". It never merges.
  - If you have uncommitted edits, `preflight` lists them and asks `continue anyway? [y/N]`. Pressing Enter or typing anything other than y or yes counts as "no". Without a terminal, nobody can answer, so it skips the question and prints a note telling the agent to ask the human.
  - **`run`** updates the main copy once, before it creates any worktree.
  - The run stops with a `FAIL` line and creates nothing in these cases:
    - the history has diverged, meaning both sides have new commits
    - the remote can't be reached
    - the branch has no upstream, meaning no remote branch is set to follow
    - uncommitted edits stand in the way of the update
- **`worktrees.test.ts`**: new tests feed the helpers sample git output and check the results. They never call real git.
- **Glossary**: new entry "Main copy sync".
- **Package copy**: the three script files are mirrored to `packages/agent-skills/...`. The two copies match.

## Safety choices

- Git is called with argument lists, not shell strings.
- Credential prompts are turned off (`GIT_TERMINAL_PROMPT=0`), so an unattended run can't hang waiting for a password.
- Usernames and passwords in remote URLs are hidden in error messages.
- When something is unclear, the run stops before creating any worktree. Unclear means: no upstream, a failed fetch, or counts it can't read.

## Manual checks for you

- manual ui test (Definition of Done): no UI changed, since these are CLI scripts only. Confirm it doesn't apply, or look over the `preflight`/`run` terminal output.
- `.agents/skills/yaawn-implement-plan/SKILL.md` (lines ~25 and ~98, and its package mirror) still says uncommitted changes are only "not in the worktrees". It wasn't in the plan's file list. Decide whether to mention the main-copy sync there.
- Run `preflight` in a real terminal:
  - With uncommitted edits, check the `continue anyway? [y/N]` prompt.
  - With the main copy behind, check the "N commits behind" line.
- Run `run` with the main copy behind, diverged, or without an upstream. Check that it fast-forwards or stops with FAIL before creating any worktree.
- Tests, build and lint were not run. Run `/yaawn-verify-executed-plan`.
### Review

# Review: #54

## Verdict

blocking: 1

The implementation mostly follows the plan (new main-copy state/sync helpers, preflight/run integration, mirrored package changes, and glossary update), but one fail-open path in preflight violates the intended confirmation behavior for uncommitted changes in unattended/non-interactive use.

## Findings

### 1. Preflight auto-approves uncommitted changes when no terminal is available

- **Severity:** blocking
- **Location:** `.agents/skills/yaawn-implement-plan/scripts/parallel.ts:796`
- **What is wrong:** In the new confirmation path, `confirmedUncommittedChanges()` returns `true` when `process.stdin.isTTY` is false. That means preflight succeeds even though no `continue anyway? [y/N]` confirmation was actually collected. This is a fail-open behavior and conflicts with the plan’s prompt-and-wait intent for uncommitted changes, and with the OWASP A10 expectation to fail closed on exceptional conditions.
- **Suggested change:** In `.agents/skills/yaawn-implement-plan/scripts/parallel.ts`, change the non-TTY branch in `confirmedUncommittedChanges()` to return `false` (or require an explicit non-interactive override flag) so preflight does not auto-approve unconfirmed continuation.
- **Action:** fixed — non-TTY branch of `confirmedUncommittedChanges()` now returns `false` and prints that it is not continuing without confirmation, `.agents/skills/yaawn-implement-plan/scripts/parallel.ts` (and its `packages/agent-skills` mirror)

run result: all 1 targets done

worktree: /Users/markusfalk/Projekte/yaawn/yaawn-54-overnight-runs-start-every-lane-from-the

branch: yaawn/54
