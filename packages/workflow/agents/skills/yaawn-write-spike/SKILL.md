---
name: yaawn-write-spike
description: "Write a spike issue — one sharp question, why it blocks, timebox, and exit criteria — quality-check them, and save the issue with the spike template after approval. Invoked under the hood by /yaawn-refine when the work item is a spike. Use when: writing a spike, research or investigation before implementation, time-boxed question, refine a spike issue."
metadata:
  github-repo: https://github.com/markusfalk/yaawn
  author: markusfalk
---

# Spike Writing

Write a spike issue: a time-boxed investigation whose output is a decision, not code. A spike asks **one** sharp question that blocks other work. A human answers it — the overnight run never picks up a spike.

`/yaawn-refine` is the contact point: it routes spikes here and owns the session. Work in the product owner persona (`.yaawn/personas/yaawn-product-owner.md`).

## Hard Rule: No Code, Ever

The rules of `/yaawn-write-user-story` ("Hard Rule: No Code, Ever") apply unchanged. The issue body is words only: no code, no commands, no proposed solution. Never answer the question yourself — the spike exists because the answer is not known yet.

## Procedure

### 1. Draft the spike

Draft these four fields. They all go under the template's `## Question` section; `## Answer` stays empty for the human who answers the spike:

```markdown
## Question

<One question, ending in a question mark.>

**Why it blocks:** <Which work cannot start or be planned until this is answered.>

**Timebox:** <The maximum effort, e.g. "half a day" or "2 days".>

**Exit criteria:** <What the answer must contain to count as done — e.g. a recommendation with reasons, a yes/no with evidence.>
```

- **Question** — one question, answerable within the timebox. Several questions are several spikes.
- **Why it blocks** — name the blocked story, issue, or decision.
- **Timebox** — a fixed upper limit; when it runs out, the spike ends with what is known.
- **Exit criteria** — the form of the answer, not the answer itself.

For an existing issue, follow "Refining an existing issue" in [`.yaawn/yaawn-issue-writing.md`](../../../.yaawn/yaawn-issue-writing.md). Never touch `## Answer` if a human already filled it in.

### 2. Quality check

- [ ] Exactly one question, ending in a question mark
- [ ] Why it blocks names the blocked work
- [ ] Timebox is a fixed upper limit
- [ ] Exit criteria describe the form of the answer and are verifiable
- [ ] `## Answer` is empty (or keeps the human's existing answer)
- [ ] Contains zero code — no snippets, commands, or proposed solution

Revise until every check passes.

### 3. Approve and save

Load [`.yaawn/yaawn-issue-writing.md`](../../../.yaawn/yaawn-issue-writing.md) and follow its "Saving the issue" with the template `.github/ISSUE_TEMPLATE/yaawn-spike.md`, filling only `## Question`. Leave `## Answer` empty on a new issue and untouched once a human filled it in. The spike template has no `### Design Decisions` or `### Questions` table, so decisions and open questions passed by `/yaawn-refine` are not saved — present only the finished fields for approval. `Yaawn: To Be Refined` stays: a spike never moves down the pipeline, so when `/yaawn-refine` moves the state label after the save, the state-label script keeps a spike at `Yaawn: To Be Refined`.

After the save, the pipeline ends here: a human answers the spike. There is no handoff to `/yaawn-design` — tell the user so.
