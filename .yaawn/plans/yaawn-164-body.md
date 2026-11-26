<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want the overnight run to keep working on each lane until it is done, repairing the problems it meets on the way, so that the night turns into finished work and I don't fix and relaunch lanes by hand in the morning.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** a lane's stage fails on a problem inside the project — in the issue's own work, or outside it, such as another test, a script, a setting, or a declared package that is not installed
  - [ ] **When** the run meets the failure
    - [ ] **then** it repairs the problem and tries the stage again instead of failing the lane
    - [ ] **then** the lane ends done once every stage has passed
- [ ] **Given** a lane fails on a problem that is already fixed on the shared main branch
  - [ ] **When** the run meets the failure
    - [ ] **then** it brings the issue's branch up to date with main, keeps every commit the branch already has unchanged, and tries again
- [ ] **Given** bringing the branch up to date with main runs into a conflict
  - [ ] **When** the run can resolve the conflict
    - [ ] **then** it resolves it and goes on
  - [ ] **When** the run cannot resolve the conflict
    - [ ] **then** the lane fails and its result summary names the conflicting files
- [ ] **Given** the run has repaired failures in a lane
  - [ ] **When** the lane ends
    - [ ] **then** no test was skipped, disabled, or deleted, no test checks less than before, and the project's verification commands are unchanged
- [ ] **Given** the run has repaired something outside the issue's own work
  - [ ] **When** the lane ends done
    - [ ] **then** the repair is part of the issue's branch and pull request
    - [ ] **then** the result summary names it in one line, such as "Also repaired outside this issue: a test that depended on the system language"
- [ ] **Given** a stage keeps failing
  - [ ] **When** each repair session makes progress — more plan steps checked off in implement, readable reports for more parts of the change in review, more fix steps checked off in fix, or in verify the first failing command comes later in the list or the same command reports fewer problems
    - [ ] **then** the run keeps repairing
  - [ ] **When** two repair sessions in a row make no progress
    - [ ] **then** the lane fails
  - [ ] **When** the stage has used 10 repair sessions
    - [ ] **then** the lane fails
- [ ] **Given** a verification command runs longer than its time limit — 60 minutes unless the project sets another
  - [ ] **When** the run meets it
    - [ ] **then** it stops the command and repairs it like any other failing command
- [ ] **Given** a coding-agent session runs longer than its time limit — 2 hours unless the project sets another
  - [ ] **When** the run meets it
    - [ ] **then** it stops the session and the stage tries again like after any other failed attempt
- [ ] **Given** the coding agent's usage limit is reached during the run
  - [ ] **When** a lane needs the agent
    - [ ] **then** the lane waits until the limit resets, however long that takes, and goes on where it was
- [ ] **Given** the network or the coding agent's service is down
  - [ ] **When** a lane needs it
    - [ ] **then** the lane tries again with growing pauses for up to about an hour and goes on once it is back
    - [ ] **then** the lane fails if it is still down after that hour
- [ ] **Given** a stage fails on a cause outside the project — a tool the project does not declare, an expired agent login, or a full disk
  - [ ] **When** the run meets it
    - [ ] **then** the lane fails without spending repair sessions on it
- [ ] **Given** a lane failed for any reason
  - [ ] **When** the Developer reads the result summary
    - [ ] **then** it ends with one line naming exactly what the Developer must do to unblock the lane, such as "log in to the coding agent again", "install the missing tool", or "plan step 3 cannot pass — rework the plan"
- [ ] **Given** a lane ended done after repairs
  - [ ] **When** the Developer reads the result summary
    - [ ] **then** it shows the outcome only, without details of the repairs made inside the issue
- [ ] **Given** a prototype lane
  - [ ] **When** one of the stages it runs fails
    - [ ] **then** the same repair rules apply as for any other lane

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

#### What changes

Today a lane stops at the first problem it cannot pass. Verify gets at most 3 fix sessions, the other stages fail at once, and a usage limit longer than 5 hours ends the lane. After this change, every stage — implement, review, fix, and verify — runs inside one shared **repair loop**: code that tries the stage, works out why a try failed, repairs it, and tries again. Each stage plugs in three things: how to try, how to repair, and how to measure progress. Progress means more plan steps checked off (implement), more readable chunk reports (review), more fix steps checked off (fix), or the first failing command moving later in the list or reporting fewer problems (verify).

#### How a failed try is handled

