---
name: yaawn-create-plan
description: 'Turn a GitHub issue into a grilled, DDD-compliant implementation plan with branch by abstraction, a feature flag, and e2e test updates, ready for /yaawn-save-plan. Use when: planning an issue, create a plan for issue #N, plan this story, prepare implementation plan, grill an issue before coding.'
argument-hint: 'GitHub issue number or URL'
disable-model-invocation: true
---

# Create Plan

Produce an implementation plan for a GitHub issue. Do not implement anything and do not save the plan — the user runs `/yaawn-save-plan` manually once satisfied.

Out of scope: writing code, editing the issue (except applying an accepted split via `/yaawn-split-story` and removing the `To Be Refined` label in step 10), creating the feature flag in the flag provider.

This is the first of the plan skills: `/yaawn-create-plan` → `/yaawn-save-plan` → `/yaawn-execute-plan` → `/yaawn-verify-executed-plan`. Do only what the later skills do not:

- `/yaawn-save-plan` writes the issue, the "Human Readable" summary, and verifies the sections exist.
- `/yaawn-execute-plan` resolves open questions, applies code-level guidance (clean code), and hands over to verification.
- `/yaawn-verify-executed-plan` runs the final verification; the developer runs it after `/yaawn-execute-plan` finishes.

Use skills that serve planning — `/yaawn-grill-with-docs`, `/yaawn-split-story`. Do not load code-level skills; they belong to `/yaawn-execute-plan`. Subagents must not run builds, lint, or tests.

## Token economy

The transcript is re-sent on every turn, and a long grill grows it fast. Keep it small:

- The **decision log** at `.yaawn/plans/yaawn-<issue>-decisions.md` is the source of truth for every resolved question — not the conversation.
- Append each decision to the log the moment it is resolved, before asking the next question. The one-line log entry is what persists; the Q&A exchange does not need to stay in context.
- Delegate exploration to subagents. Accept only short briefs back — file paths and facts, no file dumps.
- Build the plan from the decision log, not from the conversation.
- Do not compact the conversation. The decision log is the only checkpoint — compaction loses detail the log cannot recover.

## 1. Load the issue

If no issue is given, ask for one. Read it with `gh issue view <number>` — title, story, acceptance criteria, and any existing "Implementation Plan" section. Save the full issue text to `.yaawn/plans/yaawn-<issue>-issue.md`. Work from that file, not from chat. The snapshot is yaawn-create-plan-local; `/yaawn-execute-plan` reads the issue fresh and never touches this file.

If the issue already has an "Implementation Plan" section, tell the user a plan exists and summarize it in one or two lines. The grill in step 4 will reconsider it — challenge each existing step against the current codebase and domain model, and refine it rather than starting from scratch. Do not silently discard the existing plan. If the user wants to start fresh instead, they must say so explicitly.

Gotchas:

- If `gh` is not authenticated, stop and report — do not try to work around it.
- Ensure `.yaawn/plans/` exists (`mkdir -p .yaawn/plans`) before writing.
- If `.yaawn/plans/yaawn-<issue>-decisions.md` exists, a previous session was interrupted. Read it, tell the user which decisions are already recorded, and resume from there instead of starting over.

## 2. Check for a split

Assess the story with `/yaawn-split-story` before any planning work. If it suggests a split, present the proposed slices and **ask the user** whether to split them into sub-issues. Never split automatically and never create issues without approval.

- User accepts: apply the split with `/yaawn-split-story` step 7 "Option 2: Create new issues", then its steps 8 and 9 — the rationale comment, the `parallel` label, and the `## Dependencies` section. The acceptance is the choice of option 2; do not ask step 7's question again. Then stop and tell the user to run `/yaawn-create-plan` on each sub-issue.
- User declines or no split is suggested: continue.

## 3. Reconnaissance

Launch two `Explore` subagents **in parallel** (thoroughness: medium). Pass each the issue title, story, and acceptance criteria. Each returns a brief of at most ~40 lines — file paths and facts, no file dumps.

