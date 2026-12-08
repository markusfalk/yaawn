## Summary

If an issue is renamed after its worktree was created, the workflow steps no longer use that worktree. Its overnight run fails within seconds, before any stage runs, and suggests a relaunch that fails the same way, so the issue is stuck until someone finds the cause by hand.

## Steps to reproduce

1. Refine, design, and document an issue. Its worktree and branch are created when refine ends, with names taken from the issue's title.
2. On GitHub, rename the issue so the start of its title changes — the part its branch name was built from. For example, #201 went from "…on native Windows" to "…on Windows through WSL2".
3. Launch the overnight implement run for that issue.
4. Wait a few seconds for the lane to end.
5. Relaunch the run, as the result suggests.

## What is the current behavior?

- Pre-flight passes, and the walk-away banner and the "started" line print.
- About seven seconds later the lane fails with "the lane ended without a result before its first stage — relaunch the lane". Every stage reads "not run".
- Neither the terminal nor the result names the reason, and the run metrics record the cause as unknown.
- Every relaunch fails the same way. The only ways out are to move the worktree by hand to a name that matches the new title, or to rename the issue back.

## What is the expected behavior?

- After a rename, every workflow step — refine, design, document, the overnight run, and verify — keeps working in the issue's existing worktree and branch, under their names from before the rename.
- If the issue's branch exists on the remote but has no worktree on this machine, the step opens one from that branch under its old name, so earlier work is never left behind.
- If a step finds more than one worktree or branch for the issue, it stops and names them all so the developer picks one; it never guesses.
- If an overnight lane can't use the issue's worktree, pre-flight skips that issue before the walk-away banner, with one line naming the reason and what the developer must do; the other issues launch, and it never suggests a relaunch that would fail the same way.

## Relevant logs and/or screenshots

## Environment