```mermaid
flowchart TD
  A["Stage try"] -->|passes| P["Stage passed"]
  A -->|fails| C{"Cause check"}
  C -->|"outside: expired login, full disk, undeclared tool"| X["Lane ends"]
  C -->|"usage limit or outage"| W["Wait, then rerun"] --> A
  C -->|"inside the project"| M{"Behind remote main?"}
  M -->|"yes (not in review)"| G["Commit work, merge main"] --> A
  G -->|conflict| K["Conflict session"] --> A
  M -->|no| R["Repair session writes a verdict"] --> Q{"Guard and progress check"}
  Q -->|"progress, or budget left"| A
  Q -->|"budget used up or blocked"| F["Stage fails"]
```

The run first checks causes it can see on its own, so no agent session is spent on them. A **cause classifier** reads the output of all four agents (copilot, claude, vibe, codex). An expired login, a full disk, or a missing tool that no manifest or lockfile declares is outside the project: the lane ends and skips its remaining targets. A usage limit waits until the stated reset plus 30 seconds, or checks again with pauses growing to 30 minutes, with no overall limit. An outage (network error, HTTP 5xx, "overloaded") waits 1, 2, 4, 8, 15, then 30 minutes, and then ends the lane. A stop signal ends any wait at once.

Next, in implement, fix, and verify, the run fetches the remote main branch. If the branch is behind, the run commits the lane's work, merges main, and reruns the stage — main may already contain the fix. On a merge conflict, one conflict session may edit only the conflicting files. The run then checks and commits the merge itself, or aborts it and fails the lane, naming the files.

Only then does a repair session start: the stage's own prompt plus a shared repair block. The agent may repair anything inside the project, also outside the issue, and writes a one-line verdict: `repaired`, an outside cause, or `blocked`. The run treats that verdict as untrusted text. A missing verdict still counts; progress decides.

#### Guardrails

Before each repair or conflict session, the run takes a snapshot of the worktree. Afterwards a **repair guard** checks the change. The verification commands and CI config must stay the same. No test file may be deleted, and no skip or disable markers may be added. Dependency files may change only when the plan lists them. A broken rule restores the snapshot and counts as a session without progress. After a fix or verify stage that ran repairs, one read-only review session checks those saved repair changes for weakened tests.

#### Limits

A stage gives up after 2 repair sessions in a row without progress, or after 10 repair sessions in that stage. Merges and waits do not count. Two new settings stop hangs: `verifyCommandTimeoutMinutes` (default 60) for each verification command and `sessionTimeoutMinutes` (default 120) for each agent session. On timeout the run kills the process and counts a failed try.

#### What the developer sees

Review now compares against the point where the branch split from main, so committed work stays in the review after a merge. The result summary drops the 20-line failure output. It lists each repair made outside the issue as "Also repaired outside this issue: …". Every failed lane ends with one "**To unblock:**" line that names the fix, for example which verification command still fails.

#### Verification

