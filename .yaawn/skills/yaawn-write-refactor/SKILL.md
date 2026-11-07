---
name: yaawn-write-refactor
description: "Write a refactor issue — goal, why now, done means, and value type — quality-check them, and save the issue with the refactor template after approval. Invoked under the hood by /yaawn-prepare-plan when the work item is a refactor. Use when: writing a refactor issue, technical improvement without behavior change, refactor goal, refine a refactor issue."
metadata:
  github-repo: https://github.com/markusfalk/yaawn
  author: markusfalk
---

# Refactor Writing

Write a refactor issue: a change users do not see. A refactor is **not** a user story — it has no persona, no "As a … I want … so that …", and no Given/When/Then criteria. It states a goal, why it matters now, what done means, and the value it delivers.

`/yaawn-prepare-plan` is the contact point: it routes refactors here and owns the session. Work in the product owner persona (`.yaawn/personas/yaawn-product-owner.md`) — the what and why, never the how.

## Hard Rule: No Code, Ever

The rules of `/yaawn-write-user-story` ("Hard Rule: No Code, Ever") apply unchanged. The issue body is words only: no code, no commands, no file names to change, no implementation steps. Implementation plans belong to `/yaawn-create-plan`.

## Procedure

### 1. Draft the refactor

Draft these four fields. They all go under the template's `## Goal` section:

```markdown
## Goal

<One or two sentences: what improves inside the product, in plain words.>

**Why now:** <What it unblocks or what it costs to wait — the trigger, not a solution.>

**Done means:** <Observable conditions that show the goal is reached, and that user-visible behavior is unchanged.>

**Value type:** <Commercial | Efficiency | Market | Customer | Future> — <one-line reason>
```

- **Goal** — the outcome, not the technique ("checkout logic lives in one place", not "extract a service class").
- **Why now** — the concrete trigger: an upcoming feature it unblocks, a recurring defect, slow change cycles.
- **Done means** — verifiable by a reviewer without reading the code plan; always include "no behavior change for users".
- **Value type** — pick one from the [five types of value](../yaawn-write-user-story/references/five-types-of-value.md); most refactors are Efficiency or Future. A refactor with no value type does not belong on the backlog.

For an existing issue, follow "Refining an existing issue" in [`.yaawn/yaawn-issue-writing.md`](../../../.yaawn/yaawn-issue-writing.md).

### 2. Quality check

- [ ] Goal is a single outcome, in plain language
- [ ] Why now names a concrete trigger
- [ ] Done means is verifiable and states that user-visible behavior is unchanged
- [ ] Value type is one of the five types, with a reason
- [ ] Contains zero code — no snippets, commands, file names, or implementation steps
- [ ] Small enough for one sprint

Revise until every check passes.

### 3. Approve and save

Load [`.yaawn/yaawn-issue-writing.md`](../../../.yaawn/yaawn-issue-writing.md) and follow its "Saving the issue" with the template `.github/ISSUE_TEMPLATE/yaawn-refactor.md`, filling only `## Goal`, together with the decisions and open questions `/yaawn-prepare-plan` passes from the grill.
