# Glossary

Terms, principles, and recommendations extracted from the yaawn skills. Use this to understand the vocabulary the skills use when planning, writing stories, splitting work, and reviewing code.

---

## Story Craft

| Term | Definition | Source skill |
| --- | --- | --- |
| **User story** | The smallest unit of work in Agile — an end goal, not a feature, expressed from the user's perspective. Format: "As a [persona], I want to [goal], so that [benefit]." | `yaawn-write-user-story` |
| **Persona** | A specific, named role the team has shared understanding of — not a generic "user" or job title. Taken from the product's own personas. | `yaawn-write-user-story` |
| **Acceptance criteria** | The conditions a story must satisfy to be complete — clear, testable, outcome-focused statements that a non-developer can verify. | `yaawn-write-user-story` |
| **Given / When / Then** | The structured format for acceptance criteria: `Given` [precondition], `When` [action], `then` [expected outcome]. Each When appears only once per Given — consolidate duplicate Whens. | `yaawn-write-user-story` |
| **INVEST** | Quality checklist for user stories: **I**ndependent, **N**egotiable, **V**aluable, **E**stimable, **S**mall, **T**estable. Every story should pass all six. | `yaawn-write-user-story` |
| **3 C's** | The three components of a user story: **Card** (written description), **Conversation** (discussions that clarify), **Confirmation** (acceptance criteria). | `yaawn-write-user-story` |
| **Epic** | A large work item broken down into a set of stories. | `yaawn-write-user-story` |
| **Spike** | A time-boxed investigation whose output is a decision, not code. Used when uncertainty blocks implementation. Created from the `yaawn-spike.md` template and answered by a human — the overnight run never picks up a spike. | `yaawn-split-story` |
| **Vertical slice** | A story that touches all layers needed to deliver user value — independently deployable, independently testable, demonstrable to a stakeholder. The opposite of a horizontal slice (e.g., "create the API endpoint"). | `yaawn-split-story` |
| **Horizontal slice** | A task that only touches one layer (backend, frontend, database). Rejected as a story — re-split vertically. | `yaawn-split-story` |
| **Compound story** | A story that bundles multiple operations or scenarios (e.g., "create AND edit AND delete"). Should be split by operation. | `yaawn-split-story` |
| **Happy path** | The primary user flow with no errors or edge cases. Deliver this end-to-end first. | `yaawn-split-story` |

## Story Splitting (SPIDER)

| Term | Definition | Source skill |
| --- | --- | --- |
| **SPIDER** | A technique for finding split points in a story across six dimensions: **S**pike, **P**ath, **I**nterface, **D**ata, **E**xception, **R**efinement. Not every dimension applies to every story. | `yaawn-split-story` |
| **S — Spike** | Extract a time-boxed investigation when unknown technology, feasibility, or performance blocks implementation. | `yaawn-split-story` |
| **P — Path** | Split when the story covers multiple user paths. Deliver the happy path first; each alternative flow becomes a follow-up. | `yaawn-split-story` |
| **I — Interface** | Split by UI/UX variation (desktop/mobile, keyboard/screen reader, list/grid/detail). Each variation must still be a full vertical slice. | `yaawn-split-story` |
| **D — Data** | Split by data variation (CSV vs. Excel, different entity types, edge cases). Start with the most common data type. | `yaawn-split-story` |
| **E — Exception** | Split out error handling only when it represents genuinely independent work. Simple validation stays in the main story. | `yaawn-split-story` |
| **R — Refinement** | Split polish (performance, accessibility beyond basics, animations) into follow-up stories after the functional version ships. | `yaawn-split-story` |
| **`## Dependencies` section** | A section in sub-issues declaring execution order: `**Depends on:** #1234` (comma-separated for multiple). Written by `create-sub-issue.ts`. `/yaawn-implement-plan` orders the run by it; an open dependency outside the run (e.g. an unanswered spike) fails its pre-flight. | `yaawn-split-story` |
| **Sub-issue** | Each slice of an accepted split becomes a GitHub sub-issue of the original issue, created by `create-sub-issue.ts` from the matching template. `/yaawn-implement-plan` runs every open sub-issue except spikes. | `yaawn-split-story` |

