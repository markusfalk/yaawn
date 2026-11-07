---
name: yaawn-write-prototype
description: "Write a prototype issue — the experiment's goal and success criteria, and what will be built to test it — quality-check them, and save the issue with the prototype template after approval. Invoked under the hood by /yaawn-prepare-plan when the work item is a prototype. Use when: writing a prototype, throwaway build to test a feature idea with customers, experiment before a full implementation, refine a prototype issue."
metadata:
  github-repo: https://github.com/markusfalk/yaawn
  author: markusfalk
---

# Prototype Writing

Write a prototype issue: a throwaway build of a feature idea, tested with customers to learn what works before committing to a full implementation. A prototype is **not** a story — it ships nothing. It runs on a `prototype/` branch that is never merged; once it is built, `/yaawn-extract-learnings` turns what was learned into a story.

A prototype is **not** a spike either: a spike answers a question by research, and its output is a decision, never code. A prototype answers its question by building something customers can try.

`/yaawn-prepare-plan` is the contact point: it routes prototypes here and owns the session. Work in the product owner persona (`.yaawn/personas/yaawn-product-owner.md`) — the what and why, never the how.

## Hard Rule: No Code, Ever

The rules of `/yaawn-write-user-story` ("Hard Rule: No Code, Ever") apply unchanged. The issue body is words only: no code, no commands, no file names to change, no implementation steps. Describe the experiment customers will try, not how it is built — implementation plans belong to `/yaawn-create-plan`.

## Procedure

### 1. Draft the prototype

Draft these two fields. The goal and success criteria go under the template's `## Goal` section; the experiment goes under `## What Will Be Built`:

```markdown
## Goal

<One or two sentences: what the experiment should teach us, in plain words.>

**Success criteria:** <Measurable signals that show the experiment worked — e.g. "4 of 5 test customers finish the flow without help".>

## What Will Be Built

<The experiment: what customers will see and do, who tries it, and how their reaction is observed. Only as much as the experiment needs.>
```

- **Goal** — one learning goal, stated as what we want to find out, not as a feature to ship.
- **Success criteria** — measurable and decided before the test, so the result cannot be argued afterwards.
- **What will be built** — the experiment from the customer's view: the thinnest build that runs the experiment — not the implementation, and not the full feature.

For an existing issue, follow "Refining an existing issue" in [`.yaawn/yaawn-issue-writing.md`](../../../.yaawn/yaawn-issue-writing.md).

### 2. Quality check

- [ ] Goal is a single experiment, in plain language
- [ ] Success criteria are measurable
- [ ] What will be built describes the experiment, not the implementation, and runs it
- [ ] The work is a prototype — built to learn — not a spike (research only) or a story (built to ship)
- [ ] Contains zero code — no snippets, commands, file names, or implementation steps

Revise until every check passes.

### 3. Approve and save

Load [`.yaawn/yaawn-issue-writing.md`](../../../.yaawn/yaawn-issue-writing.md) and follow its "Saving the issue" with the template `.github/ISSUE_TEMPLATE/yaawn-prototype.md`, filling only `## Goal` and `## What Will Be Built`, together with the decisions and open questions `/yaawn-prepare-plan` passes from the grill. Keep the `Yaawn: Prototype` label: `/yaawn-extract-learnings` accepts only issues that carry it.

After the save, the prototype goes through `/yaawn-create-plan` and `/yaawn-implement-plan` like other work. Instead of `/yaawn-verify-executed-plan`, `/yaawn-extract-learnings <issue>` ends it — the `prototype/` branch is never merged. Tell the user so.