The first step proves the idea: a verify suite that needs 4 repairs now passes, one more than the old limit of 3. Later steps add tests with a fake stage for the give-up rule, temporary git repositories for merges, conflicts, and the guard, a fake clock for waits and timeouts, and saved agent messages for the cause classifier.

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | How does the run tell a problem inside the project from one outside it, and whether a problem is already fixed on the shared main branch? | /yaawn-grill-design | The run checks known outside signals before any repair session (login-expired and usage-limit messages, ENOSPC or under 1 GB free, exit 127 for a tool named in no manifest or lockfile, network errors); everything else is inside and repaired, and a repair verdict may still report an outside cause from a fixed list. "Fixed on main" is tested by merging the fetched remote main when the branch is behind and rerunning the stage before any repair session. |
| 2   | How does the run notice the coding agent's usage limit and its reset time, for each supported coding agent? | /yaawn-grill-design | One classifier for copilot, claude, vibe, and codex: shared patterns (usage/rate limit, quota, 429, "resets at/in") plus per-agent ones on stderr, stdout, and Claude's result event; a stated reset is waited for plus 30 s, otherwise the lane probes with growing pauses capped at 30 min, with no overall cap. |
| 3   | After a repair, does a stage rerun only the failed session or the whole stage (verify: all commands from the first)? | /yaawn-grill-design | Implement reruns the stuck plan step; review reruns the first unreadable chunk and keeps readable reports; fix reruns the session with unchecked fix steps; verify reruns every command from the first. |
| 4   | How does the run resolve a conflict with main, and under which guardrails? | /yaawn-grill-design | One conflict session may edit only the conflicted files under the repair guardrails; the run checks no markers remain and no other file changed, then commits the merge itself; otherwise it aborts the merge and the lane fails naming the files. |
| 5   | During the run, where does the latest main come from: the main copy or the remote (#163 keeps the main copy current only at step start)? | /yaawn-grill-design | The remote: the lane fetches the remote's default branch into the shared repository and merges that ref; the main copy is never touched mid-run. |
| 6   | Has the Maintainer story for failure causes in the run metrics, including the cleanup of the 35 run-metrics logs with leftover conflict markers, been written? | Product Owner | Yes — written on 2026-11-26 as #165 "Metrics report shows why overnight lanes failed" (blocked by #164); the cleanup of the run-metrics logs with leftover conflict markers was already done by PR #158 |
| 7   | Which exact usage-limit, reset-time, outage, and login-expired messages does the installed version of each agent CLI (copilot, claude, vibe, codex) print? | /yaawn-implement | Capture in /yaawn-implement: the implementing session collects each installed CLI's messages (copilot 1.0.114, claude 2.1.330, vibe 3.1.2, codex 0.172.0 as of 2026-11-26) from its docs, source, or real output and pins them as test fixtures in plan step 9, starting from the existing codex patterns in session-retry.ts |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Rollout strategy | Ship directly (no flag) | `flag: no` from /yaawn-refine: pre-1.0, revert is enough — yaawn runs on the Developer's own machine; a flag would keep the old fail-early path alive for nothing |
| 2   | Domain access | workflow: `scripts/repair-loop.ts`, `scripts/session-retry.ts` (cause classifier), `lib/yaawn-main-merge.ts`, `scripts/repair-guard.ts`, `run-result.ts` / `lane-results.ts`; installer: the settings allow-list in `cli/src/config/agents.ts` | Stages call the new modules only through their exported functions; the lane reads the two new settings through its existing reader in `scripts/agent.ts` |
| 3   | Repair loop | One shared loop: attempt → check cause → behind-main merge → repair session → rerun, with the give-up rule; each stage plugs in its attempt, repair session, and progress measure | One place for the rule, no drift between stages |
| 4   | Done | A done lane: every stage passed, the branch is pushed, and the issue waits for /yaawn-verify | The human check stays with /yaawn-verify |
| 5   | Stages | Implement, review, fix, and verify all repair and keep going; prototype lanes (implement and summarize only) follow the same rules for the stages they run | The whole implement-review-fix cycle must deliver a shippable result |
| 6   | Boundary | Problems inside the project (the issue's code, other code, tests, scripts, settings, declared packages) are repaired; outside causes (undeclared tool, expired agent or gh login, full disk, outage over an hour) end the lane without repair sessions | The run cannot fix what lives outside the project |
| 7   | Cause check | Run-side signals first: login-expired and usage-limit messages, ENOSPC / "No space left on device" or under 1 GB free, exit 127 with the tool's name found in no manifest or lockfile, network errors; else inside; the repair verdict may report `outside: expired login \| undeclared tool <name> \| full disk` | Deterministic first, so no session is spent on a known outside cause |
| 8   | Behind main | On a failure in implement, fix, or verify, the lane fetches the remote default branch; if behind, it commits the lane's work (`chore(yaawn): implement work before merging main for #<n>`, step-push staging guards), merges with a run-made merge commit, and reruns the stage before any repair session; review failures skip this; a failed fetch skips the check that time; parallel fetches retry on a ref-lock error | The rerun is the test whether main fixed it; history is never rewritten; stash is shared across worktrees |
| 9   | Conflicts with main | One conflict session (`<stage>-conflict-<i>`) may edit only the conflicted files under the guardrails; the run checks no markers remain and no other file changed, stages, and commits; otherwise `git merge --abort` and the lane fails naming the files; counts as one repair session | The run, not the agent, owns git operations |
| 10  | Leftover merge | A merge left in progress by a stopped lane is aborted at lane start | An open merge blocks the step push |
| 11  | Main source | The remote default branch, fetched into the shared repository; never the main copy mid-run; no remote → check skipped | Catches fixes merged overnight; runs never write to the main copy |
| 12  | Review base | Review and summarize diff the working tree plus untracked files against the merge base of HEAD and the fetched remote default branch, falling back to HEAD | Commit-then-merge would hide committed work from review; matches the pull request's diff |
| 13  | Out-of-scope repairs | Go into the issue's own branch and pull request, each named in one line "Also repaired outside this issue: …" | The reviewer is not surprised by files outside the plan |
| 14  | Out-of-issue lines | The verdict names each out-of-issue repair in one line; the run cross-checks changed files against Files to Change and adds a line naming the files when one is unnamed; lines cut to one line and a fixed length | Agent text is data; nothing out of scope goes unnamed |
| 15  | Duplicate repairs | Two lanes repairing the same out-of-scope failure in one night is accepted | The second merge is trivial and both reviews see the repair |
| 16  | Guardrails | After every repair or conflict session the run checks its diff: commands file and CI config unchanged, no deleted test file, no added skip/only/disable markers, dependency manifests and lockfiles unchanged unless Files to Change lists them; a violation is restored from the pre-session snapshot and counts as a session without progress; the next prompt names it | Fails closed; an unattended repair cannot weaken the project's checks |
| 17  | Repair review | After a fix or verify stage that ran repair or conflict sessions, one read-only review session (`<stage>-repair-review`) checks only those repairs' saved diffs for weakened tests; a finding fails the lane naming the test file | Review runs before fix and verify, so their repairs are otherwise never reviewed by the run |
| 18  | Packages | A repair may run the project's own install command to restore declared dependencies; it never adds, upgrades, or removes one outside the plan | Supply-chain surface stays what the plan declared |
| 19  | Give-up rule | A stage fails after 2 repair sessions in a row without progress, or after 10 repair sessions in that stage; merges, usage-limit waits, and outage reruns count as none | Keeps going while repairs pay off; the cap guards cost |
| 20  | Progress | Implement: more plan steps checked off; review: more readable chunk reports; fix: more fix steps checked off; verify: the first failing command is later in the list, or the same command reports fewer problems (known summaries first, else lines with error/fail markers) | Fix runs no commands; one rule per stage's own artifact |
| 21  | Cap scope | 10 repair sessions per stage, not per lane | More room per stage over a tighter cost guard |
| 22  | Budget life | Repair counts live per lane run; a relaunch starts fresh | A relaunch is the Developer's deliberate act |
| 23  | Plan blocked | A verdict `blocked: <reason>` fails the lane at once with "plan step <k> cannot pass — rework the plan" (or the fix step or command) | Saves sessions on a broken plan |
| 24  | Repair prompt | The stage's own prompt plus one shared repair block (`assets/repair-block.md`): the failure, permission to repair inside the project, the guardrails, the install rule, the verdict contract; review reruns its own read-only prompt with the failure reason only | One contract for every repair |
| 25  | Verdict format | `.yaawn/plans/yaawn-<n>-<stage>-repair-<i>-verdict.md`: one status line `repaired \| outside: … \| blocked: <reason>` plus `out-of-issue:` lines; a missing verdict still counts and progress decides | Replaces verify's own/foreign verdict |
| 26  | Usage limit | Lanes wait until the limit resets, however long; the classifier covers all four agents, waits a stated reset plus 30 s, else probes with pauses growing to 30 min; the 5-hour cap goes; the rerun counts as no repair session | The night stays usable; waiting beats a failed lane |
| 27  | Outages | Network errors, HTTP 5xx, and "overloaded" in an agent session or gh call wait 1, 2, 4, 8, 15, 30 min (about 60 min), then the lane fails; the same session reruns | Short outages should not end a lane |
| 28  | Command timeout | Each verification command may run 60 min (`verifyCommandTimeoutMinutes`); on timeout the run kills its process group and the command fails | A hanging test would block a lane all night |
| 29  | Session timeout | Each agent session may run 2 h (`sessionTimeoutMinutes`); on timeout the run kills its process group and the session is a failed attempt | A hung session would block a lane all night |
| 30  | Settings | Both keys are positive integers in `.yaawn/yaawn-settings.json`, kept by the CLI allow-list, not asked by the wizard; an invalid value falls back to the default with one warning | Same pattern as `contextLimitTokens` |
| 31  | Named action | Every failed lane's summary ends with one run-written line "**To unblock:** …", one template per cause; give-up lines name where the stage stuck | The morning starts with the fix, not a diagnosis |
| 32  | Lane rest | On an outside cause the lane's remaining targets are not run; each one's summary ends with the same To-unblock line | As today for a missing agent tool or sign-in |
| 33  | Summary layout | Outcome, summary, stage overview, out-of-issue lines, prototype note, To-unblock line last; the 20-line failure tail and verify's "(cause outside the issue)" note go | The raw output stays in `.yaawn/plans/` logs |
| 34  | Visibility | Only the result summary counts: no repair details, waiting status, or repair counts are shown | Developers are not interested in yaawn's inner workings |
| 35  | Metrics labels | Repairs rerun their stage's session under the existing " retry <n>" suffix; only `<stage>-conflict-<i>` and `<stage>-repair-review` are new labels, mapped to their stage | The label pattern allows no other spaces; the report counts a retry as its session |
| 36  | Stops | Every wait and pause ends at once on a stop signal; the lane ends as a stopped lane | Stopped lanes stay out of scope |
| 37  | Out of scope | The morning reporting step, a separate merge of main at lane start, stopped lanes, and failure causes in run metrics (separate Maintainer story) | The run itself must finish the work |
| 38  | Cost of ownership | Accepted: more tokens per night and pull requests that can carry repairs outside the issue | Finished lanes are worth more than the extra cost |
| 39  | Compatibility | Older verify-fix verdicts and result summaries are not migrated | yaawn-0003: no compatibility before 1.0.0 |
| 40  | Green-step push | A done lane commits all worktree changes and pushes the issue branch; a failed lane commits and pushes only its metrics — after a mid-lane merge, the metrics-only guard keeps a failed lane's commits and metrics local with one warning; never the main copy or the default branch | Settled by ADR git yaawn-0002 |
| 41  | Worktree layout | The lane works in its issue worktree (`yaawn/<n>-<slug>`) beside the main copy at `<project>/main`, which the run never touches mid-run | Settled by ADR git yaawn-0001 |
| 42  | Payload copies | Every script, prompt, and doc change is made in `packages/workflow/agents/` and copied to `.yaawn/` with `npm run sync:self` | Settled by ADR package yaawn-0001 |
| 43  | Value type | Customer | The overnight run delivers what it promises to the Developers who use yaawn |

### Files to Change

- `packages/workflow/agents/skills/yaawn-implement/SKILL.md`
- `packages/workflow/agents/skills/yaawn-implement/assets/repair-block.md`
- `packages/workflow/agents/skills/yaawn-implement/assets/conflict-prompt.md`
- `packages/workflow/agents/skills/yaawn-implement/assets/repair-review-prompt.md`
- `packages/workflow/agents/skills/yaawn-implement/assets/verify-fix-prompt.md`
- `packages/workflow/agents/skills/yaawn-implement/assets/session-prompt.md`
- `packages/workflow/agents/skills/yaawn-implement/assets/fix-prompt.md`
- `packages/workflow/agents/skills/yaawn-implement/assets/review-prompt.md`
- `packages/workflow/agents/skills/yaawn-implement/assets/summarize-prompt.md`
- `packages/workflow/agents/skills/yaawn-implement/scripts/repair-loop.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/repair-loop.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/repair-guard.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/repair-guard.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/problem-count.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/problem-count.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-specs.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-files.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-files.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/prompts.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/prompts.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/implement-stage.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/review-stage.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/review-diff.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/review-diff.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/review-report.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/review-report.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/verify-stage.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/verify-stage.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/stage-progress.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/lane-output.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/lane-results.ts`
- `packages/workflow/agents/lib/yaawn-main-merge.ts`
- `packages/workflow/agents/lib/yaawn-main-merge.test.ts`
- `packages/workflow/agents/lib/yaawn-step-push.ts`
- `packages/workflow/agents/lib/yaawn-step-push.test.ts`
- `packages/workflow/agents/lib/yaawn-verification.ts`
- `packages/workflow/agents/lib/yaawn-verification.test.ts`
- `.yaawn/skills/yaawn-implement/SKILL.md`
- `.yaawn/skills/yaawn-implement/assets/repair-block.md`
- `.yaawn/skills/yaawn-implement/assets/conflict-prompt.md`
- `.yaawn/skills/yaawn-implement/assets/repair-review-prompt.md`
- `.yaawn/skills/yaawn-implement/assets/verify-fix-prompt.md`
- `.yaawn/skills/yaawn-implement/assets/session-prompt.md`
- `.yaawn/skills/yaawn-implement/assets/fix-prompt.md`
- `.yaawn/skills/yaawn-implement/assets/review-prompt.md`
- `.yaawn/skills/yaawn-implement/assets/summarize-prompt.md`
- `.yaawn/skills/yaawn-implement/scripts/repair-loop.ts`
- `.yaawn/skills/yaawn-implement/scripts/repair-loop.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/repair-guard.ts`
- `.yaawn/skills/yaawn-implement/scripts/repair-guard.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/problem-count.ts`
- `.yaawn/skills/yaawn-implement/scripts/problem-count.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/session-retry.ts`
- `.yaawn/skills/yaawn-implement/scripts/session-retry.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/sessions.ts`
- `.yaawn/skills/yaawn-implement/scripts/sessions.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/session-specs.ts`
- `.yaawn/skills/yaawn-implement/scripts/session-files.ts`
- `.yaawn/skills/yaawn-implement/scripts/session-files.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/prompts.ts`
- `.yaawn/skills/yaawn-implement/scripts/prompts.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/agent.ts`
- `.yaawn/skills/yaawn-implement/scripts/agent.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/implement-stage.ts`
- `.yaawn/skills/yaawn-implement/scripts/review-stage.ts`
- `.yaawn/skills/yaawn-implement/scripts/review-diff.ts`
- `.yaawn/skills/yaawn-implement/scripts/review-diff.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/review-report.ts`
- `.yaawn/skills/yaawn-implement/scripts/review-report.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/verify-stage.ts`
- `.yaawn/skills/yaawn-implement/scripts/verify-stage.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/target-run.ts`
- `.yaawn/skills/yaawn-implement/scripts/target-run.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/stage-progress.ts`
- `.yaawn/skills/yaawn-implement/scripts/stage-overview.ts`
- `.yaawn/skills/yaawn-implement/scripts/stage-overview.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/run-result.ts`
- `.yaawn/skills/yaawn-implement/scripts/run-result.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/lane-output.ts`
- `.yaawn/skills/yaawn-implement/scripts/lane-results.ts`
- `.yaawn/lib/yaawn-main-merge.ts`
- `.yaawn/lib/yaawn-main-merge.test.ts`
- `.yaawn/lib/yaawn-step-push.ts`
- `.yaawn/lib/yaawn-step-push.test.ts`
- `.yaawn/lib/yaawn-verification.ts`
- `.yaawn/lib/yaawn-verification.test.ts`
- `packages/workflow/cli/src/config/agents.ts`
- `packages/workflow/cli/src/config/config.test.ts`
- `packages/workflow/README.md`
- `.yaawn/metrics/README.md`
- `packages/workflow/yaawn/metrics/README.md`

### LLM Plan

All payload edits are made in `packages/workflow/agents/` and copied to `.yaawn/` with `npm run sync:self` (ADR package-0001); paths below starting with `scripts/`, `assets/`, or `SKILL.md` are relative to `packages/workflow/agents/skills/yaawn-implement/`, paths starting with `lib/` are relative to `packages/workflow/agents/`, and paths starting with `packages/` or `.yaawn/` are repo-relative.

1. **[workflow]** Vertical slice — verify repairs under the shared loop. Add `scripts/repair-loop.ts` exporting a loop that takes a stage's attempt, repair session, and progress measure and applies the give-up rule (2 repair sessions in a row without progress, or 10 per stage; counts per lane run). Wire `verifyWithFixes` in `scripts/verify-stage.ts` into it, replacing `verifyFixBudget` = 3; verify progress for now = the first failing command is later in the list; every command reruns from the first after a repair. Prove it with one test at `verifyTarget` in `scripts/verify-stage.test.ts`: a suite of five commands where each repair session fixes one more command passes after 4 repair sessions — beyond the old cap of 3 — and the lane's verify stage ends passed. Green before any further test. — `scripts/repair-loop.ts`, `scripts/verify-stage.ts`
2. **[workflow]** Give-up rule and the verify problem count. Add `scripts/problem-count.ts`: count from known summaries first (test runners' failed counts, ESLint "N problems", tsc "Found N errors", and similar), else the number of log lines with error or fail markers; feed it into verify progress ("same command, fewer problems"). Unit-test the loop's give-up rule with a fake stage (2 in a row without progress fails, progress resets the streak, the 10th repair session is the last) and the counter's known formats and fallback. — `scripts/repair-loop.ts`, `scripts/problem-count.ts`
3. **[installer]** Add the settings keys `verifyCommandTimeoutMinutes` (default 60) and `sessionTimeoutMinutes` (default 120) to the CLI settings allow-list so a re-install keeps them; validate them as positive whole numbers; test in `packages/workflow/cli/src/config/config.test.ts`; document both next to `contextLimitTokens` in `packages/workflow/README.md`. — `packages/workflow/cli/src/config/agents.ts`
4. **[workflow]** Read both timeout settings in the lane's settings reader (an invalid value falls back to the default with one warning). Give `runCommand` in `lib/yaawn-verification.ts` the command timeout: on timeout kill the command's process group and record the command as failing with its log kept. Test the timeout with a short limit and a sleeping command, and the settings fallback. — `scripts/agent.ts`, `lib/yaawn-verification.ts`
5. **[workflow]** Shared repair block and verdict contract. Add `assets/repair-block.md`: the failure, permission to repair anything inside the project (also outside the issue), the guardrails (never skip, disable, delete, or weaken a test; never change the verification commands or CI config), the install rule (the project's own install command restores declared dependencies; no dependency change outside the plan's Files to Change), and the verdict file `.yaawn/plans/yaawn-<n>-<stage>-repair-<i>-verdict.md` with one status line `repaired`, `outside: expired login | undeclared tool <name> | full disk`, or `blocked: <reason>`, plus one `out-of-issue:` line per out-of-issue repair. Reduce `assets/verify-fix-prompt.md` to the verify part (failing command, log path) and append the block; reword the package-install ban in `assets/session-prompt.md` and `assets/fix-prompt.md` so it holds unless the repair block allows it. Build repair prompts in `scripts/prompts.ts` and their specs in `scripts/session-specs.ts`; verdict paths in `scripts/session-files.ts`. Read the verdict as untrusted data: a missing or unreadable verdict still counts as a repair session and progress decides; `blocked` fails the stage at once; an `outside` cause fails it as that outside cause. Test the verdict reader and the prompt build. — `assets/repair-block.md`, `scripts/prompts.ts`, `scripts/session-files.ts`
6. **[workflow]** Repair guard. Add `scripts/repair-guard.ts`: a content snapshot of the worktree before each repair or conflict session (tracked and untracked files, without touching the shared stash), and a check of the session's diff — verification commands file and CI config unchanged, no deleted test file, no added skip/only/disable markers (`it.skip`, `xit`, `describe.skip`, `test.only`, `@Disabled`, `pytest.mark.skip`, `eslint-disable`, `@ts-ignore`, and the like), dependency manifests and lockfiles unchanged unless Files to Change lists them. On a violation restore the snapshot, count the session as without progress, and name the violation in the next repair prompt. Save each repair session's diff under `.yaawn/plans/` for the repair review (step 14). Test each rule and the restore against a temp git repo. — `scripts/repair-guard.ts`
7. **[workflow]** Implement on the loop. In `scripts/implement-stage.ts` a stuck plan step (no new checked step) becomes a failed attempt: the loop starts a repair session on the same step (label `overnight-session-<k> retry <n>`) with the repair block; progress = more plan steps checked off; a `blocked` verdict fails with "plan step <k> cannot pass — rework the plan". A `refreshLlmPlan` failure goes through the cause check (step 9). Test at `runTarget` in `scripts/target-run.test.ts`: a step stuck once, then checked by the repair session, ends the implement stage passed. — `scripts/implement-stage.ts`
8. **[workflow]** Review and fix on the loop. Review: stop wiping chunk reports at stage start (`removeStaleReviewReports` only at a fresh review), count readable chunk reports, and rerun the first unreadable chunk (`review-<i> retry <n>`) with the reason it failed; when the failed session changed files, restore the tree from the snapshot taken before the chunk first. Fix: unchecked fix steps after the passes are a failed attempt; the repair session reruns the fix session for the remaining fix steps with the repair block; progress = more fix steps checked off. Test in `scripts/review-report.test.ts` and at `runTarget`: an unreadable chunk report repaired on rerun, and a fix step checked by a repair session, each end their stage passed. — `scripts/review-stage.ts`, `scripts/review-report.ts`
9. **[workflow]** Cause classifier for every agent. Grow `scripts/session-retry.ts` from codex-only into the classifier for copilot, claude, vibe, and codex: shared patterns (usage/rate limit, quota, 429, "resets at/in") plus per-agent ones on stderr, stdout, and Claude's result event; login-expired patterns per agent and for gh → outside cause; network errors, HTTP 5xx, "overloaded" → outage; ENOSPC / "No space left on device" or under 1 GB free → full disk; exit 127 → take the missing tool's name from the output and search the project's manifests and lockfiles (found → inside, not found → undeclared tool). Pin each agent's current messages as test fixtures (Question 7). Test with fixtures per agent and cause. — `scripts/session-retry.ts`
10. **[workflow]** Waits and session timeout in `scripts/sessions.ts`. A usage limit waits a stated reset plus 30 s, otherwise probes with pauses 5, 10, 20, then 30 min, with no overall cap (drop `maxResetWaitMs`); an outage waits 1, 2, 4, 8, 15, 30 min and then fails the lane as an outside cause; both rerun the same session under the next " retry <n>" label and count as no repair session; every wait ends at once on a stop signal. Each agent session gets the session timeout: on timeout kill its process group and return a failed attempt to the stage. Test with the injectable `RetryClock`: a limit wait longer than 5 hours, the outage schedule ending after about an hour, a stop during a wait, and a timed-out session. — `scripts/sessions.ts`
11. **[workflow]** Main merge helpers. Add `lib/yaawn-main-merge.ts`: fetch the remote default branch into the shared repository (retry a few times on a ref-lock error; a failed fetch reports "skip"), tell whether HEAD lacks commits from it, commit the lane's work as `chore(yaawn): implement work before merging main for #<n>` through the step push's staging guards (export them from `lib/yaawn-step-push.ts`: secret paths refused, never the main copy or the default branch), merge with a run-made merge commit, list conflicted files, verify no conflict markers remain and only those files changed, commit the merge, abort it, and abort a leftover merge at lane start. All git calls go through the existing unattended git helpers with argument arrays, never a shell string. Test against real temp git repos built with the existing temp git test fixture: behind and clean, a conflict, a leftover merge, no remote. — `lib/yaawn-main-merge.ts`, `lib/yaawn-step-push.ts`
12. **[workflow]** Behind main in the loop. On a failure in implement, fix, or verify — not review — and before a repair session: if the fetch shows the branch behind, commit and merge, then rerun the stage without spending a repair session. On a conflict start one conflict session (`assets/conflict-prompt.md`, label `<stage>-conflict-<i>`) that may edit only the conflicted files, keeping both sides' intent, under the guard; then the run checks and commits the merge, or aborts it and fails the lane naming the conflicting files; the conflict session counts as one repair session. Abort a leftover merge at lane start in `scripts/target-run.ts`. Test at `runTarget` against temp git repos: a failure already fixed on main passes after the merge with the branch's own commits unchanged, a resolvable conflict goes on, an unresolvable one fails naming the files. — `scripts/repair-loop.ts`, `scripts/target-run.ts`, `assets/conflict-prompt.md`
13. **[workflow]** Review base. `changedFiles` in `scripts/review-diff.ts` diffs the working tree plus untracked files against the merge base of HEAD and the fetched remote default branch, falling back to HEAD without one; `assets/review-prompt.md` and `assets/summarize-prompt.md` use the same base for their diffs. Test that committed issue work stays in the review chunks after a merge of main, and main's merged changes stay out. — `scripts/review-diff.ts`
14. **[workflow]** Repair review. After a fix or verify stage that ran repair or conflict sessions, run one read-only review session (`assets/repair-review-prompt.md`, label `<stage>-repair-review`) over only the saved repair diffs, checking for weakened tests (fewer or looser checks), under the review contract's tree snapshot; an unreadable report is rerun with its reason under the stage's budget; a finding fails the lane with a To-unblock line naming the test file. Test at `runTarget`: a weakening repair fails the lane, a clean repair passes. — `scripts/review-stage.ts`, `assets/repair-review-prompt.md`
15. **[workflow]** Out-of-issue lines. Collect each verdict's `out-of-issue:` lines; cross-check the files each repair changed against the plan's Files to Change and add "Also repaired outside this issue: <files>" when a change outside the list has no line. Treat agent text as data: one line, no markdown structure, a fixed maximum length. Test the cross-check and the sanitising. — `scripts/run-result.ts`
16. **[workflow]** Result summary. In `scripts/run-result.ts` and `scripts/lane-results.ts` lay out: outcome, summary, stage overview, out-of-issue lines, prototype note, then the To-unblock line last for every failed target — one run-written template per cause starting with "**To unblock:**" (expired agent or gh login, undeclared tool, full disk, outage, unresolvable conflict, weakened test, blocked step, give-up per stage naming where it stuck, e.g. "verification command 2 (npm test) still fails — fix it by hand, then relaunch the lane"); `failedLaneResult` gets one too. Drop the 20-line failure tail (`failureLines` in `scripts/lane-output.ts`) and verify's "(cause outside the issue)" note in `scripts/stage-overview.ts`; adjust `scripts/stage-progress.ts` notes. On an outside cause skip the lane's remaining targets in `scripts/target-run.ts`, each ending with the same line. Done lanes show no repair details. Test the layouts for done, failed, prototype, and skipped targets. — `scripts/run-result.ts`, `scripts/lane-results.ts`
17. **[workflow]** Metrics labels and docs. Map `<stage>-conflict-<i>` and `<stage>-repair-review` to their stage in `scripts/session-files.ts` (repairs keep their stage's label with " retry <n>") and test it; document the two labels in `.yaawn/metrics/README.md` and `packages/workflow/yaawn/metrics/README.md`. Rewrite SKILL.md's "Inside a lane" and codex retry paragraph for the repair loop, the cause check, the main merge, the timeouts, and the To-unblock line. Run `npm run sync:self`. — `SKILL.md`, `scripts/session-files.ts`
