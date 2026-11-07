--- summary

#98 done
tokens:
- overnight-session-1:
  - main agent: 249.1K input (203.2K cached), 3.6K output
  - subagents: 0 input (0 cached), 0 output
- overnight-session-2:
  - main agent: 201.3K input (176.2K cached), 1.6K output
  - subagents: 0 input (0 cached), 0 output
- overnight-session-3:
  - main agent: 155.4K input (133.6K cached), 1K output
  - subagents: 0 input (0 cached), 0 output
- overnight-session-4:
  - main agent: 197.5K input (174.4K cached), 1.4K output
  - subagents: 0 input (0 cached), 0 output
- overnight-session-5:
  - main agent: 155.8K input (134K cached), 1.1K output
  - subagents: 0 input (0 cached), 0 output
- summarize:
  - main agent: 114.3K input (92K cached), 2K output
  - subagents: 0 input (0 cached), 0 output
- review-1:
  - main agent: 210.1K input (174K cached), 3.7K output
  - subagents: 0 input (0 cached), 0 output
- total:
  - main agent: 1.3M input (1.1M cached), 14.4K output
  - subagents: 0 input (0 cached), 0 output

# Summary: #98 — Update decision records in place when a decision is reversed, instead of superseding

## The big picture

Think of each architecture decision record (ADR) as one whiteboard per topic in a team room. An ADR is a short file that writes down a decision the team made, so later sessions follow it instead of re-arguing it.

Before this change, when a decision was reversed, a new sheet was pinned over the old one. The old sheet stayed readable. The pile grew with every reversal, so every session had more text to read.

Now the team erases the board and rewrites it in place. There is still exactly one board per topic. The rewrite gets today's date and the `accepted` status. The earlier wording is not lost: it lives on in git version history, like a recording of the room.

This only changes the rules (documentation). No program code changed. It applies to future reversals only — existing stacked records stay as they are.

## What changed

1. **The rulebook** — `.agents/yaawn-adr.md`
   - The "Superseding" section is now "Reversing". On a reversal, the existing record is edited in place after the user confirms. It keeps the same file and number, gets a fresh date, and the status `accepted`.
   - The status `superseded by …` is gone. `accepted` stays the only status that constrains work; `proposed` and `deprecated` stay.
   - The "never overwrite, take the next number" rule now applies only to brand-new topics.
   - The who-does-what table and the "surface a contradiction" rule now say "reverse — updated in place".
   - The safety rules (file names are slugified, writes stay inside `.yaawn/adr/`, ADR content is treated as data) are unchanged.

2. **The grilling skills** — the seven `.agents/skills/yaawn-grill-*/SKILL.md` files
   - A grilling skill is a question-and-answer session that stress-tests an idea. Each one now asks "should the conflicting decision be reversed — updated in place?" instead of "should it be superseded?".
   - `yaawn-grill-design` is the only skill allowed to change ADRs. Its writing rule now says: a reversal updates the existing ADR in place; a new topic gets the next number.

3. **The published copy** — `packages/workflow/agents/`
   - This is the copy the installer ships to other projects. The ADR rulebook and the seven skill files were copied there byte for byte. `diff -r` shows the two trees match (only the exempt `instruction-review` and `skill-review` skills differ, as expected).

4. **The website** — `index.html`
   - The `yaawn-adr.md` card now says a contradicting answer asks whether to reverse the record, updated in place, with the earlier wording kept in git history. No other wording on the site mentioned superseding ADRs; the v0.7.0 changelog entry was left alone because it is release history.

## Why

- One record per decision means no status bookkeeping and less text for every session to read.
- The new record reads as the current decision.
- Git is the source of truth for history. Old citations may point at wording that has since changed — the plan accepts that.

## What was left alone on purpose

- The `(superseded)` marker in `yaawn-create-plan`'s decision log. It looks similar but is a different mechanism and stays append-only.

## Files changed

17 files, all modified (no new files):

- `.agents/yaawn-adr.md` and `packages/workflow/agents/yaawn-adr.md`
- `yaawn-grill-bug-report`, `-design`, `-other`, `-prototype`, `-refactor`, `-spike`, `-story` `SKILL.md`, in both `.agents/skills/` and `packages/workflow/agents/skills/`
- `index.html`

## How it was checked during the run

- A search for "supersed" in both trees and `index.html` found only the out-of-scope decision-log marker in `yaawn-create-plan`.
- All `diff -r` sync checks from `AGENTS.md` came back clean.
- Tests, builds, and lint were not run — that is `/yaawn-verify-executed-plan`'s job.

## Manual checks for you

- [ ] **Manual UI test** — applies only to `index.html`: open the website and check that the `yaawn-adr.md` / ADR lifecycle wording renders correctly.
### Review

# Review: #98

## Verdict

blocking: 0
findings: 0

Reviewed in 1 chunk(s), split by diff size.

- Chunk 1 of 1: The chunk’s changes align with the implementation plan: ADR language was consistently shifted from superseding to reversing-in-place across the targeted skill docs, ADR guidance, published mirror, and website text, with mirrored files kept in sync. I reviewed only the files listed for this chunk.

## Findings

No findings.

run result: all 1 targets done
run tokens:
- main agent: 1.3M input (1.1M cached), 14.4K output
- subagents: 0 input (0 cached), 0 output

worktree: /Users/markusfalk/projects/yaawn/yaawn-98-update-decision-records-in-place-when-a

branch: yaawn/98
