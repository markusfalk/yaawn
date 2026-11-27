<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want to know at every point of the setup how far along I am and whether my answers are shared with my team or stay on my machine, so that I set up without losing my way and nobody is surprised by answers that did not come with the project.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** the Developer runs the setup wizard
  - [ ] **When** the wizard walks through its steps
    - [ ] **then** the steps come in three groups, in this order: Coding agents, Team content, Overnight run
    - [ ] **then** Coding agents holds the Coding Agents step
    - [ ] **then** Team content holds Definition of Done, Verification Commands, User Roles, GitHub Projects, and Languages, in this order
    - [ ] **then** Overnight run holds Overnight Stages, Review perspectives, Review cycles, and Pull Request After Verification, in this order
  - [ ] **When** a group opens
    - [ ] **then** the wizard shows the group's name and which of the three groups it is
    - [ ] **then** the wizard lists the names of the steps it will ask in this group
  - [ ] **When** the Coding agents group opens
    - [ ] **then** the wizard says that the choice of agents stays on this machine and is git-ignored
    - [ ] **then** the wizard says that the agent links created for the chosen agents are shared with the team and meant to be committed
    - [ ] **then** it shows its list of steps and its step counter like every other group, although it holds a single step
  - [ ] **When** the Team content group opens
    - [ ] **then** the wizard says that this group's answers are shared with the team and meant to be committed
  - [ ] **When** the Overnight run group opens
    - [ ] **then** the wizard says that this group's answers stay on this machine and are git-ignored
  - [ ] **When** the wizard asks a step
    - [ ] **then** it shows which step of its group this is and how many steps the group has
    - [ ] **then** the step's question, choices, and presets are the same as before the steps were grouped
- [ ] **Given** a step is not asked in the Developer's project
  - [ ] **When** the Developer goes through that step's group
    - [ ] **then** the group's list of steps leaves that step out
    - [ ] **then** the step counter counts only the steps the Developer is asked
- [ ] **Given** the Developer has answered the last step of the setup wizard
  - [ ] **When** the wizard shows its closing message
    - [ ] **then** it says that the choice of coding agents and the Overnight run answers stay on this machine and are not shared
    - [ ] **then** it says that each teammate sets them on their own machine
- [ ] **Given** a teammate runs the setup wizard in a project that is already set up
  - [ ] **When** the teammate goes through the wizard
    - [ ] **then** the teammate sees the same three groups, group openings, step counters, and closing message as in a first setup


- [ ] **Given** the Developer runs the setup wizard in a terminal of at least 80×24
  - [ ] **When** the installer starts
    - [ ] **then** it runs full-screen: a breadcrumb bar at the top, a help bar at the bottom, the owl pinned on the left, and the questions and answers to its right
    - [ ] **then** the breadcrumb shows the three groups — Coding agents, Team content, Overnight run — marking done groups and highlighting the current one
  - [ ] **When** the terminal is smaller than 80×24, at start or after a resize
    - [ ] **then** the installer exits with an error naming the minimum 80×24 and the current size, and leaves the terminal as it was
  - [ ] **When** a prompt offers choices
    - [ ] **then** the help bar shows "↑/↓ navigate · space select · enter submit · ctrl+c cancel"
  - [ ] **When** a prompt is a text input
    - [ ] **then** the help bar shows "enter submit · ctrl+c cancel"
  - [ ] **When** the wizard finishes or is cancelled
    - [ ] **then** the owl shows its final pose — in-love on success, shocked on cancel — and the terminal returns to normal

## Screenshots, Mockups

Full-screen layout (minimum terminal 80×24). Top bar: breadcrumb with the three groups — done marked `◇`, current highlighted `●`, upcoming dim `○`. Bottom bar: context-sensitive keyboard help. Left panel: the owl, pinned and animating. Right: group openings, step headings and prompts.

Frame 1 — first group, choice prompt:

```txt
yaawn · @yaawn/workflow v0.12.1    ◇ Coding agents › ○ Team content › ○ Overnight run
────────────────────────────────────────────────────────────────────────────────
 ,___,
 (^,^)
 (   )       ◇  Group 1 of 3 — Coding agents
 -"-"-      │  Your choice of agents stays on this machine and is git-ignored. The
            │  agent links created for the chosen agents are shared with the team and
            │  meant to be committed.
            │  Steps in this group:
            │    Coding Agents
            │
            │  ◇  Step 1 of 1 — Coding Agents
            │  What coding agents does your team use in this project? yaawn is
            │  linked for each one you check.
            │
            │  ◆  Coding Agents
            │    ◼ GitHub Copilot
            │    ◻ Claude Code
            │    ◻ Mistral Vibe
            │    ◻ OpenAI Codex
────────────────────────────────────────────────────────────────────────────────
↑/↓ navigate · space select · enter submit · ctrl+c cancel
```

Frame 2 — second group current in the breadcrumb, text input (help bar shortens):

