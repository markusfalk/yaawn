## Goal

The website always matches the released package: website updates are tied to the package's release workflow, and the website shows the latest released version — so the docs never drift from what is published.

**Why now:** Releases are happening now (v0.3.0 and v0.3.1 went out recently), and the website deploys independently of them — nothing forces the docs to match a release. Visitors cannot tell which version the docs describe, so the website can silently misrepresent the released package.

**Done means:**
- A package release updates and deploys the website as part of that release — checkable from the release run itself.
- The live website shows the latest published version of the package — checkable against the version on npm.
- The published package is unchanged: what developers install and run behaves exactly as before.

**Value type:** Market — the website shows the current version, so visitors can trust that the docs describe the released package.

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Open Questions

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

<!-- The plan is written here by /yaawn-save-plan. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->