- System: yaawn workflow steps (refine, design, document, overnight implement run, verify), bare-repo worktree layout
- App-Version: @yaawn/workflow 1.0.1
- OS: macOS 26.7.3
- Browser:
- Browser-Version:
- Screen Resolution:

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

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

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | Do design, document, verify, and the step recorders also miss the worktree after a rename today? Settle it by trying the steps. | /yaawn-grill-design | Code reading: with a local checkout they find it (prefix match), but first-match-wins, and a checkout under the new title silently wins as the exact name. Without a local checkout they miss the old local or remote branch and start a fresh `yaawn/<n>-<new>` from HEAD, because `lib/yaawn-start-point.ts` looks up only the exact title-derived name. Only the overnight lane child fails hard: `overnight.ts:60` checks the title-derived folder. LLM Plan steps 3 and 5–7 prove each step after a rename with tests. |
| 2 | Should a separate issue make a lane that dies before its first stage name its reason in the result and metrics? Today the child's stderr reaches only `run.tail`, `failedLaneResult` drops it, and the cause is recorded as `unknown`. | Product owner | Yes — a separate issue makes a lane that dies before its first stage name its reason in the result and metrics |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Rollout strategy | Ship directly (no flag) | flag: no — bug fix, revert is enough |
| 2 | Domain access | Worktree domain `lib/yaawn-worktrees.ts` public resolver for refine, design, document, the overnight run (pre-flight, launch, lane child), verify, and the step recorders | One rule for every step; `save-plan.ts`, `step-usage.ts`, and `lib/yaawn-worktree-check.ts` stop reading `git worktree list` with their own rules. The branch-prefix checks in `yaawn-step-push.ts` and `yaawn-worktree-removal.ts` stay: they classify a branch, they don't look one up |
| 3 | Scope | Every workflow step that opens an issue's existing worktree, not only the overnight lane | A renamed issue must keep working end to end |
| 4 | Names after a rename | Branch and worktree keep their names from before the rename; a slugless `yaawn/<n>` is never matched by number alone | Settled by ADR git-0001: the name is fixed at creation; old slugless branches are not looked up |
| 5 | Step push and main merge | Green steps keep committing and pushing the resolved branch under its old name, and an opened or reused worktree takes in main by merge, never rebase | Settled by ADRs git-0002 and git-0003 |
| 6 | Missing local worktree | A step, verify included, opens a worktree from the existing local or remote branch under that branch's name | Earlier work is never left behind |
| 7 | Identity | Every step finds the issue's branch by issue number: any `yaawn/<n>-<slug>` (`prototype/yaawn-<n>-<slug>` for a prototype) as a local checkout, a local branch, or a remote branch. The title-derived name is used only when none exists | No stored state that can drift; exact-title-first would let a new-title branch win silently |
| 8 | Two matches | Distinct branch names count across local checkouts, local branches, and remote branches; the same name locally and on the remote is one match. Two or more stop the step with `FAIL #<n> has more than one branch — <branch> (worktree <path> \| on <remote> only), …; keep one, then rerun` | Nothing is guessed |
| 9 | Remote lookup | One unattended, time-bounded `git ls-remote <remote> refs/heads/<prefix>*` per resolve, against the main copy's upstream remote as `yaawn-start-point.ts` picks it; unreachable remote stops the step with the reason; no upstream remote means no remote matches | Authoritative; remote-tracking refs are never pruned and would cause false two-match stops |
| 10 | Lane child check | `overnight.ts` `runLaneCommand` calls the same resolver as the orchestrator and requires its toplevel to be the one resolved checkout; `runsInOwnWorktree` and `worktreePath` go away | Both sides share one rule; the guard against running in the main copy stays |
| 11 | Unusable worktree at launch | Every resolver failure of one issue — two branches, a stale or missing checkout folder, a found branch whose folder is taken, and today's whole-launch "exists but is not a git worktree" — skips only that issue with `#<n> not launched — <reason>; <what to do>` before the walk-away banner; the other issues launch. Remote unreachable and no bare layout still block the whole launch with `FAIL` | The developer learns it while still at the keyboard, and no relaunch is suggested that fails the same way |
| 12 | Pre-flight remote listing | One `ls-remote` per launch covers every issue's prefix | No network call per issue |
| 13 | Stale checkout | A matching checkout whose folder is missing or prunable stops with "restore it or run `git worktree prune`"; never auto-prune | Fails closed with the fix |
| 14 | Folder taken | A found branch whose derived folder exists but is not its worktree stops, naming the folder and saying to move it away | Never overwrites a folder |
| 15 | Recorder ambiguity | With two branches, `step-usage.ts` prints one `step-usage:` line naming them and records, commits, and pushes nothing; it never blocks | The recorder never blocks a step and never guesses |
| 16 | Number-only callers | Callers that know only the issue number search both `yaawn/<n>-` and `prototype/yaawn-<n>-`; a hit on each counts as two matches | Keeps today's number-only reach without guessing |
| 17 | Interfaces | `laneWorktreeAndBranch` becomes the resolver with a discriminated result: existing checkout, branch to open, none (title-derived), ambiguous, fail. `ensureWorktree` and `resolveStartPoint` are reused for the found branch. Dead `worktreePath`, `runsInOwnWorktree`, `laneWorktreePath`, and save-plan's own `issueBranchPattern` are removed | Reuses the existing abstractions; every caller is internal and changes in the same pull request |
| 18 | Locked checkout | Each caller keeps its existing locked handling | Out of this bug's scope |
| 19 | Already-stuck issues | No migration; issues stuck today are fixed by hand | The developer already fixed the older runs |
| 20 | Early lane death reason | Out of scope; Question 2 asks for a separate issue | Keeps this bug to the rename; it would change acceptance criteria owned by /yaawn-refine |
| 21 | Security (A05/A01) | Only branches named `<prefix><slug>` with a slug of `[a-z0-9-]+` count. Every ref name from `ls-remote` or `for-each-ref` passes `assertBranchName` and goes to git as an argv element, never through a shell. The folder for a found branch is built from that validated name | A remote ref can never put `/` or `..` into a path |
| 22 | Security (A10) | Every resolver failure fails closed with a reason and the fix to apply; the lookup never guesses, never auto-prunes, never deletes a branch or folder | Errors must not leave work behind or destroy it |

### Files to Change

