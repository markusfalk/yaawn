### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | Can a single wizard step be left out today, and in which projects? | /yaawn-grill-design | Yes — a text-list step (Definition of Done, Verification Commands) whose file exists neither in the project nor in the package seed, the User Roles step without its roles dir mapping, and Languages when no language options are detected; groups are computed over the asked steps, so a skipped step leaves its group's list and counter |
| 2   | How does a wizard step added later get its group, so step list and counter stay true? | /yaawn-grill-design | Fail closed on load: wizard.json is rejected with exit 1 naming file and field unless every section id appears in exactly one group; lists and counters derive from the asked sections, so they stay true automatically |
| 3   | What are the exact words of the group openings, the shared-or-local lines, and the closing note? | /yaawn-grill-design | Approved: Coding agents line "Your choice of agents stays on this machine and is git-ignored. The agent links created for the chosen agents are shared with the team and meant to be committed."; Team content line "The answers in this group are shared with the team and meant to be committed."; Overnight run line "The answers in this group stay on this machine and are git-ignored."; group opening frame "Group {index} of {total} — {name}" then the line then "Steps in this group:" plus the asked step titles; closing note appended to the outro: "The choice of coding agents and the overnight run answers stay on this machine and are not shared; each teammate sets them on their own machine." |
| 4   | What happens to this story if #174 renames, drops, or adds wizard steps before it is finished? | Product Owner | |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Rollout strategy | Ship directly (no flag) | the recorded Rollout flag row is `flag: no` — the change only reorders the steps and adds labels; no answer or stored setting changes, so there is nothing risky to switch off |
| 2   | Domain access | installer domain (`packages/workflow`) owns every change; existing public APIs (Config load, buildWizard/runWizard) reused, no cross-domain call | wizard.json and the wizard modules are read by no code outside packages/workflow; caller signatures unchanged, Wizard only gains a readonly groups field |
| 3   | Groups data | a top-level `groups` array in `packages/workflow/config/wizard.json` (id, title, shared-or-local line, ordered section ids); the `sections` array is physically reordered into group order | installer behavior is config data per ADR yaawn-0002, editable without rebuild; reordering keeps buildWizard's "config order" contract |
| 4   | Asking order | Coding agents; then Team content (Definition of Done, Verification Commands, User Roles, GitHub Projects, Languages); then Overnight run (Overnight Stages, Review perspectives, Review cycles, Pull Request After Verification) | the acceptance criteria's group and within-group order |
| 5   | Step counter | per-group only: `Step {n} of {m} — {title}` within the group; group opening shows `Group {index} of {total} — {group name}`; the old global n/total is dropped | the group opening already says which of the three groups it is; a step must show its position within its group |
| 6   | Group opening | on group change print `Group {index} of {total} — {group name}`, the group's shared-or-local line, then `Steps in this group:` with the titles of the steps asked in this run, one per line; the Coding agents group renders like every other group although it holds one step | answers where the Developer is and how much is left; one rule for all groups |
| 7   | Skipped steps | groups are computed over the asked sections (the built Wizard), so a skipped step leaves the group's step list and the counter | the count never jumps or ends early |
| 8   | Upkeep | strict fail-closed validation: duplicate group id, empty group, unknown section id, section id missing from all groups or in two groups, unknown group keys all reject wizard.json with exit 1 naming file and field | a future step cannot ship ungrouped; per ADR yaawn-0002 invalid config fails closed before anything is written |
| 9   | Wording | plain words plus the git term; the three shared-or-local lines and the closing note as answered in Questions #3; group texts inline in the groups array, frame texts in `messages` | unmistakable for a Developer; consistent with section title/description living inline |
| 10  | Closing message | the outro names the choice of coding agents and the Overnight run answers as staying on this machine and not shared, and says each teammate sets them on their own; no what-to-commit list | it is the last thing read; unclear what to commit is not a real pain |
| 11  | Local settings | the overnight choices stay per machine; the wizard only says so | each Developer has their own agents and subscriptions |
| 12  | Code shape | buildWizard resolves each group's section ids against the asked sections and attaches the groups to the Wizard; runWizard/PromptSession only renders (log.step/log.message through the existing Prompts seam), all group texts through sanitize() | grouping is testable at the buildWizard boundary; the runner stays dumb; no terminal-escape injection from config text |
| 13  | Verification | unit tests at existing public boundaries only — runWizard with a fake Prompts capturing printed lines, buildWizard/Wizard tests, config decode/validate tests; no e2e, no new dependencies; the manual scratch-project run per ADR yaawn-0004 stays outside the plan as the human smoke check | the existing prompts.test.ts pattern already drives runWizard and asserts output |
| 14  | Value type | Customer | makes yaawn easier to use for the people already using it (from issue) |

### Files to Change

- `packages/workflow/config/wizard.json`
- `packages/workflow/cli/src/config/wizard.ts`
- `packages/workflow/cli/src/config/messages.ts`
- `packages/workflow/cli/src/wizard/build.ts`
- `packages/workflow/cli/src/wizard/wizard.ts`
- `packages/workflow/cli/src/wizard/prompts.ts`
- `packages/workflow/cli/src/wizard/prompts.test.ts`
- `packages/workflow/cli/src/wizard/wizard.test.ts`
- `packages/workflow/cli/src/config/config.test.ts`
- `packages/workflow/cli/src/cli/run.test-harness.ts`
- `packages/workflow/cli/src/cli/run-install.test.ts`
- `packages/workflow/cli/src/cli/run.test.ts`

### LLM Plan

1. **[Vertical slice: grouped rendering end to end]** Add the `groups` array to the wizard config schema in `packages/workflow/cli/src/config/wizard.ts` (strict decode + validate), the groups data and the reordered `sections` in `packages/workflow/config/wizard.json`, buildWizard resolving groups against the asked sections onto `Wizard` (`packages/workflow/cli/src/wizard/build.ts`, `packages/workflow/cli/src/wizard/wizard.ts`), and runWizard printing the group opening and the per-group `Step {n} of {m} — {title}` counter (`packages/workflow/cli/src/wizard/prompts.ts`) — proven green by a single runWizard test with a fake Prompts asserting the first group opening and step counter before any further test is written
2. **[Group openings in full]** At every group change print `Group {index} of {total} — {group name}`, the group's shared-or-local line, and `Steps in this group:` with the titles of the asked steps in the group only (skipped steps stay out of list and counter); the single-step Coding agents group renders like every other group; every group text passes through sanitize() — covered by prompts tests
3. **[Fail-closed validation]** Reject on load with exit 1 naming file and field: duplicate group id, empty group section list, group referencing an unknown section id, section id missing from all groups or present in two, unknown keys on a group; add the new message keys (group frame, closing note) to MESSAGE_KEYS in `packages/workflow/cli/src/config/messages.ts` and to every messages fixture (`config.test.ts`, `run.test-harness.ts`) — covered by config tests
4. **[Closing note and help text]** Append the closing note to the `outro` message and rewrite `help` in `packages/workflow/config/wizard.json` to describe the three groups and their steps in the new order; update `run-install.test.ts` and `run.test.ts` — the closing message names the coding agents choice and the Overnight run answers as staying on this machine, each teammate setting their own
5. **[Full suite]** Extend `packages/workflow/cli/src/wizard/prompts.test.ts` and `packages/workflow/cli/src/wizard/wizard.test.ts` over all three groups, all criteria (group openings, step lists, per-group counters, skipped steps, closing note) and keep the whole package test suite green; the owl animation is untouched by this change and must still show in a run
