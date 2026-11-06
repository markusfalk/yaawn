# Yaawn Workflow — TDD Capabilities: Assessment & Video Comparison

Date: 2026-11-06 (last updated: same day, after review of section 5)
Video compared against: Dave Farley, "Modern Software Engineering" — https://www.youtube.com/watch?v=EkH_uoybj8k (ATDD with AI agents: executable acceptance specs, red-first, test protection, mutation testing)

Current state: sections 1–4 are findings only. Section 5 is the proposal. Excluded from it for now, deferred to a later refactor: e2e tests (former e2e-placement item removed) and all Farley-video ideas, including behavior-driven (BDD) tests. Items 2, 3, 7 were elaborated in discussion (see their detail below). Because `/yaawn-implement-plan` runs afk (overnight, unattended), every human approval in this proposal happens before execution starts — at plan time, while the human is present — never inside the run.

## 1. What yaawn provides for TDD

- **TDD as a code-level rule** — `.yaawn/instructions/yaawn-clean-code.typescript.instructions.md` (applies to all `*.ts`, loaded by `/yaawn-implement-plan`): failing test first → minimum code to pass → refactor keeping tests green; "no new code without corresponding tests." Plus AAA structure, one assert per test, single concept per test, fast/independent tests, coverage of public APIs, edge cases, critical integration paths.
- **`yaawn-clean-code` skill** — `references/unit-tests.md`: F.I.R.S.T. principles (Timely = tests before/alongside code), AAA / Given-When-Then, one assert per test, boundary conditions, "exhaustively test near bugs," use a coverage tool. TDD defined in `.yaawn/yaawn-glossary.md`.
- **Test strategy at plan time** — `/yaawn-grill-design` checklist (`references/design-checklist.md`) asks: "How will each acceptance criterion be proven, and at which test level?" Bug-specific needs (e.g. regression test) are grilled into numbered plan steps. Prototypes explicitly skip test steps.
- **Tests as a merge gate** — `/yaawn-implement-plan` reviews the diff against `yaawn-clean-code` (blocking findings get fixed); `/yaawn-verify-executed-plan` runs `.yaawn/yaawn-verification-commands.md` (here: `npm ci`, `typecheck`, `lint`, `npm test`, `build:workflow`) before opening a PR.

## 2. What yaawn does not provide

- **No prescribed test runner/framework** — verification commands are project-defined; with none configured, `/yaawn-verify-executed-plan` skips them and verification degrades to manual checks. The Definition of Done (`.yaawn/yaawn-definition-of-done.md`) is only `manual ui test`.
- **No coverage enforcement** — "aim for high test coverage" / "use a coverage tool," but no numeric threshold or CI gate.
- **No mechanical proof of red-first** — the failing-test-first order is an instruction and review item, not verifiable from the final diff; agents never commit, so no history exists to check.
- **No higher test levels** — no e2e, contract, snapshot, mutation, or performance testing guidance anywhere; integration tests only "for critical paths."
- **Prototypes skip all of it** — `Yaawn: Prototype` issues skip the Verification grill, all test steps, and the code review.
- **No feedback-loop tooling** — F.I.R.S.T. demands fast tests, but no watch mode / sharding / parallelization is configured.

## 3. Conformance with the video's proposal

The video argues that with AI agents, TDD should shift from unit-level red-green-refactor to **acceptance test-driven development**: executable specifications in the problem domain's language (Given-When-Then) layered over a DSL and protocol drivers down to the system under test, with rules: spec before agent + watch it fail; keep the spec out of the agent's reach (agents delete failing tests); one scenario per red-green-review-commit; mutation testing to find spec holes; human ownership of the spec ("if the AI writes the tests, it isn't TDD").

### Conforms

- Red-first cycle codified in glossary + clean-code instructions ("red is the proof your spec can catch a wrong answer").
- "No new code without corresponding tests" and the pre-PR verification gate ("if you can't verify it, don't ship it").
- One plan step per session with a checked-off progress log — the yaawn analog of one-scenario-at-a-time.
- Grill-design asks how each acceptance criterion will be proven and at which test level.

### Diverges

