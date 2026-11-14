# Plan template

The structure and rules of `<worktree>/.yaawn/plans/yaawn-<issue>-plan.md`. Read it in step 3, right before writing the plan file, and again in step 4 when a self-check fails on a rule.

The headings and their order match the "Implementation Plan" section of the issue templates in `.github/ISSUE_TEMPLATE/`; `/yaawn-save-plan` copies each subsection into the issue by its heading, so keep the headings exactly. The "Human Readable" subsection is `/yaawn-save-plan`'s — leave it out.

Carry every open question from the log into `### Questions`, including those marked `(from issue)` with their owner and any answer. Keep each settled `(from issue)` decision that still shapes the implementation as a `### Design Decisions` row after the rows below.

```markdown
### Questions

| #   | Questions                                                        | Owner   | Answer |
| --- | ---------------------------------------------------------------- | ------- | ------ |
| 1   | Has feature flag `<flag-key>` been created in the flag provider? | @<user> |        |

### Design Decisions

| #   | Decision         | Choice                             | Rationale                                                                                                  |
| --- | ---------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy | `<choice>`                         |                                                                                                            |
| 2   | Feature flag     | `<flag-key>`                       |                                                                                                            |
| 3   | Domain access    | `<domain>` public API for ...      |                                                                                                            |
| 4   | No tests         | `<reason>`                         | No `### LLM Plan` step writes a test                                                                       |
| 5   | Learnings        | `/yaawn-extract-learnings <issue>` | Prototype: learnings are extracted after `/yaawn-implement-plan`; `/yaawn-verify-executed-plan` is skipped |

### Files to Change

- `<repo-relative path>`
- ...

### LLM Plan

1. **[<bounded context>]** <step> — `<file or module>`
2. ...

Follow-up (separate issue): remove old implementation and `<flag-key>`.
```

- The `Rollout strategy` row is always present and comes first. Fill it from the recorded flag decision: with `flag: yes`, the strategy chosen in the grill; with `flag: no`, `Ship directly (no flag)` with the recorded reason; with no `Rollout flag` row, `Ship directly (no flag)` with the reason "no feature flag decision recorded in /yaawn-prepare-plan". The `(from issue)` `Rollout flag` decision itself gets no separate row — the `Rollout strategy` row carries it. Include the `Feature flag` row, the flag open question, and the follow-up line only for strategies with a flag (branch by abstraction and flag-only). For flag-only, the follow-up removes the flag and the old path. For another way to ship, add the rows its decisions need.
- Include the `No tests` row only when no `### LLM Plan` step writes a test; its choice is the reason (`prototype` for a prototype). A plan whose steps write tests has no `No tests` row.
- Vertical slice: for every plan whose steps write tests, `### LLM Plan` step 1 is the vertical slice — one working happy-path behavior end to end, proven by a single test at an existing public boundary (a module's public API, a route, a CLI command), green before any further test is written. Later steps build on it. A plan with a `No tests` row has no vertical-slice step.
- Include the `Learnings` row only for a prototype: learnings are extracted after implementation with `/yaawn-extract-learnings <issue>`, which replaces `/yaawn-verify-executed-plan` for prototypes. For a prototype, the `### LLM Plan` has no test steps and no code-quality requirements.
- A topic gets one `### Design Decisions` row only: when a `(from issue)` decision matches a fixed row (for example `Rollout strategy`), fill that row instead of adding another, using the latest entry that is not `(superseded)`.
- Keep the answers of open questions carried from the issue; fill an empty answer only when the grill resolved the question.
- Every open question is phrased as a question ending in `?` that the owner can answer — never a task or a statement.
- `### Files to Change`: a plain bullet list, one repo-relative path per line in backticks, listing every file the implementation will change — no prose, no `..`, no absolute paths. A later conflict check parses it to find files shared between issues.
- Escape a `|` inside a table cell as `\|`.
- Inside the subsections, use only `####` or deeper headings — never `#`, `##`, or `###`: `/yaawn-save-plan` copies each subsection by its `###` heading, and a heading at level 3 or shallower inside the content would end the subsection early and silently drop its tail.
- The plan never carries Definition of Done steps — the standard steps live only in `.yaawn/yaawn-definition-of-done.md`, which `/yaawn-verify-executed-plan` reads directly. A need specific to this issue's done-ness (e.g. a bug's regression test) is grilled into a numbered `### LLM Plan` step instead.
