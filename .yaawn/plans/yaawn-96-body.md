<!-- Who and Why. Talk about this during Refinement. -->

As a developer running overnight plan-implementation runs, I want each stage of the run — implementation, review, summary, and fixes — to run in as many small sessions as the work requires, each under 150,000 tokens and picking up from the recorded progress, so that large issues complete overnight with the same artifacts, reliability, and output quality as small ones.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** an overnight run on a large issue
  - [ ] **When** the implementation stage's work does not fit in one session
    - [ ] **then** it runs as multiple smaller sessions, each resuming from the progress recorded in the run's log
    - [ ] **then** each session's token usage is reported separately in the run's result
    - [ ] **then** every session reports below 150,000 tokens — a single step that cannot fit may run oversized, and no session is ever failed for its size
- [ ] **Given** an overnight run
  - [ ] **When** a session is interrupted
    - [ ] **then** the next session resumes from the progress recorded in the run's log instead of repeating completed work
- [ ] **Given** an overnight run
  - [ ] **When** the review stage runs
    - [ ] **then** the review stays read-only and runs as one session per portion of the actual changes
    - [ ] **then** the per-portion findings are merged into a single review report
    - [ ] **then** the run fails closed — stopping and reporting — if any portion's report is missing, oversized, or unreadable
- [ ] **Given** an overnight run
  - [ ] **When** the summary stage runs
    - [ ] **then** the plain-language summary is produced in its own session, after the last implementation session, and includes the list of manual checks for the developer
- [ ] **Given** an overnight run with review findings
  - [ ] **When** the fix stage runs
    - [ ] **then** fixes run in two sessions, blocking findings first
    - [ ] **then** blocking fixes are complete even if the second session is interrupted
- [ ] **Given** an overnight run
  - [ ] **When** the run completes
    - [ ] **then** it produces the same artifacts as before (progress log, review report, summary)

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

Think of today's overnight run as one person trying to do the whole hike in a single day. The plan turns it into a relay race: each runner takes one leg, writes down where they got to, and the next runner picks up from there.

#### The implement stage becomes a loop of small sessions

Today the orchestrator starts one long implement session and hopes it finishes everything. After the change, it reads the progress log (a checklist of plan steps) and runs one short session per unchecked step. Before every session it rewrites the LLM plan, so each session sees the current state. If a session ends without checking off a single new step, the run fails instead of looping forever. An interruption just resumes from the checklist — the stage never restarts.

#### A dedicated summarize session closes the implement stage

Instead of growing the last implement session, a fresh small session runs afterwards. It reads the progress log and the diff, and writes the final summary file, including a list of things a human should still check manually.

#### Review works on the real diff, in chunks

Review no longer trusts the plan's file list, which drifts from reality. It measures the actual diff with git, packs the changed files into chunks of about 100 KB, and runs one read-only review session per chunk. The per-chunk reports are merged into one file: findings are renumbered, counts are summed, and if any chunk report is missing or unreadable, the review fails closed. If nothing changed, a zero-findings report is written without starting a session.

#### Fixes run in two passes

Fixing splits into a blocking pass first and a non-blocking pass second, each in its own session. Blocking problems get fixed even if the second session is interrupted.

#### Token usage is reported per session

The usage report lists one token entry per session (each chunk and each pass) plus a summed total, so the 150,000-tokens-per-session limit can be checked directly from the result.

#### Everything is mirrored and documented

Every change is applied identically to the published copy under `packages/workflow/agents/`, the skill docs, the project glossary, and the website are updated, and tests cover the new chunking, merging, and reporting logic.

#### Pipeline at a glance

```mermaid
flowchart LR
    A[Progress log] --> B[Implement chunk loop<br>one step per session]
    B --> C[Summarize session]
    C --> D[Review chunks<br>by actual diff size]
    D --> E[Fix: blocking pass]
    E --> F[Fix: non-blocking pass]
    F --> G[Per-session token report]
```

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |

### Design Decisions

