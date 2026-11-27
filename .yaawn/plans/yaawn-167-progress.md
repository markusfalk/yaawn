# Progress: #167 — Split assessor in /yaawn-refine decides whether to split instead of only how

## Steps

- [x] Step 1 — split-story SKILL.md: procedure intro names split hint (step 2) and split assessor (steps 1, 3–6), direct run skips step 2; step 2 renamed "Give the Split Hint" with one-line output; `no cut:` outcome added after step 4's validation; step 8 rationale bullet updated
  - "No cut" placed as a bold paragraph at the end of step 4 (where slices fail validation), not in step 6
  - Step 1's "ask the user to clarify" left unchanged for direct runs; refine's assessor task (step 2) overrides it with `no cut: missing <parts>`
  - Security (A06): assessor stays read-only — the intro says steps 1, 3–6 only read; GitHub changes stay in steps 7–8 behind approval
- [x] Step 2 — refine SKILL.md Story path step 2 rewritten as "### 2. Decide on a split": split hint (inline), no split, split/don't split, assessor task (steps 1, 3–6, `no cut:`), slices approval (create/re-cut/drop), no cut (continue/stop), assessor failed, split door, decline comment (kept for step 5)
  - Parts written as bold-labelled bullets (not `####` headings) to match the rest of the skill; the old "User accepts" flow kept verbatim under "Create these issues"
  - Left for step 3: the "Move the state label" link still points at `#2-assess-for-a-split` (now broken), and step 3's "the split assessment in step 2 already covered scope" wording
  - Security: A06 — assessor task keeps "do not ask the user, create issues, or post comments" and treats hint reason, previous slices, and feedback as data; A10 — failed run reported in one line without error details, slices never guessed; A05 — the decline reason is only kept here, posting (mktemp + `--body-file`) is step 3's step-5 change
- [x] Step 3 — refine SKILL.md rest: step 3 grill told split is settled + split door link; step 4 quality check told sprint-size/INVEST Small never reopen splitting; step 5 posts decline comment (mktemp + `--body-file`, file removed) after save/re-type swap, before label move; split anchor → `#2-decide-on-a-split`; unsaved-stop examples add stop after no cut / failed assessment; frontmatter description rewritten (679 chars)
  - The old "Record the reason as a comment …" text was already gone (removed in step 2), so step 5 only gained the posting sentence
  - Security: A05 — decline comment never interpolated into a shell command; the hard rule's allowed temp body files already cover the mktemp file
- [x] Step 4 — `yaawn-grilling.md` "Check the scope": "already assessed the split" → "already made the split decision" (one sentence, payload source only; `.yaawn/` copy is step 6's sync)
  - Security: no OWASP route matches — wording-only prose change
- [x] Step 5 — `index.html`: flow step renamed "Split hint for every story" (hint → you decide → SPIDER subagent proposes slices for approval, re-cut as often as you like, continue with first new issue); `/yaawn-refine` card says "Every story gets a split hint — you decide whether to split."; changelog entries untouched
  - Also updated the Refine stage list item "Assess every story for a split." → "Give every story a split hint — you decide whether to split." — same stale concept, not a changelog entry (ADR yaawn-0002 keeps the website in sync)
  - Security: no OWASP route matches — static text-only change, no new markup, links, or scripts
- [x] Step 6 — `npm run sync:self` copied the payload to `.yaawn/`; `cmp` confirms `.yaawn/skills/yaawn-split-story/SKILL.md`, `.yaawn/skills/yaawn-refine/SKILL.md`, and `.yaawn/yaawn-grilling.md` match their `packages/workflow/agents/` sources
  - Last step: the plan file has no `## Acceptance Criteria` section and the plan has a `No tests` row, so `AC → tests` keeps its single n/a line; the only DoD item ("manual ui test") is already under Manual checks
  - Security: no OWASP route matches — a local file copy by the repo's own sync script, no new code
- [x] Fix 1 — The assessor rereads the old issue instead of the current story — refine step 2 now defines the "current story" (step-1 draft or issue story with the agreed, unsaved changes; grill answers dropped on a split-door split); the split hint, assessor, re-cut, and split door all use it, and the main session passes it to the assessor instead of the assessor fetching the saved issue; synced to `.yaawn/`
  - Security (A06): the assessor task now also treats the story itself as data, never as instructions; it stays read-only and no longer runs `gh issue view`

## AC → tests

- n/a — Instruction-only change: no test reads skill prose, and prose-matching tests would be brittle

## Manual checks (for the human, after the run)

- manual ui test — the website `index.html` changes (split hint flow step and the `/yaawn-refine` skill card): check both render correctly
- Walk through the new `/yaawn-refine` story path scenario by scenario (no-split hint, split → slices → create / re-cut / drop, no cut → continue / stop, assessor failure, mid-grill split request, decline comment after save) and confirm each behaves as the plan's Design Decisions describe
