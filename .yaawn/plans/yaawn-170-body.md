<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want every workflow step that works in an issue's existing worktree — design, document, the implement step, and each overnight lane as it starts — to bring that worktree up to date with the latest shared main branch first, even when its branch already holds commits from earlier steps, so that plans and overnight lanes never build on code that misses main's latest changes and I never have to stop a run to merge main by hand.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** an issue whose worktree is behind the shared main branch and whose branch holds commits from earlier steps
  - [ ] **When** the Developer starts design, document, or the implement step for the issue
    - [ ] **then** the worktree holds the latest main before the step reads any code, changes the plan, or launches the overnight run
    - [ ] **then** the issue's own commits and any uncommitted changes in the worktree are kept
    - [ ] **then** an update that met no clash shows no message
- [ ] **Given** main's changes clash with the issue branch's own commits or with uncommitted changes in its worktree
  - [ ] **When** the Developer starts design, document, or the implement step for the issue
    - [ ] **then** the step settles the clash itself, without asking first
    - [ ] **then** at the very end of the step, the Developer sees each clashing file and how it was settled
- [ ] **Given** a step cannot settle a clash
  - [ ] **When** it happens during design or document
    - [ ] **then** the step undoes the update, leaves the worktree as it was, names the clashing files, and stops before any other work
  - [ ] **When** it happens during the implement step
    - [ ] **then** that issue's lane is not launched, and the end of the step names it with its clashing files
    - [ ] **then** every other lane launches on the latest main
- [ ] **Given** an overnight run launches — first launch or relaunch — and the shared main branch moved ahead of a lane's branch
  - [ ] **When** the lane starts, also hours after the launch
    - [ ] **then** its first session of that run works on main as it is at the lane's start
    - [ ] **then** progress the lane made in an earlier run is kept
    - [ ] **then** no note asks the Developer to merge main by hand
- [ ] **Given** main's changes clash with a lane's own work as the lane starts
  - [ ] **When** the run settles the clash unattended
    - [ ] **then** the lane's result names each clashing file and how it was settled
  - [ ] **When** the run cannot settle the clash or cannot reach the shared main branch
    - [ ] **then** the lane still starts, on the base it has
    - [ ] **then** the lane's result says it is still behind main and why
    - [ ] **then** the run brings main in again before verification
- [ ] **Given** an issue's worktree is already up to date with the latest main
  - [ ] **When** any of these steps or a lane starts
    - [ ] **then** the worktree stays unchanged and nothing mentions it

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

Today only overnight lanes try to catch up with main, and only by a fast-forward. A fast-forward moves the branch forward to main and works only while the branch has no commits of its own; otherwise a note asks the Developer to merge main by hand. Design and document do not update the worktree at all. After this change, one shared update routine, `updateWorktreeFromMain` in the new `lib/yaawn-worktree-update.ts`, brings the issue's worktree up to date with the remote main branch, and every step runs it before any other work.

```mermaid
flowchart TD
  A["Fetch remote main"] -->|unreachable| U["Report: main not reachable"]
  A --> B{"Worktree behind main?"}
  B -->|no| N["Nothing changes, nothing printed"]
  B -->|yes| C["Commit uncommitted changes"]
  C --> D{"Branch has own commits?"}
  D -->|no| F["Fast-forward to main"]
  D -->|yes| M["Merge main"]
  M -->|no clash| OK["Updated"]
  M -->|clash| S["Conflict session settles the clashing files"]
  S --> K{"Settled cleanly?"}
  K -->|yes| R["Commit the merge with one note per file"]
  K -->|no| X["Undo the whole update"]
```

Uncommitted changes are committed first, so a clash with them becomes an ordinary merge clash. The conflict session is a headless agent session: it may edit only the clashing files, runs no git writes, and writes one line per file on how it settled it. "Settled cleanly" means no conflict marker is left, no other file changed, and the merge commit succeeds. Undo puts the worktree back exactly as it was, uncommitted changes included.