| #   | Decision             | Choice                                                                                                                                                              | Rationale                                                                                                                                                                          |
| --- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy     | Ship directly (no flag)                                                                                                                                             | Tooling change inside the yaawn workflow package; no runtime switch-off exists to gate; rollback is a revert                                                                        |
| 2   | Domain ownership     | Confined to the `yaawn-implement-plan` skill, its published mirror under `packages/workflow/agents/`, plus `index.html`                                            | `yaawn-verify-executed-plan` reads only the progress log and stays untouched; no cross-domain calls                                                                                |
| 3   | Implement chunking   | One session per first unchecked plan step (K=1), loop while unchecked steps remain; `writeLlmPlan` re-runs before every chunk; transcripts/usage `yaawn-<n>-overnight-session-<i>` | Keeps every session small; the progress log is the resume mechanism                                                                                                               |
| 4   | Chunk cap            | No numeric cap; a chunk session with zero newly-checked steps fails the target (no-progress fail-closed)                                                             | The cap stays a soft heuristic and never fails closed (settled in the issue); the no-progress guard prevents an infinite relaunch loop                                              |
| 5   | Single unfittable step | May run oversized in its own session                                                                                                                               | A session is never failed for its size (settled in the issue)                                                                                                                     |
| 6   | Interruption behavior | Resume from the progress log                                                                                                                                        | Never restart the stage, never fail on interruption (settled in the issue)                                                                                                         |
| 7   | Review chunking      | Greedy ~100 KB chunks by actual diff size (`git status --porcelain -z`, `git diff --numstat`, untracked sizes, all outside `.yaawn/plans/`); one read-only session per chunk; per-chunk reports `yaawn-<n>-review-<i>.md` merged into `yaawn-<n>-review.md` (re-numbered findings, summed counts, fail closed on missing/oversized/unparseable chunk reports, 256 KB merged limit, per-chunk snapshot enforcement); empty diff → orchestrator writes the 0/0 report | The actual diff, not the plan's file list, which drifts from reality                                                                                                                |
| 8   | Summarize stage      | Own session + new `summarize` stage after the last implement chunk; `assets/summarize-prompt.md`; writes `yaawn-<n>-summary.md` with the manual-checks list; summary section removed from `session-prompt.md` | A fresh small session instead of growing the last implement session                                                                                                                |
| 9   | Fix split            | Two sessions — blocking pass first, then non-blocking pass — via a pass placeholder in `assets/fix-prompt.md`; named `yaawn-<n>-fix-session-blocking` / `-non-blocking`; resume via the existing fix-steps in the progress log | Blocking fixes land even if the second session is interrupted                                                                                                                      |
| 10  | Token reporting      | Per-target `tokens:` list gets one named entry per session plus a summed total; lane `run tokens:` stays a single total                                              | The 150,000-per-session acceptance criterion must be checkable from the result                                                                                                     |
| 11  | Security (A05/A06)   | git output parsed with `-z`, no shell; chunk file lists sanitized against a strict charset before embedding in prompts; untrusted-data clause in every chunk/subagent prompt; chunk reports merged programmatically as data | File names and report text are untrusted data in a `--yolo` session                                                                                                                |
| 12  | Value type           | Efficiency                                                                                                                                                          | Prevents rework and degraded output past the 150k-token cliff (settled in the issue)                                                                                               |

### Files to Change

