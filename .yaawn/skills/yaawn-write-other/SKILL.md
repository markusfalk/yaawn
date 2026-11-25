---
name: yaawn-write-other
description: "Write an other-change issue — work that matches none of story, refactor, spike, bug report, or prototype — with goal, why now, and done means; quality-check them, and save the issue with the other template after approval. Invoked under the hood by /yaawn-refine when the work item matches none of the other five types. Use when: writing an other change, work that is not a story, refactor, spike, bug, or prototype, chore, refine an other-change issue."
metadata:
  github-repo: https://github.com/markusfalk/yaawn
  author: markusfalk
---

# Other Change Writing

Write an other-change issue: work that matches none of the other five types — not a story (new user-visible behavior), not a refactor (an inside improvement users do not see), not a spike (an open question), not a bug report (a defect), not a prototype (a throwaway build to test an idea with customers). It has no persona, no "As a … I want … so that …", and no Given/When/Then criteria. It states what changes, why now, and what done means.

`/yaawn-refine` is the contact point: it routes other changes here and owns the session. Work in the product owner persona (`.yaawn/personas/yaawn-product-owner.md`) — the what and why, never the how.

## Hard Rule: No Code, Ever

The rules of `/yaawn-write-user-story` ("Hard Rule: No Code, Ever") apply unchanged. The issue body is words only: no code, no commands, no file names to change, no implementation steps. Implementation plans belong to `/yaawn-design`.

## Procedure

### 1. Draft the change

Draft these three fields. They all go under the template's `## Goal` section:

```markdown
## Goal

<One or two sentences: what changes, in plain words.>

**Why now:** <The trigger — what it unblocks or what it costs to wait, not a solution.>

**Done means:** <Observable conditions that show the change is done.>
```

- **Goal** — one change, stated as the outcome, not the technique.
- **Why now** — the concrete trigger: a deadline, a dependency, a recurring cost.
- **Done means** — verifiable by someone other than the author without reading the code plan.

For an existing issue, follow "Refining an existing issue" in [`.yaawn/yaawn-issue-writing.md`](../../../.yaawn/yaawn-issue-writing.md).

### 2. Quality check

- [ ] Goal is a single change, in plain language
- [ ] Why now names a concrete trigger
- [ ] Done means is observable and verifiable
- [ ] The work matches none of story, refactor, spike, bug report, or prototype
- [ ] Contains zero code — no snippets, commands, file names, or implementation steps
- [ ] Small enough for one sprint

Revise until every check passes.

### 3. Approve and save

Load [`.yaawn/yaawn-issue-writing.md`](../../../.yaawn/yaawn-issue-writing.md) and follow its "Saving the issue" with the template `.github/ISSUE_TEMPLATE/yaawn-other.md`, filling only `## Goal`, together with the decisions and open questions `/yaawn-refine` passes from the grill.
