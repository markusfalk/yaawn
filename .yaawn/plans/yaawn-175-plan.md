### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | Can a single wizard step be left out today, and in which projects? | /yaawn-grill-design | Yes — a text-list step (Definition of Done, Verification Commands) whose file exists neither in the project nor in the package seed, the User Roles step without its roles dir mapping, and Languages when no language options are detected; groups are computed over the asked steps, so a skipped step leaves its group's list and counter |
| 2   | How does a wizard step added later get its group, so step list and counter stay true? | /yaawn-grill-design | Fail closed on load: wizard.json is rejected with exit 1 naming file and field unless every section id appears in exactly one group; lists and counters derive from the asked sections, so they stay true automatically |
| 3   | What are the exact words of the group openings, the shared-or-local lines, and the closing note? | /yaawn-grill-design | Approved: Coding agents line "Your choice of agents stays on this machine and is git-ignored. The agent links created for the chosen agents are shared with the team and meant to be committed."; Team content line "The answers in this group are shared with the team and meant to be committed."; Overnight run line "The answers in this group stay on this machine and are git-ignored."; group opening frame "Group {index} of {total} — {group name}" then the line then "Steps in this group:" plus the asked step titles; closing note appended to the outro: "The choice of coding agents and the overnight run answers stay on this machine and are not shared; each teammate sets them on their own machine." |
| 4   | What happens to this story if #174 renames, drops, or adds wizard steps before it is finished? | Product Owner | Fail closed until re-grouped — a renamed, dropped, or added step makes wizard.json invalid and the installer exits 1 naming the file and field until every section id sits in exactly one group again; step lists and counters stay true automatically because they derive from the asked steps |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Rollout strategy | Ship directly (no flag) | the recorded Rollout flag row is `flag: no` — the change only reorders the steps, adds labels and changes the rendering; no answer or stored setting changes, so there is nothing risky to switch off |
| 2   | Domain access | installer domain (`packages/workflow`) owns every change; existing public APIs (Config load, buildWizard/runWizard) reused, no cross-domain call | wizard.json and the wizard modules are read by no code outside packages/workflow; caller signatures unchanged, Wizard only gains a readonly groups field |
| 3   | Groups data | a top-level `groups` array in `packages/workflow/config/wizard.json` (id, title, shared-or-local line, ordered section ids); the `sections` array is physically reordered into group order | installer behavior is config data per ADR yaawn-0002, editable without rebuild; reordering keeps buildWizard's "config order" contract |
| 4   | Asking order | Coding agents; then Team content (Definition of Done, Verification Commands, User Roles, GitHub Projects, Languages); then Overnight run (Overnight Stages, Review perspectives, Review cycles, Pull Request After Verification) | the acceptance criteria's group and within-group order |
| 5   | Step counter | per-group only: `Step {n} of {m} — {title}` within the group; group opening shows `Group {index} of {total} — {group name}` | a step must show its position within its group; the group opening says which of the three groups it is |
| 6   | Group opening | on group change the content area shows `Group {index} of {total} — {group name}`, the group's shared-or-local line, then `Steps in this group:` with the titles of the steps asked in this run, one per line; the Coding agents group renders like every other group although it holds one step | answers where the Developer is and how much is left; one rule for all groups |
| 7   | Skipped steps | groups are computed over the asked sections (the built Wizard), so a skipped step leaves the group's step list and the counter | the count never jumps or ends early |
| 8   | Upkeep | strict fail-closed validation: duplicate group id, empty group, unknown section id, section id missing from all groups or in two groups, unknown group keys all reject wizard.json with exit 1 naming file and field | a future step cannot ship ungrouped; per ADR yaawn-0002 invalid config fails closed before anything is written |
| 9   | Wording | plain words plus the git term; the three shared-or-local lines and the closing note as answered in Questions #3; group texts inline in the groups array, frame texts in `messages` | unmistakable for a Developer; consistent with section title/description living inline |
| 10  | Closing message | the outro names the choice of coding agents and the Overnight run answers as staying on this machine and not shared, and says each teammate sets them on their own; no what-to-commit list | it is the last thing read; unclear what to commit is not a real pain |
| 11  | Local settings | the overnight choices stay per machine; the wizard only says so | each Developer has their own agents and subscriptions |
| 12  | Code shape | buildWizard resolves each group's section ids against the asked sections and attaches the groups to the Wizard; the full-screen shell renders them | grouping is testable at the buildWizard boundary; the wizard logic stays dumb and its fake-Prompts tests unchanged |
| 13  | Full-screen shell | the whole install flow (intro, mode choice, wizard, spinner, summary/outro) runs in the alternate screen buffer; metrics stays inline | one shell for one flow; metrics is a different command with its own picker |
| 14  | Layout | top bar = breadcrumb with the three groups only (done ◇, current highlighted, upcoming dim); bottom bar = context-sensitive help; left panel = the owl pinned and animating; right panel = content area (group openings, step headings, prompts) | orientation at a glance; the breadcrumb carries the group structure, the content area the steps |
| 15  | Help bar | choice prompts show `↑/↓ navigate · space select · enter submit · ctrl+c cancel`; text inputs show `enter submit · ctrl+c cancel` | keyboard usage explained where it applies |
| 16  | Minimum terminal size | 80 columns × 24 rows, checked at start and on every resize; below minimum the installer fails closed — error naming the minimum and the current size, alternate screen restored cleanly; no inline fallback | a too-small terminal gets a clear error instead of a broken screen |
| 17  | Owl panel | state poses only — happy while asking, shocked on cancel/error, in-love on success — pinned left; intro and outro render as full-screen frames, the outro being the final frame before the alternate screen exits | the owl stays the companion without per-group pose upkeep |
| 18  | Rendering | hand-rolled ANSI, zero new dependencies — alternate buffer + fixed regions, extending the owl's existing scroll-region/cursor/resize technique; the full-screen `Prompts` implementation sits behind the existing replaceable interface in `cli/src/wizard/prompts.ts` | OWASP A03: no new supply-chain surface; the `Prompts` seam keeps the wizard logic and its tests untouched |
| 19  | Verification | frame-based tests at the Renderer/Prompts boundary — fake 80×24 output stream, frames asserted with ANSI stripped (owl.test.ts recorder pattern) plus fake keypress input; config decode/validate tests; existing fake-Prompts wizard tests unchanged | proves the acceptance criteria at the module's public boundary; no e2e, no new dependencies |
| 20  | Scope | full-screen layout is folded into this story — the earlier "how the Developer moves through the wizard stays as today" decision is superseded by the product owner; the acceptance criteria gain the full-screen block | the breadcrumb serves the story's "how far along I am" need directly |
| 21  | Value type | Customer | makes yaawn easier to use for the people already using it (from issue) |

