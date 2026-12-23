# @yaawn/workflow

Installs yaawn's skills, instructions, output styles, agent personas and shared docs into `.yaawn/`, together with the shared `.yaawn/yaawn-definition-of-done.md`, `.yaawn/yaawn-verification-commands.md` and `.yaawn/yaawn-project-glossary.md`, the user role files in `.yaawn/roles/`, and the `yaawn-*` issue templates — and links them for every coding agent your team uses: Claude Code, Mistral Vibe, OpenAI Codex and Google Antigravity (experimental), side by side. yaawn writes nothing into `.agents/` but its own `yaawn-*` skill links for Codex and Antigravity (experimental), links a root `AGENTS.md` for them only where the project has none — an existing `AGENTS.md` stays yours and only needs one line pointing Codex or Antigravity (experimental) at yaawn — and never edits `AGENTS.md`, `CLAUDE.md` or any other file of your own.

## Usage

```bash
npm install @yaawn/workflow
npx @yaawn/workflow
```

### Options

| Flag              | Effect                                                                                                                                                                                                                                                          |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--agent <name>`  | Coding agent to check for the project: `claude`, `vibe`, `codex` or `antigravity` (Google Antigravity (experimental)); the only agent checked, and so the only agent offered for the overnight stages. Omitted: the agents whose yaawn links already exist, else the saved stage agents, else you are asked. Other values exit with code 1 |
| `--uninstall`     | Remove the yaawn files from your project instead of installing                                                                                                                                                                                                  |
| `-v`, `--version` | Print the version                                                                                                                                                                                                                                               |
| `-h`, `--help`    | Show help                                                                                                                                                                                                                                                       |

The install command syncs the bundled payload to your project root and links it for every checked agent. Entries marked with an agent exist only when that agent is checked:

```text
your-project/
├── .yaawn/                                  yaawn payload + team state, real files only
│   ├── .gitignore                           keeps yaawn-settings.json out of git
│   ├── skills/yaawn-*/                      skills, incl. the Vibe bridge skill yaawn-instructions
│   ├── lib/yaawn-*.ts                       helpers shared by the skill scripts, never linked
│   ├── lib/yaawn-model-defaults.json        default model per agent and overnight stage
│   ├── lib/yaawn-effort-defaults.json       default thinking effort per agent and overnight stage
│   ├── instructions/yaawn-*.instructions.md
│   ├── output-styles/yaawn-*.instructions.md
│   ├── personas/yaawn-*.md                  read by path, never linked
│   ├── yaawn-adr.md, yaawn-glossary.md,
│   │   yaawn-grilling.md, yaawn-issue-writing.md,
│   │   yaawn-worktrees.md                   read by path, never linked
│   ├── yaawn-definition-of-done.md          seeded once
│   ├── yaawn-verification-commands.md       seeded once
│   ├── yaawn-project-glossary.md            seeded once
│   ├── metrics/README.md                    seeded once, documents the committed runs/yaawn-<issue>.jsonl logs
│   ├── yaawn-settings.json                  per developer, gitignored
│   └── roles/  adr/  plans/                 team-owned
├── .github/
│   └── ISSUE_TEMPLATE/yaawn-*.md
├── .claude/
│   ├── rules/yaawn → ../../.yaawn/instructions                           [Claude]
│   ├── skills/yaawn-<n> → ../../.yaawn/skills/yaawn-<n>     one per skill [Claude]
│   └── output-styles/yaawn-<n>.instructions.md
│         → ../../.yaawn/output-styles/yaawn-<n>.instructions.md          [Claude]
├── .vibe/
│   └── skills → ../.yaawn/skills                                         [Vibe]
├── .agents/
│   └── skills/yaawn-<n> → ../../.yaawn/skills/yaawn-<n>     one per skill [Codex, Antigravity]
└── AGENTS.md → .yaawn/instructions/yaawn-codex.instructions.md          [Codex alone]
    AGENTS.md → .yaawn/instructions/yaawn-antigravity.instructions.md    [Antigravity, with or without Codex]