## Value Taxonomy

| Term | Definition | Source skill |
| --- | --- | --- |
| **Commercial value** | Work that directly generates revenue (new paid feature, new product version, unlockable add-on). | `yaawn-write-user-story` |
| **Efficiency value** | Work that decreases costs of production, maintenance, or delivery (automation, reducing server costs, smoother workflows). | `yaawn-write-user-story` |
| **Market value** | Work that increases awareness, enters new markets, or distinguishes from competitors (marketing, porting, new customer groups). | `yaawn-write-user-story` |
| **Customer value** | Work that makes the product more useful to existing customers, increasing stickiness (UX optimization, reducing error-proneness). | `yaawn-write-user-story` |
| **Future value** | Work that prevents future problems or costs (research, reducing technical debt, improving team practices, adding missing tests). Keep these few on the backlog. | `yaawn-write-user-story` |

## Grilling

| Term | Definition | Source skill |
| --- | --- | --- |
| **Grill** | An interview session that challenges every aspect of a story — persona, story text, acceptance criteria, INVEST compliance, value type — or of its implementation design, until no assumption stays unstated. Asked in rounds through the agent's interactive ask tool; the agent looks up facts itself and leaves every decision to the user. | `yaawn-grill-story` |
| **Frontier** | The set of open decisions whose prerequisites are all settled — the only questions a grilling session can ask next. | `yaawn-grill-story` |
| **Round** | One frontier, asked in full and answered in full. Two questions never share a round if one depends on the other. | `yaawn-grill-story` |
| **Implementation leakage** | Code, file names, UI details, or technology appearing in story text or acceptance criteria. Stories must describe outcomes in plain language, never how to build them. | `yaawn-grill-story` |
| **Bulk round** | An optional round after the must-ask topics: low-risk branches with their recommended answers in one multi-select question. Ticked branches get discussed; the rest are accepted with the recommendation and logged. | `yaawn-grill-story` |

## Clean Code Principles

| Term | Definition | Source skill |
| --- | --- | --- |
| **SRP — Single Responsibility Principle** | A class should have one, and only one, reason to change. | `yaawn-clean-code` |
| **OCP — Open-Closed Principle** | Software entities should be open for extension but closed for modification. Add new behavior by adding new code. | `yaawn-clean-code` |
| **LSP — Liskov Substitution Principle** | Objects of a superclass should be replaceable with objects of its subclasses without breaking the application. | `yaawn-clean-code` |
| **ISP — Interface Segregation Principle** | No client should be forced to depend on methods it does not use. Prefer many small, specific interfaces. | `yaawn-clean-code` |
| **DIP — Dependency Inversion Principle** | High-level modules should not depend on low-level modules. Both should depend on abstractions. | `yaawn-clean-code` |
| **SOLID** | The five principles of object-oriented design: SRP, OCP, LSP, ISP, DIP. | `yaawn-clean-code` |
| **DRY — Don't Repeat Yourself** | Each piece of knowledge must have a single, unambiguous, authoritative representation in a system. Duplication is the root of all evil in software. | `yaawn-clean-code` |
| **KISS — Keep It Simple, Stupid** | Simplicity should be a key goal in design. Avoid unnecessary complexity. | `yaawn-clean-code` |
| **YAGNI — You Aren't Gonna Need It** | Don't add functionality unless it is actually needed now. Never implement what you only foresee needing. | `yaawn-clean-code` |
| **Boy Scout Rule** | Always leave the code better than you found it. If you touch a file, leave it a little cleaner. | `yaawn-clean-code` |
| **Fail fast** | Detect and report problems as early as possible. Validate inputs at system boundaries. A clear, immediate failure is better than silent, delayed corruption. | `yaawn-clean-code` |
| **Law of Demeter** | A method should only talk to its immediate friends — not to strangers reached through a chain of calls. "Ask, don't reach." | `yaawn-clean-code` |
| **Low coupling / High cohesion** | Modules should have minimal dependencies on each other (low coupling). A module's internal elements should be strongly related (high cohesion). When cohesion drops, split the class. | `yaawn-clean-code` |

## Naming & Functions

