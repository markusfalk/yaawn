# Decisions: #175 — Setup wizard groups its steps and says which answers stay on the Developer's machine

## Decisions

- Persona: Developer — the role that runs the setup wizard, as in #174; a clear setup serves working with an agent without compromise in quality (from issue)
- Problem: The flat wizard gives no orientation and never says that some answers stay on the machine — hit by the product owner and by another user; #174 grows the wizard to ten steps (from issue)
- Local settings: The overnight choices stay per machine; the wizard only says so — each Developer has their own agents and subscriptions (from issue)
- Audience: The Developer at first setup and a joining teammate see the same wizard; no shortcut for joiners — the group openings tell the teammate which answers are theirs to give (from issue)
- Alternative: Steps reordered into groups instead of notes on today's order — only regrouping fixes both pains at once; notes leave shared and local steps mixed (from issue)
- Groups: Three groups with topic names: Coding agents, Team content, Overnight run — the shared-or-local line already says who owns the answers, so a name like "Your agents" does not clash with shared agent links (from issue)
- Coding agents group: Its own group that says both: the choice stays on this machine, the agent links it creates are shared — a teammate must choose agents again after cloning; hiding that repeats the surprise (from issue)
- #174 dependency: This story waits for #174 and groups all ten steps; it is blocked by #174 — one regrouping instead of two (from issue)
- #174 steps: Review perspectives and Review cycles belong to the Overnight run group — #174 describes them as the Developer's settings for the overnight run's cost (from issue)
- Overnight run order: Overnight Stages, Review perspectives, Review cycles, Pull Request After Verification — the order things happen in the overnight run, the pull request last (from issue)
- Group opening: Group name and position, a shared-or-local line, and the list of the group's steps; every step shows a counter within its group — answers where the Developer is and how much is left (from issue)
- Skipped steps: Step list and counter cover only the steps asked in this run — the count never jumps or ends early (from issue)
- One-step group: The Coding agents group opens and counts like every other group — one rule for all groups (from issue)
- Empty group: No criterion — every group always has at least one step that is asked (from issue)
- Wording: Plain words plus the git term — unmistakable for a Developer (from issue)
- Closing message: It names the choice of coding agents and the Overnight run answers as staying on this machine and says each teammate sets their own; no what-to-commit list — it is the last thing read; unclear what to commit is not a real pain (from issue)
- Out of scope: The questions inside the steps, where answers land, how the Developer moves through the wizard, and the order inside Team content stay as today — the story changes only order and orientation (from issue)
- Story text: States the need — knowing how far along and whether answers are shared — not the solution — groups are one answer to the need and live in the acceptance criteria (from issue)
- Upkeep: Every future wizard step sits in exactly one group, and step lists, counters, and shared-or-local lines are kept true — accepted: orientation pays off again with every new step (from issue)
- Value type: Customer — makes yaawn easier to use for the people already using it (from issue)
- Rollout flag: flag: no — the change only reorders the steps and adds labels; no answer or stored setting changes, so there is nothing risky to switch off (from issue)

## Questions

- Can a single wizard step be left out today, and in which projects? — owner: /yaawn-grill-design (from issue)
- How does a wizard step added later get its group, so step list and counter stay true? — owner: /yaawn-grill-design (from issue)
- What are the exact words of the group openings, the shared-or-local lines, and the closing note? — owner: /yaawn-grill-design (from issue)
- What happens to this story if #174 renames, drops, or adds wizard steps before it is finished? — owner: Product Owner (from issue)

## Decisions

