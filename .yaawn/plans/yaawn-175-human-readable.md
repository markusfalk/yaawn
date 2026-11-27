#### What changes

Today the setup wizard runs inline in the terminal as a flat list of steps, so the Developer gets no sense of how far along they are. After this change the whole install — intro, mode choice, wizard, spinner, summary — runs full-screen in the terminal's alternate screen buffer (a separate full-screen mode that is left cleanly on exit). The screen has a breadcrumb bar on top that shows the three step groups, a help bar at the bottom, the owl pinned on the left, and the questions and answers in the content area on the right. The steps come in three groups — Coding agents, Team content, Overnight run — and every group opening says whether its answers are shared with the team or stay on this machine.

#### How the pieces fit together

The groups are plain config data: `wizard.json` gains a top-level `groups` array (each group's title, its shared-or-local line, and the ordered step ids) and the existing `sections` array is reordered into group order, so no rebuild is needed to edit them. On load the config is validated fail-closed — a duplicate group, an unknown or missing step id, or an unknown key rejects the file with exit 1 naming the file and field, so a step can never ship ungrouped. `buildWizard` then resolves each group's ids against the steps actually asked in this run and attaches the groups to the `Wizard`; a full-screen `Prompts` implementation sits behind the existing replaceable interface, so the wizard logic itself stays unchanged.

#### The flow of a setup

```mermaid
flowchart TD
  A[Installer starts] --> B{Terminal at least 80×24?}
  B -- no --> E[Exit 1: error names the minimum 80×24 and the current size, terminal left as it was]
  B -- yes --> C[Enter the full-screen shell]
  C --> D[Intro and mode choice as full-screen frames]
  D --> F[Group 1 of 3 — Coding agents]
  F --> G[Group 2 of 3 — Team content]
  G --> H[Group 3 of 3 — Overnight run]
  H --> I[Outro frame with the closing note]
  I --> J[Leave the full-screen shell, terminal back to normal]
  F -. ctrl+c or error .-> K[Owl shows its shocked pose, exit, terminal restored]
```

At every group change the content area shows `Group {index} of {total} — {group name}`, the group's shared-or-local line, and the list of the steps asked in this run; each step shows its own `Step {n} of {m} — {title}`. Because lists and counters derive from the asked steps, a step that is skipped in this project simply leaves the list and the count. The help bar at the bottom changes with the prompt kind: choice prompts get `↑/↓ navigate · space select · enter submit · ctrl+c cancel`, text inputs get `enter submit · ctrl+c cancel`. Every rendered string passes through sanitize() first.

#### Grouping as data, checked before anything runs

```mermaid
flowchart LR
  A["wizard.json: sections + groups array"] --> B{Every section id in exactly one group?}
  B -- no --> C[Fail closed: exit 1 naming file and field]
  B -- yes --> D[buildWizard resolves groups against the asked steps]
  D --> E[Wizard carries the groups; skipped steps drop out of lists and counters]
  E --> F[Full-screen Prompts render group openings and step counters]
```

#### When the terminal is too small or the Developer cancels

The minimum terminal size of 80 columns × 24 rows is checked at start and on every resize. Below the minimum the installer fails closed — an error naming the minimum and the current size, and the alternate screen restored cleanly, with no inline fallback. The alternate screen is restored on every exit path — ctrl+c, an error, or success — and the outro is the final frame before the terminal returns to normal. The owl stays pinned on the left with state poses only: happy while asking, shocked on cancel or error, in-love on success.

#### How it is verified

Frame-based tests at the renderer/prompts boundary drive the wizard against a fake 80×24 output stream and assert the rendered frames with ANSI stripped, plus fake keypress input for the prompts; config decode and validation get their own tests; the existing fake-Prompts wizard tests stay unchanged. The extended display, owl, prompts, and wizard test files cover all three groups and every criterion — breadcrumb states, help bar per prompt kind, group openings, step lists, per-group counters, skipped steps, the closing note, the min-size error, and the poses — and the whole package test suite stays green. A manual run in a scratch project remains the human smoke check outside the plan.
