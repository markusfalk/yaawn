Transferred from [meddevo/dytab#11410](https://github.com/meddevo/dytab/issues/11410).

## Summary

For a developer whose change touches files in folders with parentheses in their name, such as Next.js route groups like "(shell)" or "(public)", the yaawn overnight run fails the review stage before any review session starts. The result names no reason, so the developer cannot tell what to fix.

## Steps to reproduce

1. In a project that uses Next.js route groups, pick an issue whose change adds or edits at least one file inside a folder named in parentheses, for example "(shell)".
2. Start the yaawn overnight run for that issue.
3. Let the implement and summarize stages pass.
4. Watch the review stage start.

## What is the current behavior?

- Right after the review stage starts, the lane fails with "the review stage failed — fix the cause, then relaunch the lane".
- The review row in the result says "stopped: the review wrote no valid report". Its agent, time and token cells are empty, and no review files are written.
- The real reason (changed file names outside the allowed character set) never appears in the terminal, the lane result or the metrics.
- The run cannot get past this point: every relaunch fails the same way for as long as the change contains such a folder.

## What is the expected behavior?

- Files in folders with parentheses, such as Next.js route groups, are reviewed like any other changed file. The same applies to square brackets, such as Next.js dynamic segments like "[locale]".
- If the review stage really cannot start, the result names the actual reason and the affected files instead of saying that a review wrote no valid report.

## Relevant logs and/or screenshots

Seen on issue #11382, overnight run of 2026-12-04. 14 changed files sit in the route groups "(shell)", "(dashboard)" and "(public)".

## Environment

- System: yaawn overnight run (@yaawn/workflow 1.0.1), lane worktree, review agent claude / sonnet / high
- App-Version: @yaawn/workflow 1.0.1
- OS: macOS (Darwin 25.6)
- Browser:
- Browser-Version:
- Screen Resolution:

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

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

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->
