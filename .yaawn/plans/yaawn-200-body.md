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

#### What changes

Before the review stage starts its reviewer sessions, it lists the changed files. Today that listing accepts only file names made of letters, digits, and `. _ @ + / -`. A Next.js route such as `app/(shell)/page.tsx` or `app/[locale]/page.tsx` makes the listing throw an error. The run swallows that error and reports "the review wrote no valid report", which hides the real reason. The plan does two things: it lets the listing accept `( ) [ ]`, and it makes every listing failure name its real reason.

#### Which names the review accepts

The check that decides which names are safe is `safePathPattern` in `review-diff.ts`. It gains `( ) [ ]` and nothing else. These four characters are safe in a prompt: they cannot end a backtick span, start a new prompt line, or look like a `<placeholder>`. The other guards stay: no leading `-`, and no empty, `.` or `..` path parts. The reviewer reads each file's change with `git diff <review-base> -- ':(literal)<file>'`. The single quotes stop the shell from reading the brackets. `:(literal)` stops git from treating them as a search pattern.

#### How a failed listing is reported

A name can still fall outside the set, for example one with a space. Then the listing throws a new error, `UnlistableFilesError`, which carries those names. The review stage catches it and records a blocker (the reason a lane stopped). There are two new kinds:

- `unlistable-files` shows up to 5 file names and says "rename them, then relaunch the lane".
- `review-listing-failed` covers any other listing error, such as a git failure. It shows the error message, cut to 150 characters, and says "fix the cause, then relaunch the lane".

The review row in the run's result gets a fixed "stopped: …" note instead of "no review report". This works at the start of the review, on resume, and in every later reviewer turn.

```mermaid
flowchart TD
  L["Review stage lists the changed files"] --> R{"Listing result"}
  R -->|"all names reviewable"| S["Reviewer sessions start"]
  R -->|"UnlistableFilesError"| U["Blocker unlistable-files: rename the files, relaunch"]
  R -->|"any other error"| F["Blocker review-listing-failed: fix the cause, relaunch"]
  U --> N["Review row gets a fixed stop note; metrics record the cause"]
  F --> N
```

#### Metrics

The metrics CLI keeps its own copy of the failure causes. Both new causes are added there with their messages. They count as caused inside the run, and no agent is blamed for them. An existing test keeps the two cause lists in line.

#### Verification

A test builds a small git repository with a committed `app/(shell)/page.tsx` and an untracked `app/[locale]/page.tsx`, and checks that both are listed. Further tests check accepted and rejected names, that both prompts carry the quoted `:(literal)` command, the 5-name limit and the 150-character cut, and both failure paths at the start of the review and in a later reviewer turn.

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |

### Design Decisions

| #   | Decision                   | Choice                                                                                                                                                                                                                                                         | Rationale                                                                                                                                                                                                       |
| --- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy           | Ship directly (no flag)                                                                                                                                                                                                                                        | No feature flag decision recorded in /yaawn-refine                                                                                                                                                              |
| 2   | Domain access              | Overnight run (`packages/workflow/agents/skills/yaawn-implement`) owns the charset, listing, prompts, blocker, causes and row notes; the metrics CLI (`packages/workflow/cli`) owns its mirror of the two new causes and their messages                         | No runtime call crosses the boundary; `cli/src/metrics/failure-causes.test.ts` keeps both cause lists in line                                                                                                   |
| 3   | Reviewable character set   | Widen `safePathPattern` by `( ) [ ]` only, to `[A-Za-z0-9._@+/()[\]-]`; keep the no-leading-`-` and no empty/`.`/`..` segment guards                                                                                                                            | Covers Next.js route groups `(shell)`, intercepting routes `(.)x`, and dynamic segments `[locale]`, `[...slug]`, `[[...slug]]`. These characters cannot close a backtick span, start a prompt line, or match a `<placeholder>`. Smallest change that meets the story |
| 4   | Reviewer's git diff        | Both review prompts phrase it as `git diff <review-base> -- ':(literal)<file>'`                                                                                                                                                                                 | Single quotes stop the shell from parsing `(` and globbing `[..]`; `:(literal)` stops git's pathspec glob; no reviewable character is a quote                                                                     |
| 5   | Names still outside the set | The review stage stops before any session starts; the To-unblock line names the reason and up to 5 files; every relaunch stops the same way until the file is renamed                                                                                          | The issue's expected behaviour; every changed file stays reviewed                                                                                                                                               |
| 6   | Other listing errors       | Any other failure of the change listing (git failure, unusable review base) names "the review could not list the change" plus the error message as one `plainText` field capped at 150 characters                                                               | The result always names the actual reason instead of "the review wrote no valid report"                                                                                                                        |
| 7   | Failure causes             | Two new listed cause ids: `unlistable-files` and `review-listing-failed`, both side `inside`, `agentTied: false`, added to the agents cause list and the CLI mirror with message keys                                                                              | The To-unblock line and the metrics line name the same cause; no agent caused either                                                                                                                            |
| 8   | Error and blocker shape    | `assertSafePaths` throws an exported `UnlistableFilesError` carrying the unsafe paths; the catch blocks of `startReview`, `resumeReview` and `reviewPerspective` record `{kind:'unlistable-files', files}` for it and `{kind:'review-listing-failed', message}` for any other error via `recordBlocker` | Reuses the existing blocker path; the first recorded blocker wins over the `stage-failed` fallback                                                                                                              |
| 9   | Wording and row notes      | To-unblock: "changed file names outside the reviewable character set: `<files>`" / "rename them, then relaunch the lane" and "the review could not list the change: `<message>`" / "fix the cause, then relaunch the lane". Review row: new fixed notes "stopped: changed file names the review cannot list" and "stopped: the review could not list the change" in place of `noReviewReport` on these paths | Row notes stay run-authored; the variable parts go only into the To-unblock line                                                                                                                                 |
| 10  | Display                    | File names go through `filesField` (`plainText`, at most 5 names) as the conflict and weakened-test blockers do; the message goes through `field()`                                                                                                               | Terminal- and markdown-safe; brackets, backticks and angle brackets are stripped from the display only, and the full names are in `git status`                                                                                              |