- **Domain brief:** Read `ARCHITECTURE.md`, `CONTEXT-MAP.md`, and the relevant `CONTEXT.md` terms. Return the bounded contexts this issue likely touches, the owning library for each, which of them expose an `api/` library and what it exports, and any cross-domain access the change would need.
- **Seam brief:** Find the code paths that implement the behaviour this issue changes. Return candidate seams (existing interfaces, injection tokens, facades, service methods) with file paths and the call sites each covers, plus the project's existing feature-flag mechanism — where flag keys are defined and how frontend, route, and backend code check them — and any flag checks near the seams.

Copy the key facts from both briefs into the decision log under `## Facts (reconnaissance)`. In chat, report only a one-line summary per brief — the full briefs live in the log.

The briefs inform the grill; they decide nothing. When a grill question needs more detail, do a targeted read in the main session.

## 4. Grill

Run a `/yaawn-grill-with-docs` session on the issue. Follow that skill fully — one question at a time, a recommended answer for each, code exploration over questions, `CONTEXT.md` and ADR updates inline.

Keep each exchange tight: ask one focused question, log the decision, move on. Do not re-litigate resolved questions — the log has them. When a question needs code exploration beyond a quick read, delegate it to an `Explore` subagent and log the findings.

Besides the issue's own open points, the session must resolve the topics in steps 5–7. Raise them as grill questions; do not decide them silently.

Do not draft the plan during the grill. The grill is done when every branch of the design tree is resolved — present the plan (step 8) immediately, without asking for confirmation.

### Decision log

The decision log at `.yaawn/plans/yaawn-<issue>-decisions.md` is the source of truth. See "Token economy" above — do not compact; the log is the only checkpoint.

- Create it after reconnaissance with the key facts from both briefs under `## Facts (reconnaissance)`.
- Append every resolved grill question immediately, before asking the next one — one line each under `## Decisions`: `- <topic>: <decision> — <reason>`.
- Also record the confirmed seam with its call sites, the flag key, domain ownership per change, and the e2e hits under `## Decisions`.
- Record every open question with its owner under `## Open questions`.
- Never rewrite earlier entries. If a decision changes, append the new one and mark the old one `(superseded)`.

## 5. Domain boundaries

Start from the domain brief.

The plan must:

- Name the owning bounded context for every change.
- Route every cross-domain call through the target domain's `api/` library. If that library lacks what is needed, plan the API extension as an explicit step.
- Keep domain logic in its domain — no business rules in `shared/` or in a different domain's library.

Flag any step that would violate `@nx/enforce-module-boundaries` and resolve it in the grill.

## 6. Seam, branch by abstraction, and feature flag

Find the seam: the single place where old and new behaviour can be swapped without touching callers. Start from the seam brief's candidates. Prefer, in order:

1. An existing interface or injection token.
2. A facade or service method that all callers already go through.
3. A new abstraction introduced at the narrowest point that covers all call sites.

Propose the seam with its file path and the call sites it covers, and confirm it with the user.

The plan must then follow branch by abstraction:

1. Introduce the abstraction at the seam with the current behaviour behind it — no behaviour change.
2. Add the new implementation behind the same abstraction.
3. Switch between the two with a feature flag.
4. Remove the old implementation and the flag once rolled out. Plan this as a separate follow-up, not part of this issue.

Feature flag rules:

- Propose a kebab-case flag key and add it as a constant where the project already defines its flag keys (see the seam brief).
- Use the project's existing flag checks for frontend, route gating, and backend code, as found in the seam brief. Do not plan a new flag mechanism.
- **The user creates the flag in the flag provider manually.** Do not plan any automation for it. List it as an explicit manual step with the exact flag key, and add it to the "Open Questions" table owned by the user.
- Flag off must equal today's behaviour.

If the user argues the change needs no flag (e.g. pure refactor, docs, tooling), record that as a design decision with the reason instead of forcing one.

## 7. End-to-end tests

Delegate the search to an `Explore` subagent so search output stays out of the main transcript. Give it the routes, page objects, `data-testid`s, translation keys, and API endpoints touched by the change, and have it search these projects and return only matching file paths with one line on what each test covers:

- `apps/playwright-e2e/`
- `apps/additional-e2e/`
- `apps/smoke-tests/`

