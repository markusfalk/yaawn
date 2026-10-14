---
name: yaawn-split-story
description: 'Split user stories into vertical, independently deployable slices using the SPIDER technique. Use when: splitting stories, breaking down epics, story too large, vertical slices, SPIDER splitting, story decomposition, thin slices, split a story, story is too big, reduce story scope, incremental delivery.'
argument-hint: 'Paste or describe the story to split'
context: fork
---

# Story Splitting with SPIDER

Take a given user story and suggest how to split it into smaller, independently deployable vertical slices using the SPIDER technique.

## When to Use

- A story is too large for a single sprint
- A story covers multiple user paths, data variations, or error scenarios
- You need to find the thinnest deployable slice to ship first
- An epic needs breaking down into sprint-sized stories

## Out of Scope

- Writing stories from scratch (use `/yaawn-write-user-story`)
- Sprint planning or estimation
- Backlog prioritization

## Procedure

### 1. Understand the Story

Read the story and identify the persona, goal, benefit, and acceptance criteria. If any are missing, ask the user to clarify before splitting.

### 2. Assess Whether Splitting Is Needed

Check against these signals:

- Can it be completed in one sprint? → Maybe no split needed
- Does it have multiple acceptance criteria covering distinct scenarios? → Split candidate
- Does it mention "and" in the goal? → Likely compound, split it
- Does it span multiple domains or bounded contexts? → Split by domain boundary

If the story is already small and focused, say so — don't force a split.

### 3. Apply SPIDER to Find Split Points

Walk through each SPIDER dimension and identify applicable splits. Not every dimension applies to every story — only suggest splits that make sense.

#### S — Spike

Is there uncertainty that blocks implementation?

- Unknown technology, library, or integration
- Feasibility question that needs investigation
- Performance or scalability concern

**Action:** Extract a time-boxed spike story to answer the open question. The spike's output is a decision, not code.

#### P — Path

Does the story cover multiple user paths?

- Happy path vs. alternative flows
- Different user roles experiencing the same feature differently
- Multi-step workflows where each step is independently valuable

**Action:** Deliver the **happy path end-to-end first** as the initial story. Each alternative path becomes a follow-up story.

#### I — Interface

Are there UI/UX variations that can be delivered separately?

- Desktop vs. mobile vs. tablet layouts
- Keyboard navigation or screen reader support
- Different views of the same data (list, grid, detail)

**Action:** Split by interface variation. Each variation must still be a full vertical slice (not "just CSS").

#### D — Data

Are there data variations that create natural boundaries?

- Different input formats (CSV, Excel, JSON)
- Different entity types processed by the same feature
- Edge cases in data (empty, large, special characters)

**Action:** Start with the most common data type. Handle variations in follow-up stories.

#### E — Exception

Is error handling or validation substantial enough for its own story?

- Complex validation rules
- Retry logic, fallback behavior
- Meaningful error messages with recovery guidance

**Action:** Only split out exceptions when they represent genuinely independent work. Simple validation stays in the main story.

#### R — Refinement

Can polish follow the initial delivery?

- Performance optimization
- Accessibility improvements beyond basics
- Advanced sorting, filtering, or search
- Animations, transitions, micro-interactions

**Action:** Ship the functional version first. Refinement stories follow when the base is proven.

### 4. Validate Each Slice Is Vertical

**This is the most critical step.** For every proposed split, verify it is a vertical slice — not a horizontal layer.

A vertical slice touches all layers needed to deliver user value:

| Horizontal (reject)                | Vertical (accept)                             |
| ---------------------------------- | --------------------------------------------- |
| "Create the API endpoint"          | "As a user, I can save my preferences"        |
| "Build the database schema"        | "As a user, I can view my recent documents"   |
| "Implement the frontend component" | "As a user, I can filter documents by status" |
| "Write the backend service"        | "As a user, I can export my report as PDF"    |
| "Add the Angular resolver"         | "As a user, I can see my dashboard on login"  |

Each split story must be:

- **Independently deployable** — can go to production on its own
- **Independently testable** — has its own acceptance criteria
- **Demonstrable** — can be shown to a stakeholder
- **Valuable** — delivers clear user or business value

If a proposed split fails any of these checks, merge it back or re-split differently.

### 5. Order the Splits

Suggest a delivery order based on:

1. **Spike first** — resolve unknowns before building
2. **Happy path next** — deliver the core value ASAP
3. **Data variations** — extend coverage incrementally
4. **Exceptions** — harden the feature
5. **Interface variations** — broaden reach
6. **Refinements last** — polish after validation

### 6. Present the Result

For each proposed split, provide:

```markdown
### Split N: [Short title]

**SPIDER dimension:** [S/P/I/D/E/R]

**Story:**

> As a [persona], I want to [goal], so that [benefit].

## Dependencies

**Depends on:** #1234

(Replace `#1234` with the real issue number. The `/yaawn-implement-plan` parser requires a numeric reference — non-numeric placeholders will not be recognized.)

(or "None — this can be worked on independently." if no dependencies)

**Key acceptance criteria:**

- [ ] Given [precondition], when [action], then [outcome]