- **Test level**: yaawn is unit-centric (unit-test public APIs, F.I.R.S.T., one assert per test). The video wants tests moved *up* to end-to-end behavioral specs. Yaawn has no BDD/Gherkin/executable-spec concept; acceptance criteria are prose in GitHub issues, so spec and validation are separate artifacts that can drift — the exact failure mode the video warns about.
- **No test protection from the agent**: the video's key rule — acceptance tests live where the agent can't edit them, changes need human approval. In yaawn the implementation agent can edit test files like any other; the review checks the diff but nothing marks tests as untouchable or human-owned.
- **No human-ownership rule**: planning/grilling involve the human, but the implementation agent writes the tests itself; nothing requires a human to author or approve them.
- **No mutation testing or quality metrics**: no mutation testing, no coverage thresholds (video: "if a mutant survives, the spec has a hole").
- **No four-layer test architecture**: no DSL / protocol-driver decoupling, so the "tests coupled to the UI break constantly" problem is unaddressed.
- **No per-scenario commits**: the video's loop commits after each red-green-review; yaawn agents never commit (per AGENTS.md) — the human commits only after full verification.

## Net

Yaawn implements the *discipline* of red-green-refactor and verification gates faithfully, but at the unit-test level with agent-writable tests. It does not adopt the video's central proposal: executable, acceptance-level, agent-proof specifications as the contract between human and agent.

## 4. Comparison with the `/tdd` skill (aihero.dev, Matt Pocock)

Source: https://www.aihero.dev/skills-tdd — a stateless reference skill holding the rules of a red-green loop: one failing test at a **pre-agreed seam** (names candidate public boundaries and stops for user confirmation before any test exists), minimal code to pass, repeat — a vertical slice whose first cycle is a **tracer bullet** end-to-end. Refactor was dropped from the loop in June 2026 (agents almost never performed it; refactor moved to `code-review`). It fights three anti-patterns (implementation-coupled, tautological, horizontal slicing), allows mocks only at external boundaries ("never mock your own modules"), and admits agents don't comply 100% ("watch the run rather than trusting the skill"). Chain: grill-with-docs → to-spec (agrees seams) → to-tickets → implement (drives `/tdd` per ticket) → code-review (checks only agreed seams were used) → retro.

### Aligns with yaawn

