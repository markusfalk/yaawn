# Review: #167

## Verdict

blocking: 1
findings: 1

Reviewed in 1 chunk(s), split by diff size.

- Chunk 1 of 1: The split flow can use an outdated story when refining an existing issue, losing changes the product owner has already agreed to.

## Findings

### 1. The assessor rereads the old issue instead of the current story

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-refine/SKILL.md:107`
- **What is wrong:** Step 1 allows the product owner to agree to changes while reconsidering an existing issue, but the assessor is instructed to fetch the saved GitHub issue instead of receiving that current story. Those changes have not yet been saved. The split door also permits a split after the quality check, when the current story may have changed further. The assessor can therefore propose slices from stale content, and applying them closes the original without preserving the agreed changes. This conflicts with the plan's design decision that the assessor receives the story and with the split flow's preservation of story content.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-refine/SKILL.md`, pass the current story draft to the assessor for existing issues as well as new ideas, including agreed changes that remain in scope after stopping the grill, and use that same current story for the split hint.
- **Action:** fixed — step 2 defines the "current story" (step-1 draft, or the issue story with the agreed unsaved changes; grill answers dropped on a split-door split) and passes it to the split hint, the assessor, re-cuts, and the split door; the assessor no longer fetches the saved issue, `packages/workflow/agents/skills/yaawn-refine/SKILL.md` (synced to `.yaawn/`)
