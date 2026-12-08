#### What changes

Today each workflow step looks for an issue's worktree with its own rule, and most build the expected name from the issue's current title. After a rename, the title gives a new name, but the branch and folder keep the old one. The overnight lane then stops with `lane #<n> must run in its worktree`, and a step without a local checkout starts a fresh, empty branch instead of continuing the old one.

The fix adds one shared lookup, called the resolver, in `lib/yaawn-worktrees.ts`. It finds the issue's branch by issue number, not by title: any `yaawn/<n>-<slug>` branch, or `prototype/yaawn-<n>-<slug>` for a prototype. The name built from the title is used only when no such branch exists. Every step calls this resolver, and the old title-based helpers are removed.

#### How the lookup decides

The resolver searches local worktrees, local branches, and the remote's branches. It asks the remote once per lookup with a time-limited `git ls-remote`. The same branch name found both locally and on the remote counts as one branch. Only names made of the prefix plus lowercase letters, digits, and dashes count, and each name is checked before it becomes a folder name or a git argument, so a remote branch can never put `/` or `..` into a path. The resolver never guesses, never prunes, and never deletes a branch or folder.

```mermaid
flowchart TD
  A["Look up by issue number: local worktrees, local branches, remote branches"] --> B{"How many distinct branches for the issue?"}
  B -->|"none"| N["none: create a branch from the current title, as today"]
  B -->|"two or more"| AM["ambiguous: stop and name every branch"]
  B -->|"one"| C{"Does it have a worktree?"}
  C -->|"yes"| CO["checkout: use that worktree"]
  C -->|"no"| O["open: create a worktree under the branch's own name"]
  A -.->|"remote unreachable, worktree folder missing, or folder taken"| F["fail: stop with the reason and the fix"]
```

#### Who uses it

```mermaid
flowchart LR
  subgraph Steps
    IW["issue-worktree.ts: end of refine, design, document, run start"]
    L["overnight launch and pre-flight"]
    LC["lane child"]
    V["verify"]
    SP["save-plan.ts"]
    SU["step-usage.ts recorder"]
  end
  R["resolver in lib/yaawn-worktrees.ts"]
  IW --> R
  L --> R
  LC --> R
  V --> R
  SP --> R
  SU --> R
```

Each step handles a stop in its own way. `issue-worktree.ts` prints a `FAIL` line and changes nothing. The overnight launch asks the remote once for all issues; an issue that stops is skipped with a `#<n> not launched — …` line before the walk-away banner, while the other issues still launch. Only an unreachable remote or a missing bare layout blocks the whole launch. The lane child checks that it runs in exactly the worktree the resolver found. Verify opens a worktree from a found branch and falls back to the main copy only when no branch exists. `save-plan.ts` and the usage recorder know only the issue number, so they search both prefixes; the recorder prints one line and records nothing on a stop, so it never blocks a step.

#### Verification

A regression test comes first: a lane started in the old checkout after a rename must run instead of stopping. Then one test per resolver outcome runs against a temporary repository with a remote, and each step gets tests for a renamed issue with a local worktree, with a branch only on the remote, and with two branches.