- Installer config is data: wizard steps and every user-facing message live in packages/workflow/config/wizard.json, read at every start and strictly validated on load, failing closed with exit 1 on any unknown key or missing field — so group definitions, group-opening texts and the closing note belong in wizard.json and its schema in cli/src/config/wizard.ts — settled by yaawn-0002-installer-config-is-json-read-at-runtime.adr.md (from ADR)
- No config migration until 1.0.0: changing the wizard.json shape (adding groups) needs no backwards compatibility or migration; consumers re-run the installer — settled by yaawn-0003-no-backwards-compatibility-or-migration-until-1-0-0.adr.md (from ADR)
- Terminal input only from the interactive installer: every command requires a TTY and there is no headless path, so the grouped rendering exists only in the interactive wizard flow — settled by yaawn-0001-terminal-input-only-from-interactive-installer.adr.md (from ADR)
- Manual tests of an unmerged installer change link the package via a file: dependency in a scratch project and verify with readlink -f plus a --help diff — settled by yaawn-0004-manual-tests-link-via-file-dependency-in-a-scratch-project.adr.md (from ADR)

## Decisions

- Grouping data: a top-level `groups` array in packages/workflow/config/wizard.json — each group has an id, a title, and the ordered list of its section ids; the `sections` array stays as-is; strict validation enforces every section id appears in exactly one group — group definitions are installer config data per ADR yaawn-0002, editable without a rebuild
- Step counter: per-group only — each step heading shows `Step {n} of {m} — {title}` counted within the asked steps of its group; the group opening shows `Group {i} of 3 — {name}`, so the old global n/total counter is dropped
- Help text: messages.help in wizard.json is rewritten to describe the three groups and their steps in the new asking order, so --help matches the wizard flow

## Decisions

- Skipped steps: groups are computed over the steps actually asked in the run (the built Wizard from buildWizard), so a skipped step leaves its group's step list and the per-group counter — answers issue question #1: today a step is left out when its text-list file exists neither in the project nor in the package seed (Definition of Done, Verification Commands — package ships seeds, so rare), the roles-list has no dir mapping (User Roles), or the multiselect has no options (Languages)
- Future steps: strict config validation fails closed — wizard.json is rejected with exit 1 naming file and field unless every section id appears in exactly one group, so a step added later cannot ship ungrouped or double-grouped; lists and counters stay true because they derive from the asked sections — answers issue question #2
- Empty group: a group with zero asked steps never opens (groups derive from asked sections, no special-case UI); per the code no group can be empty — Coding agents and Overnight run steps are never skipped, Team content always has at least GitHub Projects — consistent with issue decision 14

## Decisions

