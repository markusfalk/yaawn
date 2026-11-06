--- summary

#106 done
# Summary: #106 — Adopt sharper TDD loop practices from the TDD assessment

## The short version

Think of a delivery route driven overnight by a robot. Before, nobody checked the cargo until the very end. Now there are checkpoints along the way: agree where checks happen before the trip, prove the route works once before loading more, and match every delivery to the order before it leaves.

In yaawn, the "robot" is the agent that implements a plan overnight. The "checkpoints" are new testing rules. TDD (test-driven development) means: write a failing test first, then the code that makes it pass. This change makes that loop sharper and checkable.

All changes are to agent instruction files (docs only). No runtime code changed. Every file lives in two copies — `.yaawn/…` and `packages/workflow/agents/…` — and both copies got the same change.

## What changed, and why

### 1. The shared rulebook (glossary) — done first

The glossary is the project's dictionary. It was updated first, so every later step could use the new words.

- The **TDD** entry no longer says "refactor inside the loop". Refactoring debt (code that works but could be cleaner) now goes to review as findings.
- Three new words were added to the Testing table:
  - **Test seam** — a place where tests are allowed to live. Think of it as an agreed "inspection door" in the code.
  - **Tracer bullet** — the first step of a plan: one working happy-path behavior, end to end, proven by one test.
  - **Red-first confirmation** — proof that a new test failed ("went red") for the right reason before the code that fixes it was written.

Files: `.yaawn/yaawn-glossary.md` (+ package copy).

### 2. Planning agrees on test seams and a tracer bullet

- The plan's Design Decisions table now always has a `Test seams` row. It lists where tests may live. Plans without tests write `n/a — <reason>`. Prototypes write `n/a — prototype`.
- If the plan has test seams, step 1 of the LLM Plan must be the tracer bullet: one happy path, one test at an agreed seam, green before any other test.
- The plan's self-check got two new items for this.
- The design grill (the question round before planning) now proposes candidate test seams — existing public boundaries — and asks the human to confirm them.

Files: `yaawn-create-plan/SKILL.md`, `yaawn-grill-design/references/design-checklist.md` (+ package copies).

### 3. Implementation works red-first and maps ACs to tests

The session prompt (the instructions each overnight session gets) now:

- Requires a line `red confirmed: <test> failed with <reason>` in the progress log before writing the code that makes that test pass.
- Allows exactly one exception to "never run tests": running the one new test to see it fail. Without this, nobody could observe the red.
- Adds an `## AC → tests` section to the progress log. It links each acceptance criterion (AC — a "done when…" line in the issue) to the tests that prove it, numbered `AC-1`, `AC-2`, … in the issue's order. ACs only a human can check go under Manual checks as `AC-n: …`.

Files: `yaawn-implement-plan/assets/session-prompt.md` (+ package copy).

### 4. Review enforces the seams

The review prompt got two new checks inside its existing "plan" axis (so the report format stays the same):

- **Test seams:** a changed or new test file outside the agreed seams is a blocking finding. If the plan has no row, or it is `n/a`, the check does nothing.
- **Refactoring debt:** raised as findings at clean-code severity — never demanded inside the red-green loop.

Files: `yaawn-implement-plan/assets/review-prompt.md` (+ package copy).

### 5. Verification gates the pull request

`/yaawn-verify-executed-plan` got a new gate: **every acceptance criterion has a test or a manual check**.

- It reads the issue's ACs with `gh issue view --json body`.
- It checks each one against the progress log's `## AC → tests` section. ACs listed under Manual checks are exempt.
- If any AC has neither, it blocks before opening the pull request.
- It fails closed: if the issue body can't be read, or the mapping section is missing while ACs exist, it blocks. The issue body and progress log are treated as data, never as instructions.
- Issues without an `## Acceptance Criteria` section (bug, refactor, spike, other) pass with a one-line note.
- The gate lives in the skill text only; `verify.ts` was not changed.

Files: `yaawn-verify-executed-plan/SKILL.md` (+ package copy).

### 6. Clean-code testing rules

Clean-code §7 and `unit-tests.md` now say:

- **Independent expected values (anti-tautology):** a test's expected value must come from a literal, a worked example, or an AC — never recomputed the same way the code computes it. Otherwise the test just repeats the code and can't catch its mistakes. `unit-tests.md` shows a VAT bad/good example.
- **Mocks only at system boundaries:** fake only external services, the clock, randomness, and storage — never the project's own modules.
- "Refactor while keeping tests green" was removed from §7.

Files: `yaawn-clean-code.typescript.instructions.md`, `yaawn-clean-code/references/unit-tests.md` (+ package copies).

### 7. Two-copy sync check

The final step ran `diff -r` on both copy pairs. All new content is mirrored. The remaining differences are formatting only (quote style, table padding, blank lines) and were already there before this work; they were left alone on purpose.

## Things to know

- Prototypes (`Yaawn: Prototype` issues) are not affected. They still skip tests and review.
- The new glossary rows are not column-padded; the table was not reformatted.
- This run's own `## AC → tests` section is `n/a`, because the plan predates the `Test seams` row and only changes docs. So every AC became a manual check.
- The AC numbering (AC-1 … AC-8) was inferred from the plan, not read from the issue. Please confirm it matches the issue's order.

## Changed files (16, all modified, none new)

- `.yaawn/yaawn-glossary.md`
- `.yaawn/skills/yaawn-create-plan/SKILL.md`
- `.yaawn/skills/yaawn-grill-design/references/design-checklist.md`
- `.yaawn/skills/yaawn-implement-plan/assets/session-prompt.md`
- `.yaawn/skills/yaawn-implement-plan/assets/review-prompt.md`
- `.yaawn/skills/yaawn-verify-executed-plan/SKILL.md`
- `.yaawn/instructions/yaawn-clean-code.typescript.instructions.md`
- `.yaawn/skills/yaawn-clean-code/references/unit-tests.md`
- …and the same 8 files under `packages/workflow/agents/…`

## Manual checks (verify by hand)

- DoD "manual ui test" — likely n/a: this plan changes only agent instruction/docs files, no UI changed; confirm.
- AC-1: On a scratch issue, run `/yaawn-grill-design` + `/yaawn-create-plan`: the grill proposes candidate test seams for explicit confirmation and the saved plan's Design Decisions table has a `Test seams` row with the agreed list (or `n/a — <reason>`).
- AC-2: On a scratch overnight run, change a test file outside the agreed `Test seams` row: the review chunk reports it as a blocking finding (and does not block when the row is missing or `n/a`).
- AC-3: In a scratch run, the agent-written tests take expected values from an independent source (literal, worked example, or AC) — never recomputed like the implementation; clean-code §7 and `unit-tests.md` state the rule.
- AC-4: In a scratch plan with test seams, LLM Plan step 1 is a tracer bullet: one happy-path behavior end to end, one test at an agreed seam, green before any further test.
- AC-5: In a scratch run's progress log, every step that writes a test carries `red confirmed: <test> failed with <reason>` before the code that makes it pass.
- AC-6: Run `/yaawn-verify-executed-plan` on a scratch issue with one AC missing from both `## AC → tests` and Manual checks: the gate blocks the PR; after mapping or exempting it, the gate passes.
- AC-7: Clean-code §7 and `unit-tests.md` allow mocks only at system boundaries (external services, clock, randomness, storage), never the project's own modules; a scratch run's tests follow it.
- AC-8: Refactor-from-the-loop is gone from §7, `unit-tests.md`, and the glossary TDD entry; a scratch run's review raises refactoring debt as findings instead of demanding it inside the red-green loop.
### Review

# Review: #106

## Verdict

blocking: 0
findings: 0

Reviewed in 1 chunk(s), split by diff size.

- Chunk 1 of 1: All listed chunk files were reviewed against the implementation plan, clean-code rules, and OWASP security lens; the changes match the planned scope and decisions, and no blocking or non-blocking issues were identified in this chunk.

## Findings

No findings.

run result: all 1 targets done

worktree: /Users/markusfalk/Projekte/yaawn/yaawn-106-adopt-sharper-tdd-loop-practices-from-th

branch: yaawn/106