| Term | Definition | Source skill |
| --- | --- | --- |
| **Intention-revealing name** | A name that tells you why it exists, what it does, and how it is used. If a name requires a comment, it does not reveal its intent. | `yaawn-clean-code` |
| **Stepdown rule** | Read code from top to bottom. Every function should be followed by those at the next level of abstraction. The caller appears above the callee. | `yaawn-clean-code` |
| **SLAP — Single Level of Abstraction per function** | Statements within a function should all be at the same level of abstraction. Don't mix high-level orchestration with low-level details. | `yaawn-clean-code` |
| **Command-query separation** | A function should either do something (command) or answer something (query), but not both. | `yaawn-clean-code` |
| **Flag argument** | A boolean argument that selects behavior — a sign the function does more than one thing. Split into two functions. | `yaawn-clean-code` |
| **God class** | A class that concentrates too many responsibilities, controls too many objects, and does everything. Violates SOLID, harms testability. | `yaawn-clean-code` |
| **DTO — Data Transfer Object** | A class or interface with public data and no behavior, used for transferring data between layers or processes. | `yaawn-clean-code` |

## Testing

| Term | Definition | Source skill |
| --- | --- | --- |
| **F.I.R.S.T.** | Principles for clean tests: **F**ast, **I**ndependent, **R**epeatable, **S**elf-validating, **T**imely (write before or alongside production code). | `yaawn-clean-code` |
| **AAA — Arrange, Act, Assert** | The three-phase structure for every test: set up data (Arrange/Given), execute the behavior (Act/When), verify the outcome (Assert/Then). | `yaawn-clean-code` |
| **One assert per test** | Each test should verify one specific behavior. Multiple asserts testing different behaviors hide failures. | `yaawn-clean-code` |
| **Single concept per test** | Don't combine multiple scenarios in one test function. Split boundary conditions, happy paths, and error cases into separate tests. | `yaawn-clean-code` |
| **TDD — Test-Driven Development** | Write a failing test that defines the desired behavior, write the minimum code to make it pass, then refactor while keeping tests green. | `yaawn-clean-code` |

## Code Smells & Simple Design

| Term | Definition | Source skill |
| --- | --- | --- |
| **Code smell** | An indicator that something may be wrong in the code — rigidity, fragility, immobility, needless complexity, needless repetition, or opacity. | `yaawn-clean-code` |
| **Rigidity** | Software is difficult to change; a small change causes a cascade of subsequent changes. | `yaawn-clean-code` |
| **Fragility** | Software breaks in many places due to a single change. | `yaawn-clean-code` |
| **Immobility** | Cannot reuse parts of the code in other contexts. | `yaawn-clean-code` |
| **Opacity** | Code is hard to understand. | `yaawn-clean-code` |
| **Feature envy** | A method that accesses another object's data more than its own — a sign the method belongs on the other class. | `yaawn-clean-code` |
| **Dead code** | Variables, parameters, methods, or classes that are no longer used. Delete them — source control remembers. | `yaawn-clean-code` |
| **Four Rules of Simple Design** | In priority order: (1) runs all tests, (2) no duplication, (3) expressiveness, (4) minimal classes and methods. | `yaawn-clean-code` |

## Architecture & Planning