- Wording (issue question #3, answered): shared-or-local lines — Coding agents: "Your choice of agents stays on this machine and is git-ignored. The agent links created for the chosen agents are shared with the team and meant to be committed." Team content: "The answers in this group are shared with the team and meant to be committed." Overnight run: "The answers in this group stay on this machine and are git-ignored." Closing note appended to the outro message: "The choice of coding agents and the overnight run answers stay on this machine and are not shared; each teammate sets them on their own machine."
- Group opening frame: on group change print `Group {index} of {total} — {group name}`, then the group's shared-or-local line, then `Steps in this group:` with the titles of the asked steps in the group, one per line; the group's first step then prints `Step {n} of {m} — {title}` and its question as before
- Group text location: each group entry in wizard.json carries its title and shared-or-local line inline (consistent with section title/description); the generic frames (`Group {index} of {total} — {name}`, `Steps in this group:`, the outro closing note) live in `messages`
- Code shape: buildWizard resolves each group's section ids against the asked sections and attaches the groups to the Wizard (wizard.groups); runWizard/PromptSession only renders — grouping is testable at the buildWizard boundary
- Verification: unit tests at existing public boundaries only — runWizard tests with a fake Prompts capturing printed lines (group openings, step lists, per-group counters, skipped steps absent, closing outro note), buildWizard tests for groups-over-asked-sections, config validation tests for the groups array (unknown/duplicated/missing section id → load error); no e2e; manual scratch-project run per ADR yaawn-0004 stays outside the plan
- Rollout strategy: ship directly (no flag) — the recorded Rollout flag row is `flag: no` because the change only reorders the steps and adds labels; no answer or stored setting changes, so there is nothing risky to switch off
- Seam exploration: n/a — ship directly uses no flag
## Facts: Domain
- Bounded context: the installer domain only, inside the sole package packages/workflow (@yaawn/workflow). No other package exists (packages/ contains only workflow); outside packages/workflow, wizard.json and the wizard modules are referenced only in docs/plans (research/, .yaawn/), never in code — no cross-domain access needed.
- Owning modules for the change: config schema/validation = packages/workflow/cli/src/config/wizard.ts (+ messages.ts, strict-json.ts; data in packages/workflow/config/wizard.json, loaded by config.ts loadConfig via decodeWizard/validateWizard, WIZARD_FILE); wizard build = cli/src/wizard/build.ts (buildWizard); wizard model = cli/src/wizard/section.ts (Section) and cli/src/wizard/wizard.ts (Wizard); wizard rendering = cli/src/wizard/prompts.ts (runWizard/PromptSession prints the step heading "n/total title" in printHeading); install flow = cli/src/cli/install.ts (Installer.install: ui.intro → buildWizard → runWizard → planInstall/apply → ui.installSummary).
- Public API: cli/src/wizard/index.ts exports buildWizard, readRoleDirs, readSeededFiles (BuildInput/BuildOutput/SeededFile/RoleDir/SkippedSection), clackPrompts, runWizard (Prompts/PromptContext/RunOptions/SelectChoice/CheckboxChoice), Section + check/error types, Wizard (FileChange/WizardFallback/WizardResult), items/roles helpers. cli/src/config/index.ts re-exports from config/wizard.ts: WIZARD_FILE, KIND_* constants, section-id constants, CHOICE_YES/NO, types Section/SectionKind/SectionOption/Wizard, singleSelectSection, agentsMultiselectSection, wholeNumberFromOne; decodeWizard/validateWizard are internal to config.ts, not re-exported. Callers of buildWizard/runWizard: only cli/src/cli/install.ts (plus tests); metrics/index.ts, cli/run.ts, cli/session.ts import only the Prompts/clackPrompts/PromptContext rendering types from wizard/index.ts. Adding a `groups` array to the config schema and to Wizard therefore changes no caller-used signature; signatures to extend rather than break: buildWizard (BuildInput/BuildOutput), runWizard (RunOptions), Wizard, Section, Messages, Config.
- Intro/outro: printed in the install flow via cli/src/cli/install.ts — ui.intro(version) at start and ui.installSummary({warnings, lines, outroValues: config.outroValues(), failure?}) at end; display/renderer.ts intro() prints messages.introTitle/introSubtitle/intro, installSummary() prints warnings+lines then outro() prints messages.outro filled with outroValues (display/report.ts InstallSummary). The closing note lands in the `outro` message of packages/workflow/config/wizard.json.
- Message decoding: cli/src/config/messages.ts decodeMessages is strict — readStrictObject rejects any unknown key ("is not an allowed key") and every key in MESSAGE_KEYS is required and non-empty; a new message key (group frame, shared-or-local lines, closing note) must be added to MESSAGE_KEYS and to every messages object (wizard.json, test fixtures in config.test.ts/run.test-harness.ts).
- Section validation: cli/src/config/wizard.ts decodeWizard reads a strict WIZARD_KEYS object {sections, messages}; decodeSection reads strict SECTION_KEYS {id,title,description,kind,targetFile,placeholder,options,default}; validateWizard requires non-empty sections, unique ids, at most one per singleton kind, and validateSection enforces kind-specific rules. A `groups` array must be added to: WIZARD_KEYS + decodeWizard (top-level strict key), a new GROUP_KEYS/decodeGroup (group id, title, shared-or-local line, ordered section-id list), and validateWizard (every section id in exactly one group, group ids unique) — all in config/wizard.ts, data in config/wizard.json.
- Tests covering these boundaries: cli/src/wizard/prompts.test.ts, wizard.test.ts, section.test.ts, items.test.ts, roles.test.ts; cli/src/config/config.test.ts (decode/validate incl. messages fixtures), paths.test.ts, review-perspectives.test.ts; cli/src/cli/run-install.test.ts with run.test-harness.ts (writes SETTINGS_FILE/WIZARD_FILE/INSTALL_TASKS_FILE fixtures), plus run.test.ts and metrics picker tests that reuse the Prompts types.
<!-- end Domain -->

## Decisions

- Asking order: the `sections` array in wizard.json is physically reordered into the new asking order — agents; definition-of-done; verification-commands; user-roles; github-projects; languages; stage-choices; review-perspectives; review-cycles; verification-opens-pull-request — so buildWizard's "config order" contract is unchanged; the `groups` array provides membership, group title/line and the step lists for the openings and validation
- Domain boundaries (must-ask): every change is owned by the installer bounded context in packages/workflow — config data (config/wizard.json), schema (cli/src/config/wizard.ts, messages.ts), build (cli/src/wizard/build.ts), model (cli/src/wizard/wizard.ts, section.ts), rendering (cli/src/wizard/prompts.ts), flow (cli/src/cli/install.ts); no cross-domain access, no public API outside packages/workflow changes, existing caller signatures (buildWizard/runWizard) are unchanged — Wizard only gains a readonly groups field
- Groups validation: fail closed on load (exit 1 naming file and field, per ADR yaawn-0002) for a duplicate group id, an empty group section list, a group referencing an unknown section id, a section id missing from all groups or in two groups, and unknown keys on a group
- Group numbering: the group opening's "Group {i} of {total}" numbers the configured groups (3); an empty group never opens, so numbering is stable
- Step = section: the per-group counter counts sections (a stage-choices section is one step although it asks per stage); the Coding agents group renders like every other group although it holds one step (issue decision 13)
- Migration: none — the change reorders rendering and adds labels only; stored settings files keep their format and the new wizard.json ships with the package sync; per ADR yaawn-0003 no migration until 1.0.0

## Decisions

- Scope (confirmed): the change set is exactly — packages/workflow/config/wizard.json (sections reordered into group order, new top-level groups array, new message keys for the group frame, outro closing note, help rewritten to the three groups), cli/src/config/wizard.ts (groups schema + fail-closed validation), cli/src/config/messages.ts (new MESSAGE_KEYS), cli/src/wizard/build.ts + wizard.ts (resolve groups against asked sections, expose on Wizard), cli/src/wizard/prompts.ts (group openings, per-group counters), and the tests (prompts.test.ts, wizard tests, config.test.ts, run.test-harness.ts fixtures); the intro stays as-is, settings files keep their format, link/sync logic untouched
- Owl mascot: out of scope and must keep working — the animated owl lives in cli/src/display/owl.ts and animates via cli/src/display/renderer.ts (intro, chooseMode, task wait, dispose), which this change does not touch; the run-install tests and the manual scratch-project run confirm the owl still shows
- Approach (confirmed): reuse existing abstractions — groups are strict config data (ADR yaawn-0002), rendering reuses log.step/log.message and the replaceable Prompts seam, grouping is computed in buildWizard over the asked sections; zero new dependencies or frameworks
- Security (A05/A03/A10): all group texts (group name, shared-or-local line, step titles) are package-shipped config, strictly validated on load, and are passed through the same sanitize() as section titles and messages before printing, so no terminal-escape injection; no new user input, no new dependency or network surface, and config load already fails closed with exit 1 on any malformed group

## Decisions

- Files to change: `packages/workflow/config/wizard.json`, `packages/workflow/cli/src/config/wizard.ts`, `packages/workflow/cli/src/config/messages.ts`, `packages/workflow/cli/src/wizard/build.ts`, `packages/workflow/cli/src/wizard/wizard.ts`, `packages/workflow/cli/src/wizard/prompts.ts`, `packages/workflow/cli/src/wizard/prompts.test.ts`, `packages/workflow/cli/src/wizard/wizard.test.ts`, `packages/workflow/cli/src/config/config.test.ts`, `packages/workflow/cli/src/cli/run.test-harness.ts`, `packages/workflow/cli/src/cli/run-install.test.ts`, `packages/workflow/cli/src/cli/run.test.ts`
