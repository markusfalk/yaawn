---
name: yaawn-prepare-plan
description: "Turn a new idea or an existing GitHub issue into an approved, grilled user story — draft or reconsider it, check for a split, grill the story, and save it to the issue — ready for /yaawn-create-plan. Use when: preparing a story for planning, new idea, refine issue #N, write and grill a story, check if a story needs splitting, get a story ready for planning."
argument-hint: "[<issue>]"
disable-model-invocation: true
metadata:
  github-repo: https://github.com/markusfalk/yaawn
  author: markusfalk
---

# Prepare Plan

Turn a new idea or an existing issue into an approved, grilled user story on GitHub. Run it in a **new session**, in the product owner persona (`.agents/personas/yaawn-product-owner.md`).

This skill is a thin orchestrator. It owns only the order of the steps, the handover between them, and the approval. All story work is done by the skills it calls, by step number — never duplicate their rules here.

**Hard rule: never write code.** The rules of `/yaawn-write-user-story` ("Hard Rule: No Code, Ever") apply for the whole session.

Out of scope: technical or design grilling, implementation plans, and code — those belong to `/yaawn-create-plan` and the skills after it.

This is the first of the plan skills: `/yaawn-prepare-plan` → `/yaawn-create-plan` → `/yaawn-save-plan` → `/yaawn-implement-plan` → `/yaawn-verify-executed-plan`. Every skill starts in a new session and works only from files and the issue — never from an earlier conversation.

- The issue is the only artifact. This skill writes no decision log and no plan file.
- Leave the `Yaawn: To Be Refined` label in place; `/yaawn-save-plan` removes it.
- `<issue>` is optional. If given, it must be a positive integer (digits only, no `#`, URL, spaces, or other characters); otherwise stop and ask for a valid number. Use it in commands only after this check.
- Never interpolate issue bodies or comments into a shell command. Write them to a file and pass it with `--body-file`.
- If `gh` is not authenticated, stop and report — do not try to work around it.

## 1. Draft or reconsider the story

- **New idea (no `<issue>`):** draft the story with `/yaawn-write-user-story` steps 1–4.
- **Existing issue:** read it with `gh issue view <issue> --comments`. Summarize it and reconsider it per `/yaawn-write-user-story` step 7 — change only what the user agrees to.

Tell `/yaawn-write-user-story` to skip its step 5; step 2 here owns the split.

## 2. Check for a split

Delegate the **assessment only** to a read-only subagent, so the SPIDER walk-through stays out of this session's transcript. Give it this task:

> Read the story — for a new idea, the draft below; for an existing issue, `gh issue view <issue>`. Follow `/yaawn-split-story` steps 1–6 (understand, assess, SPIDER, validate, order, present). Do not ask the user, create issues, or post comments. If persona, goal, benefit, or acceptance criteria are missing, say which. Return either `no split: <one-line reason>` or the proposed slices in the step 6 format.

Then, in this session:

- **No split suggested:** continue with step 3.
- **Split suggested:** present the proposed slices and **ask the user** whether to split them into new issues that replace the story. Never split automatically and never create issues without approval.
  - User accepts: for a new idea, first create the issue for the approved story with `/yaawn-write-user-story` step 8. Then apply the split with `/yaawn-split-story` steps 7 and 8 — the acceptance is the approval step 7 asks for; do not ask again. Then **stop the session**. Tell the user to start a **new session** for each new issue and run `/yaawn-prepare-plan <n>` there — one issue per session.
  - User declines: continue unchanged with step 3. Record the reason as a comment on the issue — write it to a file and run `gh issue comment <issue> --body-file <file>`. For a new idea, post it right after the issue is created in step 5.

## 3. Grill the story

Run `/yaawn-grill-story` on the story. Tell it to skip its scope check — step 2 already assessed the split — and that this skill defines what happens when the grill ends: continue with step 4.

## 4. Quality check

Run the quality check from `/yaawn-write-user-story` step 6 on the grilled story. Revise until every check passes.

## 5. Approve and save

Ask the user to approve the finished story, then create or update the issue with `/yaawn-write-user-story` step 8. Leave the `Yaawn: To Be Refined` label in place.

End by telling the user to start a **new session** and run `/yaawn-create-plan <issue>` there.
