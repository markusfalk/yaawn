## Summary

<!-- Describe in short easy to understand words the problem (not the solution). -->

When a product owner refines a story with `/yaawn-refine`, the split assessor runs on every story and decides on its own whether the story should be split — a decision that belongs to the product owner, not to the assessor.

## Steps to reproduce

1. Start a new session and run `/yaawn-refine` with a new idea.
2. Pick the Story type.
3. Let the agent draft a small story that clearly fits one sprint.
4. Watch the step right after the draft.

## What is the current behavior?

Right after the draft, the full split assessment runs on every story — even a small one nobody wants split. The assessor walks through every slicing dimension and judges on its own both whether the story should be split and how. The product owner sees only its verdict — "no split" with a reason, or a set of proposed slices — and can only accept or decline it. This happens every time, for a new idea and for an existing story issue alike.

## What is the expected behavior?

- Right after the draft, the agent gives a one-line verdict — "split" or "no split" with a reason — from quick size signals: does the story fit one sprint, does it cover distinct scenarios, does its goal join several things with "and". It proposes no slices.
- **Verdict "no split":** the product owner sees "No split recommended — [reason]; continuing with the grill" and can still ask for a split right there; otherwise refinement moves on to the grill. No split assessment runs.
- **Verdict "split":** the product owner is asked whether to split. "No" moves on to the grill; "yes" starts the split assessor.
- The split assessor only proposes how to cut the story into slices — it never judges whether a split is needed.
- The product owner approves the proposed slices before any issues are created — or says what is wrong with the cut and gets new slices, as often as needed — or drops the split and continues unsplit.
- If the assessor finds no sensible vertical cut, it says so and why, and the product owner decides again: continue unsplit or stop.
- Whenever a split was recommended and the product owner decides against it, their one-line reason is kept as an issue comment. An agent "no split" verdict leaves no comment.
- After the split decision, the story grill does not ask about splitting again.
- This holds for a new idea and for an existing story issue.

## Relevant logs and/or screenshots

## Environment

- System: yaawn workflow — `/yaawn-refine`, Story path
- App-Version: @yaawn/workflow 0.12.1
- OS:
- Browser:
- Browser-Version:
- Screen Resolution:

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | Where does the one-line split hint come from: the refine session itself, or a lighter run of the read-only assessor? | /yaawn-grill-design | |
| 2 | How does the split skill's own "is a split needed?" step behave when it runs as the assessor after a "yes": skipped, or kept for standalone use? | /yaawn-grill-design | |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Summary | The split assessor decides whether to split, a call that belongs to the product owner, instead of only answering how | The product owner must own the decision about scope |
| 2 | Steps to reproduce | Start a fresh /yaawn-refine session and draft a small story that clearly fits one sprint; it reproduces every time (bulk) | Shows the full assessment runs even when nobody wants a split |
| 3 | Current behavior | The full split assessment runs on every story right after the draft and returns its own split or no-split verdict | The product owner can only accept or decline the assessor's verdict |
| 4 | Split decider | The product owner decides, informed by a one-line agent hint | The agent supplies facts; the product owner owns the call |
| 5 | Hint | One-line verdict "split" or "no split" with a reason, from quick size signals (fits one sprint, distinct scenarios, "and" in the goal); no slice proposals | Enough to decide without the full slicing walk-through |
| 6 | Timing | The split decision is made right after the draft, before the grill | A split story is grilled slice by slice in its own session |
| 7 | Entry paths | Applies to new ideas and to existing story issues | Both paths run the same split step today |
| 8 | No-split hint | On a "no split" verdict the product owner is not asked; they see "No split recommended — [reason]; continuing with the grill" and can still ask for a split there | Skips a needless question on small stories while the product owner keeps the last word |
| 9 | Assessor role | Runs only after the product owner decides to split and only proposes how to cut the story; never judges whether | The assessor answers how, not if |
| 10 | Slice approval | The product owner approves the concrete slices before any issues are created | Deciding to split is not agreeing to a particular cut |
| 11 | Rejected cut | The product owner says what is wrong with the cut and the assessor proposes new slices; the product owner can still drop the split and continue unsplit | Keeps the split decision and the cut separate |
| 12 | Re-cut limit | No limit; re-cutting repeats until the product owner accepts a cut or drops the split (bulk) | Cheap to change later |
| 13 | No cut found | The assessor says no sensible vertical cut exists and why; the product owner decides to continue unsplit or stop | The product owner keeps the decision |
| 14 | No-split comment | A comment with the product owner's one-line reason only when a split was recommended and they decided against it or dropped it; an agent "no split" verdict leaves none | Keeps a trail of product owner decisions without noise |
| 15 | Story grill | Does not ask about splitting again after the split decision (bulk) | The split decision already covered scope |
| 16 | Environment | Only the yaawn version matters (@yaawn/workflow 0.12.1); agent, OS, browser and screen stay empty (bulk) | The refine flow does not depend on agent or platform |
| 17 | Rollout flag | flag: no | Only the order of a refine step in the skill instructions changes; a revert restores the old flow |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->
