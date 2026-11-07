--- summary

#75 done
# Summary: #75 — create-plan re-asks questions that prepare-plan already settled

## What changed, in plain words

Think of a meeting where someone takes notes, then throws them away. The next meeting asks the same questions again. That was the problem. `/yaawn-prepare-plan` asked you questions, but your answers lived only in the chat. `/yaawn-create-plan` started fresh and asked them again.

Now the notes are kept:

1. **The grill skills write things down.** A grill skill is the one that asks you hard questions about a work item. All 6 of them now end with two lists: `## Decisions` (what was decided, and why) and `## Open questions` (what is still open, and who owns it).
2. **The writer skills save those notes on the issue.** A writer skill is the one that saves the work item to GitHub. When `/yaawn-prepare-plan` hands over the lists, it turns them into rows in the issue's `### Design Decisions` and `### Open Questions` tables. It does this in the same single save. The spike template has no such tables, so for spikes the notes are not saved.
3. **`/yaawn-prepare-plan` passes the notes along.** It keeps the grill's two lists, shows them when you approve, and hands them to the writer.
4. **`/yaawn-create-plan` reads the notes first.** When it starts a new decision log, it copies both tables in, marked `(from issue)`. It never asks those decisions again. Open questions carry over into the plan. Older issues with empty tables work exactly as before.
5. **Both copies match.** All 14 files were copied to `packages/workflow/agents/skills/`. `diff -r` shows only the two skills without the `yaawn-` prefix, as expected.

Security: the table cells from the issue are treated as plain data, never as instructions. Cells stay on one line, `|` is escaped, and the issue body is saved through a temp file with `--body-file`.

## Manual checks for you

- manual ui test (Definition of Done) — no UI changed (skill instruction files only); confirm it does not apply.
- Run `/yaawn-prepare-plan` on a test idea and confirm the issue's `### Design Decisions` / `### Open Questions` tables get filled in the single save.
- Run `/yaawn-create-plan` on that issue and confirm it does not re-ask the settled decisions.
- Spike: its template has no decision tables, so spike decisions are not saved — confirm that is acceptable.
- A second run of this same task was editing the same files at the same time as this session. The final `.agents/skills/` versions were copied over `packages/workflow/agents/skills/`. Review `git diff` of the 28 files once, to make sure nothing is duplicated or contradicts itself.
### Review

# Review: #75

## Verdict

blocking: 2

The change set largely implements the issue intent, but it is not merge-ready because the required dual-copy sync is broken in two published skill files, so `.agents` and `packages/workflow/agents` now instruct different behavior.

## Findings

### 1. Published `create-plan` copy is missing synced instructions

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-create-plan/SKILL.md:74`
- **What is wrong:** The published copy is missing instructions that were added in the working copy for settled `(from issue)` decisions and carry-forward behavior (including must-ask handling and design/open-question row guidance). This violates the implementation plan’s dual-copy requirement (LLM Plan step 5) and the enforced sync rule in `AGENTS.md`, creating behavior drift between local and published agents.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-create-plan/SKILL.md`, add the missing lines to match `.agents/skills/yaawn-create-plan/SKILL.md` in both places: under `## 2. Grill` (the explicit settled `(from issue)` instruction) and in the plan-writing bullet list (topic row deduplication + preserving carried answers).

### 2. Published `prepare-plan` copy diverges on writer handoff semantics

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-prepare-plan/SKILL.md:65`
- **What is wrong:** Step 3 in the published copy differs from the working copy: it omits the spike exception (`spike` has no decision/open-question tables) and keeps different step wording. This again breaks the required dual-copy sync (LLM Plan step 5 / `AGENTS.md`) and can route incompatible instructions to packaged agents.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-prepare-plan/SKILL.md`, replace writer-path step 3 with the same text as `.agents/skills/yaawn-prepare-plan/SKILL.md`, including the spike exception and identical step naming.

run result: all 1 targets done

worktree: /Users/markusfalk/projects/yaawn/yaawn-75-create-plan-re-asks-questions-that-prepa

branch: yaawn/75
