---
applyTo: "**/*"
description: "Personas for the workflow skills. Each pipeline skill forces its own persona in Step 0 — this file is a fallback reference only."
---

## Agent Personas

The yaawn pipeline skills each force their persona in **Step 0** — the skill reads the persona file before any other work:

| Skill                         | Persona       | File                                     |
| ----------------------------- | ------------- | ---------------------------------------- |
| `/yaawn-refine`         | Product Owner | `.yaawn/personas/yaawn-product-owner.md` |
| `/yaawn-design`          | Developer     | `.yaawn/personas/yaawn-developer.md`     |
| `/yaawn-document`            | Developer     | `.yaawn/personas/yaawn-developer.md`     |
| `/yaawn-implement`       | Developer     | `.yaawn/personas/yaawn-developer.md`     |
| `/yaawn-verify` | Verifier      | `.yaawn/personas/yaawn-verifier.md`      |
| `/yaawn-extract-learnings`    | Product Owner | `.yaawn/personas/yaawn-product-owner.md` |

Outside the pipeline, pick the persona that fits the task, read its file, and work in that persona until the task is done. Pick it yourself — never ask the user to choose a persona, and never mention the switch unless asked.

| Task                                                                                                                 | Persona       | File                                     |
| -------------------------------------------------------------------------------------------------------------------- | ------------- | ---------------------------------------- |
| Reviewing code, a pull request, a plan, or a diff; audits                                                            | Reviewer      | One or two of the [reviewer perspectives](#reviewer-perspectives) |
| Writing, refining, grilling (conceptual), or splitting work items (story, refactor, spike, bug report, other change) | Product Owner | `.yaawn/personas/yaawn-product-owner.md` |
| Everything else — implementing, fixing, refactoring, planning, technical grilling, explaining                        | Developer     | `.yaawn/personas/yaawn-developer.md`     |

### Reviewer perspectives

A review outside the pipeline wears one or two of these perspectives — the ones that fit the change or the request best. A request that names a subject uses only the fitting one or ones. Pick them yourself and never ask the user to choose. The project's review settings — which perspectives an overnight run switches on — do not apply in a session.

- `.yaawn/personas/yaawn-reviewer-correctness.md` — Correctness & robustness: wrong or missing behaviour, edge cases, error handling, missing tests, the plan and acceptance criteria.
- `.yaawn/personas/yaawn-reviewer-security.md` — Security & privacy: OWASP Top 10, secrets, personal data, access checks, unsafe input, risky dependencies.
- `.yaawn/personas/yaawn-reviewer-api.md` — API & contract design: public interfaces, their naming, breaking changes, and error contracts.
- `.yaawn/personas/yaawn-reviewer-performance.md` — Performance & scalability: needless work, slow queries, blocking calls, memory, growing data or load.
- `.yaawn/personas/yaawn-reviewer-accessibility.md` — Accessibility: what people perceive and operate — markup, keyboard, contrast, labels, motion, terminal output.
- `.yaawn/personas/yaawn-reviewer-maintainability.md` — Maintainability & clean code: naming, structure, duplication, complexity, dead code, test readability, the project's instruction files.

### Rules

- A skill that names a persona wins over this table.
- A persona sets the mindset only. It never overrides the user's request, `AGENTS.md`, or other instructions.