- Same red-green core: failing test → just enough code, one behavior at a time (glossary + clean-code instructions).
- Same chain shape: prepare → create-plan (grill-design) → save → implement → verify mirrors grill → to-spec → implement → code-review → retro; the grill-design "how is each AC proven, at which test level?" question is the analog of to-spec's seam agreement.
- Same "reference, not driver" philosophy — methodology separated from the executing session.
- Mocks at external dependencies only (yaawn's wording is softer).
- Both pragmatic about agent non-compliance: `/tdd` accepts it openly; yaawn compensates with a fail-closed review stage.

### `/tdd` sharper than yaawn

- **Pre-agreed seam as a blocking gate** before any test exists, plus a review check that only agreed seams were used — yaawn grills test level but keeps no confirmed-seam list.
- **Anti-tautology rule**: expected values must come from a literal, worked example, or spec — never recomputed the way the code computes them. Yaawn has no equivalent.
- **Tracer bullet / vertical slice as an explicit loop rule** — yaawn has SPIDER (happy path first) at story level only, not inside the TDD loop.
- **Honest red-green without refactor**, with the rationale that agents skip it — relevant to yaawn's unenforceable red-first gap; yaawn still mandates refactor-in-the-loop.
- Sharper mock rule: never mock your own modules.

### Yaawn stronger than `/tdd`

- A real **verification gate**: `/yaawn-verify-executed-plan` runs the project's verification commands (incl. `npm test`) before any PR — no equivalent pre-merge command run in `/tdd`.
- Fail-closed review with blocking findings and fix passes; per-issue worktrees/branches; advisory coverage guidance.

### Against the Farley video

`/tdd` and yaawn are on the same side: both are unit/seam-level TDD, while the video wants acceptance-level executable specs as the contract. `/tdd` explicitly says browser/e2e tests should usually *not* come first (slow feedback kills the loop) — the opposite pole from the video. `/tdd` addresses the video's "agents delete failing tests" concern at process level (pre-agreed seams + compliance review) rather than file-level protection — which yaawn lacks entirely. Neither yaawn nor `/tdd` has the video's mutation testing.

### Net vs `/tdd`

`/tdd` is a tighter loop methodology (seam gate, anti-tautology, tracer bullet, honest red-green) that slots into a chain almost identical to yaawn's; yaawn has the stronger infrastructure (worktrees, fail-closed review, verification-command gate) but weaker loop-level rules. Both fall short of the video's acceptance-spec vision in the same ways.

## 5. Suggestions for improving yaawn's TDD loop-level rules

Note: ideas originating from the Farley video — behavior-driven tests (BDD/Gherkin acceptance-level executable specs as the contract), mutation testing, file-level protection of tests from the agent — are deliberately excluded from this proposal. Behavior-driven tests and e2e tests are deferred to a later refactor, not part of this one.

1. **Pre-agreed test seams as a plan artifact.** Add a `Test seams` row to the `### Design Decisions` table in `/yaawn-create-plan`. The seam list is agreed and explicitly approved by the human during the interactive planning phase (`/yaawn-grill-design` → `/yaawn-create-plan` → `/yaawn-save-plan`), before the issue is labelled ready — never during the afk run. `/yaawn-implement-plan` then only enforces: its review flags test files outside the approved seams as blocking. Turns "which test level?" into a contract the human signed off on before execution.
2. **Anti-tautology rule.** In `yaawn-clean-code.typescript.instructions.md` §7 and `unit-tests.md`: expected values must come from an independent source (literal, worked example, acceptance criterion), never recomputed the way the code computes them. A tautological test asserts `discount(total)` equals `total * 0.9` while the code also computes `total * 0.9` — it passes by construction and can never catch wrong code; the review stage can flag assertions that mirror the implementation.
3. **Tracer bullet as plan step 1.** First `### LLM Plan` step = one end-to-end happy-path behavior with one test at an agreed seam; no further tests before it passes. Prevents horizontal slicing. Worked example (vitest, matching repo conventions) for the AC "basket total is reduced by 10% when a discount code is applied" — one red test at the public seam (`Basket`), then minimal green code:

   ```typescript
   // basket.test.ts — the single tracer-bullet test, written first (it goes red)
   import { describe, it, expect } from "vitest";
   import { Basket } from "./basket";

   describe("Basket", () => {
     it("reduces the total by 10% when a SAVE10 code is applied", () => {
       // Arrange — the expected 90 is a literal from the acceptance criterion, not recomputed
       const basket = new Basket();
       basket.add("book", 100);

       // Act — only the public API is touched; no reaching into internals
       basket.applyDiscountCode("SAVE10");

       // Assert — one check, one behavior
       expect(basket.total()).toBe(90);
     });
   });
   ```

   ```typescript
   // basket.ts — the minimum code to make that one test pass (it goes green)
   export class Basket {
     private totalValue = 0;

     add(_name: string, price: number): void {
       this.totalValue += price;
     }

     applyDiscountCode(code: string): void {
       if (code === "SAVE10") {
         this.totalValue = this.totalValue * 0.9;
       }
     }

     total(): number {
       return this.totalValue;
     }
   }
   ```

   Later plan steps widen from this working path — next test, next behavior, never a batch of tests before code.
4. **Move refactor out of the loop.** Drop "refactor while keeping tests green" from the per-step instruction (agents skip it); assign refactoring debt to the existing review/fix stage in `/yaawn-implement-plan`.
5. **Sharper mock rule.** Mocks only at system boundaries (HTTP APIs, clock, randomness, fs/DB); never mock your own modules.
6. **Auditable red-first.** Require each implement session to log `red confirmed: <test> failed with <reason>` in the progress log before writing code; `/yaawn-verify-executed-plan` checks the trail.
7. **AC-to-test traceability.** Each test's progress note cites the acceptance criterion it proves; verify checks every AC maps to at least one executed test. Net effect: yes, every AC gets at least one test — the tests are written in the red-green loop (tracer bullet first, then widening), and item 7 makes the mapping a hard gate at verify time: an AC with no executed test fails verification and blocks the PR. The mapping is many-to-one allowed (several ACs may share one test), but never one-to-zero. The tests in this map are the same ones the loop already writes — mostly unit tests against public boundaries (the agreed seams, like the `Basket` example above), plus integration tests when a critical path crosses a real boundary (database, HTTP). No e2e tests are added by this proposal. Example mapping: AC "basket total is reduced by 10% when a discount code is applied" ← `basket.test.ts` → `"reduces the total by 10% when a SAVE10 code is applied"`, recorded in the progress log as `AC-1 ← basket.test.ts#...`.
8. **Protect agreed tests from the agent — approval at plan time, enforcement afk.** Because the implementation runs afk, there is no mid-run approval. The review stage treats any change to tests at the approved seams as a blocking finding; the human resolves it afterwards in `/yaawn-verify-executed-plan` (which runs interactively, before the PR opens), keeping the agreed-seam contract intact when the implementation changes.
9. **Optional coverage gate.** Offer a coverage-threshold command in the `yaawn-verification-commands.md` guidance.
