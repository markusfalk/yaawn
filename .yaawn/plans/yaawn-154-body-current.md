## Goal

The overnight run, verification and the usage meter read the project's yaawn settings through one shared reader, so every setting means the same thing wherever it is read.

**Why now:** The workflow review of 2026-11-25 found five separate readers of the settings that had drifted apart: an empty model name was "not set" for the setup but a real model for the overnight run, one reader looked for a setting nobody writes any more, and only some readers refuse an oversized file. The first two were patched in the review. The cause remains: every new setting has to be taught to several readers, and nothing checks that they agree.

**Done means:**

- The overnight run, verification and the usage meter get their settings from the same reader, with the same limits on what it accepts.
- What each step does with a missing or unusable settings file stays as documented today.
- A test fails when the setup and the workflow steps no longer know the same setting names.
- No behavior change for users.

**Value type:** Future — each later setting is added once instead of several times, and the readers cannot drift apart again.

Source: workflow review of 2026-11-25, finding 14.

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
