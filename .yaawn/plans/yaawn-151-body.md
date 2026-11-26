<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want the yaawn workflow to automatically commit and push all uncommitted changes in my issue's worktree to the worktree's branch on the remote at the end of every pipeline step that finished without errors, so that my work is never lost and the team always sees current progress — without me running git commands by hand.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** a pipeline step on my issue finished without errors and my issue worktree has uncommitted changes
  - [ ] **When** the step ends
    - [ ] **then** all uncommitted changes are committed with a conventional-commit message that references the issue in the footer, and pushed to the worktree's branch on the remote, with no git command from me
    - [ ] **then** if the push is rejected because the remote branch moved ahead, the changes are rebased onto it and the push is retried
- [ ] **Given** a pipeline step on my issue finished without errors and the worktree has no uncommitted changes
  - [ ] **When** the step ends
    - [ ] **then** nothing is committed or pushed
- [ ] **Given** a pipeline step on my issue ended with an error
  - [ ] **When** the step ends
    - [ ] **then** the worktree changes stay uncommitted locally and I am told the step failed
- [ ] **Given** the automatic push cannot complete cleanly (network unreachable, rebase conflict, or the worktree's branch no longer exists on the remote)
  - [ ] **When** the step tries to commit and push
    - [ ] **then** I get one clear message saying what failed, and my changes remain safe in the local worktree
- [ ] **Given** the main copy
  - [ ] **When** any pipeline step ends
    - [ ] **then** it is never automatically committed or pushed

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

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

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | How is a step's error-free completion detected? | /yaawn-grill-design | Every skill end path passes `step-usage.ts finish <step> --issue <n> --outcome done\|failed`; a missing or unknown value counts as failed (fail closed). |
| 2   | How are commit, push, rebase-and-retry, and failure reporting implemented? | /yaawn-grill-design | A new git-domain module `lib/yaawn-step-push.ts` commits all changes, pushes (`-u` on the first push), fetches and rebases once when the remote branch moved ahead, aborts on conflict, and prints one redacted line either way. |
| 3   | AC 2 says a green step with a clean worktree commits and pushes nothing, but the design pushes waiting local commits (an earlier failed push or an agent's mid-step commit) without making a new commit — should the AC read "nothing new is committed; waiting commits are pushed"? | /yaawn-grill-story | Yes — reword AC 2 to "nothing new is committed; waiting local commits are pushed", matching design decision 10 |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Rollout strategy | Ship directly (no flag) | The behavior is additive, small, and reversible; a flag would add complexity for little safety |
| 2   | Domain access | git domain public API `commitAndPushStep` in `lib/yaawn-step-push.ts` for metrics (`step-usage.ts`) and implement (`parallel.ts`) | Git workflow logic stays in the git domain; callers stay thin and never parse git output |
| 3   | Trigger | End of every green workflow step: refine, design, document, verify at `finish`, and every overnight lane that ends `done` | The developer forgets manual steps; extract-learnings writes nothing and is n/a |
| 4   | Green gate | Required `--outcome done\|failed`; missing or unknown counts as failed | A forgotten flag must never push a failed step's state |
| 5   | Failed step | Only the metrics folder is committed and pushed through today's `metrics-commit.ts` path (no `-u`, no rebase); every other change stays uncommitted | Run bookkeeping reaches the remote; the step's work never does |
| 6   | Scope | All uncommitted changes in the issue worktree (`git add -A`, honouring `.gitignore`); never the main copy or the default branch | Direct pushes to the default branch would bypass PR review |
| 7   | First push | No upstream → `push -u <remote> <branch>`, remote = the main copy's upstream remote; upstream set but remote ref gone → failure "branch no longer exists on the remote" | New branches are created without upstream |
| 8   | Push rejected | Fetch the remote branch; if it is not an ancestor of HEAD, rebase onto it and push once more; conflict → `rebase --abort` + failure line | One retry covers the moved-ahead race; the ancestry check avoids parsing locale-dependent git output |
| 9   | Push failure after commit | Keep the local commit; the failure line names its short SHA; the next green push carries it | Changes stay safe, no extra reset on a failing path |
| 10  | Clean tree | No new commit, but waiting local commits are pushed | Work is never stranded |
| 11  | Commit message | `chore(yaawn): <step> step for #<n>` with footer `Refs #<n>`; step and issue validated | The remote branch reads as a timeline of steps |
| 12  | Secret guard | Staged paths matching `.env`/`.env.*` (not `*.example`/`*.sample`), `*.pem`, `*.key`, `*.p12`, `*.pfx`, `id_rsa*`, `id_ed25519*` → unstage, commit nothing, failure line | An unreviewed auto-push must never publish a stray secret |
| 13  | Git hooks | Respected, no `--no-verify` | Hooks are the project's own quality and safety gates |
| 14  | Messages | One line either way: `step-push: pushed <step> for #<n> to <branch> (<sha>)` or `step-push: not pushed — <cause>; changes kept in <worktree>`; redacted git reasons | The developer always sees whether the push happened |
| 15  | Agent rules | Every "never commit, push, or rebase" rule is dropped, the main copy included; only the automatic push keeps the green gate and main-copy guard | User's explicit choice; the gap is accepted (ADR git/yaawn-0002) |
| 16  | Verify flow | After a successful step-end push, verify runs `verify.ts finish <issue>` without asking; on a failed push it relays the line and stops | The branch is already pushed |
| 17  | Overnight stop path | `done` lanes get the full commit and push on a signal too; stopped and failed lanes keep the metrics-only commit | Their step finished green |
| 18  | Cost | Per-step network wait accepted (120 s push timeout, same for the retry's fetch) | A permanent cost worth never losing work |
| 19  | Website | `index.html` describes the new behaviour | The change alters a concept users experience (ADR website/yaawn-0002) |
| 20  | Push target | The issue's own branch `yaawn/<n>-<slug>` (prototype: `prototype/yaawn-<n>-<slug>`), never renamed | Branch and folder share one fixed name that is the PR's source branch (ADR git/yaawn-0001) |
| 21  | Contact point | No new user-facing command; the push runs under the hood of the pipeline steps | The pipeline is the only contact point (ADR workflow/yaawn-0001) |
| 22  | Payload copies | Edit only in `packages/workflow/agents/`, then `npm run sync:self` | The payload is maintained in two copies (ADR package/yaawn-0001) |
| 23  | Older worktrees | No migration; branches created without upstream get theirs on the next green push | No compatibility or migration before 1.0.0 (ADR installer/yaawn-0003) |

### Files to Change

- `AGENTS.md`
- `index.html`
- `.agents/skills/publish/SKILL.md`
- `packages/workflow/agents/lib/yaawn-step-push.ts`
- `packages/workflow/agents/lib/yaawn-step-push.test.ts`
- `packages/workflow/agents/lib/yaawn-git.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/metrics-commit.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/SKILL.md`
- `packages/workflow/agents/skills/yaawn-implement/assets/session-prompt.md`
- `packages/workflow/agents/skills/yaawn-implement/assets/fix-prompt.md`
- `packages/workflow/agents/skills/yaawn-implement/assets/verify-fix-prompt.md`
- `packages/workflow/agents/skills/yaawn-implement/assets/summarize-prompt.md`
- `packages/workflow/agents/skills/yaawn-implement/assets/review-prompt.md`
- `packages/workflow/agents/skills/yaawn-refine/SKILL.md`
- `packages/workflow/agents/skills/yaawn-design/SKILL.md`
- `packages/workflow/agents/skills/yaawn-document/SKILL.md`
- `packages/workflow/agents/skills/yaawn-verify/SKILL.md`
- `packages/workflow/agents/skills/yaawn-extract-learnings/SKILL.md`
- `packages/workflow/agents/yaawn-worktrees.md`
- `packages/workflow/yaawn/metrics/README.md`
- `.yaawn/metrics/README.md`
- `.yaawn/lib/yaawn-step-push.ts`
- `.yaawn/lib/yaawn-step-push.test.ts`
- `.yaawn/lib/yaawn-git.ts`
- `.yaawn/skills/yaawn-implement/scripts/step-usage.ts`
- `.yaawn/skills/yaawn-implement/scripts/step-usage.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/metrics-commit.ts`
- `.yaawn/skills/yaawn-implement/scripts/parallel.ts`
- `.yaawn/skills/yaawn-implement/scripts/parallel.test.ts`
- `.yaawn/skills/yaawn-implement/SKILL.md`
- `.yaawn/skills/yaawn-implement/assets/session-prompt.md`
- `.yaawn/skills/yaawn-implement/assets/fix-prompt.md`
- `.yaawn/skills/yaawn-implement/assets/verify-fix-prompt.md`
- `.yaawn/skills/yaawn-implement/assets/summarize-prompt.md`
- `.yaawn/skills/yaawn-implement/assets/review-prompt.md`
- `.yaawn/skills/yaawn-refine/SKILL.md`
- `.yaawn/skills/yaawn-design/SKILL.md`
- `.yaawn/skills/yaawn-document/SKILL.md`
- `.yaawn/skills/yaawn-verify/SKILL.md`
- `.yaawn/skills/yaawn-extract-learnings/SKILL.md`
- `.yaawn/yaawn-worktrees.md`

### LLM Plan

1. **[git + metrics]** Vertical slice, the happy path end to end through the existing CLI boundary `step-usage.ts finish <step> --issue <n> --outcome done`:
   - Create `packages/workflow/agents/lib/yaawn-step-push.ts` with the public function `commitAndPushStep({ worktree, step, issue, mainCopyOf, run })`. It returns `{ result: "pushed" | "nothing" | "failed", line }` and prints that one line.
   - Happy path only, in an issue worktree on a branch without upstream:
     - `git add -A`;
     - commit with subject `chore(yaawn): <step> step for #<n>` and footer `Refs #<n>`;
     - `push -u <remote> <branch>` through `gitPushUnattended`. The remote comes from the existing `upstreamRemote`, run in the main copy (`mainCopyOf()`), never in the issue worktree.
   - Print `step-push: pushed <step> for #<n> to <branch> (<sha>)`.
   - Move `stepPattern` and `issuePattern` from `metrics-commit.ts` into this module, export them, and have `metrics-commit.ts` import them.
   - In `step-usage.ts`, extend `parseStepCommand` with `--outcome`. On `done`, `finishStep` calls `commitAndPushStep` after it appends the metric line.
   - All git calls use argument arrays.

   Prove it with one test in `step-usage.test.ts` through `runStepUsage`/`finishStep` with real temporary repos (the existing `temp-git` fixture: `initGitRepo`, bare origin). The remote branch must hold one commit with the exact subject and footer, containing the metric line and the worktree's other changes, and the branch must now have an upstream. This test must be green before any further test.
2. **[git]** Push to an existing upstream and the rebase-and-retry: when an upstream is set, push `HEAD:<upstream ref>`. When the push fails, fetch the remote branch through a new `gitFetchUnattended` in `lib/yaawn-git.ts` (same non-interactive env and 120 s timeout as `gitPushUnattended`). If the fetched ref is not an ancestor of HEAD, rebase onto it and push once more. Tests in `packages/workflow/agents/lib/yaawn-step-push.test.ts` at `commitAndPushStep`: the remote moved ahead without conflict → rebased and pushed; a second rejection → failure line.
3. **[git]** Failure paths, each ending in exactly one `step-push: not pushed — <cause>; changes kept in <worktree>` line with `gitErrorReason`/`redactedGitError` text and the short SHA of a kept local commit:
   - a rebase conflict runs `rebase --abort` and leaves HEAD on the local commit;
   - an upstream is set but the remote ref is gone (fetch finds no ref) → "branch no longer exists on the remote";
   - unreachable remote;
   - no remote to push to;
   - a pre-commit or commit-msg hook fails → changes stay uncommitted;
   - a pre-push hook rejects (`rejectPushes`) → the local commit is kept.

   No `--no-verify` anywhere. Cover each in `yaawn-step-push.test.ts`, including that credentials in a remote URL never appear in the line.
4. **[git]** Guards, all fail closed with the failure line and no git write. The module refuses when:
   - the worktree's real path is the main copy (the existing `mainCopy()`), or its root is not a worktree root;
   - the branch is the default branch, or not the issue's `yaawn/<n>-…` / `prototype/yaawn-<n>-…` branch;
   - HEAD is detached;
   - a rebase or merge is already in progress.

   Add the secret guard: after `git add -A`, if a staged path matches `.env` or `.env.*` (except `*.example` and `*.sample`), `*.pem`, `*.key`, `*.p12`, `*.pfx`, `id_rsa*`, or `id_ed25519*`, unstage everything, commit nothing, and name the paths in the line. Test each guard, with a positive and a negative case for the secret list (`.env.example` passes).
5. **[git]** Clean tree:
   - Nothing to commit and nothing pending: return `nothing`, push nothing, and print `step-push: nothing to push`.
   - Nothing to commit but unpushed local commits: make no commit and push the waiting commits through the same `-u` and rebase-retry path.

   Test both cases.
6. **[metrics]** The failed and missing outcomes of `step-usage.ts finish`:
   - On `failed`, or a missing or unknown `--outcome`, call today's `commitMetricsChanges` unchanged.
   - A missing or unknown value also prints `step-usage: --outcome missing — treated as failed`.
   - The marker is still removed in `finally`, and `finish` still never exits non-zero.

   Tests in `step-usage.test.ts` with real temp repos:
   - `failed` commits and pushes only `.yaawn/metrics` and leaves other changes uncommitted;
   - a missing flag behaves like `failed` and warns;
   - the main copy is never committed.
7. **[implement]** `parallel.ts`, at run end and on the stop path (`finishShutdown`):
   - lanes in state `done` get `commitAndPushStep` with step `implement`;
   - failed and stopped lanes keep `commitMetricsChanges` through `commitLaneMetrics`, narrowed to non-done lanes;
   - after each done lane's push, append its step-push line to the lane's saved result block in `.yaawn/plans/` (left uncommitted, carried by verify's green commit), and show it in the printed combined result and the stop-path summary.

   Tests in `parallel.test.ts`: a done lane's code is committed and pushed; a failed lane's code stays uncommitted with only metrics committed; the stop path pushes done lanes.
8. **[workflow docs]** Step SKILLs in `packages/workflow/agents/skills/`:
   - `yaawn-refine`, `yaawn-design`, `yaawn-document` and `yaawn-verify` pass `--outcome` on every end path:
     - refine: `done` once the issue is saved, `failed` on any later stop;
     - design: `done` after the plan review, `failed` on every stop;
     - document: `done` after the save, `failed` on stops before it;
     - verify: `done` when the result passed, `failed` on early stops, a gate block, or `Result: failed`.
   - Each skill relays the `step-push:` line in one line.
   - Rewrite each "Record the usage" section, including the "only writes" bullets and design's hard rule on allowed writes, to cover the green commit and push.
   - Verify step 6: after `finish verify --outcome done`, run `verify.ts finish <issue>` right away when the line says pushed. When it says not pushed, relay it and stop.
   - Remove verify's never-commit/push rules (out-of-scope line, "tell the developer to commit and push", "Do not commit or push it yourself", "Never commit or push yourself"). Keep "commit and push by hand" only as the fallback after a failed step-end push.
9. **[implement / workflow docs]** Drop the agent prohibitions:
   - in `yaawn-implement/SKILL.md`: "never merges, commits, or pushes", the out-of-scope "committing", and "never commit or push" in reporting;
   - in the five prompts in `yaawn-implement/assets/`: the never commit/push/add/merge/rebase lines;
   - in `yaawn-extract-learnings/SKILL.md`: its never-commit lines.

   Rewrite the done-lane and prototype-lane guidance in `yaawn-implement/SKILL.md` to "the run pushed the branch; push by hand only if its summary shows a step-push failure". Nothing tells lane agents to commit.
10. **[repo docs]**
    - `AGENTS.md`: remove the "Never commit, push, or rebase" section and its publish exception.
    - `.agents/skills/publish/SKILL.md`: drop the sentence calling its commit "the one commit and push AGENTS.md allows".
    - `packages/workflow/agents/yaawn-worktrees.md`: rewrite step 2 "commit and push" and the line at :34 to the step-end push.
    - `packages/workflow/yaawn/metrics/README.md` and `.yaawn/metrics/README.md`: green steps commit everything and push with `-u`; failed steps commit metrics only.
11. **[website]** `index.html`: update the implement card ("Never commits or pushes the code"), the setup passage ("Never commits or pushes"), and the metrics passage ("metrics-only commit… pushes the branch when it has…") to describe the step-end push. A green step commits and pushes the issue branch; a failed step pushes only its metrics.
12. **[package]** Run `npm run sync:self` so every `.yaawn/` payload copy above matches `packages/workflow/agents/`.
