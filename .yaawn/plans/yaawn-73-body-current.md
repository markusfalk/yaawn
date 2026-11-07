<!-- Who and Why. Talk about this during Refinement. -->

As an OSS maintainer, I want to release yaawn's installer as a single npm package without a Go toolchain or platform-specific binaries, so that I can ship updates with one command, the installer works on any platform with Node.js, and users get a simpler, linear setup experience.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

### Installer behavior

- [ ] **Given** I run the installer in my project
  - [ ] **When** the installer starts
    - [ ] **then** I see a branded intro with the yaawn name and version
    - [ ] **then** the installer works on any platform with Node.js — no platform-specific binaries needed
  - [ ] **When** I am asked to choose my coding agent
    - [ ] **then** I see a single-select prompt with Copilot, Claude Code, and Mistral Vibe options
    - [ ] **then** my previous choice is preselected, or Copilot by default
  - [ ] **When** I am asked for my definition of done items
    - [ ] **then** I can type items one at a time, with existing items shown
    - [ ] **then** duplicate items are rejected with a clear message
    - [ ] **then** submitting an empty item moves to the next step
  - [ ] **When** I am asked for verification commands
    - [ ] **then** same text-entry behavior as definition of done
  - [ ] **When** I am asked for user roles
    - [ ] **then** same text-entry behavior
  - [ ] **When** I am asked for GitHub project names
    - [ ] **then** same text-entry behavior
  - [ ] **When** I am asked which languages my project uses
    - [ ] **then** I see a multi-select with detected languages preselected
  - [ ] **When** the setup is complete
    - [ ] **then** the installer shows progress with a spinner while syncing files
    - [ ] **then** I see a summary of what was installed (synced files, added items, linked paths)
    - [ ] **then** I see an outro with next steps
- [ ] **Given** yaawn is already installed in my project
  - [ ] **When** I run the installer interactively
    - [ ] **then** I am asked whether to install/update or uninstall
- [ ] **Given** I run the installer with the uninstall option
  - [ ] **When** yaawn files are found
    - [ ] **then** I see the list of files to be removed
    - [ ] **then** I am asked to confirm, with "No" preselected
    - [ ] **then** after confirmation, files are removed and a summary is shown
- [ ] **Given** I press Ctrl+C during any prompt
  - [ ] **When** the prompt is cancelled
    - [ ] **then** the installer exits without writing any files
- [ ] **Given** I run the installer without a terminal (piped input/output)
  - [ ] **When** the installer starts
    - [ ] **then** the installer exits with an error message — there is no non-interactive mode

### Release process

- [ ] **Given** I want to release a new version of yaawn
  - [ ] **When** I bump the version and publish
    - [ ] **then** a single npm publish ships the installer for all platforms
    - [ ] **then** no Go toolchain is required to build or release
    - [ ] **then** no platform-specific packages are published

## Screenshots, Mockups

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