### Files to Change

- `packages/workflow/config/wizard.json`
- `packages/workflow/cli/src/config/wizard.ts`
- `packages/workflow/cli/src/config/messages.ts`
- `packages/workflow/cli/src/wizard/build.ts`
- `packages/workflow/cli/src/wizard/wizard.ts`
- `packages/workflow/cli/src/wizard/prompts.ts`
- `packages/workflow/cli/src/display/screen.ts`
- `packages/workflow/cli/src/display/renderer.ts`
- `packages/workflow/cli/src/display/owl.ts`
- `packages/workflow/cli/src/cli/run.ts`
- `packages/workflow/cli/src/cli/install.ts`
- `packages/workflow/cli/src/display/screen.test.ts`
- `packages/workflow/cli/src/display/owl.test.ts`
- `packages/workflow/cli/src/wizard/prompts.test.ts`
- `packages/workflow/cli/src/wizard/wizard.test.ts`
- `packages/workflow/cli/src/config/config.test.ts`
- `packages/workflow/cli/src/cli/run.test-harness.ts`
- `packages/workflow/cli/src/cli/run-install.test.ts`
- `packages/workflow/cli/src/cli/run.test.ts`

### LLM Plan

1. **[Vertical slice: full-screen shell with the grouped first frame]** New `packages/workflow/cli/src/display/screen.ts`: alternate screen buffer (1049h), minimum-size check 80×24 at start (fail closed, error naming minimum and current size, clean restore), top breadcrumb bar (three groups, current highlighted), bottom help bar, left owl panel, right content area; the `groups` array in the config schema (`packages/workflow/cli/src/config/wizard.ts`) and data (`packages/workflow/config/wizard.json`) with the reordered sections; buildWizard attaching groups to `Wizard` (`packages/workflow/cli/src/wizard/build.ts`, `wizard.ts`); a full-screen `Prompts` implementation behind the existing interface in `packages/workflow/cli/src/wizard/prompts.ts`, wired in `packages/workflow/cli/src/cli/run.ts` and `install.ts` — proven green by a single test driving runWizard against a fake 80×24 output stream and asserting the first frame with ANSI stripped: breadcrumb with Coding agents current, `Group 1 of 3` opening with its line and step list, `Step 1 of 1 — Coding Agents` heading and the first prompt
2. **[Group openings and counters in the content area]** At every group change render the group opening (name, `Group {index} of {total} — {group name}`, shared-or-local line, step list of asked steps only) and each step its `Step {n} of {m} — {title}` heading; skipped steps stay out of list and counter; every rendered string (breadcrumb, group texts, step titles, help bar) passes through sanitize(); fail-closed validation of the groups array (duplicate group id, empty group, unknown/duplicated/missing section id, unknown keys → exit 1 naming file and field) plus the new message keys in `MESSAGE_KEYS` and all fixtures (`config.test.ts`, `run.test-harness.ts`) — covered by frame-based tests and config tests
3. **[Prompts in the right panel]** select/checkbox/text rendering with cursor navigation and submission inside the content area, and the context-sensitive help bar (`↑/↓ navigate · space select · enter submit · ctrl+c cancel` for choices, `enter submit · ctrl+c cancel` for text inputs); intro, mode choice, spinner and summary/outro rendered as frames inside the shell; owl poses pinned left (happy while asking, shocked on cancel/error, in-love on success) — covered by frame tests with fake keypress input
4. **[Terminal size and exit paths]** Minimum-size check on start and on every resize — below 80×24 fail closed with the error naming minimum and current size and the alternate screen restored cleanly; the alternate screen is restored on every exit path (ctrl+c, errors, success); the outro frame carries the closing note and then the terminal returns to normal; `help` text in `wizard.json` updated to describe the three groups — covered by frame tests and run-install tests
5. **[Full suite]** Extend `packages/workflow/cli/src/display/screen.test.ts`, `owl.test.ts`, `prompts.test.ts` and `wizard.test.ts` over all three groups and all criteria (breadcrumb states, help bar per prompt kind, group openings, step lists, per-group counters, skipped steps, closing note, min-size error, poses) and keep the whole package test suite green; the manual scratch-project run per ADR yaawn-0004 stays outside the plan as the human smoke check