**Why this is a vertical slice:**
[Brief explanation of what layers are touched and why it's independently deployable]
```

### 7. Ask How to Apply the Split

After presenting the proposed splits, **stop and ask the user** how to apply them. Use the host's ask tool (`vscode_askQuestions` in VS Code, `AskUserQuestion` / `ask` in Claude Code) so the answer is a single click. Only fall back to a plain-text question if no ask tool is available.

Ask exactly one question, with fixed options and freeform input disabled:

- **Question:** "How should I apply the split?"
- **Option A:** "Mark in acceptance criteria" — keep a single issue and insert a scissors separator between the slices in the AC section
- **Option B:** "Create new issues" — turn each slice into its own GitHub sub-issue

Do not proceed until the user has chosen an option. **In both cases, post a comment on the original issue explaining the rationale of the split** (see step 8).

**Applying a split never rewrites the story.** Whichever option is chosen, the existing description and acceptance criteria are only **regrouped**, never reworded:

- Copy each acceptance criterion **verbatim** — same wording, same order within its group, same checkbox state
- Do not merge, drop, reformulate, or "improve" criteria while splitting
- Do not rewrite the story description, title, or any other existing issue text
- The only permitted additions are the scissors separators (option 1) or the new issue scaffolding — title, `## Dependencies`, template sections (option 2)
- If a criterion genuinely has to change to make a slice coherent, stop and raise it with the user instead of editing it silently

#### Option 1: Scissors marker in the acceptance criteria

Insert this exact separator line between the acceptance criteria belonging to different slices. The criteria themselves stay untouched — only separators are added:

```markdown
----------------------- ✂️ -----------------------
```

Example:

```markdown
## Acceptance Criteria

- [ ] Given a valid CSV, when the user uploads it, then the entries are imported
- [ ] Given an import succeeds, when it completes, then a summary is shown

----------------------- ✂️ -----------------------

- [ ] Given an Excel file, when the user uploads it, then the entries are imported

----------------------- ✂️ -----------------------

- [ ] Given a malformed row, when the import runs, then the row is reported with a recovery hint
```

Keep the acceptance criteria in the delivery order from step 5, so the topmost block is the thinnest shippable slice.

#### Option 2: Create new issues

Create one GitHub sub-issue per slice following the conventions in step 9 (labels, `## Dependencies`, issue template). Move the matching acceptance criteria over verbatim and link every new issue back to the original. When this option is used inside `/yaawn-create-plan`, the session discontinues here — tell the user to start a **new session** for each new issue and run `/yaawn-create-plan` there. When `/yaawn-split-story` runs standalone, give the same instruction: a new session per new issue, one issue per session.

### 8. Comment the Rationale of the Split

Regardless of the chosen option, post a comment on the original issue that records **why** the story was split this way. This is the traceability record for a regulated product — the split decision must be reconstructable later.

The comment must cover:

- **Why the story needed splitting** — which signal from step 2 triggered it
- **Which SPIDER dimensions were used** and why each applies
- **Why each slice is vertical** — what makes it independently deployable and demonstrable
- **The chosen delivery order** and the reasoning behind it
- **Which option was applied** — scissors markers in the AC, or new sub-issues (with their numbers)
- **Dimensions considered and rejected**, so nobody re-litigates them

After all splits, remind the user that all sub-issues must be labeled `parallel` and include a `## Dependencies` section for `/yaawn-implement-plan` to pick them up. The dependency declarations encode the delivery order — no separate ordering summary is needed.

## Gotchas

- **Don't force one split per SPIDER letter.** SPIDER is a lens for finding split points, not a template that must produce exactly 5–6 stories. Most stories only split along 1–2 dimensions. If a dimension doesn't apply, skip it.
- **"Vertical" means the user can see the result.** If a split story can't be demo'd to a non-technical stakeholder, it's not vertical — re-split.
- **Regulated software context.** This is a medical device product (meddevo). Each vertical slice must be traceable — acceptance criteria map to testable requirements. Don't create stories that can't be independently verified.
- **Never pick the apply option yourself.** Marking the split in the AC and creating issues have very different consequences for planning and tracking — always ask, and always as a clickable question with fixed options.
- **Splitting is regrouping, not rewriting.** The user wrote the story text and acceptance criteria deliberately — in a regulated product they may already be referenced elsewhere. Reword nothing while applying the split.
- **Reconsider before replacing.** If the issue already has an implementation plan or prior split markers, treat them as input to reconsider — not as something to overwrite. Read what exists, present it, and ask the user whether to refine the existing structure or start fresh. Never silently discard prior planning work.

## Output

When creating GitHub issues for split stories, read the templates in `.github/ISSUE_TEMPLATE/` to determine the correct structure, labels, and project values for the issue type (story, spike, bug, or refactor).

### 9. Prepare Sub-Issues for Parallel Execution

When creating GitHub sub-issues, apply these two conventions so the `/yaawn-implement-plan` skill can automatically determine execution order:

1. **Label every sub-issue with `parallel`** — `/yaawn-implement-plan` uses this label to find issues to process.
2. **Declare dependencies** in a `## Dependencies` section using this exact format:

```markdown
## Dependencies

**Depends on:** #7005
```

For multiple dependencies:

```markdown
## Dependencies

**Depends on:** #7005, #7006
```

For sub-issues with no dependencies:

```markdown
## Dependencies

None — this can be worked on independently.
```

`/yaawn-implement-plan` parses these declarations, builds a dependency graph, and runs independent issues in parallel and dependent ones in order. No manual layer assignment is needed.

## Anti-Patterns to Flag

When analyzing a story, actively flag these problems:

- **Compound stories** — "I want to create AND edit AND delete" → split by operation
- **Horizontal splits** — any split that only touches one layer (backend, frontend, database) → re-split vertically
- **Over-splitting** — creating stories so small they're not independently demonstrable → merge back
- **Missing happy path** — jumping to edge cases before delivering core value → reorder
- **Technical stories disguised as user stories** — "As a developer, I want to refactor..." → challenge the framing
