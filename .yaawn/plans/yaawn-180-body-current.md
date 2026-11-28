<!-- Who and Why. Talk about this during Refinement. -->

As a Maintainer, I want GitHub Copilot support completely removed from yaawn, so that yaawn only offers and advertises the coding agents it actively maintains and nobody is misled into expecting a supported Copilot integration.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** a developer sets up yaawn in a project
  - [ ] **When** they choose which coding agents to use
    - [ ] **then** GitHub Copilot is not offered
  - [ ] **When** no agent is detected and none was saved
    - [ ] **then** the setup asks which agent to use instead of defaulting to one
- [ ] **Given** a developer passes an unsupported agent name (such as copilot) via the installer's agent option
  - [ ] **When** the name is not a supported agent
    - [ ] **then** the installer exits with the same error as for any unknown agent and names the supported agents
- [ ] **Given** a developer reads the installer's help text
  - [ ] **When** they look for the supported agents
    - [ ] **then** GitHub Copilot is not listed
- [ ] **Given** a maintainer configures the overnight run stages
  - [ ] **When** they pick the agent for a stage
    - [ ] **then** GitHub Copilot is not selectable
- [ ] **Given** a developer uses yaawn's skills and instructions with a supported agent
  - [ ] **When** they read them
    - [ ] **then** none of them mention GitHub Copilot
- [ ] **Given** a visitor reads the project's website or README
  - [ ] **When** they look for the list of supported agents
    - [ ] **then** Copilot is not presented as supported
  - [ ] **When** they read the setup prerequisites
    - [ ] **then** no GitHub Copilot CLI setup is listed
  - [ ] **When** they read the roadmap
    - [ ] **then** the "Drop support for Github Copilot" item is gone
- [ ] **Given** the shipped default model and thinking-effort settings
  - [ ] **When** they are inspected
    - [ ] **then** no defaults remain for GitHub Copilot

## Screenshots, Mockups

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
| 1 | Persona | Maintainer | Serves the maintainer role's goal of developing and improving the yaawn workflow project |
| 2 | Split | No split | Removing one agent is a single coherent change; slices would be artificial (product owner declined the split) |
| 3 | Problem and approach | Misleading advertised support; hard cut | Copilot is advertised as supported but not actively maintained; pre-1.0 hard cut chosen over a deprecation release or unsupported-but-selectable |
| 4 | Scope | All user-facing surfaces except history | Installer agent picker, agent option and help, agent links, overnight-stage agents, shipped model/effort defaults, skill and instruction text, README, website (supported-agents copy, prerequisites, roadmap); research docs, changelog and ADRs keep their mentions |
| 5 | Existing installs | No special handling | No migration owed pre-1.0 (ADR yaawn-0003) |
| 6 | Saved overnight settings | Cannot name Copilot alone | Settings and agent links are always updated together, so a settings-only Copilot entry cannot arise; no fallback behavior needed |
| 7 | Unsupported agent option | Same error as any unknown agent | Passing copilot via the agent option exits with the unknown-agent error naming the supported agents |
| 8 | Picker default | No default — ask | When no agent is detected and none was saved, the setup asks instead of defaulting |
| 9 | Drawback | Silent in-product cut | One line in the release changelog names the removal; no in-product warning |
| 10 | Rollout flag | flag: no | Pre-1.0 hard cut per ADR 0003; a toggle would be throwaway code |
| 11 | Value type | Market | Yaawn openly supports only the agents it stands behind |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->
