<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want the yaawn workflow's test-driven loop to adopt the sharper loop-level practices identified in the project's TDD assessment, so that I develop software with an AI agent without compromising quality, even when overnight sessions complete work without a human in the loop.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** a work item is being planned
  - [ ] **When** the plan is approved and marked ready for implementation
    - [ ] **then** the plan contains a list of test seams that I explicitly approved during planning
- [ ] **Given** an approved plan with agreed test seams
  - [ ] **When** the implementation agent writes or changes tests
    - [ ] **then** any test outside the agreed seams is flagged as a blocking finding in the review stage
- [ ] **Given** the agent writes a test during implementation
  - [ ] **When** it states the expected outcome
    - [ ] **then** the expected value comes from an independent source — a literal, a worked example, or an acceptance criterion — never recomputed the same way the implementation computes it
- [ ] **Given** implementation starts on an approved plan
  - [ ] **When** the first plan step executes
    - [ ] **then** it delivers one working happy-path behavior end to end, proven by a single test at an agreed seam — not an e2e test — before any further tests are written
- [ ] **Given** an implementation session writes code
  - [ ] **When** it makes a failing test pass
    - [ ] **then** its progress log records a red-first confirmation — which test failed and why — before the code that made it pass
- [ ] **Given** a finished work item is verified before a pull request is opened
  - [ ] **When** verification runs
    - [ ] **then** every acceptance criterion maps to at least one executed test — criteria recorded as manual checks in the progress log are exempt — and a criterion with neither blocks the pull request
- [ ] **Given** tests need test doubles
  - [ ] **When** a mock is introduced during implementation
    - [ ] **then** mocks are only used at system boundaries — external services, clock, randomness, storage — never for the project's own modules
- [ ] **Given** implementation leaves refactoring debt
  - [ ] **When** the work reaches the review stage
    - [ ] **then** the debt is handled there as fix findings instead of being required inside the red-green loop

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

Think of this like tightening the safety checklist of a self-driving delivery route. Today, the agent can drive the whole route overnight, but nobody checks the cargo until the end. This change moves the checks to the moments where they matter: agree the vocabulary and checkpoints before the trip, prove the route works once before loading more, and inspect every delivery against the order before it leaves.

#### How the pieces fit together

- **The shared rulebook lands first.** The glossary is updated before anything else: the TDD entry drops refactor-from-the-loop, and `test seam`, `tracer bullet`, and `red-first confirmation` are defined up front, so every following step can already use the new terms. The clean-code instructions and unit-test reference then gain two rules — expected values must come from an independent source (a literal, a worked example, or an acceptance criterion), and mocks only at system boundaries (external services, clock, randomness, storage) — and also drop refactor-from-the-loop.
- **Planning gets stricter next.** When a plan is created, its Design Decisions table gains a fixed `Test seams` row — the short list of places where tests are allowed to live, proposed during the design grill and explicitly approved by the human before the plan is marked ready. The plan's step guidance also gains a tracer-bullet rule: the first implementation step must deliver one working happy-path behavior end to end, proven by a single test at an agreed seam, green before any further test is written.
- **Implementation follows a red-first rhythm.** The session prompt now requires the progress log to record `red confirmed: <test> failed with <reason>` before any code that makes a failing test pass, and the log gains an `## AC → tests` section mapping each acceptance criterion to the tests that prove it.
- **Review enforces the contract.** The review prompt treats any test change outside the agreed seams as a blocking finding, and refactoring debt is raised there as findings instead of being demanded inside the red-green loop.
- **Verification closes the loop.** The verify step fetches the issue's acceptance criteria, cross-checks each one against the `## AC → tests` mapping, exempts criteria recorded as manual checks, and blocks the pull request if any criterion has neither a test nor a manual check.

#### How behavior changes

From today to the new state: the glossary and rulebook define the new practices before any skill uses them; plans go from "tests somewhere" to "tests only at human-approved seams"; implementation goes from "write code, tests later" to "one proven happy path first, then red-first steps with a logged reason"; review goes from "check everything" to "block on out-of-seam tests, collect debt as findings"; and verification goes from "trust the run" to "every acceptance criterion must map to an executed test or a recorded manual check before a PR can open. Because every file lives in two copies (`.yaawn/…` and `packages/workflow/agents/…`), each change is mirrored, and a final diff check proves the two copies stay in sync.

#### Architecture at a glance