- `packages/workflow/agents/lib/yaawn-worktrees.ts`
- `packages/workflow/agents/lib/yaawn-worktrees.test.ts`
- `packages/workflow/agents/lib/yaawn-bare-layout.fixture.ts`
- `packages/workflow/agents/lib/yaawn-porcelain.ts`
- `packages/workflow/agents/lib/yaawn-porcelain.test.ts`
- `packages/workflow/agents/lib/yaawn-worktree-names.ts`
- `packages/workflow/agents/lib/yaawn-worktree-names.test.ts`
- `packages/workflow/agents/lib/yaawn-start-point.ts`
- `packages/workflow/agents/lib/yaawn-start-point.test.ts`
- `packages/workflow/agents/lib/yaawn-worktree-check.ts`
- `packages/workflow/agents/lib/yaawn-worktree-check.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/issue-worktree.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/issue-worktree.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/overnight.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/overnight.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/lanes.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/leftover-sessions.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/lane-output.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.test.ts`
- `packages/workflow/agents/skills/yaawn-verify/scripts/verify.ts`
- `packages/workflow/agents/skills/yaawn-verify/scripts/verify.test.ts`
- `packages/workflow/agents/skills/yaawn-document/scripts/save-plan.ts`
- `packages/workflow/agents/skills/yaawn-document/scripts/save-plan.test.ts`
- `packages/workflow/agents/yaawn-worktrees.md`
- `packages/workflow/agents/skills/yaawn-implement/SKILL.md`
- `packages/workflow/agents/skills/yaawn-verify/SKILL.md`
- `packages/workflow/agents/skills/yaawn-design/SKILL.md`
- `packages/workflow/agents/skills/yaawn-document/SKILL.md`

### LLM Plan

