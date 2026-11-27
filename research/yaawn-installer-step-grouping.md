# yaawn installer step grouping

Date: 2026-11-26. Commit: `33d56bb` (`main`, clean working tree).

## Verdict

The installer's eight wizard steps read as a flat, chaotic list because they mix two axes that are never surfaced: **what gets committed** (shared with the team) and **what stays local** (gitignored, per machine). Grouping the steps along that axis yields three coherent phases. The key correction over the initial assumption: the overnight stage settings (agent/model/effort per stage) and the pull-request toggle are **local**, not committed — only the chosen agents produce a committed artifact (the agent links).

## Evidence

- The seeded `.gitignore` (`packages/workflow/config/` `yaawn/gitignore`, synced to the project root via `install-tasks.json` renames) ignores exactly `yaawn-settings.json` and `metrics/step-markers/`.
- `saveAgents`, `saveModels`, `saveEffort` and `saveVerificationOpensPullRequest` (`packages/workflow/cli/src/config/config.ts:186-269`) all write into `.yaawn/yaawn-settings.json` — the gitignored file.
- The wizard's own help text (`packages/workflow/config/wizard.json`, `messages.help`) instructs: "Commit .yaawn/, .github/ and the agent links listed above — they're meant to be tracked." The links per agent: Copilot → `.github/instructions/yaawn` + `.github/skills`; Claude Code → `.claude/rules/yaawn` + per-skill/output-style links; Vibe → `.vibe/skills`; Codex → `.agents/skills/` + root `AGENTS.md` link.
- Wizard section order and kinds: `packages/workflow/config/wizard.json` `sections` (agents-multiselect, stage-choices, text-list ×2, single-select, roles-list, projects-list, multiselect).

## Where each step lands

| Step (wizard order) | Kind | Stored in | Committed? |
| --- | --- | --- | --- |
| Coding Agents | agents-multiselect | agent links (`.github/`, `.claude/`, `.vibe/`, `.agents/`, `AGENTS.md`) | yes — tracked |
| Overnight Stages (agent/model/effort per stage) | stage-choices | `.yaawn/yaawn-settings.json` | no — gitignored, local |
| Definition of Done | text-list | `.yaawn/yaawn-definition-of-done.md` | yes |
| Verification Commands | text-list | `.yaawn/yaawn-verification-commands.md` | yes |
| Pull Request After Verification | single-select | `.yaawn/yaawn-settings.json` | no — local |
| User Roles | roles-list | `.yaawn/roles/*.role.md` | yes |
| GitHub Projects | projects-list | `.github/ISSUE_TEMPLATE/*` projects line | yes |
| Languages | multiselect (detected) | language-tagged `yaawn-*.<lang>.instructions.md` | yes |

## Proposed groups

| # | Group | Steps | Where it lands | Committed? |
| ---| --- | --- | --- | --- |
| 1 | Your agents | Coding Agents | agent links | yes — tracked |
| 2 | Team content | Definition of Done, Verification Commands, User Roles, GitHub Projects, Languages | `.yaawn/*.md`, `.yaawn/roles/`, `.github/ISSUE_TEMPLATE/`, language instruction files | yes — tracked |
| 3 | Your local overnight tuning | Overnight Stages, Pull Request After Verification | `.yaawn/yaawn-settings.json` | no — gitignored, per machine |

## New steps from issue #174 (not yet implemented)

Issue [#174](https://github.com/markusfalk/yaawn/issues/174) ("Overnight review checks each change from six perspectives the Developer can switch off", open, labels `Yaawn: Story`, `Yaawn: To Be Designed`) adds two wizard steps on first-time setup:

| New step | Kind | Details | Preset / default |
| --- | --- | --- | --- |
| Review perspectives | multiselect | all six preselected: Correctness & robustness, Security & privacy, API & contract design, Performance & scalability, Accessibility, Maintainability & clean code; the Correctness & robustness choice must say that switching it off also switches off the check against the implementation plan | all six on (also the fallback when a project has made no choice, with a one-time notice on update) |
| Review cycles | number input | any whole number from 1; review ends early when a full cycle raises no finding | 1 |

Placement in the groups: the issue calls both "the settings" ("Given the Developer switched a perspective off in the settings"), so by the current convention they land in `.yaawn/yaawn-settings.json` and belong to **group 3 (local overnight tuning)**, next to the stage choices. Open decision: the issue frames the perspectives as applying "to my project", which would argue for a committed, team-shared home (e.g. a seeded `.yaawn/` file in group 2); until that is decided, the settings convention keeps them local.

Updated groups with #174:

| # | Group | Steps | Where it lands | Committed? |
| ---| --- | --- | --- | --- |
| 1 | Your agents | Coding Agents | agent links | yes — tracked |
| 2 | Team content | Definition of Done, Verification Commands, User Roles, GitHub Projects, Languages | `.yaawn/*.md`, `.yaawn/roles/`, `.github/ISSUE_TEMPLATE/`, language instruction files | yes — tracked |
| 3 | Your local overnight tuning | Overnight Stages, Pull Request After Verification, Review perspectives (#174), Review cycles (#174) | `.yaawn/yaawn-settings.json` | no — gitignored, per machine |

Suggested run order: agents first (stages only offer checked agents), then team content, then the local tuning last. Phase labels for the UI: phases 1–2 = "shared with the team, commit it"; phase 3 = "local to you, gitignored". Today nothing in the wizard tells the user that stage answers do not survive a fresh clone — surfacing that split is the fix for the chaotic feeling.
