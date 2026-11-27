# Review: #155

## Verdict

blocking: 5
findings: 5

Reviewed in 1 chunk(s), split by diff size.

- Chunk 1 of 1: The new checks leave several forms of drift undetected, and the added comments conflict with the project's clean-code rules. Both payload copies are identical; the findings below identify the source copy.

## Findings

### 1. Skill-name fragments count as prose mentions

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-work-item-types.ts:143`
- **What is wrong:** The alias regex treats hyphens as word boundaries, so a longer skill such as `/yaawn-grill-prototype-extra` counts as a prototype mention even though it is not the listed skill or a standalone prose mention. This bypasses the exact skill boundary check and violates the matching decision's requirement to avoid false positives from pipeline skill names.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-work-item-types.ts`, exclude aliases embedded in skill identifiers from prose matches while retaining explicit matching of the listed writer and grill skills.
- **Action:** fixed — `yaawn-…` identifiers are stripped before the alias scan; listed writer/grill skills still match with identifier boundaries; fixture added, `packages/workflow/agents/lib/yaawn-work-item-types.ts`

### 2. Duplicate table rows escape comparison

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-work-item-types.ts:280`
- **What is wrong:** `find` selects only the first row for each type, while the extra-row check accepts every row with a known name. A second Story row with a stale label or route therefore passes unchecked, violating the plan's requirement to compare every row and match the structured table exactly.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-work-item-types.ts`, reject duplicate type rows and compare every row's cells with its corresponding list entry.
- **Action:** fixed — duplicate type rows fail and every row is compared via `rowFailures`; fixture added, `packages/workflow/agents/lib/yaawn-work-item-types.ts`

### 3. Linked routes accept skill-name prefixes

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-work-item-types.ts:261`
- **What is wrong:** The linked-section route check uses substring matching. A section containing only `/yaawn-write-user-story-old` satisfies the expected `/yaawn-write-user-story`, even though the route no longer names the listed writer. This violates the plan's route comparison.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-work-item-types.ts`, match the complete writer skill identifier in linked sections with identifier boundaries.
- **Action:** fixed — linked sections are matched with the boundary-checked `mentionsSkill` (`routeLeadsToWriter`); fixture added, `packages/workflow/agents/lib/yaawn-work-item-types.ts`

### 4. YAML issue templates are ignored

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-work-item-types.ts:98`
- **What is wrong:** The template set filters to `.md` files only. An additional `yaawn-epic.yml` issue form in either scanned directory is ignored, so the check passes despite an extra Yaawn template. The plan requires the `yaawn-*` template file set to equal the canonical list.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-work-item-types.ts`, include GitHub issue form extensions in the template set comparison so unlisted Yaawn templates fail with their file name.
- **Action:** fixed — template set includes `.yml`/`.yaml` issue forms, so an extra `yaawn-epic.yml` fails naming the file; fixture added, `packages/workflow/agents/lib/yaawn-work-item-types.ts`

### 5. Explanatory comments repeat the code

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-work-item-types.ts:106`
- **What is wrong:** This comment and similar function headers in the new module and test restate behavior already expressed by names and code. The applicable clean-code comments rule forbids redundant explanatory comments.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-work-item-types.ts` and `packages/workflow/agents/lib/yaawn-work-item-types.test.ts`, remove redundant explanatory comments and use clear names where additional context is needed.
- **Action:** fixed — redundant comments removed, `headingSlug` renamed `githubHeadingAnchor`, only why-comments kept, `packages/workflow/agents/lib/yaawn-work-item-types.ts` and `packages/workflow/agents/lib/yaawn-work-item-types.test.ts`
