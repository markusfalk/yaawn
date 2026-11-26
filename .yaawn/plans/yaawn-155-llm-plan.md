# #155 — Keep the work-item types in one list and test every other mention against it

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

#### What changes

Today the six work-item types are written out by hand in many separate places, and nothing checks that they agree. This change adds one new module, `yaawn-work-item-types.ts` in the agents' shared `lib` folder, that holds the one full list — each type with its slug, label, issue template, writer skill, grill skill, next step and aliases — plus a test file next to it. Afterwards `npm run sync:self` copies both files into `.yaawn/lib/`, so the payload stays the only edited copy.

#### How the pieces fit together

The list is the single source of truth and the test imports it. The test then checks every other place that names the types in two ways. Structured places — the refine skill's type table and the issue-template files with their labels — must match the list exactly. Prose places — the grilling guide, the issue-writing guide, both READMEs and the website — must mention all six types, matching aliases too. Any disagreement fails the test and names the place that disagrees.

```mermaid
flowchart LR
    list["One list<br/>yaawn-work-item-types.ts<br/>six types with template, label, writer, grill, next step"]
    test["The test<br/>yaawn-work-item-types.test.ts<br/>compares every mention against the list"]
    structured["Structured places<br/>refine skill table, issue templates + labels<br/>must match exactly"]
    prose["Prose places<br/>grilling guide, issue-writing guide, READMEs, website<br/>must mention all six types"]
    sync["npm run sync:self<br/>copies list + test into .yaawn/lib"]
    list --> test
    test --> structured
    test --> prose
    list -.-> sync
```

#### From today to the new state

Today nothing verifies the mentions, so a type can be added, renamed or removed and leave stale text behind unnoticed. After this change the test runs in the normal suite: whenever any scanned place disagrees with the one list, it fails and says which place disagrees. No runtime behavior changes for users, and the twelve writer and grill skills stay exactly as they are.

#### How we prove it works

The test is built in slices: first the structured check of the two issue-template directories passes against the real list, then the refine-skill table check, then the prose scan of the remaining files. Finally, small fixture tests deliberately break each kind of place — a missing type, a stale table row, an extra template file, a missing file — and assert the failure message names the place. `npm test` must run the whole suite green with the new test file included, and `npm run sync:self` keeps the `.yaawn/lib` copies identical.

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
|     |           |       |        |

### Design Decisions

| #   | Decision          | Choice                                                                                                                                                                                                                              | Rationale                                                                                                                                                                    |
| --- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy  | Ship directly (no flag)                                                                                                                                                                                                             | No feature flag decision recorded in /yaawn-refine; this is a payload/test refactor with no runtime behavior, so no runtime switch-off is needed                                                                                          |
| 2   | Domain access     | `packages/workflow/agents/lib` owns the list and the test; every scanned place keeps its current owner and is only read                                                                                                            | The test crosses domain boundaries read-only, so no target domain's public API needs extending                                                                               |
| 3   | Canonical list    | New module `packages/workflow/agents/lib/yaawn-work-item-types.ts` exporting one full record per type: slug, type label, template file, writer skill, grill skill, next step, aliases                                             | The test imports real data instead of parsing prose; the payload is the only edited copy (ADR yaawn-0001) and is synced to `.yaawn/lib/` by `npm run sync:self`               |
| 4   | Test scope        | `yaawn-work-item-types.test.ts` next to the list scans exactly the done-means set: the refine SKILL.md type table, `agents/yaawn-grilling.md`, `agents/yaawn-issue-writing.md`, both ISSUE_TEMPLATE dirs (files + frontmatter labels), `README.md`, `packages/workflow/README.md`, `index.html` | Matches the acceptance criteria; skill descriptions, glossary, cli code and wizard.json deliberately stay out of scope                                                        |
| 5   | Matching rule     | Alias-normalized compare: prose places must mention all six types (aliases matched case-insensitively, longest-first, on word boundaries); structured places (refine table columns, template files + labels) must equal the list exactly; every failure names the place | Catches missing and stale entries without false positives on pipeline skill names like `/yaawn-grill-design`                                                                |
| 6   | Failure-path proof | Fixture unit tests of the extract/compare functions plus the real scan, both in the one test file                                                                                                                                    | AC2 requires the test to fail and name the place even though today every place agrees                                                                                         |
| 7   | Code constants    | `WORK_ITEM_TYPES` in `cli/src/metrics/report.ts` and `prototypeLabel` in `yaawn-worktree-names.ts` stay untouched                                                                                                                   | Out of the chosen scope; rewiring them would couple the cli to the payload and risk a behavior change                                                                         |
| 8   | ADR and glossary  | No ADR written; no glossary entry added                                                                                                                                                                                             | A list + test is easy to reverse, so it fails the ADR gates; the term "work item type" is already defined in `yaawn-glossary.md`                                              |

### Files to Change

- `packages/workflow/agents/lib/yaawn-work-item-types.ts`
- `packages/workflow/agents/lib/yaawn-work-item-types.test.ts`
- `.yaawn/lib/yaawn-work-item-types.ts`
- `.yaawn/lib/yaawn-work-item-types.test.ts`

### LLM Plan

1. **[agents/lib]** Vertical slice: create `packages/workflow/agents/lib/yaawn-work-item-types.ts` exporting the canonical list — six full records (slug, type label, template file, writer skill, grill skill, next step, aliases) for story, refactor, spike, bug report, prototype and other change, in the style of `yaawn-labels.ts`, with spike's next step "a human answers it" — plus the pure alias-scan and compare helpers; and create `yaawn-work-item-types.test.ts` with the real structured check of both ISSUE_TEMPLATE dirs (`.github/ISSUE_TEMPLATE` and `packages/workflow/github/ISSUE_TEMPLATE`, read-only scan, paths resolved from `process.cwd()` like `issue-templates.test.ts`): the `yaawn-*` template file set must equal the list's template set and each template's frontmatter `labels` must include the list entry's type label. One green test at the module's public API proves the list drives a passing check before any further test is written.
2. **[agents/lib]** Extend the test to the refine skill's table: parse the `## Work item types` table in `packages/workflow/agents/skills/yaawn-refine/SKILL.md` and compare every column of each row (type label, writer route, grill, after-save step) against the list entry; a mismatch fails naming the file and row.
3. **[agents/lib]** Extend the test to the prose places — `packages/workflow/agents/yaawn-grilling.md`, `packages/workflow/agents/yaawn-issue-writing.md`, `README.md`, `packages/workflow/README.md`, `index.html` (all read-only scans; payload source copies only, `.yaawn/` is byte-identical via `sync-self.test.ts`): whole-file alias scan requiring all six types present in each file; a missing type fails naming the file. A missing or unreadable scanned file also fails naming it.
4. **[agents/lib]** Add fixture unit tests for the failure paths — prose missing a type, a table row with a stale label, a template dir with an extra file, a missing scanned file — each asserting the failure message names the place, so AC2 is proven without real drift.
5. **[repo root]** Run `npm run sync:self` so `.yaawn/lib/` gains the synced copies of the two new files and `scripts/sync-self.test.ts` keeps passing, then run `npm test` and confirm the new test file is picked up through the `packages/workflow/agents` glob and the whole suite is green. Do not touch the twelve writer/grill `SKILL.md` files or any runtime code.
