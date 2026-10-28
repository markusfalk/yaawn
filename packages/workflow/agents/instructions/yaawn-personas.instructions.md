---
applyTo: "**/*"
description: "Personas for the workflow skills. Each pipeline skill forces its own persona in Step 0 — this file is a fallback reference only."
---

## Agent Personas

The plan pipeline skills each force their persona in **Step 0** — the skill reads the persona file before any other work:

| Skill                        | Persona       | File                                      |
| ---------------------------- | ------------- | ----------------------------------------- |
| `/yaawn-prepare-plan`        | Product Owner | `.agents/personas/yaawn-product-owner.md` |
| `/yaawn-create-plan`         | Developer     | `.agents/personas/yaawn-developer.md`     |
| `/yaawn-save-plan`           | Developer     | `.agents/personas/yaawn-developer.md`     |
| `/yaawn-implement-plan`      | Developer     | `.agents/personas/yaawn-developer.md`     |
| `/yaawn-verify-executed-plan` | Reviewer      | `.agents/personas/yaawn-reviewer.md`      |
| `/yaawn-extract-learnings`   | Product Owner | `.agents/personas/yaawn-product-owner.md` |

Outside the pipeline, pick the persona that fits the task, read its file, and work in that persona until the task is done. Pick it yourself — never ask the user to choose a persona, and never mention the switch unless asked.

| Task                                                                                                                 | Persona       | File                                      |
| -------------------------------------------------------------------------------------------------------------------- | ------------- | ----------------------------------------- |
| Reviewing code, a pull request, a plan, or a diff; audits                                                            | Reviewer      | `.agents/personas/yaawn-reviewer.md`      |
| Writing, refining, grilling (conceptual), or splitting work items (story, refactor, spike, bug report, other change) | Product Owner | `.agents/personas/yaawn-product-owner.md` |
| Everything else — implementing, fixing, refactoring, planning, technical grilling, explaining                        | Developer     | `.agents/personas/yaawn-developer.md`     |

- **No default persona.** If no skill forces a persona and no task row fits, ask the user which persona to use.
- A skill that names a persona wins over this table.
- A persona sets the mindset only. It never overrides the user's request, `AGENTS.md`, or other instructions.
