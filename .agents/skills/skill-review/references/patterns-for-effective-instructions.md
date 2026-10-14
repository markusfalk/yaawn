# Patterns for Effective Instructions

> Source: [Best practices for skill creators — agentskills.io](https://agentskills.io/skill-creation/best-practices)

These are reusable techniques for structuring skill content. Not every skill needs all of them — use the ones that fit your task.

## Gotchas Sections

The highest-value content in many skills is a list of gotchas — environment-specific facts that defy reasonable assumptions. These aren't general advice ("handle errors appropriately") but concrete corrections to mistakes the agent will make without being told otherwise.

Keep gotchas in `SKILL.md` where the agent reads them before encountering the situation. When an agent makes a mistake you have to correct, add the correction to the gotchas section. This is one of the most direct ways to improve a skill iteratively.

## Templates for Output Format

When you need the agent to produce output in a specific format, provide a template. This is more reliable than describing the format in prose, because agents pattern-match well against concrete structures. Short templates can live inline in `SKILL.md`; for longer templates, or templates only needed in certain cases, store them in `assets/` and reference them from `SKILL.md` so they only load when needed.

## Checklists for Multi-step Workflows

An explicit checklist helps the agent track progress and avoid skipping steps, especially when steps have dependencies or validation gates.

## Validation Loops

Instruct the agent to validate its own work before moving on. The pattern is:

1. Do the work
2. Run a validator (a script, a reference checklist, or a self-check)
3. Fix any issues
4. Repeat until validation passes

A reference document can also serve as the "validator" — instruct the agent to check its work against the reference before finalizing.

## Plan-Validate-Execute

For batch or destructive operations, have the agent create an intermediate plan in a structured format, validate it against a source of truth, and only then execute. The key ingredient is a validation step that checks the plan against the source of truth, giving the agent enough information to self-correct.

## Bundling Reusable Scripts

When iterating on a skill, compare the agent's execution traces across test cases. If you notice the agent independently reinventing the same logic each run — building charts, parsing a specific format, validating output — that's a signal to write a tested script once and bundle it in `scripts/`.