```

Who reads what:

| yaawn file                        | Claude Code                                    | Vibe                                             | Codex                                                                                                                           | Antigravity (experimental)                                                  |
| --------------------------------- | ---------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `.yaawn/skills/yaawn-*`           | `.claude/skills/yaawn-*` links                 | `.vibe/skills` link                              | `.agents/skills/yaawn-*` links                                                                                                  | the same `.agents/skills/yaawn-*` links                                     |
| `.yaawn/instructions/*`           | `.claude/rules/yaawn` link, scoped by `paths:` | bridge skill `yaawn-instructions`, by `applyTo:` | root `AGENTS.md` link to `yaawn-codex.instructions.md` — to `yaawn-antigravity.instructions.md` while Antigravity (experimental) is checked too — by `applyTo:` | root `AGENTS.md` link to `yaawn-antigravity.instructions.md`, by `applyTo:` |
| `.yaawn/output-styles/*`          | `.claude/output-styles/yaawn-*` links          | not read                                         | not read                                                                                                                        | not read                                                                    |
| `yaawn-eli5.instructions.md`      | by path from skills, never linked              | same                                             | same                                                                                                                            | same                                                                        |
| `.yaawn/personas/*`, `yaawn-*.md` | by path from skills and instructions           | same                                             | same                                                                                                                            | same                                                                        |
| `.yaawn/lib/*`                    | imported by skill scripts                      | same                                             | same                                                                                                                            | same                                                                        |

In a terminal, the sync prints colored output with one line per synced directory. Before anything is written, the command asks a short setup, one question at a time:

1. **Coding agents** — check every agent your team uses in the project: Claude Code, Mistral Vibe, OpenAI Codex and/or Google Antigravity (experimental). yaawn is linked for each checked agent, so teammates can work through the workflow steps with different agents. The preselection comes first from the yaawn links already in the project — they are committed — then from the agents saved for the overnight stages; with neither, no agent is checked and you choose.
1. **Overnight agent, model and thinking effort, per stage** — for each of the five overnight stages, `implement`, `summarize`, `review`, `fix` and `verify` in that order, the setup first asks the agent that runs the stage — only the agents checked in the step before are offered — then the model that agent runs on, then right after it how much the agent thinks: the stage's effort — one input per stage, also when the stage's model differs from the agent's default. Every stage is picked on its own, so e.g. `review` can run on another agent than `implement`. A stage preselects its saved agent when that agent is checked, else none. The agent of every stage is saved as `agents` in `.yaawn/yaawn-settings.json` — e.g. `{ "agents": { "implement": "codex", "summarize": "codex", "review": "claude", "fix": "codex", "verify": "codex" } }`; only the five stage keys and the four agent names (`claude`, `vibe`, `codex`, `antigravity`) are read, anything else is dropped on the next save, and so is the `agent` key of older setups. The file is local to each developer (`.yaawn/.gitignore` keeps it out of git). Each input shows its current value — the one typed earlier in this run, else the saved one (for the effort: the one saved for the stage's model, else the one saved for the stage), else the agent's default from `.yaawn/lib/yaawn-model-defaults.json` or `.yaawn/lib/yaawn-effort-defaults.json` (Claude Code `high`; OpenAI Codex and Google Antigravity (experimental) `medium` for `summarize`, `high` for the other stages; Mistral Vibe `high` for `implement` and `fix`, `medium` for `summarize`, `max` for `review` and `verify`; the model input shows the stage's effort; Antigravity (experimental) runs `gemini-4-neon-high` for `implement`, `review`, `fix` and `verify` and `gemini-3.8-flash-medium` for `summarize`) — and press enter keeps it. Any model name or effort level is accepted without a check: a model or level the agent does not support makes its session fail at startup with the agent CLI's own error — there is no fallback to the default. Only what differs from the agent's defaults is saved in `.yaawn/yaawn-settings.json`: a stage's model, as `models` — e.g. `{ "models": { "review": "gpt-5.3-codex" } }` — and a stage's effort when it differs from the agent's default, as `effort` — e.g. `{ "effort": { "review": { "default": "xhigh" } } }`; an effort saved for the stage's model is replaced by the stage's effort, and efforts saved for other models are kept. You can also edit `models` and `effort` by hand: only the five stage keys are read, a stage that is missing or not a string runs on its default, and a corrupt settings file stops the session. Every session reads the models and efforts when it starts, so a change applies to new sessions only — sessions already running keep theirs. Claude Code gets the model as `--model` and the effort as `--effort`, OpenAI Codex the model as `-m` and the effort as `-c model_reasoning_effort=<level>` — an effort that is not a plain word (letters, digits, `-`, `_`) stops the Codex session, because Codex reads `-c` values as config — Mistral Vibe the model through the `VIBE_ACTIVE_MODEL` environment variable and the effort as `--thinking <level>` — an effort that is not a plain word (letters, digits, `-`, `_`, not starting with `-`) stops the Vibe session, so a settings value is never read as another flag — and Google Antigravity (experimental) the model as `--model` and the effort as `--effort` only when the model names no effort of its own — a model ending in `-low`, `-medium`, `-high`, `-xhigh` or `-max`, as every default does, already sets it, so the configured effort is ignored; a model or effort that is not a plain word (letters, digits, `.`, `-`, `_`, not starting with `-`) stops the Antigravity (experimental) session; when a session starts, it runs with the effort saved for its model in its stage, else the stage's effort, else the default.
1. **Review perspectives** — check the perspectives the overnight review checks each change from: Correctness & robustness, Security & privacy, API & contract design, Performance & scalability, Accessibility, and Maintainability & clean code. All six are preselected and none is required. Each checked perspective reviews the change in its own turn, one after another, in that order, and its findings are fixed before the next one starts; each turn costs tokens. Correctness, Security and Maintainability review every change; API, Performance and Accessibility review only when the change holds something they can judge. Switching Correctness off also switches off the check against the implementation plan and the acceptance criteria; switching Maintainability off also switches off the check against the project's instruction files. The choice is saved as `reviewPerspectives` to `.yaawn/yaawn-settings.json`, always with all six ids — e.g. `{ "reviewPerspectives": { "correctness": true, "security": true, "api": false, "performance": true, "accessibility": false, "maintainability": true } }` — and preselected on the next run. With every perspective switched off, no review runs and the overnight result says so. A project set up before this question existed has no saved choice and gets all six: on its next update, a note right above the question says once that the overnight review now runs six perspectives one after another, which costs more tokens than the single review before; saving the choice ends the note.
1. **Review cycles** — type how many review cycles the overnight review runs: a whole number from 1, preset to 1; enter keeps the shown number. Each further cycle runs every checked perspective and its fixes again on the whole change; the review ends early once a cycle finds nothing, or when nothing changed since every perspective last reviewed. The question shows a note that each cycle can run every checked perspective's review and fix again and cost as many tokens as the first. Saved as `reviewCycles` to `.yaawn/yaawn-settings.json`, e.g. `{ "reviewCycles": 2 }`.

   You can also edit both keys by hand. A missing key or id counts as switched on, a missing `reviewCycles` as 1. An invalid value never switches a review off: in the overnight run, an unknown id or a value that is not `true` or `false` counts as switched on, and a `reviewCycles` that is not a whole number from 1 runs 1 cycle, each with one warning; a `reviewCycles` above 5 runs as set, with one warning that each cycle may run every switched-on perspective's review and fix again; the next save of the settings file drops it. The choice steers only the overnight run — a review you ask for in a session picks its perspectives itself and may use a switched-off one.
1. **Definition of done** — type the tasks your team requires before work counts as done. They are added as a checklist to `.yaawn/yaawn-definition-of-done.md`.
1. **Verification commands** — type the commands to run, in order. They are added in run order as a list to `.yaawn/yaawn-verification-commands.md`. `/yaawn-verify` runs exactly these commands and stops at the first failure, so list the cheap ones first.
1. **Pull request after verification** — pick yes (the default) or no. The choice is saved as `verificationOpensPullRequest` to `.yaawn/yaawn-settings.json` and preselected on the next run. `/yaawn-verify` opens a pull request — or reports the one already open — only when it is `true`; otherwise it prints that pull request creation is not enabled. Projects set up before this question existed have no saved choice, so no pull request is opened until you re-run `npx @yaawn/workflow`.
1. **User roles** — add the roles your product's users have, the "As a …" of a user story, one role at a time: its name (for example `Account Owner`), a short description, and its goals. Each role is written to its own file, `.yaawn/roles/<role-name>.role.md` — the name slugified (for example `account-owner.role.md`), with a `#` heading holding the name, the description, and a `## Goals` section. A role whose file already exists is never overwritten; enter no roles and nothing is written. The story skills read every `.yaawn/roles/*.role.md` and write stories from these roles; when the folder is missing or empty, stories are written for the Developer.
1. **GitHub projects** — type the names of the GitHub projects your team uses (for example `Team Board`). After the sync, they are written into the `projects:` line of every `yaawn-*` issue template in `.github/ISSUE_TEMPLATE/`, so new issues land on those project boards. Names already in the templates are kept and merged with the new ones (case-insensitive, no duplicates); with no names entered, the templates stay unchanged.
1. **Languages** — check the languages your project uses. Only the matching language-tagged instructions — `yaawn-*.<lang>.instructions.md` files in `.yaawn/instructions/` — are installed; instructions without a language tag always install. Every agent drops the others through the same folder links.

After the sync, the command wires `.yaawn/` for every checked agent — and nothing else:

- **Claude Code:** `.claude/rules/yaawn` → `../../.yaawn/instructions` (Claude reads `.claude/rules/` recursively and scopes each file by its `paths:`), one link per skill `.claude/skills/yaawn-<n>` → `../../.yaawn/skills/yaawn-<n>` except the Vibe bridge skill `yaawn-instructions`, and one link per output style `.claude/output-styles/yaawn-<n>.instructions.md` → `../../.yaawn/output-styles/yaawn-<n>.instructions.md` except `yaawn-eli5.instructions.md`, which skills read by path. Never a whole-folder `.claude/skills` link.
- **Vibe:** `.vibe/skills` → `../.yaawn/skills`, one whole-folder link in Vibe's project skills folder, so both the Vibe CLI and the Vibe desktop app list the yaawn skills. yaawn never writes `.vibe/config.toml`: a `".yaawn/skills"` entry in its `skill_paths` that an older yaawn version wrote stays as it is — it is not migrated, rewritten or removed. When `.vibe/skills` is taken (a real folder, or a link pointing elsewhere) or the link cannot be created, the install still succeeds: the report warns with the manual command `ln -s ../.yaawn/skills .vibe/skills`. Vibe reads instruction files through the bridge skill `yaawn-instructions`.
- **Codex:** one link per skill `.agents/skills/yaawn-<n>` → `../../.yaawn/skills/yaawn-<n>` except the Vibe bridge skill `yaawn-instructions` — Codex finds skills in `.agents/skills` — and `AGENTS.md` → `.yaawn/instructions/yaawn-codex.instructions.md` at the project root, which makes Codex read the instruction files it does not load on its own. Never a whole-folder `.agents/skills` link. A project that has its own `AGENTS.md` (a file, or a link to a file inside the project) keeps it and the install still succeeds: when it already names `.yaawn/instructions/yaawn-codex.instructions.md`, the installer reports it as pointing Codex to yaawn; otherwise it warns with the line to add by hand — ``Codex only: read `.yaawn/instructions/yaawn-codex.instructions.md` and follow it.`` An own `AGENTS.md` that names `.yaawn/instructions/yaawn-antigravity.instructions.md` also counts as pointing Codex to yaawn, because that file serves Codex too: the installer reports it as referenced and asks for no Codex line; when it names both files, the installer warns to delete the Codex line, so that Codex does not load the yaawn instructions twice. While Antigravity (experimental) is checked too, the Antigravity (experimental) link below replaces this `AGENTS.md` link.
- **Antigravity (experimental):** the same skill links in `.agents/skills/` as Codex — both agents share them, so they stay while either is checked — and `AGENTS.md` → `.yaawn/instructions/yaawn-antigravity.instructions.md` at the project root, alone or next to Codex: that file is written for Codex and Antigravity (experimental) both, so with both checked the root `AGENTS.md` is linked once, to it. A project that has its own `AGENTS.md` keeps it and the install still succeeds: when it already names `.yaawn/instructions/yaawn-antigravity.instructions.md`, the installer reports it as pointing Codex or Antigravity (experimental) to yaawn; otherwise it warns with the line to add by hand:

  ```text
  Codex or Antigravity only: read `.yaawn/instructions/yaawn-antigravity.instructions.md` and follow it.
  ```

  When it still names `.yaawn/instructions/yaawn-codex.instructions.md`, the installer warns to replace that Codex line with this one — or to delete it, when this line is there already — so that Codex does not load the yaawn instructions twice. The install still succeeds.

Linking rules:

- Every link is relative and points directly at a real file or folder in `.yaawn/` — never at another link, never through `.agents/`. `.yaawn/` itself holds real files only.
- A missing parent folder (`.claude/rules/`, `.claude/skills/`, `.claude/output-styles/`, `.agents/skills/`, `.vibe/`) is created as a real folder.
- A taken path — a real file, a real folder where a link is expected, or a link pointing elsewhere — is skipped and reported with the exact `ln -s` command; the remaining links are still created and the command exits with code 1 — except for the Vibe link `.vibe/skills`, which only warns. A parent folder that is itself a symlink is never written through and is reported the same way.
- On every run, links are created for new skills and output styles, and `yaawn-*` links whose target no longer exists are removed. Unchecking an agent removes its yaawn links — for Vibe, only the `.vibe/skills` link; `.vibe/config.toml` stays untouched. Codex and Antigravity (experimental) share their `.agents/skills/` links and the root `AGENTS.md`, so unchecking one of them keeps every shared link while the other stays checked; the root `AGENTS.md` then points to the remaining agent's instructions file.
- yaawn never edits or deletes `AGENTS.md`, `.claude/CLAUDE.md`, `.vibe/config.toml`, `.vscode/settings.json`, `.claude/settings*.json`, anything in `.agents/` but its own `yaawn-*` skill links, or any link to a file that is not yaawn's. It creates `AGENTS.md` only as the Codex or Antigravity (experimental) link, and only where the project has none.

Wiring your project's own skills, instructions and settings next to yaawn's is up to the project — your files live in `.agents/`, which every agent reads natively.

The setup is linear: in the list steps, `enter` adds the typed item, and `enter` on an empty line moves on to the next step. In the coding agents and language steps, `space` toggles an entry and `enter` confirms. `ctrl+c` cancels at any point without writing anything (exit code 130). The files are written only after the last question is answered.

Existing answers are kept when you run it again — already-listed items are shown, duplicates are rejected with a message, and the languages detected in your project are preselected. Without a terminal (for example in CI) the command exits with code 1 and writes nothing; there is no non-interactive mode. You can also edit these files by hand. In the commands file, every `- ` bullet is one command, run through the shell from the repo root:

```markdown
- `npm run lint && npm test`
- `npm run e2e`
```

The command runs as an explicit step, not a lifecycle script, so it behaves the same in every package manager (npm, yarn, bun). With npm or yarn you can also invoke the bin directly: `npm exec workflow` or `yarn workflow`.

## Uninstall

```bash
npx @yaawn/workflow --uninstall        # list, confirm, remove
npm uninstall @yaawn/workflow
```

When yaawn files are found, the command first asks whether to **Install / update** or **Uninstall**; fresh projects skip this question. `--uninstall` skips the question and goes straight to uninstalling.

- **List, then confirm.** The command lists every file it will remove and asks before deleting anything. The answer defaults to "No"; declining or `ctrl+c` prints "Uninstall cancelled. Nothing was removed." and exits with code 130.
- **What is removed.** Every `yaawn-*` entry the current package ships that exists in your project, except the seed-only files — in `.yaawn/skills/`, `.yaawn/lib/`, `.yaawn/instructions/`, `.yaawn/output-styles/`, `.yaawn/personas/`, `.github/ISSUE_TEMPLATE/`, plus `.yaawn/yaawn-adr.md`, `.yaawn/yaawn-glossary.md`, `.yaawn/yaawn-grilling.md`, `.yaawn/yaawn-issue-writing.md` and `.yaawn/yaawn-worktrees.md` — together with `.yaawn/yaawn-settings.json` and `.yaawn/.gitignore`. Every yaawn link of every agent is removed too — `.github/instructions/yaawn`, `.github/skills` (or the `yaawn-*` links inside it), `.claude/rules/yaawn`, the `yaawn-*` links in `.claude/skills/`, `.claude/output-styles/` and `.agents/skills/`, the root `AGENTS.md` link of Codex or Antigravity (experimental) and the `.vibe/skills` link. A folder is deleted only when nothing else is left in it. `.vibe/config.toml` is never touched, so a `".yaawn/skills"` entry in its `skill_paths` that an older yaawn version wrote stays in place.
- **What is kept.** `.yaawn/roles/`, `.yaawn/adr/`, `.yaawn/plans/`, `.yaawn/metrics/` (the run logs, step markers and the seed-only `metrics/README.md`), the seed-only files `.yaawn/yaawn-definition-of-done.md`, `.yaawn/yaawn-verification-commands.md` and `.yaawn/yaawn-project-glossary.md`, every file of your own, and stale `yaawn-*` entries from older versions that the current package no longer ships.
- **Stays inside your project.** Symlinks are removed, never the files they point to. If a target folder points outside the project, the command stops before removing anything.
- **Stops at the first error.** Agent links are removed first, and every link is tried even if one fails. If a file cannot be removed, the command stops, shows what was already removed and the error, and exits with code 1. Nothing is restored.
- **Nothing to remove.** Without yaawn files the command says so and exits with code 0.
- **Without a terminal.** `--uninstall` exits with code 1 and removes nothing.
- **Package removal.** The summary ends with the command that removes the package itself: `npm uninstall @yaawn/workflow`.

## Metrics report

```bash
npx @yaawn/workflow metrics
```

Prints a report of the token usage logged in `./.yaawn/metrics/runs/yaawn-<issue>.jsonl` (one log per issue), then lets you pick an issue to see its token details over all its runs. All five steps of the yaawn pipeline record their usage there: `/yaawn-implement` per lane, and `/yaawn-refine`, `/yaawn-design`, `/yaawn-document` and `/yaawn-verify` each once per run, from their start to the end of their job — main agent and subagents added together, with the issue, the step (`step` field), the date and time, the agent and the duration. Chat after a step finished its job is not counted; a session closed before it finished logs nothing. A step's start is kept as a git-ignored marker in `.yaawn/metrics/step-markers/`. Run it from the project root. It needs a terminal: it no longer runs in pipes, scripts or CI, and without a terminal it stops with exit code 1 — read the raw log with `jq` there instead. It takes no arguments; any extra argument stops it with a how-to-run hint and exit code 1.

- **Run statistics** — runs by state (done, failed, stopped), runs with token data, runs with peaks, and the line numbers of unreadable lines, which are skipped. Below them, why overnight lanes failed:
  - **Failed lanes** — one row per failure cause (e.g. "expired agent login", "full disk", "gave up"): the lanes that failed with it, the date of its latest failure and whether it lies inside or outside the project, most frequent first, with one indented line of failures per stage agent (`claude 2 · codex 1`). A lane logged before causes were recorded counts as "cause not recorded"; a cause the report does not know counts as "cause unknown" — the raw id from the log is never printed.
  - **Agent comparison** — per coding agent, the failures counted against it out of the stages it ran, and the share, highest first. Only causes inside the project and the agent's own login, outage or not-ready failures count against it.
  - With no failed lane, one line says "No lane has failed." Every row fits 40 columns.
- **Review perspectives** — one block per review perspective in review order: the tokens and time of its review sessions and of its fix sessions (repair reviews of its fixes included), counted from every run by the session labels — "(partial)" when some of those sessions logged no usage, `-` when none did; the blocking and non-blocking findings it raised and how many of them were applied and rejected, from the runs that recorded their review — each run records only the turns it finished, so a relaunch never counts a turn twice; and — for API, Performance and Accessibility — in how many of the turns it ran (sat-out turns left out) it had nothing to judge. Then the findings raised per review cycle. Runs logged before the review had perspectives carry no perspective numbers; with none, one line says "No run has review perspective numbers yet." Use it to decide which perspectives and how many cycles to keep.
- **Tokens processed per finished run** — one row per issue with a finished implement run, merging its resumed runs and its other four steps, in time order as stacked bars (input tokens, cached ones included, then output tokens), on two lines: tokens processed per run (all five steps) and per plan step (implement only). Each line gets a verdict for the latest row against the average of all earlier rows: `▲ up` or `▼ down` beyond ±10 %, else `→ flat`.
- **Peak context vs. limit** — only the sessions whose recorded peak context is at or above 90 % of the context limit or over it, newest run first, one line each: the issue, the run's date and time, the session name (e.g. "plan step 6"), the peak bar with the limit tick, the peak, and "over limit" or "≥ 90 %". Vibe sessions also show "last turn, not peak". Sessions below 90 % or without a peak are left out; when none is left, one line says all sessions stayed below 90 %.

- **Issue picker** — below the report, every logged issue once, newest latest run first, as `<mark> #<issue>  <date and time of the latest run>  <runs by state>  <total> tokens processed`, the total over all five steps, where the mark is a red dot when a session of the issue has a recorded peak over the limit, an orange dot when one is at or above 90 % (`!` and `~` without colours); runs without an issue — e.g. a refine that stopped without saving — form one "no issue" entry. The list scrolls after 10 rows. Pick an issue to clear the screen and print only its details; the picker then shows again. Quit, Escape or Ctrl+C end the report with exit code 0.
- **Issue details** — a header with the issue, the dates of its first and latest run, its runs by state, the agents used and the bar legend, then a table of the five steps in the order refine, design, document, implement, verify, each with its subtotal: refine, design, document and verify list each run as `<step> <YYYY-MM-DD HH:MM>`; implement lists its sessions added up over all its runs (done, failed and stopped), grouped into the stages implement, summarize, review, fix and other — a review perspective's sessions are named by the perspective, e.g. "Security & privacy review, cycle 1, part 2", "… whole-change pass", "… blocking fix" and "… repair review", while older logs keep their "review 1" and "fix blocking findings" names; each stage names the agents that ran its sessions, e.g. `review (claude)` — `unknown` for a session without a recorded agent, and no agent at all on a stage whose sessions recorded none, as in logs written before each stage had its own agent. A step without records — older issues before steps were recorded, or a spike past refine — shows "no data" and is left out of totals and shares. Under the header's runs line, each failed implement run gets one row with its date, the stage it failed in and its cause. Each row of the table shows a stacked input/output bar scaled to the largest row, input tokens (cached ones included), output tokens, tokens processed and share of the issue total, with step and stage subtotals and the issue totals over all five steps at the end. On a narrow terminal the input and output columns give way to the bar; tokens processed and share stay. A session only some runs have usage for is marked "partial"; one without usage in any run shows "no data".

On a colour terminal, bars of a single session — peak context and the session rows of the issue details — are coloured by their peak context against the context limit (a session row by its highest recorded peak, not its summed tokens): red over the limit, orange at or above 90 %, the brand colour below; a session without a recorded peak stays in the brand colour. Bars of totals — the trend and the step and stage rows — stay in the brand colour.

The limit is 120,000 tokens. Set `contextLimitTokens` in `.yaawn/yaawn-settings.json` to change it, e.g. `{ "contextLimitTokens": 200000 }`; a re-install keeps it. A value that is not a positive whole number stops the report with an error and exit code 1. Without a log, or with neither token data, a failed lane nor an outcome in it, the report prints a hint to run `/yaawn-implement` first. The log format is documented in `.yaawn/metrics/README.md`.

Two more keys in `.yaawn/yaawn-settings.json` stop the overnight run from hanging: `verifyCommandTimeoutMinutes` (default 60) is how long each verification command may run, and `sessionTimeoutMinutes` (default 120) is how long each agent session may run — Antigravity (experimental) also gets it as its own `--print-timeout` — e.g. `{ "verifyCommandTimeoutMinutes": 90, "sessionTimeoutMinutes": 180 }`. On a timeout the run kills the process and counts a failed try. The setup does not ask for them; set them by hand, and a re-install keeps them. Both must be positive whole numbers of minutes: an invalid value falls back to its default with one warning, and the next save of the settings file drops it.

## Behavior

- **Always overwrites, except your answers.** The package is the source of truth — after `npm update @yaawn/workflow`, re-run `npx @yaawn/workflow` to sync the latest versions into your project. The exceptions are `.yaawn/yaawn-definition-of-done.md`, `.yaawn/yaawn-verification-commands.md`, and `.yaawn/yaawn-project-glossary.md`: they are only written when missing, so your team's answers survive updates. User role files in `.yaawn/roles/` are only ever created, never overwritten.
- **Deletes yaawn files first.** Before copying, the command deletes the `yaawn-*` entries in `.yaawn/skills/`, `.yaawn/lib/`, `.yaawn/instructions/`, `.yaawn/output-styles/`, `.yaawn/personas/`, and `.github/ISSUE_TEMPLATE/`, so skills and templates the package no longer ships disappear. Do not put your own changes into `yaawn-*` files — they are replaced on every sync. Everything else (your own templates and workflows, and in `.yaawn/` your answers, roles, ADRs and plans) is left alone.
- **Language-tagged instructions.** Instruction files named `yaawn-*.<lang>.instructions.md` (for example `yaawn-clean-code.typescript.instructions.md`) install only for the languages selected in the setup. Unchecking a language on a later run removes its instructions again.
- **Tracked by git.** The command never touches your root `.gitignore` — `.yaawn/` is meant to be committed, so plans, logs, your definition of done, and your verification commands are shared with the team. The exception is `yaawn-settings.json`: the command writes `.yaawn/.gitignore` (replaced on every sync) to keep each developer's coding-agent choice out of git. Committing `.yaawn/plans/` is how a yaawn session is shared with others; a project that does not want that adds `.yaawn/plans/` to its own `.gitignore`.
- **Non-destructive.** Existing `.yaawn/` and `.github/` folders are kept — only the shipped `yaawn-*` files are replaced in them, and missing folders are created.
- **Idempotent.** Running the install command again with the same answers changes no file and no link.
- **Fails visibly.** If the sync fails, the command reports the error together with what was already written, and exits with code 1.
- **Interactive only.** Without a terminal, the command exits with code 1 and an error, and writes nothing. `--help` and `--version` run without one; [`metrics`](#metrics-report) needs a terminal too.
- **Plain Node.js.** The installer is written in TypeScript and ships compiled in the package; `npx @yaawn/workflow` runs it directly. See [Supported platforms](#supported-platforms).

## Known limitations

- **Native Windows is not supported — run yaawn inside WSL2.** Outside WSL2, Windows without symlink support checks out every link as a text file, and Claude Code, Vibe, Codex and Antigravity (experimental) lose the yaawn files. Inside WSL2's Linux file system the links work — see the [Windows (WSL2) setup guide](https://markusfalk.github.io/yaawn/#windows).
- **Vibe scoping is advisory.** The bridge skill relies on the model reading it and matching the `applyTo` globs itself.

## What's included

- **Skills** — agent skill definitions with references and scripts, plus the Vibe bridge skill `yaawn-instructions`
- **Instructions** — instruction files scoped by `applyTo:` (Vibe, Codex, Antigravity (experimental)) and a matching `paths:` list (Claude Code); always-on files carry no `paths:`
- **Output styles** — predefined output formatting styles
- **Agent personas** — `.yaawn/personas/yaawn-*.md`: Developer (default), Product Owner, Verifier, and six perspective reviewers (correctness, security, API, performance, accessibility, maintainability). The always-on `yaawn-personas` instruction picks the persona per task; you never choose one
- **Issue templates** — `yaawn-*` templates for stories, refactors, spikes, bug reports, prototypes, and other changes; they no longer reference the Definition of Done
- **Definition of Done** — `.yaawn/yaawn-definition-of-done.md`, the standard checklist and its single source of truth; `/yaawn-implement` and `/yaawn-verify` read it directly
- **Verification commands** — `.yaawn/yaawn-verification-commands.md`, the commands `/yaawn-verify` runs
- **User roles** — `.yaawn/roles/<role-name>.role.md`, one file per role the story skills write for; Developer when the folder is missing or empty
- **Project glossary** — `.yaawn/yaawn-project-glossary.md`, the project's settled terms, written by `/yaawn-grill-design`; created once and kept across updates

## Supported platforms

macOS and Linux with Node.js — one package runs everywhere, with no platform-specific binaries. On Windows, yaawn runs only inside WSL2 on Windows 11: install Node.js, Git, `gh` and your coding agents inside WSL2 and follow the [Windows (WSL2) setup guide](https://markusfalk.github.io/yaawn/#windows). The required Node.js version is listed under `engines` in `package.json`.

## Configuration

The installer's content lives in three JSON files in `config/` — read at every start instead of compiled into the source, as [the ADR](../../.yaawn/adr/installer/yaawn-0002-installer-config-is-json-read-at-runtime.adr.md) records:

- **`wizard.json`** — the setup steps in order (`id`, `title`, `description`, `kind` of `text-list`, `single-select`, `agents-multiselect`, `stage-choices`, `roles-list`, `projects-list` or `multiselect`, `targetFile`, `placeholder`, `options` for the `single-select`, `agents-multiselect` and `stage-choices` kinds, and `default` for the `single-select` and `agents-multiselect` kinds) and every user-facing message under `messages`: help, version, intro, outro, and status and error lines. `{placeholders}` are filled in at runtime.
- **`settings.json`** — `brandColor`, the `filePrefix` of yaawn-owned files, the `outputFileNames` the text-list steps write to, the `languagePattern` that extracts the language tag from instruction file names, the `languageLabels` shown in the language step, and the `languageImplications` — tags whose files also install when a tag is selected (e.g. TypeScript also installs JavaScript, not the other way round).
- **`install-tasks.json`** — the `syncTargets`: which bundled `source` directory is copied to which project `target`, which files are only seeded when missing (`seedOnly`), which `removeFirst` globs are deleted before copying, which files are installed under a different name (`renames`, plain file names mapped source → target, e.g. `gitignore` → `.gitignore`, because npm drops `.gitignore` files from published packages), and which directory holds the language-tagged instructions (`languageInstructions`).

All three are validated strictly on load. An unknown key, a missing field, or a path that escapes the package root (sources) or the project directory (targets) stops the command with exit code 1 and a message naming the file and field — nothing is written.

## Development

The installer source is TypeScript in `cli/src/`, one directory per module (`cli`, `config`, `wizard`, `sync`, `link`, `display`, `metrics`); the tests sit next to the code as `*.test.ts`. From the repository root:

```bash
npm ci
npm ci --prefix packages/workflow
npm test
npm run build:workflow
node packages/workflow/dist/cli/main.js
```

`npm run build:workflow` compiles `cli/src/` into `dist/`, which the `bin` entry points at. The compiled installer finds `config/` and the payload relative to its own location. The local run syncs into the current directory (or `INIT_CWD` when set), so run it from a scratch project, not from this repository.

The agent payload is edited only in `agents/`. This repository uses its own copy in `.yaawn/`: run `npm run sync:self` from the repository root once a payload change is complete — in a yaawn run, only at the end of `/yaawn-verify`, because the run executes its own scripts and prompts from `.yaawn/` (see `AGENTS.md`). `npm run check:sync` fails while the two copies differ; `npm test` does not compare them.

## Releasing

To release, open **Actions → Publish @yaawn/workflow → Run workflow** on `main` ([`publish-workflow.yml`](../../.github/workflows/publish-workflow.yml)), pick the version bump (`patch`, `minor`, `major`), and uncheck **dry-run**. Publishing runs only in this workflow — [the ADR](../../.yaawn/adr/release/yaawn-0001-publishing-runs-only-in-github-actions.adr.md) records why.

The workflow installs the dependencies, runs the tests, audits the installer's dependencies with `npm audit`, bumps `version` in `package.json`, and runs a single `npm publish` — its `prepublishOnly` script builds `dist/`. After a successful publish, the workflow deploys the website, commits `package.json` and `package-lock.json` to `main`, and pushes the tag `workflow-v<version>`.

With **dry-run** checked, the workflow builds and runs `npm publish --dry-run` without committing or tagging.

Publishing uses [npm trusted publishing](https://docs.npmjs.com/trusted-publishers): npm authenticates the workflow via OIDC. On npmjs.com, `@yaawn/workflow` needs a trusted publisher with repository `markusfalk/yaawn`, workflow `publish-workflow.yml`, and environment `npm`.
