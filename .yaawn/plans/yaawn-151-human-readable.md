#### What changes

Today, a pipeline step commits only its run metrics (the log in `.yaawn/metrics`), and the agent rules forbid agents to commit, push, or rebase. After this change, every step that ends green commits all changes in the issue's worktree and pushes them to the issue's branch. A step that fails keeps today's behaviour: it commits and pushes only its metrics, and its other changes stay uncommitted on disk. The "never commit, push, or rebase" rules are removed from `AGENTS.md`, the step skills, and the implement prompts. The docs and the website describe the new push instead.

#### How the pieces fit together

A new git module, `lib/yaawn-step-push.ts`, holds all commit-and-push logic in one function, `commitAndPushStep`. Refine, design, document, and verify reach it through the usage recorder `step-usage.ts finish`, which gets a new `--outcome done|failed` flag. A missing or unknown value counts as failed, so a forgotten flag can never push a broken step. Implement reaches it through the overnight runner `parallel.ts`, once per lane (one issue's run) that ended `done` — also when the run is stopped early.

```mermaid
flowchart LR
  subgraph Steps
    S["refine / design / document / verify"]
    I["implement runner"]
  end
  S -->|"finish --outcome"| U["usage recorder"]
  U -->|done| P["commitAndPushStep"]
  U -->|"failed or missing"| M["metrics-only commit"]
  I -->|"done lane"| P
  I -->|"failed or stopped lane"| M
  P --> R[("issue branch on the remote")]
  M --> R
```

#### What one green push does

```mermaid
flowchart TD
  A["Green step ends"] --> G{"Safe to write?"}
  G -->|no| F["one 'not pushed' line"]
  G -->|yes| S["Stage all changes"]
  S --> X{"Secret file staged?"}
  X -->|yes| F
  X -->|no| C{"Anything to commit?"}
  C -->|yes| K["Commit"] --> P["Push"]
  C -->|no| W{"Local commits waiting?"}
  W -->|no| N["nothing to push"]
  W -->|yes| P
  P -->|accepted| OK["one 'pushed' line"]
  P -->|"other error"| F
  P -->|"rejected: remote moved ahead"| R["Fetch and rebase once"]
  R -->|conflict| F
  R -->|clean| P2["Push again"]
  P2 -->|accepted| OK
  P2 -->|rejected| F
```

"Safe to write" means the module refuses the main copy, the default branch, any branch that is not the issue's own, a detached HEAD, and a rebase or merge already in progress. The secret check looks for files such as `.env`, `*.pem`, or `id_rsa*` (`.env.example` is allowed); if one is staged, it unstages everything. The commit message reads `chore(yaawn): <step> step for #<n>` with a `Refs #<n>` footer. A branch that has no upstream yet (no linked branch on the remote) gets one on its first push. Git hooks run as usual and can stop the commit or the push. When a commit was made but the push failed, the commit stays local, the message names its short SHA, and the next green push sends it. Verify then closes its run right away after a successful push; after a failed push it shows the message and stops.

#### Verification

Tests use real temporary git repositories with a bare remote. The first test goes end to end through `step-usage.ts finish --outcome done` and checks that the remote branch holds one commit with the right subject and footer. Further tests cover the rebase-and-retry, each failure path (including that credentials in a remote URL never show in the message), each safety check, the secret list, the clean tree, the failed outcome, and the implement runner's done, failed, and stopped lanes. Last, `npm run sync:self` copies the payload changes into `.yaawn/`.