For each hit, decide whether it needs an update, and plan the update as a step. Account for both flag states — existing tests must keep passing with the flag off; new or changed tests must cover the flag-on path.

If nothing is affected, state that in the plan with the search terms used.

## 8. Present the plan

Read the decision log and build the plan from it — not from the conversation. Present the full plan in chat using this template, which matches the "Implementation Plan" section of `.github/ISSUE_TEMPLATE/yaawn-story.md`:

Every plan carries the standard steps from `.yaawn/yaawn-definition-of-done.md` under `#### Definition of Done` — the same subsection the issue templates show under "LLM Plan". The plan's own steps go directly under `### LLM Plan`, above that subsection. `/yaawn-save-plan` replaces the section's content with the plan, so both parts must be in the presented plan to survive on the issue.

```markdown
### LLM Plan

1. **[<bounded context>]** <step> — `<file or library>`
2. ...

Follow-up (separate issue): remove old implementation and `<flag-key>`.

#### Definition of Done

- [ ] Regression test — the incorrect behavior is gone (bug fixes only)
- [ ] API Documentation — update Swagger docs if backend code was changed
- [ ] [Clean Code](https://gpcoder.gitbook.io/clean-code)
- [ ] Translations — create all UI strings if the UI changed
- [ ] Backend Access Rules — verify compliance if backend code was changed
- [ ] Browser matrix — manually verify in every browser from `apps/web-app/.browserslistrc` if the UI changed

### Design Decisions

| Decision      | Choice                 | Rationale |
| ------------- | ---------------------- | --------- |
| Seam          | `<path>`               |           |
| Feature flag  | `<flag-key>`           |           |
| Domain access | `<domain>/api` for ... |           |

### Open Questions

| #   | Questions                                      | Owner  | Answer |
| --- | ---------------------------------------------- | ------ | ------ |
| 1   | Has feature flag `<flag-key>` been created in the flag provider? | @user  |        |
```

Every open question is phrased as a question ending in `?` that the owner can answer — never a task or a statement.

## 9. Review the plan

Review the presented plan in two parts.

**Self-check in the main session** — these are properties of the text, so no codebase access is needed:

- [ ] Every decision in the log is reflected in the plan; no superseded decision is used
- [ ] Owning bounded context named per step
- [ ] Branch-by-abstraction steps present, with flag off equal to today's behaviour
- [ ] Feature flag key, its constant, and the manual flag creation step
- [ ] E2E test updates for both flag states, or an explicit "none affected" with search terms
- [ ] Removal of the old path and the flag listed as a follow-up
- [ ] Standard Definition of Done steps present under `#### Definition of Done` in the LLM Plan (`.yaawn/yaawn-definition-of-done.md`)
- [ ] Every open question is phrased as a question

**Claim verification in one `Explore` subagent** (thoroughness: quick). Do not pass it the whole plan or the issue. Pass only a numbered list of concrete claims extracted from the plan, each checkable with one or two reads or searches:

- "`<path>` exists and exports `<symbol>`"
- "`<symbol>` at `<path>` is called from: `<call sites>` — no other callers"
- "`<e2e file>` exists"

It returns one line per claim: `ok` or `fail: <evidence>`. It must not explore beyond the listed claims, and must stop after the list.

Report the result as a short list of corrections to the presented plan — do not re-present the whole plan. Append accepted corrections to the decision log. If a failure contradicts a grill decision, raise it with the user instead of overriding the decision. If everything passes, say so in one line.

**Do not run `/yaawn-save-plan` and do not edit the issue body.**

## 10. Remove the `To Be Refined` label

The plan is the refinement, so once the session is finished the issue no longer carries the label. Check the issue's labels and remove it if present:

```bash
gh issue view <issue> --json labels --jq '.labels[].name'
gh issue edit <issue> --remove-label "To Be Refined"
```

Do not fail the session if the label is not there, and do not touch any other label. The split path in step 2 stops before this step — the original issue keeps the label; each sub-issue loses it when its own plan is created.

End by telling the user to run `/yaawn-save-plan <issue>` once they are satisfied.
