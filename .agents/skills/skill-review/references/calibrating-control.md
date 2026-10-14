# Calibrating Control

> Source: [Best practices for skill creators — agentskills.io](https://agentskills.io/skill-creation/best-practices)

Not every part of a skill needs the same level of prescriptiveness. Match the specificity of your instructions to the fragility of the task.

## Match Specificity to Fragility

Give the agent freedom when multiple approaches are valid and the task tolerates variation. For flexible instructions, explaining _why_ can be more effective than rigid directives — an agent that understands the purpose behind an instruction makes better context-dependent decisions.

Be prescriptive when operations are fragile, consistency matters, or a specific sequence must be followed.

Most skills have a mix. Calibrate each part independently.

## Provide Defaults, Not Menus

When multiple tools or approaches could work, pick a default and mention alternatives briefly rather than presenting them as equal options.

**Too many options:**

> You can use pypdf, pdfplumber, PyMuPDF, or pdf2image...

**Clear default with escape hatch:**

> Use pdfplumber for text extraction. For scanned PDFs requiring OCR, use pdf2image with pytesseract instead.

## Favor Procedures over Declarations

A skill should teach the agent _how to approach a class of problems_, not _what to produce for a specific instance_.

**Specific answer (only useful for one task):**

> Join the `orders` table to `customers` on `customer_id`, filter where `region = 'EMEA'`, and sum the `amount` column.

**Reusable method (works for any analytical query):**

> 1. Read the schema from `references/schema.yaml` to find relevant tables
> 2. Join tables using the `_id` foreign key convention
> 3. Apply any filters from the user's request as WHERE clauses
> 4. Aggregate numeric columns as needed and format as a markdown table

This doesn't mean skills can't include specific details — output format templates, constraints like "never output PII," and tool-specific instructions are all valuable. The point is that the approach should generalize even when individual details are specific.
