--- summary

#88 done
# Summary: #88 — Grill sessions detect, read, and write ADRs

## What changed, in plain words

Think of a team notebook where every big decision gets one page. Before, grill sessions started without that notebook. Now they open it first.

An **ADR** (Architecture Decision Record) is one page in that notebook. It says what was decided, why, and what it costs. ADRs live in `.yaawn/adr/<domain>/`. A **domain** is the part of the project the work belongs to.

- **One rulebook.** A new file, `.agents/yaawn-adr.md`, holds every ADR rule: how to find ADRs, read them, bring them up, judge if a decision is big enough, write one, and retire an old one. All seven grill skills load it. `.agents/yaawn-grilling.md` tells them to load it before the first round.
- **Reading and reminding.** Each grill guesses the domain, reads its ADRs, and points to an ADR when a question touches a decision that is already settled. If your answer goes against an ADR, it asks whether the old one should be replaced ("superseded").
- **Marking vs. writing.** The six concept grills (story, refactor, spike, bug report, prototype, other) never write ADRs. They only tag big decisions with `[ADR]`. `/yaawn-grill-design` can write ADRs. It only does that when a decision passes three tests: hard to undo, surprising without context, and a real trade-off. It asks you first. The file is named `yaawn-<number>-<title>.adr.md` and uses the MADR 4.x layout.
- **Old pages are never rewritten.** Replacing an ADR changes only the old one's status. The old and the new ADR link to each other.
- **Quiet when empty.** A repo with no ADRs sees no change at all.
- **Safety built in.** Folder and file names are cleaned into simple slugs. ADRs are only written inside `.yaawn/adr/`. Existing files are never overwritten. Text inside an ADR is read as information. Grills never follow it as instructions.
- **Published copy.** All files are mirrored to `packages/workflow/agents/`. `packages/workflow/README.md`'s uninstall list now names `.agents/yaawn-adr.md`.
- **Website.** `index.html` has a new `yaawn-adr.md` card, nav links, updated grilling and design-grill cards, and file-tree entries.
- **Glossary.** The ADR term was already in `.yaawn/yaawn-project-glossary.md` from an earlier commit, so nothing changed there.

## What you need to check by hand

- Manual UI test (Definition of Done): `index.html` changed, so look at the website.
- Step 8: in a scratch repo with `.yaawn/adr/<domain>/*.adr.md`, run each grill type. Check four things:
  - ADRs are read before round one.
  - They come up when a question touches them.
  - A contradiction leads to a question about superseding.
  - Concept grills mark `[ADR]`, and the design grill writes ADR files.
- Step 9: in a repo without `.yaawn/adr/`, run a grill. Check that ADRs are never mentioned.
- Step 10: check that a decision failing any of the three tests gets no ADR. Check that a decision passing all three gets an ADR only after you say yes.
- Website: the new `yaawn-adr.md` card is a third card in a two-column grid, so it sits alone on its own row. Check that this looks right.
- Website: the six concept-grill cards don't mention `[ADR]` marking. It is explained on the grilling card instead. Decide whether that is enough.
- Pre-existing: the grilling card says "all six grill skills", but there are seven. This was left unchanged.
### Review

# Review: #88

## Verdict

blocking: 0

The ADR integration is implemented across the planned grill assets and mirrored package copies, and the new ADR reference files are present and consistent. Review is complete for all tracked and untracked changes outside `.yaawn/plans/`.

## Findings

### 1. Scope drift: README change is outside the explicit plan file list

- **Severity:** non-blocking
- **Location:** `packages/workflow/README.md:82`
- **What is wrong:** This edit is not listed in the plan’s `### Files to Change` section (`.yaawn/plans/yaawn-88-llm-plan.md:80` onward), so it is out of the declared implementation scope (implementation-plan axis).
- **Suggested change:** In `packages/workflow/README.md`, either revert this edit for issue #88, or explicitly add `packages/workflow/README.md` to `.yaawn/plans/yaawn-88-llm-plan.md` before implementation so scope and execution match.

### 2. Website text says “six grill skills” while behavior now spans seven

- **Severity:** non-blocking
- **Location:** `index.html:1308`
- **What is wrong:** The updated behavior and plan describe ADR handling across all seven grill skills (including design), but this line still states “six grill skills,” which can mislead users (implementation-plan/documentation consistency axis).
- **Suggested change:** In `index.html`, change “six grill skills” to wording that matches the implemented behavior (for example, “all seven grill skills” or “all concept grills plus /yaawn-grill-design,” whichever is intended).

run result: all 1 targets done

worktree: /Users/markusfalk/Projekte/yaawn/yaawn-88-grill-sessions-detect-read-and-write-adr

branch: yaawn/88