1. **[worktree + implement]** Vertical slice — the regression test for #201. In `overnight.test.ts`, write a test at the lane command: the issue's checkout sits on `yaawn/<n>-<old>` in folder `yaawn-<n>-<old>`, the issue's title now slugs to `<new>`, and the lane child started in the old checkout runs instead of throwing `lane #<n> must run in its worktree …`. Make it pass. `laneWorktreeAndBranch` in `lib/yaawn-worktrees.ts` finds the checkout by issue number: any checkout on `yaawn/<n>-<slug>` (`prototype/yaawn-<n>-<slug>` for a prototype), with no exact-title-first step. `overnight.ts` `runLaneCommand` requires its toplevel (`samePath`) to equal the resolved checkout. Remove `runsInOwnWorktree` and `worktreePath`, which lose their last caller. Keep the test green before writing any other test.
2. **[worktree]** Complete the resolver in `lib/yaawn-worktrees.ts` with a discriminated result: `checkout` (path, branch), `open` (branch found locally or only on the remote, plus the folder built from that branch's name), `none` (title-derived path and branch, as today), `ambiguous` (every distinct branch with its checkout path or "on <remote> only"), and `fail` (reason and fix).
   - Read local checkouts from porcelain, local branches with `for-each-ref refs/heads/<prefix>*`, and remote branches with one `gitLsRemoteUnattended(<remote>, refs/heads/<prefix>*)` against `upstreamRemote()` from `lib/yaawn-start-point.ts`. Without an upstream remote there are no remote matches. An unreachable remote is a `fail` with the reason.
   - Accept an optional pre-fetched remote listing, so pre-flight lists once per launch (step 4).
   - Count distinct branch names. Only `<prefix>[a-z0-9-]+` names count: add the validator in `lib/yaawn-worktree-names.ts`, and pass every ref name through `assertBranchName` as an argv element.
   - A slugless `yaawn/<n>` matches only as the title-derived name when the caller passes the title (ADR git-0001). Number-only callers (no labels) search both the `yaawn/<n>-` and `prototype/yaawn-<n>-` prefixes.
   - `fail` cases: a matching checkout that is prunable or whose folder is missing ("restore it or run `git worktree prune`"; never prune), and an `open` branch whose folder exists but is not its worktree (name the folder; say to move it away).
   - In `lib/yaawn-porcelain.ts`, replace the first-match `issueEntryFromPorcelain` and `anyIssueWorktreeFromPorcelain` with a function that lists every matching checkout. Remove the unused `laneWorktreePath`.
   - Add `lib/yaawn-worktrees.test.ts` on the temp bare-repo fixture (`lib/yaawn-bare-layout.fixture.ts`), one test per case:
     - a renamed issue with a local checkout
     - a local branch only
     - a remote branch only
     - the same name locally and on the remote (one match)
     - two distinct names (ambiguous)
     - the prototype prefix
     - a number-only lookup across both prefixes
     - a non-slug branch ignored
     - an unreachable remote (fail)
     - a stale checkout (fail)
     - a taken folder (fail)
     - no branch (title-derived `none`)
   - Update `yaawn-porcelain.test.ts`, `yaawn-worktree-names.test.ts`, and `yaawn-start-point.test.ts` for what changed.
3. **[implement]** Route `issue-worktree.ts` through the resolver. It is the creation path for the end of refine (through `step-usage.ts` `ensureIssueWorktree`), design, document, and the pre-launch and lane-start updates. `checkout` is reused. `open` calls `ensureWorktree(<folder from branch>, <found branch>)`, which reuses `resolveStartPoint`: a local branch is checked out, a remote-only branch is tracked. `none` creates the branch as today. `ambiguous` prints the two-branch `FAIL` line from Design Decision 8. `fail` prints `FAIL <reason>`. Both exit nonzero and change nothing. In `issue-worktree.test.ts`, test a renamed issue whose old branch is only on the remote, only local, and alongside a second branch.
4. **[implement]** Pre-flight and launch.
   - `lanes.ts` `laneWorktreeAndBranchFor`, `preflight.ts`, `parallel.ts`, and `leftover-sessions.ts` use the resolver result. Pre-flight lists the remote once for every lane's prefix and passes the listing in.
   - Every per-issue `ambiguous` or `fail` result skips that issue: one `#<n> not launched — <reason>; <what to do>` line, using the `notLaunchedLine` format (`parallel.ts`, through `lane-output.ts` if the line moves there), before the walk-away banner and again at the run's end, while the other issues launch. This includes today's whole-launch `worktreeFailures` "exists but is not a git worktree", which becomes a per-issue skip.
   - Project-wide failures still `FAIL` the whole launch: remote unreachable during the shared listing, and no bare layout.
   - When every issue is skipped, the process exits before the banner, as it does today when every lane is dropped.
   - The skip line never suggests a relaunch.
   - In `preflight.test.ts` and `parallel.test.ts`, test that a two-branch issue prints its not-launched line before the banner while another issue launches, that a not-a-worktree folder skips only its issue, and that an unreachable remote blocks the launch.
5. **[verify]** `lib/yaawn-worktree-check.ts` resolves through the resolver.
   - `checkout` keeps today's stale and locked handling.
   - `ambiguous` and `fail` are failed checks with the resolver's message.
   - On `open`, `verify.ts` opens the worktree with `ensureWorktree` under the branch's name and verifies there.
   - Only `none` keeps the `WARN … verifying the main copy` fallback.
   - In `yaawn-worktree-check.test.ts` and `verify.test.ts`, test a renamed issue with a checkout, with a remote-only branch (opened, then verified there), and with two branches (fail).
6. **[document]** `save-plan.ts` finds the plan's worktree through the number-only resolver. Remove its own `issueBranchPattern` and direct porcelain reads. Ambiguity stops with the two-branch message. Keep the existing several-plan-holders stop. In `save-plan.test.ts`, test a renamed issue (plan found in the old checkout) and two branches (stop).
7. **[implement]** `step-usage.ts` uses the resolver for its lookups: the verify recorder's porcelain read, and creation through `ensureIssueWorktree` from step 3. With `ambiguous` or `fail`, it prints one `step-usage:` line naming the branches or the reason, records, commits, and pushes nothing, and exits cleanly. In `step-usage.test.ts`, test that a renamed issue's usage lands in the old checkout's metrics log, and that two branches print the line and record nothing.
8. **[docs]** Describe the new lookup.
   - `packages/workflow/agents/yaawn-worktrees.md`: number-based lookup over local checkouts, local branches, and remote branches; the two-branch stop; opening a found branch under its own name.
   - `skills/yaawn-implement/SKILL.md`: the worktrees bullet, and the new per-issue `not launched` reasons in the pre-launch description and the run-end relay.
   - `skills/yaawn-verify/SKILL.md`: verify opens the worktree from a found branch, and the main-copy `WARN` appears only when no branch exists.
   - `skills/yaawn-design/SKILL.md` and `skills/yaawn-document/SKILL.md`: add the two-branch `FAIL` to the `issue-worktree.ts --update` FAIL list.
