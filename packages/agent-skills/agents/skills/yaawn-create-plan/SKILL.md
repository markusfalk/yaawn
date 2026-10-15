---
name: yaawn-create-plan
description: "Turn a GitHub issue into a grilled, DDD-compliant implementation plan with branch by abstraction and a feature flag, written to .yaawn/plans/yaawn-<issue>-plan.md for /yaawn-save-plan. Use when: planning an issue, create a plan for issue #N, plan this story, prepare implementation plan, grill an issue before coding."
argument-hint: "GitHub issue number or URL"
disable-model-invocation: true
metadata:
  github-repo: https://github.com/markusfalk/yaawn
  author: markusfalk
---

# Create Plan

Produce an implementation plan for a GitHub issue and write it to `.yaawn/plans/yaawn-<issue>-plan.md`. Do not implement anything and do not save the plan to the issue — the user runs `/yaawn-save-plan` in a new session once satisfied.

**The plan file is the deliverable.** It is the only handover to `/yaawn-save-plan`, which reads nothing but that file. Once the grill (step 4) is done, never end the session — no final turn, no confirmation question, no waiting for the user — until `.yaawn/plans/yaawn-<issue>-plan.md` exists on disk and has been reviewed (step 8). A session that ends with only the decision log is a failed handover.

Out of scope: writing code, editing the issue (except applying an accepted split via `/yaawn-split-story`), creating the feature flag in the flag provider.

This is the first of the plan skills: `/yaawn-create-plan` → `/yaawn-save-plan` → `/yaawn-implement-plan` → `/yaawn-verify-executed-plan`. Every skill starts in a new session and works only from files and the issue — never from an earlier conversation. Do only what the later skills do not:

- `/yaawn-save-plan` writes the plan file and a "Human Readable" summary into the issue and removes the `To Be Refined` label.
- `/yaawn-implement-plan` resolves open questions, applies code-level guidance (clean code), and hands over to verification.
- `/yaawn-verify-executed-plan` runs the final verification; the developer runs it after `/yaawn-implement-plan` finishes.

Use skills that serve planning — `/yaawn-grill-design`, `/yaawn-split-story`. Always load the `yaawn-owasp-security` background lens and apply it silently while grilling and writing the plan. Do not load code-level skills; they belong to `/yaawn-implement-plan`. Subagents must not run builds, lint, or tests.

## Token economy

The transcript is re-sent on every turn, and a long grill grows it fast. Keep it small:

- The **decision log** at `.yaawn/plans/yaawn-<issue>-decisions.md` is the full source of truth for every fact and every resolved question — not the conversation.
- Append each decision to the log the moment it is resolved, before asking the next round. The one-line log entry is what persists; the Q&A exchange does not need to stay in context.
- Delegate exploration to subagents. They write their facts to the log themselves and return one line.
- Build the plan from the decision log, not from the conversation.
- Compaction is allowed at any time — the log is complete. After a compaction, re-read the decision log before the next round.

## 1. Load the issue

If no issue is given, ask for one. Read it with `gh issue view <number>` — title, story, acceptance criteria, and any existing "Implementation Plan" section. Ensure `.yaawn/plans/` exists (`mkdir -p .yaawn/plans`), then check for a previous session (see "Resume" below). If no decision log exists, create `.yaawn/plans/yaawn-<issue>-decisions.md` with a `# Decisions: #<issue> — <title>` heading and empty `## Split` and `## Facts (reconnaissance)` sections, in that order. Never recreate or overwrite an existing log.

If the issue already has an "Implementation Plan" section, tell the user a plan exists and summarize it in one or two lines. The grill in step 4 will reconsider it — challenge each existing step against the current codebase and domain model, and refine it rather than starting from scratch. Do not silently discard the existing plan. If the user wants to start fresh instead, they must say so explicitly.

Gotchas:

- If `gh` is not authenticated, stop and report — do not try to work around it.

### Resume

Check which files a previous session left behind in `.yaawn/plans/`:

- **Neither the log nor the plan file:** fresh start. Continue with step 2.
- **Only the decision log:** a previous session was interrupted before writing the plan. Read the log, tell the user in a few lines which decisions are already recorded, and resume:
  - Step 2: skip it if `## Split` has an entry. If that entry is `accepted`, tell the user the issue was already split into the listed new issues and stop.
  - Step 3: launch only the subagents whose brief is missing or incomplete (no end marker).
  - Step 4: continue the grill from the log. Do not re-ask anything the log already resolves, including `n/a` entries.
- **Both, and the plan file is newer than the log** (`test .yaawn/plans/yaawn-<issue>-plan.md -nt .yaawn/plans/yaawn-<issue>-decisions.md`): a previous session wrote the plan. Ask **one** question: review the existing plan (go to step 8), continue grilling (resume as above, then rewrite the plan), or start fresh (delete both files and start at step 2).
- **Both, and the log is newer:** the session was interrupted after the plan was written but while the log was still being changed, for example during the review or a later change request. Resume as for "only the decision log"; step 7 rewrites the plan.
- **Only the plan file:** there is no log to resume from. Tell the user and start fresh; step 7 overwrites the plan file.