### Files to Change

- `packages/workflow/agents/skills/yaawn-implement/scripts/review-diff.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/review-diff.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/assets/review-prompt.md`
- `packages/workflow/agents/skills/yaawn-implement/assets/review-whole-prompt.md`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-specs.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/prompts.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/failure-causes.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/failure-causes.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/unblock.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/unblock.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/review-stage.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/stage-progress.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.ts`
- `packages/workflow/cli/src/metrics/failure-causes.ts`
- `packages/workflow/cli/src/metrics/failure-causes.test.ts`
- `packages/workflow/cli/src/config/messages.ts`
- `packages/workflow/config/wizard.json`

### LLM Plan

1. **[overnight run — review diff]** Vertical slice: widen `safePathPattern` to `/^[A-Za-z0-9._@+/()[\]-]+$/` and prove it at the public boundary `changedFiles(base)`. In `review-diff.test.ts`, a temp git repo with a committed change to `app/(shell)/page.tsx` and an untracked `app/[locale]/page.tsx` lists both files with their sizes. Get this test green before writing any other — `review-diff.ts`, `review-diff.test.ts`
2. **[overnight run — review diff]** Add `isSafePath` cases to `review-diff.test.ts`. Accepted: `app/(shell)/page.tsx`, `app/[locale]/page.tsx`, `app/[[...slug]]/page.tsx`, `app/(.)photo/page.tsx`. Rejected: a space, `$`, a backtick, a newline, `<x>`, a leading `-`, a `..` segment. Export `UnlistableFilesError` (a `files: readonly string[]` field and today's message). `assertSafePaths` throws it, and `changedFiles` throws it for an untracked `my file.ts` with that path in `files`. Update the safety comment above `isSafePath` to name the wider set and why `( ) [ ]` are safe — `review-diff.ts`, `review-diff.test.ts`
3. **[overnight run — prompts]** In both review prompts, replace the reviewer's command with `git diff <review-base> -- ':(literal)<file>'` (`review-prompt.md:33`, `review-whole-prompt.md:37`). Update the comments at `session-specs.ts:248-249` and `:329-331` to name the wider set. In `prompts.test.ts`, assert that the filled part prompt and the whole-change prompt carry the quoted `:(literal)` form — `assets/review-prompt.md`, `assets/review-whole-prompt.md`, `session-specs.ts`, `prompts.test.ts`
4. **[overnight run — failure causes]** Add `unlistable-files` (params `{ files: string }`) and `review-listing-failed` (params `{ message: string }`) to `FAILURE_CAUSES`, `UnblockParams` and `unblockTemplates`. Wording: cause "changed file names outside the reviewable character set: <files>" with hint "rename them, then relaunch the lane", and cause "the review could not list the change: <message>" with hint "fix the cause, then relaunch the lane". Use the existing `relaunchLane` text. Cover both in `failure-causes.test.ts` — `failure-causes.ts`, `failure-causes.test.ts`
5. **[overnight run — unblock]** Add the Blocker kinds `{ kind: 'unlistable-files'; files: readonly string[] }` and `{ kind: 'review-listing-failed'; message: string }`. Map them in `blockerCall`, passing files through `filesField` and the message through `field()`. In `unblock.test.ts`, prove each kind's cause id and To-unblock line, that at most 5 names show and the rest are counted ("and N more files"), and that a message longer than 150 characters is cut — `unblock.ts`, `unblock.test.ts`
6. **[overnight run — review stage]** Pass the lane's `SessionHandle` to `startReview` and `resumeReview`. In the catch blocks of `startReview`, `resumeReview` and `reviewPerspective`, record the blocker via `recordBlocker`: `unlistable-files` with the error's `files` for an `UnlistableFilesError`, and `review-listing-failed` with `errorMessage(error)` for any other error. Add `stopNotes.unlistableFiles` ("stopped: changed file names the review cannot list") and `stopNotes.changeNotListed` ("stopped: the review could not list the change"). In `LaneReviewSteps.findChange` and `LaneReviewSteps.review` (`target-run.ts`), pick the note from the kind of the blocker recorded in `handle.blockers` and keep `noReviewReport` for every other null. Correct the comment at `sessions.ts:255-256`: tail lines do not reach the lane's result. Next to the test at `target-run.test.ts:2714`, prove two paths. A listing that throws `UnlistableFilesError` sets the review row to the new note and the lane's To-unblock line to the `unlistable-files` text with the file names and records cause `unlistable-files`. Any other listing error gives `review-listing-failed` with its message. Cover both at the start of the review and in a later perspective turn — `review-stage.ts`, `stage-progress.ts`, `target-run.ts`, `target-run.test.ts`, `sessions.ts`
7. **[metrics CLI]** Mirror the two causes in `cli/src/metrics/failure-causes.ts` (`side: 'inside'`, `agentTied: false`). Add the message keys `metricsCauseUnlistableFiles` and `metricsCauseReviewListingFailed` to `cli/src/config/messages.ts` and their texts to `packages/workflow/config/wizard.json`. Extend `cli/src/metrics/failure-causes.test.ts` so both lists stay in line and both causes are counted as inside, not agent-tied — `cli/src/metrics/failure-causes.ts`, `cli/src/metrics/failure-causes.test.ts`, `cli/src/config/messages.ts`, `config/wizard.json`
