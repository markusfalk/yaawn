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
