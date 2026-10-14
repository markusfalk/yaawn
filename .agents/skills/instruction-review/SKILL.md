---
name: instruction-review
description: 'Review and improve .instructions.md files against Microsoft best practices for declarative agent instructions. Use when: reviewing instruction quality, improving instruction files, checking instruction completeness, instruction review, instruction best practices, writing better instructions, instruction quality gate, reviewing agent instructions.'
context: fork
---

# Instruction Review

Review `.instructions.md` files for quality and completeness using [Microsoft's best practices for declarative agent instructions](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/declarative-agent-instructions).

## When to Use

- Before finalizing a new instruction file
- When reviewing an existing instruction for improvements
- When an instruction is not producing the expected agent behavior
- After creating instructions from external knowledge sources

## Procedure

### Step 1: Load the Reference Index

Read [./references/index.md](./references/index.md) to identify which best practice references are relevant to the instruction under review.

### Step 2: Read the Instruction File

Read the full contents of the instruction file being reviewed.

### Step 3: Apply the Review Checklist

Evaluate against each criterion below. Load individual reference files only when a criterion fails and you need the detailed guidance.

#### Language Quality

| #   | Criterion             | Check                                                           |
| --- | --------------------- | --------------------------------------------------------------- |
| L1  | **Positive phrasing** | Does every rule state what to DO, not what to avoid?            |
| L2  | **Specific verbs**    | Are verbs precise and actionable (use, apply, extract, create)? |
| L3  | **No ambiguity**      | Can each rule be interpreted only one way?                      |

Reference: [actionable-language.md](./references/actionable-language.md)

#### Structure

| #   | Criterion                     | Check                                                          |
| --- | ----------------------------- | -------------------------------------------------------------- |
| S1  | **Correct list type**         | Are independent rules bulleted, sequential steps numbered?     |
| S2  | **No false ordering**         | Do numbered headers imply sequence only when sequence matters? |
| S3  | **Consistent hierarchy**      | Are headers, sub-headers, and bullets used consistently?       |
| S4  | **Critical rules emphasized** | Are key constraints **bold**?                                  |

Reference: [strict-structure.md](./references/strict-structure.md)

#### Atomicity

| #   | Criterion               | Check                                                    |
| --- | ----------------------- | -------------------------------------------------------- |
| A1  | **One rule per bullet** | Does each bullet express exactly one verifiable rule?    |
| A2  | **No merged actions**   | Are multi-action instructions split into separate items? |

Reference: [atomic-tasks.md](./references/atomic-tasks.md)

#### Vocabulary

| #   | Criterion                | Check                                                                |
| --- | ------------------------ | -------------------------------------------------------------------- |
| V1  | **Terms defined**        | Are domain-specific terms explicitly defined?                        |
| V2  | **No assumed knowledge** | Would a general-purpose LLM understand every term without inference? |

Reference: [domain-vocabulary.md](./references/domain-vocabulary.md)

#### Examples & Emphasis

| #   | Criterion                     | Check                                                   |
| --- | ----------------------------- | ------------------------------------------------------- |
| E1  | **Complex rules exemplified** | Do non-trivial rules include at least one code example? |
| E2  | **No over-documentation**     | Are examples shorter than the rules they illustrate?    |
| E3  | **Bold used sparingly**       | Is emphasis reserved for critical constraints only?     |

Reference: [examples-and-emphasis.md](./references/examples-and-emphasis.md)

#### Components

| #   | Criterion                   | Check                                                     |
| --- | --------------------------- | --------------------------------------------------------- |
| C1  | **Description present**     | Does frontmatter include a meaningful `description`?      |
| C2  | **applyTo scoped**          | Is `applyTo` specific (not `**` unless truly universal)?  |
| C3  | **Vocabulary section**      | If jargon is used, is there a vocabulary section?         |
| C4  | **Deprecations documented** | Are deprecated features marked with status + alternative? |

Reference: [instruction-components.md](./references/instruction-components.md)

### Step 4: Generate the Review Report

Produce a structured review:

1. **Summary**: One-sentence assessment of instruction readiness
2. **Passed criteria**: List criterion IDs that pass (e.g., L1, S2, A1)
3. **Failed criteria**: For each failure — criterion ID, what's wrong, and a concrete fix
4. **Highest-impact fix**: The single change that would improve the instruction the most

### Step 5: Offer to Apply Fixes

After presenting the report, offer to apply the suggested fixes to the instruction file.
