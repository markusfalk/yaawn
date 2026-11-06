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
