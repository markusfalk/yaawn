---
name: yaawn-save-plan
description: Save the plan from the current conversation to a GitHub issue under the "Implementation Plan" section — implementation steps, design decisions, open questions, and an ELI5 summary. Does not execute the plan (use yaawn-execute-plan) or verify it (use yaawn-verify-executed-plan).
disable-model-invocation: true
argument-hint: '[GitHub issue number]'
---

The plan is the one discussed in the current conversation.

If no issue is provided, infer it from the working files `/yaawn-create-plan` left in `.yaawn/plans/` — look for `yaawn-<issue>-issue.md` or `yaawn-<issue>-decisions.md`. Exactly one match: use it. Several matches: ask which one. No match: ask for the issue number.

Edit the issue body only — never create comments on the issue. Use `gh issue view` to read the current body, write the full new body to a temporary file, and save it with `gh issue edit <number> --body-file <file>`.

If the "Implementation Plan" section already contains a plan, do not blindly replace it. Read the existing plan, present a summary of it to the user, and ask whether to **reconsider** it — grill it again, challenge each step against the current codebase, and refine it — or start fresh. Only overwrite when the user explicitly confirms after seeing what exists. When reconsidering, treat the existing plan as the starting point: preserve what still holds, revise what doesn't, and never silently discard prior work. If the issue has no "Implementation Plan" section (issues created without a template), add it with the structure from `.github/ISSUE_TEMPLATE/yaawn-story.md`.

1. Save the plan steps directly under "Implementation Plan" -> "LLM Plan", and the standard Definition of Done steps under its "#### Definition of Done" subsection.
2. Document the design decisions in the table under "Implementation Plan" -> "Design Decisions".
3. Document open questions in the table under "Implementation Plan" -> "Open Questions". Link every question to its owner.
4. Write a **short** "Human Readable" version of the plan following `.agents/output-styles/yaawn-eli5.instructions.md` and save it under "Implementation Plan" -> "Human Readable". Explain the **implementation only** — how the change is built: the seam, branch by abstraction, the feature flag, domain ownership, and the files touched. Do not explain the feature; what the user gets is already in the issue's story and acceptance criteria. If applicable, add a mermaid diagram showing the architecture of the plan. Keep the diagram on a conceptual, high level — it is meant to give an overview.

Verify that the issue body contains all four sections. "LLM Plan" must have plan steps of its own above "#### Definition of Done", and that subsection must carry the standard Definition of Done steps (`.yaawn/yaawn-definition-of-done.md`) — saving replaces the template's placeholder content, so the steps have to be part of the plan itself.

Leave the planning working files under `.yaawn/plans/` in place — the developer cleans them up manually.
