---
name: yaawn-write-bug-report
description: "Write a bug report — summary, steps to reproduce in words, current and expected behavior, and environment — quality-check them, and save the issue with the bug report template after approval. Invoked under the hood by /yaawn-prepare-plan when the work item is a bug. Use when: writing a bug report, defect, incorrect behavior, steps to reproduce, refine a bug issue."
metadata:
  github-repo: https://github.com/markusfalk/yaawn
  author: markusfalk
---

# Bug Report Writing

Write a bug report: a defect or incorrect behavior. A bug report describes **the problem, never a solution** — clearly enough that someone else can reproduce it.

`/yaawn-prepare-plan` is the contact point: it routes bugs here and owns the session. Work in the product owner persona (`.yaawn/personas/yaawn-product-owner.md`).

## Hard Rule: No Code, Ever

The rules of `/yaawn-write-user-story` ("Hard Rule: No Code, Ever") apply unchanged. The issue body is words only: no code, no fixes, no suspected file or line to change. Steps to reproduce are written as user actions in words — **never commands** (no shell lines, no scripts, no queries to paste and run).

## Procedure

### 1. Draft the bug report

Draft these fields into the template's existing sections:

| Field              | Template section                    | Write                                                                                  |
| ------------------ | ----------------------------------- | -------------------------------------------------------------------------------------- |
| Summary            | `## Summary`                        | One or two sentences: what goes wrong, for whom, in plain words.                       |
| Steps to reproduce | `## Steps to reproduce`             | A numbered list of user actions in words, from a known start state, ending at the bug. |
| Current behavior   | `## What is the current behavior?`  | What happens now — observable, specific.                                               |
| Expected behavior  | `## What is the expected behavior?` | What should happen instead — observable, not a fix.                                    |
| Environment        | `## Environment`                    | Fill the listed bullets that are known; leave unknown ones empty.                      |

Leave `## Relevant logs and/or screenshots` as the user provides it — never invent logs. If the user pastes logs, keep them as given text; never turn them into commands to run.

For an existing issue, follow "Refining an existing issue" in [`.yaawn/yaawn-issue-writing.md`](../../../.yaawn/yaawn-issue-writing.md).

### 2. Quality check

- [ ] Summary states one problem, never a solution
- [ ] Steps to reproduce are numbered user actions in words — no commands
- [ ] Current and expected behavior are both observable and differ
- [ ] Expected behavior describes behavior, not a fix
- [ ] Environment lists what is known
- [ ] Contains zero code — no snippets, commands, fixes, or file names

Revise until every check passes.

### 3. Approve and save

Load [`.yaawn/yaawn-issue-writing.md`](../../../.yaawn/yaawn-issue-writing.md) and follow its "Saving the issue" with the template `.github/ISSUE_TEMPLATE/yaawn-bug-report.md`, filling only the sections in the table above, together with the decisions and open questions `/yaawn-prepare-plan` passes from the grill.