When resuming, check whether the logged facts are stale: run `git log --oneline -- <paths>` on the files named in `## Facts (reconnaissance)` and look for commits newer than the log (`stat` the log's modification time). If any exist, re-read those files and append corrections under `## Decisions` (add the heading at the end of the log if missing), marked `(re-verified)`.

## 2. Check for a split

Assess the story before any planning work. Delegate the **assessment only** to a read-only subagent, so the SPIDER walk-through stays out of this session's transcript. Give it the issue number and this task:

> Read issue #<issue> with `gh issue view`. Follow `/yaawn-split-story` steps 1–6 (understand, assess, SPIDER, validate, order, present). Do not ask the user, create issues, or post comments. If persona, goal, benefit, or acceptance criteria are missing, say which. Return either `no split: <one-line reason>` or the proposed slices in the step 6 format.

Then, in this session:

- **No split suggested:** continue with step 3.
- **Split suggested:** present the proposed slices and **ask the user** whether to split them into new issues that replace this one. Never split automatically and never create issues without approval.
  - User accepts: apply the split with `/yaawn-split-story` steps 7 and 8 — create the new issues, post the rationale comment, and close the original. The acceptance is the approval step 7 asks for; do not ask again. Then **discontinue the session** — do not continue with steps 3–9 on the original issue. Tell the user to start a **new session** for each new issue and run `/yaawn-create-plan` there. One session, one issue — never plan multiple issues in a single session. Each new issue loses its `To Be Refined` label when its own plan is saved.
  - User declines: continue with step 3.

Log the outcome under `## Split` as soon as it is known — `- none — <reason>`, `- declined — <reason>`, or `- accepted — new issues #<a>, #<b>, …`. A resumed session uses this entry to skip this step.

## 3. Reconnaissance

Launch two read-only exploration subagents **in parallel** — on resume, only the ones whose brief is missing or incomplete. Pass each the issue number — they read the issue with `gh issue view` themselves. Each appends its facts (at most ~40 lines — file paths and facts, no file dumps) to the decision log under its own heading, `### Domain` or `### Seam`, ending the brief with an end-marker line, `<!-- end Domain -->` or `<!-- end Seam -->`, and returns one line. Both write to the same file at the same time, so they must append through the shell (`cat >> .yaawn/plans/yaawn-<issue>-decisions.md <<'EOF'`) and never rewrite the file with an edit tool.

A brief without its end marker was cut off by an interruption. It is incomplete: ignore it and use the newly appended brief instead.

- **Domain brief:** The bounded contexts this issue likely touches, the owning module for each, the public API each target domain exposes to other domains and what it offers, and any cross-domain access the change would need.
- **Seam brief:** The code paths that implement the behaviour this issue changes. Candidate seams (existing interfaces, injection tokens, facades, service methods) with file paths and the call sites each covers, plus the project's existing feature-flag mechanism — where flag keys are defined and how frontend, route, and backend code check them — and any flag checks near the seams.

In chat, report only the one-line summary each subagent returned.

The briefs inform the grill; they decide nothing. When a grill question needs more detail, do a targeted read in the main session.

## 4. Grill

Run a `/yaawn-grill-design` session on the issue's implementation design. It appends every decision to this skill's decision log (`.yaawn/plans/yaawn-<issue>-decisions.md`, under `## Decisions`, in the format defined in "Decision log" below). Follow that skill fully — question rounds, a recommended answer for each, code exploration over questions. Skip its scope check; step 2 already assessed the split. The topics in steps 5–6 are must-ask topics: never put them in a bulk round.

Keep each round tight: log every decision from a round before asking the next round. Do not re-litigate resolved questions — the log has them. When a question needs code exploration beyond a quick read, delegate it to an exploration subagent and log the findings.

Besides the issue's own open points, the session must resolve the topics in steps 5–6. Raise them as grill questions; do not decide them silently.

Do not draft the plan during the grill. The grill is done when every branch of the design tree is resolved. Override the grill skill's ending, which waits for the user to confirm before writing anything: here the plan file **is** the confirmation. In the same turn as the last grill answer — after logging it — write the plan file (step 7). Do not end your turn, do not ask the user to confirm, do not wait for a follow-up message. If the user says "done", "looks good", or similar, that is the signal to write the plan file now, not to stop. The same applies when a resumed session finds the frontier already empty: go straight to step 7.

### Decision log

The decision log at `.yaawn/plans/yaawn-<issue>-decisions.md` is the full source of truth (see "Token economy" above).

- `## Facts (reconnaissance)` holds both briefs (step 3).
- Before the first grill round, append a `## Decisions` heading at the end of the log if it is missing — it must come after both briefs.
- Append every resolved grill question immediately, before asking the next round — one line each under `## Decisions`: `- <topic>: <decision> — <reason>`. Decisions accepted in a bulk round are logged the same way, marked `(bulk)`.
- Also record the confirmed seam with its call sites, the flag key, and domain ownership per change under `## Decisions`.
- Log every checklist branch that does not apply as `- <topic>: n/a — <reason>`, so a resumed session does not raise it again.
- Record every open question with its owner under `## Open questions`.
- Never rewrite earlier entries. If a decision changes, append the new one and mark the old one `(superseded)`.

## 5. Domain boundaries

Start from the domain brief.

The plan must:

- Name the owning bounded context for every change.
- Route every cross-domain call through the target domain's public API. If that API lacks what is needed, plan the API extension as an explicit step.
- Keep domain logic in its domain — no business rules in shared code or in a different domain's module.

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

If the user argues the change needs no flag (e.g. pure refactor, docs, tooling), record that as a design decision instead of forcing one: a `Feature flag` row with the choice `none` and the reason. `/yaawn-implement-plan` accepts exactly this row as the reason a plan has no flag and branch by abstraction.

## 7. Write the plan

Read the decision log and build the plan from it — not from the conversation. Write it to `.yaawn/plans/yaawn-<issue>-plan.md` using this template. Its headings and order match the "Implementation Plan" section of the issue templates in `.github/ISSUE_TEMPLATE/`; `/yaawn-save-plan` copies each subsection into the issue by its heading, so keep the headings exactly. The "Human Readable" subsection is `/yaawn-save-plan`'s — leave it out.

```markdown
### Open Questions

| #   | Questions                                                        | Owner   | Answer |
| --- | ---------------------------------------------------------------- | ------- | ------ |
| 1   | Has feature flag `<flag-key>` been created in the flag provider? | @<user> |        |

### Design Decisions

| #   | Decision      | Choice                        | Rationale |
| --- | ------------- | ----------------------------- | --------- |
| 1   | Seam          | `<path>`                      |           |
| 2   | Feature flag  | `<flag-key>`                  |           |
| 3   | Domain access | `<domain>` public API for ... |           |

### Files to Change

- `<repo-relative path>`
- ...

### LLM Plan

1. **[<bounded context>]** <step> — `<file or module>`
2. ...

Follow-up (separate issue): remove old implementation and `<flag-key>`.

#### Definition of Done

<steps from .yaawn/yaawn-definition-of-done.md>
```

- Every open question is phrased as a question ending in `?` that the owner can answer — never a task or a statement.
- `### Files to Change`: a plain bullet list, one repo-relative path per line in backticks, listing every file the implementation will change — no prose, no `..`, no absolute paths. A later conflict check parses it to find files shared between issues.
- Escape a `|` inside a table cell as `\|`.
- `#### Definition of Done`: copy every step from `.yaawn/yaawn-definition-of-done.md` as a `- [ ]` line, keeping its wording and condition. Keep any step the issue's own `#### Definition of Done` adds on top (e.g. the bug template's regression test), and drop its "Check with Definition of Done" line — the copied steps replace it. If the file is missing or lists no steps, keep the issue's lines unchanged.

