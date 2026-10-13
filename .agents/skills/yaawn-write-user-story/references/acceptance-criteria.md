# Acceptance Criteria

Reference material for writing effective acceptance criteria.

## What Are Acceptance Criteria?

Acceptance criteria are the conditions that a product, user story, or increment of work must satisfy to be complete. They're a set of clear, concise, and testable statements that focus on providing positive customer results.

Instead of focusing on _how_ you reach a solution, acceptance criteria define the final desired outcome.

## Acceptance Criteria vs. User Story

These play fundamentally different roles:

- **User stories** articulate the "why" — the purpose and value from the user's perspective
- **Acceptance criteria** define "what success looks like" — translating purpose into explicit, verifiable requirements

Together, they ensure the team builds the right thing and builds it right.

## Preferred Format: Given / When / Then

The repository's story template (`../../../../.github/ISSUE_TEMPLATE/yaawn-story.md`) uses a structured **Given / When / Then** format for acceptance criteria:

```markdown
- [ ] **Given** [precondition or context]
  - [ ] **When** [action the user takes]
    - [ ] **then** [expected observable outcome]
  - [ ] **When** [another action]
    - [ ] **then** [another outcome]
```

This format:

- Makes criteria directly testable — each Given/When/Then maps to a test scenario
- Separates preconditions from actions from outcomes
- Uses checkboxes so progress is trackable
- Supports multiple When/Then pairs under a single Given

### Consolidate Duplicate Whens

Each **When** action must appear only once per **Given**. If the same action leads to several outcomes, write one **When** with multiple **then** lines under it — never repeat the **When** line:

```markdown
- [ ] **Given** I am on the document hub
  - [ ] **When** I enter a search term in the search field
    - [ ] **then** documents matching the search term are displayed
    - [ ] **then** the results are sorted by relevance
```

Avoid:

```markdown
- [ ] **Given** I am on the document hub
  - [ ] **When** I enter a search term in the search field
    - [ ] **then** documents matching the search term are displayed
- [ ] **Given** I am on the document hub
  - [ ] **When** I enter a search term in the search field
    - [ ] **then** the results are sorted by relevance
```

The finished acceptance criteria must contain no duplicate **When** lines.

## Characteristics of Good Acceptance Criteria

### Clarity and Conciseness

Say exactly what you mean, and say it simply. Write in plain, unambiguous language that all stakeholders — engineering, QA, design, and product — can interpret the same way. Keep criteria tight and outcome-focused. Avoid jargon and phrasing that leaves room for interpretation.

### Testability

Every criterion must be objectively verifiable. Each should map cleanly to one or more executable tests that confirm whether the requirement is met. Testability removes subjectivity and keeps everyone honest about what "done" really means.

### Outcome Focus

Describe the result, not the recipe. Strong criteria explain what the user should experience, not the technical steps required to build it. This gives engineers room to problem-solve while ensuring the final behavior aligns with user expectations.

### Measurability

Where possible, quantify expectations to create a definitive pass/fail threshold.

**Weak:** "The results page should look good."
**Strong:** "Each product image displays at a minimum resolution of 300x300 pixels."

### Independence

Each criterion should stand on its own. Independent criteria simplify testing, reduce coupling, and make it easier to diagnose issues when something fails. If criteria rely on one another to make sense, rewrite them.

## How to Write Acceptance Criteria

### 1. Start with the User Story

Refer to the connected user story. This ensures criteria tie to the desired functionality.

### 2. Determine the Outcomes

Express the user experience and expected outcomes. What should the feature achieve for the user? Avoid technical implementation details.

### 3. Establish Testability

Ensure each criterion translates into a clear and verifiable test. This allows objective evaluation of whether the feature meets requirements.

### 4. Set Measurability

Whenever possible, quantify criteria using measurable terms. This facilitates a clear pass/fail determination during testing.

### 5. Focus on Independence

Aim for independent criteria that can be tested in isolation. This streamlines testing and avoids dependencies.

### 6. Promote Collaboration

Involve the product owner, developers, and relevant stakeholders. A comprehensive set of criteria should reflect all perspectives.

### 7. Review and Refine

Revisit and refine criteria throughout development. As understanding evolves, adjust criteria to reflect the latest information.

### 8. Provide Clarity

Strive for clear and concise language everyone can understand. Technical jargon or ambiguous phrasing leads to confusion.

## Examples

### Example 1: Document Search

**User story:** As a Regulatory Affairs Manager, I want to search for documents by title so I can quickly find the technical file I need.

**Acceptance criteria:**

- [ ] **Given** I am on the document hub
  - [ ] **When** I enter a search term in the search field
    - [ ] **then** documents matching the search term are displayed
  - [ ] **When** I enter fewer than three characters
    - [ ] **then** no search is triggered
- [ ] **Given** I search for a term with no matching documents
  - [ ] **When** the search completes
    - [ ] **then** a "No results found" message is displayed

### Example 2: Edit Template Metadata

**User story:** As a Regulatory Affairs Manager, I want to edit template metadata so I can keep my document templates up to date.

**Acceptance criteria:**

- [ ] **Given** I have opened a template
  - [ ] **When** I change the template title and click Save
    - [ ] **then** the updated title is displayed in the template list
  - [ ] **When** I leave a required field empty and click Save
    - [ ] **then** a validation error is shown for the empty field
  - [ ] **When** the save fails due to a server error
    - [ ] **then** an error message is displayed with a retry option

### Example 3: Export Compliance Report

**User story:** As a Quality Manager, I want to export a compliance report so I can share it with the notified body.

**Acceptance criteria:**

- [ ] **Given** I am on the report overview
  - [ ] **When** I select a report and click Export
    - [ ] **then** the report is downloaded as a PDF
  - [ ] **When** I select a date range filter before exporting
    - [ ] **then** only entries within the selected range are included in the export
- [ ] **Given** the report contains no entries
  - [ ] **When** I click Export
    - [ ] **then** an informative message explains that there is no data to export

## Acceptance Criteria vs. Definition of Done

- **Acceptance criteria** focus on the specific functionalities a user story must fulfill to be complete _for the end user_
- **Definition of Done** establishes a broader set of quality standards for _all_ development work (code quality, documentation, testing, etc.)

Acceptance criteria define _what_ must happen for a user story. Definition of Done outlines _how_ the team completes development work overall.

## When to Write Acceptance Criteria

- During **backlog refinement** sessions when the team discusses and fleshes out user stories
- During **sprint planning** when the team finalizes criteria for upcoming sprint stories
- **Before development begins** to ensure clear expectations and a smooth process

## Common Challenges

- **Ambiguity** — Vague criteria lead to misinterpretation
- **Too specific vs. too vague** — Finding the right balance
- **Stakeholder disagreements** — Different views on what "done" means
- **Over-specification** — Covering every detail makes criteria cumbersome and ineffective
