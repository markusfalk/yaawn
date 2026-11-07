--- summary

#96 done
tokens:
- summarize:
  - main agent: 158.3K input (112.1K cached), 2.8K output
  - subagents: 0 input (0 cached), 0 output
- review-1:
  - main agent: 620.2K input (550.9K cached), 6.8K output
  - subagents: 0 input (0 cached), 0 output
- review-2:
  - main agent: 1.1M input (1M cached), 11.1K output
  - subagents: 0 input (0 cached), 0 output
- review-3:
  - main agent: 1.2M input (1.1M cached), 8.1K output
  - subagents: 0 input (0 cached), 0 output
- review-4:
  - main agent: 310.3K input (247.8K cached), 5.1K output
  - subagents: 0 input (0 cached), 0 output
- review-5:
  - main agent: 570.9K input (478.8K cached), 11.1K output
  - subagents: 0 input (0 cached), 0 output
- review-6:
  - main agent: 204.2K input (159.6K cached), 3.2K output
  - subagents: 0 input (0 cached), 0 output
- fix-session-blocking:
  - main agent: 247.1K input (200.9K cached), 3K output
  - subagents: 0 input (0 cached), 0 output
- total:
  - main agent: 4.4M input (3.9M cached), 51.1K output
  - subagents: 0 input (0 cached), 0 output

# Summary: #96 — Split overnight run stages into smaller sessions to stay under 150k tokens each

## The big idea

Think of the old overnight run as one person trying to do a whole hike in a single day. By the end they are tired and make mistakes. The change turns it into a relay race. Each runner takes one short leg, writes down where they got to, and the next runner picks up from there.

Here a "runner" is one AI session. A session gets worse once it has read too much — past about 150,000 tokens (tokens are the small pieces of text the AI reads and writes). So every stage is now cut into small sessions that each stay small.

## What changed, stage by stage

### 1. Implement: one small session per plan step

The progress log is a checklist of plan steps. The orchestrator (the script that starts the sessions, `overnight.ts`) now reads that checklist and starts one short session for the first unchecked step. Then it does it again, until every step is checked.

- Before every session it rewrites the LLM plan, so each session sees the current state.
- If a session ends without checking off a new step, the run stops with a failure. This stops it from looping forever.
- If the run is interrupted, it simply picks up from the checklist. It never starts over.
- Each session gets its own transcript, named `yaawn-<n>-overnight-session-<i>`. The number follows the checklist, so a resumed run never overwrites an older transcript.
- The step text passed into the prompt is cleaned and cut to 500 characters, because it is untrusted data.

### 2. Summarize: a fresh session writes the summary

Before, the last implement session also had to write the summary, which made it bigger. Now a new `summarize` stage runs its own small session using the new `assets/summarize-prompt.md`. It reads the progress log and the diff and writes `yaawn-<n>-summary.md`, including the list of manual checks. If the summary is missing, the run only notes this in its failure output — it does not fail the whole target.

### 3. Review: checks the real diff, in chunks

Review used to trust the plan's file list, which can drift from what really changed. Now it asks git what really changed, measures each file, and packs the files into chunks of about 100 KB (`packDiffChunks`). Each chunk gets its own read-only review session.

The chunk reports are then merged into one `yaawn-<n>-review.md` by code, not by an AI:

- Findings are numbered again across chunks, and the counts are added up.
- If any chunk report is missing, too big, can't be read, or its counts don't match its findings, review fails. This is called "fail closed": when in doubt, stop rather than pretend all is well.
- If nothing changed, it writes a "0 blocking / 0 findings" report without starting a session.
- Security: file names with characters outside `[A-Za-z0-9._@+/-]` (for example a space) make the review fail, instead of quietly skipping that file.

### 4. Fix: two passes

Fixing now runs in two sessions: first the blocking problems (`fix-session-blocking`), then the rest (`fix-session-non-blocking`). This way the serious fixes land even if the second session gets interrupted. A pass with nothing to fix is skipped. The second pass waits while blocking fix-steps are still unchecked.

### 5. Token report per session

The usage report now lists one `tokens:` entry for each session (each implement step, the summary, each review chunk, each fix pass), plus a total. That makes the 150,000-per-session limit easy to check. The lane-level `run tokens:` stays one total.

### 6. Tests, docs, and the mirror

- New tests cover the step parsing, the chunk loop, the no-progress failure, `packDiffChunks`, the report merging, naming, the empty-diff report, the per-session token list, and the new `summarize` stage.
- `SKILL.md`, the `Stage` term in the project glossary, and the skill card on the website (`index.html`) are updated. `SKILL.md` now notes that the 150k limit is checked by hand after the next real run.
- Every skill change is copied to `packages/workflow/agents/skills/yaawn-implement-plan/` (the published package), as the project rules require.

## Files that changed

Each file below changed in both `.agents/skills/yaawn-implement-plan/` and its mirror under `packages/workflow/agents/skills/yaawn-implement-plan/`:

- `SKILL.md`
- `assets/fix-prompt.md`, `assets/review-prompt.md`, `assets/session-prompt.md`
- `assets/summarize-prompt.md` (new)
- `scripts/overnight.ts`, `scripts/overnight.test.ts`
- `scripts/usage.ts`, `scripts/usage.test.ts`
- `scripts/stages.ts`, `scripts/stages.test.ts`
- `scripts/agent.ts`
- `scripts/parallel.ts`, `scripts/parallel.test.ts` (new)

Also changed: `.yaawn/yaawn-project-glossary.md` and `index.html`.

Note: `scripts/parallel.ts` and the new `scripts/parallel.test.ts` are not in the plan's file list, and the progress log does not explain them. They may come from this run or from earlier work in the working tree — worth a look when you review the diff.

## Manual checks

- manual ui test — `index.html` (yaawn-implement-plan skill cell) changed; eyeball the website.
- Run `npm test`, `npm run typecheck`, and `npm run lint` (plan step 8; not run by the overnight session per its rules).
- After the next real overnight run, check every per-session `tokens:` entry stays under 150,000.
- Review chunking: changed files with names containing spaces or other chars outside `[A-Za-z0-9._@+/-]` now fail the review stage — confirm this strictness is acceptable.
### Review

# Review: #96

## Verdict

blocking: 2
findings: 2

Reviewed in 6 chunk(s), split by diff size.

- Chunk 1 of 6: The reviewed chunk changes align with the issue plan for chunked implement/summarize/review/fix flow, updated prompts, summarize-stage model mapping, and the added overnight orchestrator tests. I found no clean-code or OWASP security violations in this chunk's files.
- Chunk 2 of 6: Most changes in this chunk align with the issue's implementation plan, clean-code guidance, and the OWASP checks relevant to this code path. However, one change in this chunk is outside the approved LLM plan scope and should be reconciled before merge.
- Chunk 3 of 6: Reviewed all listed chunk files against the implementation plan, clean-code rules, and OWASP lens; the changes are aligned with the chunked-session design and contain no actionable deviations in this chunk.
- Chunk 4 of 6: The changes in `packages/workflow/agents/skills/yaawn-implement-plan/scripts/overnight.test.ts` align with the chunk-relevant plan scope (LLM Plan step 6) and add coverage for the expected chunk-loop, review-chunk merge, naming, and empty-diff behaviors, including fail-closed paths and symlink/size guards. This review covered only the orchestrator-listed file for chunk 4.
- Chunk 5 of 6: Most changes in this chunk align with the plan’s chunked implement/review/fix flow and added summarize stage, but one change set is outside the approved LLM plan scope for #96.
- Chunk 6 of 6: The changes in this chunk align with the LLM plan’s usage-reporting step: `sessionUsageBlock` adds per-session `tokens:` entries with a summed `total`, while `usageBlock` remains the lane-level aggregate used for `run tokens:`. No deviations from the referenced clean-code or OWASP A05 checks were found in these two files.

## Findings

### 1. Out-of-scope lane script-path change

- **Severity:** blocking
- **Location:** `.agents/skills/yaawn-implement-plan/scripts/parallel.ts:146`
- **What is wrong:** The plan for #96 does not include changes to `parallel.ts` (or adding `parallel.test.ts`), but this chunk introduces new lane-launch path resolution logic and corresponding tests. That is a scope deviation from the "### LLM Plan" and "Files to Change" axis.
- **Suggested change:** In `.agents/skills/yaawn-implement-plan/scripts/parallel.ts`, revert the new `laneScriptPath` flow (and remove `.agents/skills/yaawn-implement-plan/scripts/parallel.test.ts`), **or** first update `.yaawn/plans/yaawn-96-llm-plan.md` so this change is explicitly in-scope before implementation.
- **Action:** unresolved — not applied — the `laneScriptPath` change and `parallel.test.ts` were not made by the #96 implementation session (absent from its transcript; files modified 14:13–14:19, after the session ended at 13:37). They are uncommitted work from outside this run, and the working-tree rules forbid reverting it. The human decides whether to keep it in this change or split it out.

### 2. Unplanned lane-script path change outside #96 LLM plan scope

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement-plan/scripts/parallel.ts:152`
- **What is wrong:** `laneScriptPath()` and its use in `startLaneProcess()` (plus the new `parallel.test.ts`) introduce behavior not listed in `.yaawn/plans/yaawn-96-llm-plan.md` (`### Files to Change` and `### LLM Plan` do not include `parallel.ts`/`parallel.test.ts`). This violates the **Implementation plan** axis requirement to stay within planned scope.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement-plan/scripts/parallel.ts`, revert this lane-script-path behavior change (and its test) for issue #96, **or** formally amend `.yaawn/plans/yaawn-96-llm-plan.md` to include `parallel.ts` and `parallel.test.ts` with an explicit rationale, then re-run implementation against that updated plan.
- **Action:** unresolved — not applied — same change as finding 1, in the `packages/workflow` mirror. It was not made by this run, so it is not reverted here. The human decides whether to keep it or split it out.

run result: all 1 targets done
run tokens:
- main agent: 4.4M input (3.9M cached), 51.1K output
- subagents: 0 input (0 cached), 0 output

worktree: /Users/markusfalk/projects/yaawn/yaawn-96-split-overnight-run-stages-into-smaller

branch: yaawn/96
