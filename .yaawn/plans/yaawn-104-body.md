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

Think of an instruction file as a note you pin to an agent's desk: "when you write or review code, say what you want, not how to get there." The plan pins that note in three places, then checks the pins are identical.

#### The new instruction file

The core piece is one new file, `.yaawn/instructions/yaawn-declarative.instructions.md`. Like a sticky note that applies to every task — not just one file type — it is marked always-on (`applyTo: '**/*'`). Its text explains the difference between declarative code (stating the desired outcome, the "what") and imperative code (narrating each step, the "how"), gives two or three concrete examples (array methods like map/filter/reduce versus for-loops, SQL, JSX), and includes an escape hatch: step-by-step logic stays where it is genuinely clearer. It also links the three sources from the issue for deeper reading.

#### The twin copy in the agent payload

Because the agent payload is shipped in two identical copies (a standing decision, ADR yaawn-0001), the same file is mirrored to `packages/workflow/agents/instructions/yaawn-declarative.instructions.md`. A `diff -r` between the two copies proves they match, so what the repo shows and what the installed CLI ships can never drift apart.

#### Why review needs no extra wiring

The review prompt already loads every instruction whose `applyTo` matches a changed file. Because the new instruction is always-on, the reviewer agent picks it up automatically — the same way it already picks up the clean-code instruction. No wiring change is needed; review applies the declarative standard for free.

#### The website card

On the website, one new card is added to the "Instructions & output styles" grid in `index.html`, pointing at the new instruction file and labelled "Always-on instruction". It reuses the existing grid styles, so no CSS changes.

#### The glossary entry

`.yaawn/yaawn-project-glossary.md` gains one term, "Declarative code", so the project's shared vocabulary stays current.

#### How it is verified

`npm test` runs the payload test that validates the new package copy's frontmatter (always-on instructions must have `applyTo` and no `paths:`), and a manual `diff -r packages/workflow/agents .yaawn` confirms the two copies are identical.

#### How the pieces fit together

```mermaid
flowchart LR
    A["New instruction file<br/>.yaawn/instructions/yaawn-declarative.instructions.md<br/>(always-on: applyTo '**/*')"] --> B["Identical twin copy<br/>packages/workflow/agents/instructions/...<br/>verified with diff -r"]
    A --> C["Reviewer agent<br/>loads it automatically via applyTo<br/>no wiring change"]
    A --> D["Implementer agent<br/>applies it when writing code"]
    A --> E["Website card in index.html<br/>documents the instruction"]
    A --> F["Glossary entry<br/>.yaawn/yaawn-project-glossary.md"]
```

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
|     |           |       |        |

### Design Decisions

| #   | Decision         | Choice                                                                                                                                                                                             | Rationale                                                                                                                                                                                            |
| --- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy | Ship directly (no flag)                                                                                                                                                                            | Content-only change to the agent payload plus the website; the project has no feature-flag mechanism; no runtime switch-off exists or is needed; rollback means a revert                               |
| 2   | Domain access    | Agent payload owns the file in both copies; website owns the card                                                                                                                                  | `.yaawn/instructions/yaawn-declarative.instructions.md` mirrored at `packages/workflow/agents/instructions/yaawn-declarative.instructions.md` per ADR yaawn-0001 (package); `index.html` card per ADR yaawn-0002 (website); installer and review need no change |
| 3   | File and scope   | `yaawn-declarative.instructions.md`, untagged, `applyTo: '**/*'`, no `paths:`                                                                                                                      | Always-on for every project and language, matching the cross-cutting instructions (open-source-first, personas); declarative vs imperative is language-agnostic (sources span SQL, JSX, JS); an untagged file needs no installer config change                       |
| 4   | Review application | Automatic via `applyTo` — no wiring change                                                                                                                                                       | review-prompt.md axis 2 already loads every instruction whose `applyTo` matches a changed file, so AC 2 is met by the same always-on mechanism as AC 1, like yaawn-clean-code.typescript today            |
| 5   | Website          | One `article.skill-cell` in the "Instructions & output styles" grid of `index.html` (id `skill-yaawn-declarative-instructions`)                                                                     | Untagged instruction cards have no nav-tree anchor (same as open-source-first and personas); grid styles are reused, so no `styles.css` change                                                        |
| 6   | Verification     | `npm test` (payload.test.ts validates the new package copy's frontmatter) + manual `diff -r packages/workflow/agents .yaawn` showing the new pair identical                                          | payload.test.ts enforces the frontmatter contract (applyTo defined, no `paths:` for always-on); the diff -r check is the mandatory dual-copy verification per ADR yaawn-0001                        |
| 7   | Glossary         | Add a "Declarative code" term to the live `.yaawn/yaawn-project-glossary.md`                                                                                                                       | Keeps the project vocabulary current; the shipped `packages/workflow/yaawn/yaawn-project-glossary.md` stays curated per ADR yaawn-0001                                                              |
| 8   | Solution         | A dedicated declarative-programming instruction, applied in implementation and review                                                                                                              | Beats extending the clean-code instruction, review-only wiring, and doing nothing (from issue)                                                                                                       |
| 9   | Edge cases       | Prefer declarative where a clear declarative expression exists; step-by-step stays where clearer                                                                                                   | No forced rewrites; misuse and extremes considered in grill round 2 (from issue)                                                                                                                      |
| 10  | Cost of ownership | One instruction file maintained in both payload copies, verified with `diff -r`                                                                                                                     | Low permanent cost per accepted ADR yaawn-0001 (package); wording must not contradict existing instructions (from issue)                                                                            |

### Files to Change

- `.yaawn/instructions/yaawn-declarative.instructions.md`
- `packages/workflow/agents/instructions/yaawn-declarative.instructions.md`
- `index.html`
- `.yaawn/yaawn-project-glossary.md`

### LLM Plan

1. **[agent payload]** Write `.yaawn/instructions/yaawn-declarative.instructions.md` — frontmatter with `applyTo: '**/*'` and a `description`, no `paths:` (always-on per the payload.test.ts rule); body: the what-vs-how definition (declarative states the desired outcome, imperative narrates the steps), 2-3 concrete examples (array methods map/filter/reduce vs for-loops, SQL, JSX), the escape hatch "keep step-by-step logic where it is clearer", and a Sources section linking the three sources from the issue (Educative, Dave Farley video, Webtips); check the wording against the existing clean-code and function-coupling instructions in the same folder for contradictions.
2. **[agent payload]** Mirror the file to `packages/workflow/agents/instructions/yaawn-declarative.instructions.md` so the pair is identical; verify with `diff -r packages/workflow/agents .yaawn` that no new differ lines appear.
3. **[website]** Add one `article.skill-cell` card with id `skill-yaawn-declarative-instructions`, the file name as its heading, and `where` = "Always-on instruction" to the "Instructions & output styles" grid in `index.html`; no nav-tree anchor, no `styles.css` change.
4. **[workflow docs]** Add `- **Declarative code** — code that states the desired outcome (the what) instead of the step-by-step control flow (the how)` to `.yaawn/yaawn-project-glossary.md`, keeping the list in alphabetical order.
5. **[verification]** Run `npm test` so the CLI package's payload frontmatter test validates the new package copy, and run the manual dual-copy `diff -r` verification; confirm the acceptance criteria: the instruction is present and valid in both payload copies (AC 1 and AC 3), review picks it up via `applyTo` with no wiring change (AC 2), and the website documents it.