```txt
yaawn · @yaawn/workflow v0.12.1    ◇ Coding agents › ● Team content › ○ Overnight run
────────────────────────────────────────────────────────────────────────────────
 ,___,
 (^,^)
 (   )       ◇  Step 1 of 5 — Definition of Done
 -"-"-      │  What tasks must be completed by the developer for work to be
            │  considered done?
            │
            │  ◆  Definition of Done
            │    > ship it tested▮
────────────────────────────────────────────────────────────────────────────────
enter submit · ctrl+c cancel
```

Frame 3 — outro, final frame before the terminal returns to normal:

```txt
yaawn · @yaawn/workflow v0.12.1    ◇ Coding agents › ◇ Team content › ◇ Overnight run
────────────────────────────────────────────────────────────────────────────────
 ,___,
 (♥,♥)
 (   )
 -"-"-      └  All set — yaawn is installed.
              Next steps:
                1. Review .yaawn/yaawn-definition-of-done.md, .yaawn/yaawn-verification-commands.md and .yaawn/roles/
                2. Commit .yaawn/, .github/ and the agent links listed above — they're meant to be tracked
                3. Start your first work item: /yaawn-refine
              The choice of coding agents and the overnight run answers stay on
              this machine and are not shared; each teammate sets them on their own
              machine.
────────────────────────────────────────────────────────────────────────────────
enter exit
```

Terminal too small (at start or after a resize) — the installer fails closed and leaves the terminal as it was:

```txt
$ npx @yaawn/workflow        # in a 60×20 terminal
Error: terminal too small — the yaawn setup needs at least 80×24, this terminal is 60×20.
```

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | Can a single wizard step be left out today, and in which projects? | /yaawn-grill-design |  |
| 2 | How does a wizard step added later get its group, so step list and counter stay true? | /yaawn-grill-design |  |
| 3 | What are the exact words of the group openings, the shared-or-local lines, and the closing note? | /yaawn-grill-design |  |
| 4 | What happens to this story if #174 renames, drops, or adds wizard steps before it is finished? | Product Owner |  |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Persona | Developer | the role that runs the setup wizard, as in #174; a clear setup serves working with an agent without compromise in quality |
| 2 | Problem | The flat wizard gives no orientation and never says that some answers stay on the machine | hit by the product owner and by another user; #174 grows the wizard to ten steps |
| 3 | Local settings | The overnight choices stay per machine; the wizard only says so | each Developer has their own agents and subscriptions |
| 4 | Audience | The Developer at first setup and a joining teammate see the same wizard; no shortcut for joiners | the group openings tell the teammate which answers are theirs to give |
| 5 | Alternative | Steps reordered into groups instead of notes on today's order | only regrouping fixes both pains at once; notes leave shared and local steps mixed |
| 6 | Groups | Three groups with topic names: Coding agents, Team content, Overnight run | the shared-or-local line already says who owns the answers, so a name like "Your agents" does not clash with shared agent links |
| 7 | Coding agents group | Its own group that says both: the choice stays on this machine, the agent links it creates are shared | a teammate must choose agents again after cloning; hiding that repeats the surprise |
| 8 | #174 dependency | This story waits for #174 and groups all ten steps; it is blocked by #174 | one regrouping instead of two |
| 9 | #174 steps | Review perspectives and Review cycles belong to the Overnight run group | #174 describes them as the Developer's settings for the overnight run's cost |
| 10 | Overnight run order | Overnight Stages, Review perspectives, Review cycles, Pull Request After Verification | the order things happen in the overnight run, the pull request last |
| 11 | Group opening | Group name and position, a shared-or-local line, and the list of the group's steps; every step shows a counter within its group | answers where the Developer is and how much is left |
| 12 | Skipped steps | Step list and counter cover only the steps asked in this run | the count never jumps or ends early |
| 13 | One-step group | The Coding agents group opens and counts like every other group | one rule for all groups |
| 14 | Empty group | No criterion | every group always has at least one step that is asked |
| 15 | Wording | Plain words plus the git term | unmistakable for a Developer |
| 16 | Closing message | It names the choice of coding agents and the Overnight run answers as staying on this machine and says each teammate sets their own; no what-to-commit list | it is the last thing read; unclear what to commit is not a real pain |
| 17 | Out of scope | The questions inside the steps, where answers land, how the Developer moves through the wizard, and the order inside Team content stay as today | the story changes only order and orientation |
| 18 | Story text | States the need — knowing how far along and whether answers are shared — not the solution | groups are one answer to the need and live in the acceptance criteria |
| 19 | Upkeep | Every future wizard step sits in exactly one group, and step lists, counters, and shared-or-local lines are kept true | accepted: orientation pays off again with every new step |
| 20 | Value type | Customer | makes yaawn easier to use for the people already using it |
| 21 | Rollout flag | flag: no | the change only reorders the steps and adds labels; no answer or stored setting changes, so there is nothing risky to switch off |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->
