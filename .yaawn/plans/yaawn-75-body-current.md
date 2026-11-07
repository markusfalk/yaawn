## Summary

`/yaawn-create-plan` re-asks questions that `/yaawn-prepare-plan` already settled during grilling, because prepare-plan does not save the grill's decisions and open questions on the issue.

## Steps to reproduce

1. Run `/yaawn-prepare-plan` on a new idea or existing issue
2. Go through the grilling session — answer questions about the work item (persona, goal, benefit, acceptance criteria, etc.)
3. Approve and save the issue
4. Start a new session and run `/yaawn-create-plan <issue>`
5. Observe the design grill asking questions that overlap with what was already settled in step 2

## What is the current behavior?

The decisions and open questions from the prepare-plan grilling session exist only in the conversation. When the session ends, they are lost. The `### Design Decisions` and `### Open Questions` tables in the issue body remain empty. `/yaawn-create-plan` starts fresh with no record of what was already settled, so its design grill re-asks questions the user already answered.

## What is the expected behavior?

After grilling, `/yaawn-prepare-plan` fills the `### Design Decisions` and `### Open Questions` tables in the issue body (under `## Implementation Plan`) with the grill's decisions and open questions. `/yaawn-create-plan` reads those tables before grilling and treats the decisions as settled — it does not re-ask them, and it carries the open questions forward into the plan.

## Relevant logs and/or screenshots

## Environment

- System: yaawn workflow skills
- App-Version: current main branch
- OS: any
- Browser: n/a
- Browser-Version: n/a
- Screen Resolution: n/a

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Open Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
|     |           |       |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
|     |          |        |           |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-save-plan. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->
