--- summary

#140 done
# Summary: #140 — Rename the five yaawn pipeline steps to refine, design, document, implement, verify

The five yaawn pipeline steps now have the new names refine, design, document, implement, and verify, so the commands, docs, and run metrics all match.

## Failures

- Step 2 was finished by hand before the relaunch, because the run's own process had renamed the folder it was working in.
- Some tests were expected to fail between steps 2 and 4 until the next steps landed. The progress log says they were green again by step 8.
- Step 5 also migrated this issue's own metrics log, which the plan had not listed.
- The step 8 check found one glossary entry that was not in the plan's file list. It was fixed.
- Deliberate leftovers: the changelog keeps its old names as history, the document script keeps its old file name, and one decision record keeps its old title and link text.
- The verify stage's record was not part of what I read. The progress log says step 8 ran the full tests, typecheck, and lint, and they passed.

## Manual checks

- AC-1: `/yaawn-refine` appears in the agent's skill list, and `/yaawn-prepare-plan` is gone.
- AC-2: `/yaawn-design` appears in the skill list, and `/yaawn-create-plan` is gone.
- AC-3: `/yaawn-document` appears in the skill list, and `/yaawn-save-plan` is gone.
- AC-4: `/yaawn-implement` appears in the skill list, and `/yaawn-implement-plan` is gone.
- AC-5: `/yaawn-verify` appears in the skill list, and `/yaawn-verify-executed-plan` is gone.
- AC-6: Skim the website (outside the changelog), the READMEs, the glossaries, and the skill descriptions for the new names.
- AC-7: Read the workflow decision record. Decide whether its title and the AGENTS.md link text should be renamed too.
- Manual UI test (Definition of Done): check the website changes.
review: 11 blocking, 17 finding(s)
verification: 5/5 passed

run result: all 1 targets done
