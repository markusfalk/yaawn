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