```mermaid
flowchart LR
    G[glossary + clean-code rules<br/>define the new terms first] --> A[create-plan<br/>agrees Test seams + tracer bullet]
    A --> B[implement-plan<br/>red-first log + AC to tests mapping]
    B --> C[review<br/>blocks out-of-seam tests, collects debt]
    C --> D[verify<br/>gates PR on AC-to-test coverage]
    G -. mirrored .-> E[(packages/workflow copy)]
    A -. mirrored .-> E
    B -. mirrored .-> E
    C -. mirrored .-> E
    D -. mirrored .-> E
```

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |

### Design Decisions

| #   | Decision         | Choice                                                              | Rationale                                                                                                                                                                                                          |
| --- | ---------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Rollout strategy | Ship directly (no flag)                                             | Docs/workflow-only change to agent instruction files; there is no runtime application behavior to switch off, so rollback is a git revert — this row is the recorded reason the plan has no flag and no branch by abstraction |
| 2   | Domain access    | Each change stays in its owning pipeline skill's files              | create-plan owns the plan template, implement-plan owns the session/review prompts and progress-log rules, verify-executed-plan owns the AC→test gate, grill-design owns the checklist, clean-code owns the test rules; cross-skill contracts (plan `###` headings, issue Implementation Plan section → llm-plan, progress log) are preserved, and every file is mirrored into `packages/workflow/…` per ADR yaawn-0001 (package) |
| 3   | Test seams       | Fixed `Test seams` row in the `### Design Decisions` table         | save-plan copies the table whole, so no heading-contract, template, or script changes; grill-design proposes candidate seams and the human confirms them in the grill (plan-time approval); no-test plans record `n/a — <reason>`, prototypes `n/a — prototype` |
| 4   | Seam enforcement | Out-of-seam test change = blocking review finding                   | AC2; the agreed row travels in the llm-plan file every review chunk session already receives; vacuous for plans without an agreed seam list (AC2's given), so no backwards-compat handling |
| 5   | Tracer bullet    | LLM Plan step 1 is always the tracer bullet                         | AC4; one working happy-path behavior end to end, proven by a single test at an agreed Test seams entry, green before any further test; n/a for no-test and prototype plans |
| 6   | Red-first log    | `red confirmed: <test> failed with <reason>` line in the step note  | AC5; required by session-prompt before code that makes a failing test pass; the human audits the trail at verify time                                                                                             |
| 7   | AC→test gate     | `## AC → tests` section in the progress log + verify gate           | AC6; verify fetches the issue's ACs via `gh issue view`, cross-checks each AC against the mapping, exempts ACs recorded as manual checks, and blocks the PR on an AC with neither; "executed" = named tests run under the verification commands |
| 8   | Refactor out of loop | Drop "refactor while keeping tests green" from §7, unit-tests.md, and the glossary TDD entry; review-prompt raises debt as findings | AC8; agents skip refactor inside the loop, so debt is handled as review/fix findings instead |
| 9   | Anti-tautology   | Expected values from an independent source only                    | AC3, verbatim in §7 and unit-tests.md: a literal, a worked example, or an acceptance criterion — never recomputed the way the implementation computes them                                                              |
| 10  | Mock rule        | Mocks only at system boundaries                                     | AC7, verbatim in §7 and unit-tests.md: external services, clock, randomness, storage — never the project's own modules                                                                                               |
| 11  | Alternatives     | Change yaawn's own workflow as proposed                             | Keeps the single entry point settled by workflow ADR yaawn-0001; external /tdd skill and full ATDD executable specs rejected for now (from issue)                                                                    |
| 12  | Prototypes       | New rules stay inert for `Yaawn: Prototype` issues                  | The new rules govern planned, shippable work only; prototypes keep skipping all test steps and review (from issue)                                                                                                  |
| 13  | AC 3 wording     | The agent (not the human) writes the test                           | The implementation agent authors tests during the run (from issue)                                                                                                                                                  |
| 14  | AC 4 wording     | Tracer-bullet test sits at the agreed seam, not an e2e test         | E2e tests were explicitly deferred in the assessment; no e2e tests are added by this story (from issue)                                                                                                            |

### Files to Change

- `.yaawn/skills/yaawn-create-plan/SKILL.md`
- `packages/workflow/agents/skills/yaawn-create-plan/SKILL.md`
- `.yaawn/skills/yaawn-grill-design/references/design-checklist.md`
- `packages/workflow/agents/skills/yaawn-grill-design/references/design-checklist.md`
- `.yaawn/skills/yaawn-implement-plan/assets/session-prompt.md`
- `packages/workflow/agents/skills/yaawn-implement-plan/assets/session-prompt.md`
- `.yaawn/skills/yaawn-implement-plan/assets/review-prompt.md`
- `packages/workflow/agents/skills/yaawn-implement-plan/assets/review-prompt.md`
- `.yaawn/skills/yaawn-verify-executed-plan/SKILL.md`
- `packages/workflow/agents/skills/yaawn-verify-executed-plan/SKILL.md`
- `.yaawn/instructions/yaawn-clean-code.typescript.instructions.md`
- `packages/workflow/agents/instructions/yaawn-clean-code.typescript.instructions.md`
- `.yaawn/skills/yaawn-clean-code/references/unit-tests.md`
- `packages/workflow/agents/skills/yaawn-clean-code/references/unit-tests.md`
- `.yaawn/yaawn-glossary.md`
- `packages/workflow/agents/yaawn-glossary.md`

### LLM Plan

1. **[yaawn-glossary]** Update the TDD entry in `.yaawn/yaawn-glossary.md` (drop refactor from the loop) and add `test seam`, `tracer bullet`, and `red-first confirmation` entries; mirror to `packages/workflow/agents/yaawn-glossary.md`. This runs first so the following steps can already use the new terms.
2. **[yaawn-create-plan]** Add a fixed `Test seams` row to the `### Design Decisions` template and the tracer-bullet step-1 rule (one working happy-path behavior end to end, one test at an agreed `Test seams` entry, green before any further test) plus the `n/a` rules for no-test and prototype plans to the `### LLM Plan` guidance and the step-4 self-check in `.yaawn/skills/yaawn-create-plan/SKILL.md`; mirror the identical change to `packages/workflow/agents/skills/yaawn-create-plan/SKILL.md`.
3. **[yaawn-grill-design]** Extend the Verification branch of `.yaawn/skills/yaawn-grill-design/references/design-checklist.md` to propose candidate test seams (existing public boundaries) for explicit human confirmation in the grill round, feeding the `Test seams` row; mirror to `packages/workflow/agents/skills/yaawn-grill-design/references/design-checklist.md`.
4. **[yaawn-implement-plan]** In `.yaawn/skills/yaawn-implement-plan/assets/session-prompt.md`: require a `red confirmed: <test> failed with <reason>` line in the step's progress-log note before writing code that makes a failing test pass, and add a `## AC → tests` section (e.g. `AC-1 ← basket.test.ts#…`) to the progress-log template; mirror to `packages/workflow/agents/skills/yaawn-implement-plan/assets/session-prompt.md`.
5. **[yaawn-implement-plan]** In `.yaawn/skills/yaawn-implement-plan/assets/review-prompt.md`: classify any changed test file outside the plan's agreed `Test seams` row (carried in the llm-plan) as a blocking finding, and raise refactoring debt as findings instead of requiring it inside the red-green loop; mirror to `packages/workflow/agents/skills/yaawn-implement-plan/assets/review-prompt.md`.
6. **[yaawn-verify-executed-plan]** Add the AC→test gate to `.yaawn/skills/yaawn-verify-executed-plan/SKILL.md`: fetch the issue's acceptance criteria (`gh issue view <issue> --json body`), cross-check every AC against the progress log's `## AC → tests` mapping, exempt ACs listed under Manual checks, and block the PR on an AC with neither; mirror to `packages/workflow/agents/skills/yaawn-verify-executed-plan/SKILL.md`.
7. **[yaawn-clean-code]** In `.yaawn/instructions/yaawn-clean-code.typescript.instructions.md` §7 Testing and `.yaawn/skills/yaawn-clean-code/references/unit-tests.md`: add the anti-tautology rule (independent expected values) and the mocks-only-at-system-boundaries rule, and remove refactor-from-the-loop; mirror both files to `packages/workflow/agents/instructions/yaawn-clean-code.typescript.instructions.md` and `packages/workflow/agents/skills/yaawn-clean-code/references/unit-tests.md`.
8. **[workflow]** Two-copy sync check: run `diff -r packages/workflow/agents .yaawn` and `diff -r packages/workflow/github/ISSUE_TEMPLATE .github/ISSUE_TEMPLATE`; fix any drift beyond the known `Only in .yaawn: …` lines (adr, plans, roles, seeded docs, settings files) per ADR yaawn-0001 (package). Record the eight behavioral acceptance criteria as manual checks in the progress log, each with what was demonstrated on a scratch issue.
