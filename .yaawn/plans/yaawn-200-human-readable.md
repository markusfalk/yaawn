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