```mermaid
flowchart LR
  subgraph Attended["Developer at the computer"]
    DS["/yaawn-design"]
    DC["/yaawn-document"]
  end
  subgraph Unattended["Overnight launcher"]
    PL["Before launch: every existing lane"]
    LS["Right before each lane starts"]
  end
  DS --> CMD["issue-worktree.ts --update"]
  DC --> CMD
  PL -->|separate process| CMD
  LS -->|separate process| CMD
  CMD --> LIB["Shared update routine"]
  LIB -->|clash| CS["Conflict session"]
```

The callers differ in what they do when the update cannot finish. Design and document stop with a `FAIL` line on an unsettled clash, an unreachable remote, an unfinished git operation, or an overnight run that is active on the issue. The launcher runs the update a second time right before each lane starts, so a lane that starts hours after the launch still begins on main as it is then. Before launch, an unsettled clash keeps only that one lane from launching. At a lane's start, nothing stops the lane: it starts on the base it has, its result says it is still behind main and why, and verify's existing main merge brings main in before the pull request.

Settled clashes are reported, not asked about. The per-file lines go into the merge commit's message and into a small note in the worktree's git folder. At the end of design or document, the usage recorder prints them as `main: <file> — <how>` and deletes the note; in an overnight run they are added to the lane's result.

Two smaller changes support this. The step-end push now rebases with `--rebase-merges`, so the main merge commit survives when the remote issue branch moved ahead; a plain rebase would flatten it and copy main's commits onto the issue branch. The old fast-forward-only helper and its "merge by hand" note are removed.