| Term | Definition | Source skill |
| --- | --- | --- |
| **Seam** | The single place where old and new behaviour can be swapped without touching callers. Prefer existing interfaces, injection tokens, or facades. | `yaawn-create-plan` |
| **Branch by abstraction** | A refactoring technique: (1) introduce the abstraction at the seam with current behaviour behind it, (2) add the new implementation, (3) switch between them with a feature flag, (4) remove the old implementation and flag once rolled out. | `yaawn-create-plan` |
| **Feature flag** | A runtime switch that toggles between old and new behaviour. Flag off must equal today's behaviour. The user creates the flag in the flag provider manually. A plan without a flag records a `Feature flag` design decision with the choice `none` and the reason. | `yaawn-create-plan` |
| **Bounded context** | A DDD concept — a domain boundary that owns its logic. Every change in a plan must name its owning bounded context. Cross-domain calls go through the target domain's public API. | `yaawn-create-plan` |
| **Decision log** | The file `.yaawn/plans/yaawn-<issue>-decisions.md` — the full source of truth for every fact and resolved question during planning. Reconnaissance subagents append their facts; each decision is appended the moment it is resolved. Because the log is complete, compaction is allowed at any time. | `yaawn-create-plan` |
| **Plan file** | The file `.yaawn/plans/yaawn-<issue>-plan.md` — the reviewed plan `/yaawn-create-plan` writes in the issue template's structure (Open Questions → Design Decisions → LLM Plan). `/yaawn-save-plan` copies it into the issue by heading. | `yaawn-create-plan` |
| **Progress log** | The file `.yaawn/plans/yaawn-<target>-progress.md` — the full source of truth for what is done during execution. A target counts as done only when every step is `- [x]`. | `yaawn-implement-plan` |
| **LLM plan file** | The file `.yaawn/plans/yaawn-<target>-llm-plan.md` — the issue's whole "Implementation Plan" section, answers included, written by the overnight run right before each session starts. The session works from it. | `yaawn-implement-plan` |
| **Open Questions table** | A table in the issue's "Implementation Plan" section. Every question is phrased as a question ending in `?` with an owner. The Answer column is the only place answers live. | `yaawn-create-plan` |
| **Definition of Done (DoD)** | The team's standard checklist in `.yaawn/yaawn-definition-of-done.md` — its single source of truth. `/yaawn-create-plan` copies its steps into every plan; the overnight session turns code-producing items into steps and verify-only items into manual checks. | `yaawn-create-plan` |
| **Human Readable summary** | A short ELI5 version of the implementation plan saved under "Implementation Plan" → "Human Readable". Explains how the change is built, not what the feature does. | `yaawn-save-plan` |

## yaawn Workflow

| Term | Definition | Source skill |
| --- | --- | --- |
| **Plan pipeline** | The four-skill sequence: `/yaawn-create-plan` → `/yaawn-save-plan` → `/yaawn-implement-plan` → `/yaawn-verify-executed-plan`. Each skill starts in a new session, works only from files and the issue, and hands a file to the next. Each skill does only what the later ones do not. Also called **plan workflow** or **workflow**. | `yaawn-create-plan` |
| **Token economy** | Keep the conversation transcript small. The decision log (planning) or progress log (execution) is the full source of truth — not the chat — so compaction is allowed at any time. Delegate exploration to subagents; they write their facts to files and return one line. Scripts do the mechanical copying. | `yaawn-create-plan`, `yaawn-implement-plan` |
| **Reconsider before replacing** | When an issue already has content (story, plan, sub-issues), read it, summarize it, and ask the user whether to refine or start fresh. Never silently discard prior work. | `yaawn-create-plan`, `yaawn-split-story` |
| **Splitting is regrouping, not rewriting** | When applying a split, copy acceptance criteria verbatim — same wording, same order, same checkbox state. Never reword, merge, drop, or "improve" criteria while splitting. | `yaawn-split-story` |
| **One session, one issue** | Never plan multiple issues in a single session, and start every pipeline skill in a new session. After a split, start a new session for each sub-issue. | `yaawn-create-plan`, `yaawn-split-story` |
| **Overnight run** | An unattended background execution that runs one Copilot CLI session per target issue, followed by a read-only review session (a different model) and, for blocking findings, a fix session — one target after another in dependency order. Kept awake with `caffeinate -s` (AC power only). Stopped with Ctrl+C. | `yaawn-implement-plan`, `yaawn-verify-executed-plan` |
| **Verification commands** | The project's test/lint/build commands listed in `.yaawn/yaawn-verification-commands.md`, run in order by `/yaawn-verify-executed-plan` — once per issue, and once for a split issue and all its sub-issues. Stops at the first failure. | `yaawn-verify-executed-plan` |
| **`To Be Refined` label** | GitHub label on issues that haven't been planned yet. Removed by `/yaawn-save-plan` once the plan is saved to the issue. | `yaawn-save-plan` |
| **Manual checks** | Items only a human can verify (eyeballing a UI, setting a flag in a provider, verify-only Definition of Done items). Listed in the progress log and handed to the developer after the run. | `yaawn-implement-plan` |
