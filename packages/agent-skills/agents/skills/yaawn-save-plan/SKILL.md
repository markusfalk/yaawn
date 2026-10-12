---
name: yaawn-save-plan
description: Save the plan from the current conversation to a GitHub issue under the "Implementation Plan" section — implementation steps, design decisions, open questions, and an ELI5 summary. Does not execute the plan (use yaawn-execute-plan) or verify it (use yaawn-verify-executed-plan).
disable-model-invocation: true
---

If no issue is provided, ask for one. The plan is the one discussed in the current conversation.

Edit the issue body only — never create comments on the issue. Use `gh issue view` to read the current body, write the full new body to a temporary file, and save it with `gh issue edit <number> --body-file <file>`.

If the "Implementation Plan" section already contains a plan, replace its content — do not merge old and new material. If the issue has no "Implementation Plan" section (issues created without a template), add it with the structure from `.github/ISSUE_TEMPLATE/yaawn-story.md`.

1. Save the plan steps directly under "Implementation Plan" -> "LLM Plan", and the standard Definition of Done steps under its "#### Definition of Done" subsection.
2. Document the design decisions in the table under "Implementation Plan" -> "Design Decisions".
3. Document open questions in the table under "Implementation Plan" -> "Open Questions". Link every question to its owner.
4. Write a **short** "Human Readable" version of the plan following `.agents/output-styles/yaawn-eli5.instructions.md` and save it under "Implementation Plan" -> "Human Readable". If applicable, add a mermaid diagram showing the architecture of the plan. Keep the diagram on a conceptual, high level — it is meant to give an overview.

Verify that the issue body contains all four sections. "LLM Plan" must have plan steps of its own above "#### Definition of Done", and that subsection must carry the standard Definition of Done steps (`docs/definition-of-done.md`) — saving replaces the template's placeholder content, so the steps have to be part of the plan itself.

Remove the planning working files `tmp/plans/<issue>-issue.md` and `tmp/plans/<issue>-decisions.md` (if they exist). The plan and its rationale are now in the issue.