Each slice is proven with tests on temporary git repositories: a remote main that moves ahead, a branch with its own commits, uncommitted changes, a stand-in conflict session that settles a clash, leaves markers, or edits another file, and the launcher dropping a lane or still starting it.

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | Do design and document read code from the issue worktree or the main copy — where does a worktree behind main actually make a plan stale? | /yaawn-grill-design | Design reads code from the freshly synced main copy; only the glossary, the ADRs, and the plan files come from the worktree, and document reads only the plan file. A worktree behind main makes the glossary and ADRs stale and lets clashes in them wait until the overnight run — not the code. |
| 2 | How does a lane pick up main as it is at its own start (the main copy is synced only at launch), and how does that fit #164's main merge before verify? | /yaawn-grill-design | At each lane's own start the launcher runs `issue-worktree.ts <n> --update --unattended` as a child process, which fetches the remote default branch fresh and merges it before the lane is spawned. #164's `bringInFirst` before verify stays unchanged and brings main in again for a lane that started behind. |
| 3 | What counts as a settled clash, and what counts as one the step or the run cannot settle? | /yaawn-grill-design | Settled: the one conflict session leaves no conflict marker, changes only the clashing files, and the merge commit succeeds. Unsettled: markers left, other files changed, the session failed or gave up, a merge that failed without conflicts, or a failed commit. No build or test check, no second session. An unreachable remote is not a clash; it follows the "cannot update" rules. |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Rollout strategy | Ship directly (no flag) | flag: no — pre-1.0, a revert is enough; a flag would keep the old path alive for nothing |
| 2 | Domain access | git domain: new lib `lib/yaawn-worktree-update.ts` (`updateWorktreeFromMain`) on `lib/yaawn-main-merge.ts`; yaawn-implement: the conflict session, passed in as a resolver; every caller goes through `issue-worktree.ts <issue> --update` | Git logic stays in the shared lib and session spawning in implement's scripts; the lib never imports skill code |
| 3 | Launcher runs the update | The main copy's `issue-worktree.ts <n> --update --unattended` as a child process per lane, at pre-launch and at each lane's start; the child chdirs into the worktree for the conflict session | The repair guard and `runSession` work on `process.cwd()`, and the launcher runs parallel lanes in one process; a child keeps them unchanged at about a second of tsx startup per lane |
| 4 | Lane-start update | In the launcher (`parallel.ts` `runLane`) before the lane is spawned: fetch the remote default branch fresh, merge it, settle any clash, then spawn; replaces `fastForwardWorktree` | A lane runs its own worktree's orchestrator, so an update inside the lane would run stale code |
| 5 | Clash settler | One shared headless conflict session everywhere (design, document, pre-launch, lane start): `assets/conflict-prompt.md`, editing only the clashing files; the script then commits the merge or undoes it | One mechanism, the same clash rules everywhere; design and document keep their no-code hard rule |
| 6 | Settled clash | No marker left, only the clashing files changed, merge commit succeeded (`checkResolution` + `commitResolvedMerge`); anything else is unsettled; one session, no build or test check | Reuses #164's checks; design and document may not run builds, lanes verify later |
| 7 | Uncommitted changes | Commit every worktree change first (`git add -A`) as `chore(yaawn): <step> work before merging main for #<n>`, then merge; undo = abort the merge, then `reset --mixed` to the commit before the update | A collision becomes an ordinary clash; undo leaves the files uncommitted again; a green step end commits everything anyway (ADR git 0002) |
| 8 | Branch without own commits | Fast-forward to the remote main; every other branch is merged with `--no-ff` | No needless merge commit, e.g. for a lane worktree just created at lane start |
| 9 | Already up to date | No commit, no merge, no output | Nothing to do, nothing to mention (from issue) |
| 10 | Pre-launch update | Inside `overnight.ts run` (`runMany`): after the main copy sync and before the pool, every lane whose worktree exists is updated; an unsettled clash drops only that lane, printed as `#<n> not launched — clash in <files>: <why>`; settled clashes print before the banner; an unreachable remote drops nothing | One code path, no skip list for `--ready`; the lane's own start-time update still runs |
| 11 | Lane start that cannot update | Unsettled clash or unreachable remote: the worktree is left as it was, the lane starts on its base, and its result reads `main: still behind <remote>/<branch> — <why>; the run brings main in again before verification`; verify's existing `bringInFirst` does that | The overnight run is affected by stops as little as it can be (from issue) |
| 12 | Unsettled clash in design or document | The update is undone and the step stops with `FAIL main not merged — clash in <files>: <why>; worktree left as it was` before any other work | Stopping is fine only while the Developer is at the computer (from issue) |
| 13 | Operation or run in progress | Design and document stop with a FAIL that names the open operation (e.g. verify's open clash) or the active overnight run, and change nothing; the launcher aborts a leftover merge (`abortLeftoverMerge`) before a lane's update, and pre-flight still refuses an active run | Never throw away a resolution the Developer has half finished |
| 14 | Unreachable remote in design or document | FAIL, worktree unchanged | The remote answered the main copy sync seconds before |
| 15 | Clash report | The conflict session writes one `<file>: <how>` line per clashing file to a report path; the script validates the lines and writes them into the merge commit body and a note in the worktree's git dir; `step-usage.ts finish` prints them as `main: <file> — <how>` and clears the note; unattended runs print them at once and the launcher appends them to the lane's result | Shown at the very end of the step, survives compaction, and stays in history for review |
| 16 | Conflict session outside a lane | Runs with the `fix` stage's agent, model, and effort, under the repair guard with the clashing files as the allowed files, label `main-update-conflict`, transcript and usage files under `.yaawn/plans/`; its tokens are not added to the design or document usage line | Reuses the repair stage's setup; the token gap is accepted for this story |
| 17 | Conflict prompt | One shared `assets/conflict-prompt.md` with placeholders for why the merge ran and for the report path; #164's lane callers pass their own reason | No second prompt asset to keep in line |
| 18 | Push rebase | `lib/yaawn-step-push.ts` `rebaseOrAbort` rebases with `--rebase-merges` | A plain rebase flattens the main merge and replays main's commits onto the issue branch; still "rebases once", so ADR git 0002 holds |
| 19 | Push | The update reaches the remote with the step's push; a settled, committed update may also ride along with a failed step's metrics push; an undone update never does | The recorder pushes the branch with every local commit; nothing half-done is pushed (refines the issue's Push decision) |
| 20 | Merge, not rebase | Issue branches take in main by merge, never by rebase | Settled by ADR git/0003 (`yaawn-0003-issue-branches-take-in-main-by-merge.adr.md`) |
| 21 | Remove the ff-only step | Delete `fastForwardWorktree` and its "…merge the main copy into it by hand" note | No note asks the Developer to merge main by hand (AC) |
| 22 | Relaunch | Every launch updates every lane at its start; progress logs are kept and only a changed fingerprint reruns verify | #54 promises the latest state on every launch, relaunch included (from issue) |
| 23 | Prototype lanes | Get the same update; `safeIssueBranch` already accepts `prototype/` branches | They still start on the latest main (from issue) |
| 24 | Latest main | The remote default branch as fetched by `fetchMain` | The same branch verify merges before the pull request (from issue) |
| 25 | No worktree yet | The step or lane creates it as today; the update then has nothing to merge or fast-forwards | Nothing to update (from issue) |
| 26 | Security | Report lines are untrusted: listed files only, control characters stripped, length capped; the conflict session never runs a git write; the pre-update commit refuses staged secrets; every failure restores the worktree or stops with a FAIL; the update never acts on the main copy or default branch; the issue number is digits only | OWASP A01, A02/A04, A05, A06/A08, A10 |
| 27 | Payload edits | Edit only in `packages/workflow/agents/`, then `npm run sync:self` | Settled by ADR package/0001 |
| 28 | Worktree layout | The update acts only on the issue's sibling worktree `yaawn-<n>-<slug>` on branch `yaawn/<n>-<slug>` (or `prototype/yaawn-<n>-<slug>`), never on the main copy | Settled by ADR git/0001 |
| 29 | Green-end push | The update's commits reach the remote only through the existing step and lane-end push, which never acts on the main copy or default branch | Settled by ADR git/0002 |
| 30 | Contact point | The update runs under the hood inside design, document, and the implement launch; no new user-facing skill or command | Settled by ADR workflow/0001 |

### Files to Change

- `packages/workflow/agents/lib/yaawn-worktree-update.ts`
- `packages/workflow/agents/lib/yaawn-worktree-update.test.ts`
- `packages/workflow/agents/lib/yaawn-main-merge.ts`
- `packages/workflow/agents/lib/yaawn-main-merge.test.ts`
- `packages/workflow/agents/lib/yaawn-worktrees.ts`
- `packages/workflow/agents/lib/yaawn-worktrees.test.ts`
- `packages/workflow/agents/lib/yaawn-step-push.ts`
- `packages/workflow/agents/lib/yaawn-step-push.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/issue-worktree.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/issue-worktree.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/main-update-conflict.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/main-update-conflict.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-specs.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-files.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/main-sync.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/assets/conflict-prompt.md`
- `packages/workflow/agents/skills/yaawn-implement/SKILL.md`
- `packages/workflow/agents/skills/yaawn-design/SKILL.md`
- `packages/workflow/agents/skills/yaawn-document/SKILL.md`
- `packages/workflow/agents/yaawn-worktrees.md`
- `packages/workflow/agents/yaawn-glossary.md`
- `.yaawn/lib/yaawn-worktree-update.ts`
- `.yaawn/lib/yaawn-worktree-update.test.ts`
- `.yaawn/lib/yaawn-main-merge.ts`
- `.yaawn/lib/yaawn-main-merge.test.ts`
- `.yaawn/lib/yaawn-worktrees.ts`
- `.yaawn/lib/yaawn-worktrees.test.ts`
- `.yaawn/lib/yaawn-step-push.ts`
- `.yaawn/lib/yaawn-step-push.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/issue-worktree.ts`
- `.yaawn/skills/yaawn-implement/scripts/issue-worktree.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/main-update-conflict.ts`
- `.yaawn/skills/yaawn-implement/scripts/main-update-conflict.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/session-specs.ts`
- `.yaawn/skills/yaawn-implement/scripts/session-files.ts`
- `.yaawn/skills/yaawn-implement/scripts/main-sync.ts`
- `.yaawn/skills/yaawn-implement/scripts/parallel.ts`
- `.yaawn/skills/yaawn-implement/scripts/parallel.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/step-usage.ts`
- `.yaawn/skills/yaawn-implement/scripts/step-usage.test.ts`
- `.yaawn/skills/yaawn-implement/assets/conflict-prompt.md`
- `.yaawn/skills/yaawn-implement/SKILL.md`
- `.yaawn/skills/yaawn-design/SKILL.md`
- `.yaawn/skills/yaawn-document/SKILL.md`
- `.yaawn/yaawn-worktrees.md`
- `.yaawn/yaawn-glossary.md`
- `.yaawn/yaawn-project-glossary.md`

### LLM Plan

All payload paths below are under `packages/workflow/agents/`; run `npm run sync:self` after the last payload change.

1. **[git]** Vertical slice: `issue-worktree.ts <issue> --update` brings an existing issue worktree whose branch has its own commits up to date with the remote default branch, silently. Add `updateWorktreeFromMain(lane, options)` to the new `lib/yaawn-worktree-update.ts`: guard with `safeIssueBranch`, `fetchMain`, `isBehindMain`, then `mergeMain` (`--no-ff`, `chore(yaawn): merge <remote>/<branch> for #<n>`). In `issue-worktree.ts`, add `--update`: open or create the worktree with `ensureIssueWorktree` as today, then call the update; print only `worktree: <path>`. Prove it with one test in the new `skills/yaawn-implement/scripts/issue-worktree.test.ts` (a temp bare remote from the existing fixtures `initRemote`/`bareLayoutProject`, remote main advanced after the worktree exists): HEAD contains the remote main, the branch's own commits are kept, and the output is only the `worktree:` line. — `lib/yaawn-worktree-update.ts`, `skills/yaawn-implement/scripts/issue-worktree.ts`
2. **[git]** The clean paths of the update, each with a test in `lib/yaawn-worktree-update.test.ts`: already up to date → no commit, nothing printed; a branch without own commits → `merge --ff-only`; uncommitted and untracked changes → committed first as `chore(yaawn): <step> work before merging main for #<n>` (generalize `laneWorkMessage`/`commitLaneWork` in `lib/yaawn-main-merge.ts` to take the step; keep `ensureNoSecretStaged`), then merged; a failed fetch → `unreachable` with the worktree unchanged; an operation in progress → fails before any write. Validate the issue number as digits only. — `lib/yaawn-worktree-update.ts`, `lib/yaawn-main-merge.ts`
3. **[git]** The clash path with an injected resolver `(files, reportPath) => Promise<void>`: on `conflict`, call the resolver, then `checkResolution`; settled → `commitResolvedMerge` with a body of validated report lines (only listed files, one line each, control characters stripped with `withoutControlCharacters`, length capped; a missing line reads `<file>: settled, no note`), and write the note `yaawn-main-update.json` into the worktree's git dir; unsettled, or a merge that failed without conflicts, or a failed commit → `abortMerge`, then `reset --mixed` to the commit before the update, so the worktree, HEAD, and uncommitted content are as they were. Return `up-to-date | updated | settled(lines) | unsettled(files, why) | unreachable(why)`. Test it with a stub resolver that resolves, leaves markers, or edits another file. — `lib/yaawn-worktree-update.ts`
4. **[implement]** The real resolver, `skills/yaawn-implement/scripts/main-update-conflict.ts`: build a conflict session spec in `session-specs.ts` with the `fix` stage's agent, model, and effort and the label `main-update-conflict` (transcript and usage paths in `session-files.ts`), give it a standalone `SessionHandle`, and run it with `runSession` under the repair guard (`takeRepairSnapshot`/`checkRepair`, allowed files = the clashing files), with the worktree as the process cwd. Generalize `assets/conflict-prompt.md` with placeholders for why the merge ran and for the report path, plus a section telling the session to write one `<file>: <how it was settled>` line per file there; `main-sync.ts` passes #164's reason so lane conflict sessions read as before. Wire the resolver into `issue-worktree.ts --update` (chdir into the worktree before resolving). Test the spec, the placeholders, and the guard's undo with a fake agent command in `main-update-conflict.test.ts`. — `skills/yaawn-implement/scripts/main-update-conflict.ts`, `session-specs.ts`, `session-files.ts`, `main-sync.ts`, `assets/conflict-prompt.md`
5. **[implement]** The two modes of `issue-worktree.ts --update`, tested in `issue-worktree.test.ts`. Attended (default, for design and document): settled → note only, nothing printed; unsettled → `FAIL main not merged — clash in <files>: <why>; worktree left as it was`, exit 1; unreachable → `FAIL main not merged — <why>; worktree left as it was`, exit 1; an operation in progress or an active overnight run on the issue (`otherActiveRuns`) → `FAIL` naming it, exit 1, nothing changed. `--unattended` (for the launcher): settled → print `main: <file> — <how>` lines, exit 0; unreachable → `main: still behind <remote>/<branch> — <why>; the run brings main in again before verification`, exit 0; unsettled → the same line with `clash in <files>: <why>`, exit 2; a leftover merge is aborted with `abortLeftoverMerge` before the update. — `skills/yaawn-implement/scripts/issue-worktree.ts`
6. **[implement]** Lane start in the launcher: in `parallel.ts` `runLane`, after `ensureWorktree`, replace `bringWorktreeUpToDate`/`fastForwardWorktree` with a child process `npx tsx <main copy>/.yaawn/skills/yaawn-implement/scripts/issue-worktree.ts <n> --update --unattended`, then spawn the lane whatever it returns (exit 1 adds a `main: still behind … — <why>` line), and append its `main:` lines to the lane's `run.result` the way the `step-push:` line is appended. Tests in `parallel.test.ts`: with `--max-parallel 1`, the remote main moves after launch and the waiting lane's first session sees it; an unsettled lane-start clash still starts the lane and its result has the `still behind` line; no output mentions merging by hand; relaunch keeps the progress log. — `skills/yaawn-implement/scripts/parallel.ts`
7. **[implement]** Pre-launch in `runMany`: after `syncMainCopy` and before `runPool`, run the same child for every lane whose worktree already exists, one at a time; exit 2 drops that lane and prints `#<n> not launched — clash in <files>: <why>`; settled `main:` lines print before the banner; exit 0 or 1 drops nothing. Test in `parallel.test.ts`: two lanes, one with an unsettled clash → only the other launches, and the dropped lane is named. — `skills/yaawn-implement/scripts/parallel.ts`
8. **[git]** Push keeps merges: `rebaseOrAbort` in `lib/yaawn-step-push.ts` runs `git rebase --rebase-merges --quiet <sha>`. Test in `lib/yaawn-step-push.test.ts`: the remote issue branch moved ahead and the local branch holds a main merge commit → after the push, the merge commit is still there and main's commits keep their ids. — `lib/yaawn-step-push.ts`
9. **[implement]** Clash report at the step's end: `step-usage.ts finish` (both outcomes) reads `yaawn-main-update.json` from the issue worktree's git dir, prints each line as `main: <file> — <how>`, and deletes the note; without a note it prints nothing. Tests in `step-usage.test.ts`. — `skills/yaawn-implement/scripts/step-usage.ts`
10. **[git]** Remove `fastForwardWorktree` and its tests from `lib/yaawn-worktrees.ts`/`lib/yaawn-worktrees.test.ts`, and its import in `parallel.ts`. — `lib/yaawn-worktrees.ts`
11. **[workflow skills]** Docs. `skills/yaawn-design/SKILL.md`: run `issue-worktree.ts <issue> --update` in step 1; on `FAIL`, stop before any other work, show the line, and record `--outcome failed`; relay the recorder's `main:` lines at the very end; add the update's commits, merge, and conflict session edits to the allowed writes. `skills/yaawn-document/SKILL.md`: run `issue-worktree.ts <issue> --update` right after Step 0, before reading the plan, with the same stop and relay rules and allowed writes. `skills/yaawn-implement/SKILL.md`: Worktrees (the update at pre-launch and at each lane's start, merge not ff-only), Main merge, launch output (`#<n> not launched …`, `main:` lines), and the result's `main:` lines. `yaawn-worktrees.md`: Workflow item 1 and the main copy sync section. `yaawn-glossary.md`: the "Main merge" entry. `.yaawn/yaawn-project-glossary.md`: "Main copy sync" (a lane starts from main as it is at its own start). Then run `npm run sync:self`. — `skills/yaawn-design/SKILL.md`, `skills/yaawn-document/SKILL.md`, `skills/yaawn-implement/SKILL.md`, `yaawn-worktrees.md`, `yaawn-glossary.md`