Verify the write before continuing: `test -f .yaawn/plans/yaawn-<issue>-plan.md` must succeed. The plan is not written until the file exists — a plan that exists only in chat is a failed session, because `/yaawn-save-plan` reads only the file. If the test fails, write the file again.

In chat, link the plan file and list the plan's steps one line each, plus the seam and the flag key. The user reviews the full plan in the file.

## 8. Review the plan

Review the plan in two parts, both in the main session — no exploration subagent. The plan is built from the decision log, whose entries were verified against the codebase when written; a subagent re-read would re-confirm old facts at the cost of a full round-trip and a longer transcript.

**Self-check** — a property of the text, checked against the decision log the plan was built from:

- [ ] Every open question is phrased as a question
- [ ] Every path mentioned in the `### LLM Plan` steps is listed in `### Files to Change`, and every entry there is repo-relative (no `..`, no absolute path)
- [ ] Every path, symbol, call site, and flag key named in the plan appears verbatim in the decision log (`## Facts (reconnaissance)` or `## Decisions`) — catches transcription drift; the claims themselves were verified against the codebase when logged

**Seam caller check** — the one claim worth re-checking in the codebase: the seam's "no other callers". A caller the plan misses would silently keep the old behaviour — it would neither block the executor nor fail a suite. Search the seam symbol across all tracked files and compare the hits with the call sites named in the plan:

```bash
git grep -n -w '<symbol>'
```

The defining file and pure re-exports (barrel or module index files) are not callers — ignore them. Every remaining hit must be a call site named in the plan.

Append accepted corrections to the decision log first, then apply them to the plan file — a plan file newer than the log marks the session as complete for a later resume. In chat, report them as a short list — do not re-present the whole plan. If a failure contradicts a grill decision, raise it with the user instead of overriding the decision. If everything passes, say so in one line.

**Do not run `/yaawn-save-plan` and do not edit the issue body.**

## 9. Hand off

`.yaawn/plans/yaawn-<issue>-plan.md` is now the reviewed plan. If the user asks for changes, grill them, log them, and update the plan file — then review again (step 8).

Before ending, check the handover artifact: `test -f .yaawn/plans/yaawn-<issue>-plan.md` must succeed. If it is missing, go back to step 7 and write it — never tell the user to run `/yaawn-save-plan` without the file on disk; `/yaawn-save-plan` stops with an error when the file is missing.

End by telling the user: start a new session and run `/yaawn-save-plan <issue>` once satisfied.
