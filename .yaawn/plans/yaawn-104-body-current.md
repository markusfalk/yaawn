<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want the yaawn workflow to teach agents to write code declaratively — stating the outcome they want instead of narrating each step — and to apply the same standard when reviewing my code, so that the software I build with an AI agent states its intent clearly and stays easy to read, change, and maintain without compromising quality.

## Sources

- [Educative — Declarative vs imperative programming: 5 key differences](https://www.educative.io/blog/declarative-vs-imperative-programming) — imperative code describes the step-by-step control flow (the how); declarative code expresses the logic of a computation without describing its control flow (the what); also covers when each paradigm works best, with SQL and React JSX as classic declarative examples.
- [Dave Farley, Continuous Delivery — Declarative vs imperative programming (video)](https://www.youtube.com/watch?v=YoFnqpv3qgU) — the distinction is fractal, not only about languages: declare the outcomes you expect rather than the algorithms that produce them, and hide implementation detail at every level; trade-off: declarative systems can be slower and harder to debug at complexity, but let you think at a higher level of abstraction.
- [Martin Novak, Webtips — Imperative vs Declarative programming in JavaScript](https://medium.com/weekly-webtips/imperative-vs-declarative-programming-in-javascript-25511b90cdb7) — JavaScript is multi-paradigm: imperative code tells the computer how to do things, declarative code focuses on what you want; array methods such as map, filter, and reduce are declarative tools, but mixing them with step-by-step conditionals at the same level is still fundamentally imperative.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** I implement a work item with an agent through the yaawn workflow
  - [ ] **When** the agent writes code
    - [ ] **then** it states the desired outcome rather than a sequence of steps wherever a clear declarative expression exists, keeping step-by-step logic only where it is clearer
- [ ] **Given** my code change is reviewed through the yaawn workflow
  - [ ] **When** the reviewer agent judges the code
    - [ ] **then** it applies the same declarative standard and flags step-by-step logic where a clearer outcome-stating expression exists
- [ ] **Given** the declarative instruction is part of yaawn
  - [ ] **When** I read it
    - [ ] **then** I can explain the difference between describing what should happen and prescribing how to do it, and it links the three sources listed above for deeper reading

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
|     |           |       |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Persona | Developer | The role uses the workflow daily and wants agent-built software without compromise in quality; chosen over Maintainer in grill round 3 |
| 2   | Problem | Agent-written and agent-reviewed code is often step-by-step, costing readability and maintenance | User evidence: happens often; review currently catches it manually |
| 3   | Need | Code produced and reviewed through yaawn states its intent (the what), not just the steps (the how) | Separated from the solution per the solution-bias gate |
| 4   | Solution | A dedicated declarative-programming instruction, applied in implementation and review | Beats extending the clean-code instruction, review-only wiring, and doing nothing |
| 5   | Edge cases | Prefer declarative where a clear declarative expression exists; step-by-step stays where clearer | No forced rewrites; misuse and extremes considered in grill round 2 |
| 6   | Cost of ownership | One instruction file maintained in both payload copies per accepted ADR yaawn-0001 (package), verified with diff -r | Low permanent cost; wording must not contradict existing instructions |
| 7   | Scope | No split — one story covers the implementation instruction and the review application | User confirmed: small enough for one sprint; review application is part of delivering the instruction |
| 8   | Value type | Efficiency | Lowers the maintenance cost of everything built through the workflow |
| 9   | INVEST | Passes all six checks | Independent, negotiable, valuable, estimable, small, testable |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-save-plan. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->
