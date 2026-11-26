# Progress: #155 — Keep the work-item types in one list and test every other mention against it

## Steps

- [x] Step 1 — `agents/lib/yaawn-work-item-types.ts` holds `workItemTypes` (six records) + pure helpers `frontmatterLabels`, `templateDirFailures`, `mentionedTypes`, `missingTypeFailures`; `yaawn-work-item-types.test.ts` checks both ISSUE_TEMPLATE dirs
  - Record fields: slug, name (the refine table's Type column text), typeLabel, template, writer, grill, nextStep, aliases. Story's writer is `/yaawn-write-user-story` although the refine table's Route column shows `[Story path](#story-path)` — step 2 must special-case that cell, not change the list.
  - Helpers take `types` as an optional last parameter (default `workItemTypes`) so step 4's fixtures can pass their own list; every failure message starts with the place (`<dir>/<file>: …` or `<place>: …`).
  - Alias scan: one case-insensitive regex, aliases sorted longest-first, `\b` boundaries, aliases regex-escaped (constants only, no user input). `toSorted` is not in the tsconfig lib (ES2022) — use `[...].sort`.
  - Security lens: read-only scans of constant repo paths, no user input; missing files must fail closed naming the file (step 3).
  - red confirmed: yaawn-work-item-types.test.ts#match the work-item type list… failed with all six yaawn-*.md templates "not in the work-item type list" (list was still empty)
- [x] Step 2 — new pure helpers `typeTableRows` (parses the `## Work item types` table by header name) + `typeTableFailures(place, markdown, types?)`; test checks the refine SKILL.md table: one row per type, Type label/Grill/After save cells equal the list (backticks stripped), Route as below
  - Route cell: either the writer in backticks, or a `[..](#anchor)` link whose linked section (heading slug == anchor, up to the next heading of same/higher level) mentions the writer — that is how Story's `[Story path](#story-path)` passes without a special case in the list; a dead anchor fails.
  - Rows are matched by the Type column against `name`; failures: missing row, extra row, wrong cell — all prefixed `<place>: ` and naming the row. A missing heading or column fails closed (rows/cells read as empty).
  - red confirmed: yaawn-work-item-types.test.ts#matches the work-item type list: one row per type… failed with six "table lacks a row for type" failures (typeTableRows still a stub returning [])
- [x] Step 3 — new pure helper `proseFailures(place, text | undefined, types?)`; test scans the five prose places (grilling, issue-writing, both READMEs, index.html) via `describe.each`, each must mention all six types
  - The two guides name "Other change" only as `/yaawn-write-other` / `/yaawn-grill-other`, so `mentionedTypes` now also counts a type's writer or grill skill name as a mention (regex-escaped, bounded by `(?<![\w-])…(?![\w-])` so a skill name never matches as the prefix of a longer one). Adding a word alias like "other" instead was rejected: plain "other" appears everywhere and would hide a missing type.
  - Missing/unreadable file: the test's `readIfPresent` turns any read error into `undefined`, and `proseFailures` fails closed with `<place>: cannot be read, …` — step 4's missing-file fixture targets this message.
  - red confirmed: yaawn-work-item-types.test.ts#the prose of %s > mentions every type… failed for all five places with six "does not mention the work-item type" failures each (proseFailures still a stub scanning empty text)
- [x] Step 4 — `describe("a place that disagrees with the work-item type list")` fixture tests on a two-type list (Story, Spike): prose missing a type, a table row with a stale type label, a template dir with an extra `yaawn-epic.md`, and an unreadable prose/table/template-dir place — each asserts the exact failure message, which starts with the place
  - `typeTableFailures` and `templateDirFailures` now take `undefined` (unreadable place) and fail closed with the same `<place>: cannot be read, …` message as `proseFailures` (shared `unreadableFailure`); the real scans read the refine SKILL.md via `readIfPresent` and the template dirs via a `templateFilesIn` that returns `undefined` on any read error, so a missing file/dir fails naming it instead of crashing the test.
  - The prose, stale-row and extra-template fixtures passed at once — they pin behaviour steps 1–3 built (red already confirmed there); only the two new fail-closed cases had a red run.
  - red confirmed: yaawn-work-item-types.test.ts#…cannot be read > for the refine skill's type table / for an issue-template directory failed with TypeError (`markdown.split` / `files.filter` on undefined) — the table and template-dir checks did not fail closed naming the place yet
- [x] Step 5 — `npm run sync:self` copied the two new files to `.yaawn/lib/` (byte-identical, no other `.yaawn/` file changed); `vitest list` over the `npm test` paths collects 9 tests from `packages/workflow/agents/lib/yaawn-work-item-types.test.ts`
  - Pickup confirmed with `npx vitest list <npm test paths>` (collects only, runs no test bodies) instead of running `npm test` — the session rules forbid running the suite; the verify stage runs the full `npm test`.
  - The `.yaawn/lib/` copy is not collected (`.yaawn` is outside the `npm test` paths), so the test runs once, not twice.
- [x] Fix 1 — Skill-name fragments count as prose mentions — `yaawn-…` identifiers are stripped from the text before the alias scan (constant regex); listed writer/grill skills still match via `mentionsSkill`; all five prose places still mention all six types (grep-checked); fixture added
- [x] Fix 2 — Duplicate table rows escape comparison — a type with more than one table row fails; every row is compared via new `rowFailures`; fixture added
- [x] Fix 3 — Linked routes accept skill-name prefixes — `routesTo` → `routeLeadsToWriter`, linked section matched with boundary-checked `mentionsSkill` instead of `.includes`; fixture added
- [x] Fix 4 — YAML issue templates are ignored — template set now includes `yaawn-*.md|.yml|.yaml`, so an unlisted issue form fails naming its file; fixture added (label check still reads Markdown frontmatter only — no listed template is YAML)
- [x] Fix 5 — Explanatory comments repeat the code — behaviour-restating comments removed from module and test; `headingSlug` → `githubHeadingAnchor`; only why-comments kept (module header, longest-first, lookarounds, identifier stripping, skills as mentions)

## AC → tests

- n/a — the issue has no acceptance criteria

## Manual checks (for the human, after the run)

- manual ui test — does not apply: this change adds a payload module and a test only, no UI changed; confirm nothing user-facing moved.