- `.agents/skills/yaawn-implement-plan/scripts/overnight.ts`
- `.agents/skills/yaawn-implement-plan/scripts/overnight.test.ts`
- `.agents/skills/yaawn-implement-plan/scripts/usage.ts`
- `.agents/skills/yaawn-implement-plan/scripts/usage.test.ts`
- `.agents/skills/yaawn-implement-plan/scripts/agent.ts`
- `.agents/skills/yaawn-implement-plan/scripts/stages.ts`
- `.agents/skills/yaawn-implement-plan/scripts/stages.test.ts`
- `.agents/skills/yaawn-implement-plan/scripts/parallel.ts`
- `.agents/skills/yaawn-implement-plan/scripts/parallel.test.ts`
- `.agents/skills/yaawn-implement-plan/assets/session-prompt.md`
- `.agents/skills/yaawn-implement-plan/assets/review-prompt.md`
- `.agents/skills/yaawn-implement-plan/assets/fix-prompt.md`
- `.agents/skills/yaawn-implement-plan/assets/summarize-prompt.md`
- `.agents/skills/yaawn-implement-plan/SKILL.md`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/overnight.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/overnight.test.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/usage.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/usage.test.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/stages.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/stages.test.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/parallel.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/parallel.test.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/assets/session-prompt.md`
- `packages/workflow/agents/skills/yaawn-implement-plan/assets/review-prompt.md`
- `packages/workflow/agents/skills/yaawn-implement-plan/assets/fix-prompt.md`
- `packages/workflow/agents/skills/yaawn-implement-plan/assets/summarize-prompt.md`
- `packages/workflow/agents/skills/yaawn-implement-plan/SKILL.md`
- `.yaawn/yaawn-project-glossary.md`
- `index.html`

### LLM Plan

1. **[Orchestrator: implement chunk loop]** In `runTarget` (`.agents/skills/yaawn-implement-plan/scripts/overnight.ts`), replace the single implement session with a loop: parse the unchecked `- [ ]` steps from the progress log (new exported helper in `.agents/skills/yaawn-implement-plan/scripts/overnight.ts`), re-run `writeLlmPlan` before every chunk, launch one session that works only the first unchecked step (passed via a new placeholder in `.agents/skills/yaawn-implement-plan/assets/session-prompt.md`; transcript/usage named `yaawn-<n>-overnight-session-<i>`), and relaunch while unchecked steps remain; fail the target when a chunk session ends with zero newly-checked steps. Extend `.agents/skills/yaawn-implement-plan/assets/session-prompt.md` to bound the session to its chunk and to record non-obvious decisions and failed attempts in the per-step progress note, keeping subagent delegation inside the chunk with the untrusted-data clause in every subagent prompt. — `.agents/skills/yaawn-implement-plan/scripts/overnight.ts`, `.agents/skills/yaawn-implement-plan/assets/session-prompt.md`
2. **[Orchestrator: summarize stage]** Add `SessionKind` `summarize` in `.agents/skills/yaawn-implement-plan/scripts/agent.ts` mapped to the implement model family, add a summarize session spec run after the last implement chunk with `announceStage(handle, "summarize")`, add `summarize` to `STAGES` in `.agents/skills/yaawn-implement-plan/scripts/stages.ts`, and create `.agents/skills/yaawn-implement-plan/assets/summarize-prompt.md` (reads the progress log, `git diff --stat`, and the llm-plan; writes `yaawn-<n>-summary.md` including the manual-checks list); remove the summary section from `.agents/skills/yaawn-implement-plan/assets/session-prompt.md`. — `.agents/skills/yaawn-implement-plan/scripts/overnight.ts`, `.agents/skills/yaawn-implement-plan/scripts/agent.ts`, `.agents/skills/yaawn-implement-plan/scripts/stages.ts`, `.agents/skills/yaawn-implement-plan/assets/summarize-prompt.md`, `.agents/skills/yaawn-implement-plan/assets/session-prompt.md`
3. **[Orchestrator: review chunking]** At review time compute per-file diff sizes (`git status --porcelain -z`, `git diff --numstat`, untracked file sizes, all outside the plans directory) and greedy-pack files into ~100 KB chunks (exported pure function `packDiffChunks`); run one read-only review session per chunk with a scoped prompt listing only that chunk's files (names sanitized against a strict charset; `-z` parsing, no shell) and per-chunk HEAD/working-tree snapshot enforcement; collect per-chunk reports `yaawn-<n>-review-<i>.md` and merge them programmatically into `yaawn-<n>-review.md` — re-number findings across chunks, sum `blocking:`/`findings:`, fail closed if any chunk report is missing, oversized, or unparseable, keep the 256 KB merged-report limit; when no files changed outside the plans directory, write the `blocking: 0` / `findings: 0` report without launching a session; update `.agents/skills/yaawn-implement-plan/assets/review-prompt.md` for chunk scoping and the per-chunk report path. — `.agents/skills/yaawn-implement-plan/scripts/overnight.ts`, `.agents/skills/yaawn-implement-plan/assets/review-prompt.md`
4. **[Orchestrator: fix split]** Run two fix sessions — blocking pass first, then non-blocking pass — via a pass placeholder in `.agents/skills/yaawn-implement-plan/assets/fix-prompt.md`; transcripts/usage named `yaawn-<n>-fix-session-blocking` and `yaawn-<n>-fix-session-non-blocking`; resume through the existing fix-steps in the progress log so blocking fixes land even if the second session is interrupted. — `.agents/skills/yaawn-implement-plan/scripts/overnight.ts`, `.agents/skills/yaawn-implement-plan/assets/fix-prompt.md`
5. **[Usage reporting]** In `.agents/skills/yaawn-implement-plan/scripts/usage.ts`, render the per-target `tokens:` list as one named entry per session (chunk/pass) plus a summed total at the end; keep the lane-level `run tokens:` as a single total. — `.agents/skills/yaawn-implement-plan/scripts/usage.ts`
6. **[Tests]** Add tests: `.agents/skills/yaawn-implement-plan/scripts/overnight.test.ts` for unchecked-step parsing and the K=1 chunk loop, the no-progress fail-closed, `packDiffChunks`, the fail-closed merge (missing/oversized/unparseable chunk report, re-numbering, summed counts, 256 KB limit), per-chunk naming, and the empty-diff report; `.agents/skills/yaawn-implement-plan/scripts/usage.test.ts` for per-session entries plus the total; `.agents/skills/yaawn-implement-plan/scripts/stages.test.ts` for `STAGES` including `summarize`. — `.agents/skills/yaawn-implement-plan/scripts/overnight.test.ts`, `.agents/skills/yaawn-implement-plan/scripts/usage.test.ts`, `.agents/skills/yaawn-implement-plan/scripts/stages.test.ts`
7. **[Mirror + docs]** Apply every change identically under `packages/workflow/agents/skills/yaawn-implement-plan/` and verify with `diff -r` (AGENTS.md dual-copy rule); update `SKILL.md` in both copies (stage list including `summarize`, per-chunk artifacts and transcripts, per-session `tokens:` entries, the start-message artifact list); update the `Stage` term in `.yaawn/yaawn-project-glossary.md`; update the yaawn-implement-plan skill cell in `index.html` (AGENTS.md website rule). — `packages/workflow/agents/skills/yaawn-implement-plan/SKILL.md`, `.agents/skills/yaawn-implement-plan/SKILL.md`, `.yaawn/yaawn-project-glossary.md`, `index.html`
8. **[Verify]** Run `npm test` (vitest runs against the published mirror under packages/workflow/agents), `npm run typecheck`, and `npm run lint`; record in `SKILL.md` that 150,000-token-per-session compliance is checked manually from the per-session `tokens:` lists after the next real overnight run — no automated threshold flag. — `packages/workflow/agents/skills/yaawn-implement-plan/SKILL.md`, `.agents/skills/yaawn-implement-plan/SKILL.md`
9. **[Orchestrator: lane script resolution + launch-done check]** Added after this issue's own first overnight run exposed both problems. In `.agents/skills/yaawn-implement-plan/scripts/parallel.ts`, resolve the lane's orchestrator script against the lane's own worktree (`laneScriptPath(worktree)`, an absolute path) and spawn the lane child with it, so the lane deterministically loads its worktree's `overnight.ts` whatever npx/tsx do with relative paths. In `.agents/skills/yaawn-implement-plan/scripts/overnight.ts`, `runLaneCommand` refuses to run when the loaded script is not the worktree's own copy (`runsOwnScript()`), failing closed instead of executing another copy's stage logic against this worktree; and a target counts as done at launch only when the progress log is fully checked **and** — unless it is a prototype — a parseable merged review report exists (`alreadyDone`), because a failed review leaves every step checked, and without this check a relaunch skipped the review stage entirely and reported done. Rationale: run 1 of #96 executed the old committed orchestrator (a lane worktree starts clean from HEAD; the new code is written to disk during the run), and run 2 skipped the review for the reason above. Tests: `scripts/parallel.test.ts` for `laneScriptPath`; `scripts/overnight.test.ts` for `runsOwnScript`-adjacent naming, `alreadyDone`, and the placeholder/report hardening. — `.agents/skills/yaawn-implement-plan/scripts/parallel.ts`, `.agents/skills/yaawn-implement-plan/scripts/parallel.test.ts`, `.agents/skills/yaawn-implement-plan/scripts/overnight.ts`, `.agents/skills/yaawn-implement-plan/scripts/overnight.test.ts`

