---
name: yaawn-document
description: "Save the plan from /yaawn-design into the GitHub issue — implementation steps, design decisions, open questions with owners, and a plain-language summary — and move the issue to the state label Yaawn: To Be Implemented. Give it an issue number, or let it find the plan file. Offers to answer the plan's open questions first. Does not implement or verify. Use when: save a plan to issue #N, publish a plan, move an issue to To Be Implemented."
disable-model-invocation: true
argument-hint: "<issue-number>"
metadata:
  github-repo: https://github.com/markusfalk/yaawn
  author: markusfalk
---

Start this skill in a new session. It works only from files and the issue, never from an earlier conversation: the plan is the file `/yaawn-design` left at `.yaawn/plans/yaawn-<issue>-plan.md` in one of the project's git worktrees.

**First action — bring the main copy up to date.** Before anything else, run:

```sh
npx tsx .yaawn/skills/yaawn-implement/scripts/main-copy-sync.ts
```

It prints nothing and exits 0 when the main copy is up to date or was brought up to date — only then go on, and never mention it. If it prints `FAIL <reason>`, exits nonzero, or cannot start, stop the step: show the reason — or the command's error output when no `FAIL` line was printed — start no usage meter, record no usage, change no issue, and open no worktree.

**Second action — start the usage meter.** Right after the main copy sync and before Step 0 and any other work, run:

```sh
npx tsx .yaawn/skills/yaawn-implement/scripts/step-usage.ts start document
```

It notes the step's start time in a git-ignored marker under `.yaawn/metrics/step-markers/` in the main copy, so the step's token usage can be recorded in the issue's worktree when it ends — see [Record the usage](#record-the-usage). It prints one `step-usage: started` line with a start id: once that line is in this session's own log, it tells the recorder which session ran the step, so never hide or discard the command's output. It never blocks the step: on any problem it prints one line and exits cleanly; continue either way.

**Step 0 — use the Developer persona. Read `.yaawn/personas/yaawn-developer.md` first, right after starting the usage meter and before any other work, and work in that persona for the whole session. This skill saves plans to issues; it does not create or implement them.**

**Then bring the issue's worktree up to date** — right after Step 0, before reading the plan. Run:

```sh
npx tsx .yaawn/skills/yaawn-implement/scripts/issue-worktree.ts <issue> --update --step document
```

- `<issue>` is the validated issue number — digits only; never interpolate any other text into the command. If no issue is given, run step 1's `find` first — it only locates the plan file — to learn the issue number, then run the update before reading anything.
- It opens the issue's worktree — creating it from the main copy if missing — and prints `worktree: <path>`. It finds the issue's branch by issue number, locally or on the remote, so a renamed issue keeps its old branch and folder. It then brings it up to date with the remote default branch. Up to date: nothing changes and nothing more is printed. Behind: it commits the worktree's uncommitted changes first, then fast-forwards a branch without own commits or merges main into it. A clash gets one headless conflict session that edits only the clashing files; once it is settled, the merge is committed silently, and the recorder prints how each file was settled at the step's end. Never resolve a clash yourself and never run a git command on the worktree for it.
- If it prints a `FAIL` line — `FAIL main not merged — …; worktree left as it was` for a clash the session could not settle or an unreachable remote, `FAIL #<issue> has more than one branch — …; keep one, then rerun` when the issue has two or more branches, `FAIL could not list the issue branches on <remote> — remote unreachable: …` when the remote cannot be asked for the issue's branches, a `FAIL` naming a missing worktree folder or a folder in the way, or a `FAIL` naming a git operation in progress or an active overnight run on the issue — or it cannot start, stop before any other work: show the line, or the command's error output when no `FAIL` line was printed, and [record the usage](#record-the-usage) with `--issue <issue> --outcome failed`. The worktree is as it was, uncommitted changes included — unless the line ends `worktree NOT restored — check <path> (…)`: then the update could not be undone, so name that worktree and say a merge or partial edits may remain in it.

**Hard rule: save only, no code.** Write only under the plan's worktree's `.yaawn/plans/` — the answers file, the human-readable summary, and the body snapshots — plus the main copy sync's fast-forward of the main copy (first action), the update's writes in the issue's worktree — the worktree it creates, its commit of uncommitted work, its merge of main, and the conflict session's edits to the clashing files — the usage recorder's writes — its marker, its log line, and, with `--outcome done`, its commit and push of the issue's worktree (see [Record the usage](#record-the-usage)) — and the value-class line `save` appends to the issue's metrics log and then commits and pushes (see [5. Save](#5-save)). Never touch a source file, config, or doc outside `.yaawn/plans/`. Never run builds, tests, or lint.

Out of scope: changing the plan beyond answering its open questions, grilling it again, and touching the story or acceptance criteria. To change the plan otherwise, run `/yaawn-design` again.

## 1. Find the plan file

```sh
npx tsx .yaawn/skills/yaawn-document/scripts/save-plan.ts find [issue]
```

The plan file may live in another git worktree than the one this session runs in, so the script searches the worktrees in order: the issue's own worktree — found by issue number on branch `yaawn/<issue>-<slug>` or `prototype/yaawn-<issue>-<slug>`, whatever the title is now (see [Finding an issue's branch](../../../.yaawn/yaawn-worktrees.md#finding-an-issues-branch)) — where `/yaawn-design` writes the plan — then the current worktree, then the main copy. It prints the issue, the plan file, and the summary path.

- The first worktree in that order holds the plan: it wins.
- Exactly one other worktree holds it: that plan is used.
- Several other worktrees hold it: the script stops and names their paths — tell the user to run this skill in the one whose plan they want to save. It never picks one silently.
- The issue has two or more branches: the script stops with `#<issue> has more than one branch — …; keep one, then rerun`. A lookup that fails — an unreachable remote, a missing worktree folder — stops the same way with its reason and what to do. Show the line and stop; the user fixes what it names, then runs this skill again.
- No worktree holds it: stop and tell the user to start a new session and run `/yaawn-design <issue>` first. Never rebuild a plan from a conversation.
- `git worktree list` fails (no git, no repository): only the current directory is searched.

If no issue is given, the script infers it from the `yaawn-<issue>-plan.md` files in `.yaawn/plans/` of the current worktree, every `yaawn/<n>-*` and `prototype/yaawn-<n>-*` worktree and the main copy together. Exactly one match: it is used. Several matches: the script lists them — ask which one. No match: ask for the issue number.

## 2. Answer the open questions

```sh
npx tsx .yaawn/skills/yaawn-document/scripts/save-plan.ts open-questions <issue>
```

The script prints the plan's `### Questions` rows whose Answer cell is empty, plus an `answers: <path>` line — the questions `/yaawn-design` left open, typically facts only the user knows (e.g. whether a feature flag exists in the flag provider).

- `open questions: 0`: continue with step 3.
- Otherwise ask the user through the ask tool (the ask-tool table and the option conventions are in [`.yaawn/yaawn-grilling.md`](../../../.yaawn/yaawn-grilling.md)): the plan has N open questions — answer them now, before the save? Options: **Yes, one by one** and **No, save with them open**. If she declines, continue with step 3; the save still works and still moves the issue to `Yaawn: To Be Implemented` — `/yaawn-implement` answers the open questions.
- If she answers, go through the questions **one by one** in table order. For each, read the plan file and the issue for context, then ask through the ask tool with 2-4 possible answers, one marked as the recommendation in its description (e.g. "Recommended: ..."), keeping the free-text "Other" option available. Ground the suggestions in the plan's `### Design Decisions` and the issue — never invent facts. When the answer is a fact only the user knows, offer the plausible states (e.g. "Yes — created", "No — not yet", "Not needed") and recommend the one the plan's steps assume: a plan that lists "create the flag" as a manual step assumes it does not exist yet. Wait for each answer before asking the next; if she wants to leave a question open, omit it.
- Write her answers to the path the `answers:` line printed — `.yaawn/plans/yaawn-<issue>-answers.json` next to the plan file, in the plan's worktree — a JSON object mapping each question's `#` to her answer, e.g. `{ "1": "Yes — the flag exists", "2": "Redis" }`. Then run:

```sh
npx tsx .yaawn/skills/yaawn-document/scripts/save-plan.ts answer <issue>
```

The script fills the Answer cells in the plan file (escaping `|` inside an answer), never overwrites an already-answered row, and deletes the answers file afterwards. An unknown question number means the plan changed since the questions were listed — list them again with `open-questions` and repeat. The answers live in the plan file, so the summary, preview, and save below pick them up.

## 3. Write the Human Readable summary

Read the plan file and write a **short** "Human Readable" version of it to the summary path step 1 printed — `.yaawn/plans/yaawn-<issue>-human-readable.md` next to the plan file, in the same worktree — following `.yaawn/output-styles/yaawn-eli5.instructions.md`. Write only the content — no `### Human Readable` heading; the script adds the content under the existing one. Inside the summary, use only `####` or deeper headings — never `#`, `##`, or `###`. The content lands inside the issue's `## Implementation Plan` section, and a shallower heading would restructure the template and truncate the plan `/yaawn-implement` later extracts. The script demotes any heading that is too shallow, so the issue's heading structure never changes.

Explain the **implementation only**, at the **concept level**. Do not explain the feature; what the user gets is already in the issue's story and acceptance criteria. Base the summary on the plan's `### LLM Plan`: walk through the flow of the implementation steps — how the pieces fit together and how behaviour changes from today to the new state.

Keep it **concise**:

- Write one short paragraph per aspect of the plan — for example what changes, how the pieces fit together, from today to the new state, verification. Skip an aspect the plan does not have.
- Say each thing once. No paragraph, sentence, or diagram repeats what another already explains — a diagram replaces prose about the same structure; it never restates it.
- Keep the plain-language ELI5 style of `.yaawn/output-styles/yaawn-eli5.instructions.md`. Shorter never means jargon: being clear outranks being brief.

Add **one high-level Mermaid diagram for each visible structure** of the implementation — a flow with branches, an architecture of connected parts, a sequence of interactions, or states with transitions. Pick the chart type from this table, drawn from the [official Mermaid diagram types](https://mermaid.js.org/intro/#diagram-types):

| Visible structure in the plan                              | Mermaid chart type |
| ---------------------------------------------------------- | ------------------ |
| Process or data flow with branches or parallel paths       | `flowchart`        |
| Architecture — components or services and how they connect | `flowchart` with `subgraph` groups |
| Interactions between actors or systems over time           | `sequenceDiagram`  |
| States and the transitions between them                    | `stateDiagram-v2`  |
| Data model — entities and their relations                  | `erDiagram`        |
| Types or modules and their relationships                   | `classDiagram`     |
| Phases or milestones in time order                         | `timeline`         |
| Hierarchy or breakdown of one concept                      | `mindmap`          |
| Branching and merging of git branches                      | `gitGraph`         |

- Draw each structure once, with the single best-fitting type. Two different structures — say an architecture and a state machine — get two diagrams; one structure never gets two.
- A purely linear flow — steps that simply run one after another — is no visible structure. Keep it prose; never force a diagram in.
- Keep every diagram high-level: concepts and components, a handful of nodes, no file lists, code, file contents, or secrets.
- Write valid Mermaid that renders on GitHub: a fenced `` ```mermaid `` block, the chart type keyword on its first line, and labels that need special characters in quotes.

## 4. Preview

```sh
npx tsx .yaawn/skills/yaawn-document/scripts/save-plan.ts preview <issue>
```

The script ([scripts/save-plan.ts](./scripts/save-plan.ts), with the section logic in [scripts/plan-body.ts](./scripts/plan-body.ts)) fetches the issue body fresh and builds the new body: it replaces the content under `### Human Readable`, `### Questions`, `### Design Decisions`, `### Files to Change`, and `### LLM Plan` inside `## Implementation Plan`. Each subsection is replaced as a whole block, so re-saving onto an older issue that still carries a `#### Definition of Done` section under `### LLM Plan` drops that stale copy as a side effect — the Definition of Done lives only in `.yaawn/yaawn-definition-of-done.md`. Headings inside the inserted content are demoted below `###`, so the inserted content can never change the issue's heading structure — and re-saving an issue whose plan section an older yaawn broke with `##`-level content repairs it. Nothing outside that section changes — the story and acceptance criteria are never touched. An issue without `## Implementation Plan` (created without a template) gets the section appended with all five subsections. An older issue whose `## Implementation Plan` lacks `### Files to Change` gets that heading inserted right before `### LLM Plan`. It prints whether the issue already has a plan and the diff of the body.

- An error: report it and stop. Any other missing subsection heading means the issue's `## Implementation Plan` is incomplete — the user adds the heading, then runs this skill again.
- `existing plan: no`: continue with step 5.
- `existing plan: yes`: summarize the diff in a few lines — which steps, decisions, and questions change — and ask **one** question through the ask tool: overwrite the plan on the issue? Do not grill or reconsider the plan here; the plan file is the reviewed result of `/yaawn-design`. If the user declines, stop.

## 5. Save

```sh
npx tsx .yaawn/skills/yaawn-document/scripts/save-plan.ts save <issue>
```

It writes the body with `gh issue edit --body-file`. When the save changes `### Files to Change` or the issue's native GitHub blocking links (its `blockedBy` set, compared with the one read at preview) — both feed the implementation grouping — it also removes the issue's `Yaawn: implementation-group-<n>` labels through `/yaawn-implement`'s shared group-label reset; the implementation group no longer holds. If that removal fails, the script prints a warning and the save still succeeds — the next `/yaawn-implement` run resets the labels when it starts.

It then moves the issue's state label to `Yaawn: To Be Implemented` (creating the label in the repository if missing), even when questions are still open — `/yaawn-implement` answers them. The new label is added first, then every other state label is removed (e.g. `Yaawn: To Be Refined`, `Yaawn: To Be Documented`), so the issue never carries none; type, value, and implementation-group labels stay. It prints `state label: #<issue> → Yaawn: To Be Implemented`. If the move fails, the saved body stays, the save still succeeds, and the script prints one warning `WARN state label not moved — <cause>; rerun: npx tsx .yaawn/skills/yaawn-implement/scripts/state-label.ts <issue> document` — tell the user to run that command. Edit the issue body only — never create comments on the issue.

Last, it records the issue's value class. It reads the Choice of the `Value type` row in the saved `### Design Decisions` table — exactly one of Commercial, Efficiency, Market, Customer, Future, optionally followed by `value` and an explanation after a dash or colon. When the new plan has no such row, it carries forward the value type decided in refinement from the issue's table before the save. It adds the matching `Yaawn: Value: <Type>` label (creating the label in the repository if missing) and removes any other `Yaawn: Value: …` label, so the issue carries one value class. It then appends a `value-class` outcome line to the issue's metrics log `.yaawn/metrics/runs/yaawn-<issue>.jsonl` in the plan's worktree, commits the metrics log, and pushes the branch to its upstream — only the metrics log, never other changes — and prints `value class recorded, committed and pushed: <log>`; `npx @yaawn/workflow metrics` reads it once the issue's branch is merged. In the main copy, or when the commit or push fails, the line stays in the log uncommitted or unpushed, the script prints `value class recorded, not committed and pushed: <log>` — for a failure as the one warning `WARN value class recorded, not committed and pushed: <log> — <reason>` — and the next run that commits metrics pushes it. Without such a row — or with rows naming different types, or a choice of alternatives such as `Customer/Future` — it prints `no value class: …` and sets nothing; the value class is never guessed. If the label or the log line fails, the saved body stays and the script prints a warning — tell the user to add the label manually.

The issue body snapshots (`yaawn-<issue>-body-current.md`, `yaawn-<issue>-body.md`) go next to the plan file, in the plan's worktree's `.yaawn/plans/` — never the current worktree's or the main copy's.

Leave the working files under the plan's worktree's `.yaawn/plans/` in place — the developer cleans them up manually.

Once `save` succeeded, [record the usage](#record-the-usage) with `--issue <issue> --outcome done`.

## 6. Hand off

Tell the user: once every issue that belongs in the run has a saved plan, start a new session and run `/yaawn-implement <issue>`.

## Record the usage

At every end of the session — the job is done or the skill stops — run the recorder once, as the last command:

```sh
npx tsx .yaawn/skills/yaawn-implement/scripts/step-usage.ts finish document [--issue <n>] --outcome <done|failed>
```

- Record after `save-plan.ts save` succeeds, with `--issue <issue> --outcome done`.
- The skill stops before a successful save (`issue-worktree.ts --update` prints `FAIL`, no plan file, an error, the user declines to overwrite): `--outcome failed`, without `--issue` when the issue number is not known yet, else with it.
- Pass `--outcome done` only once the save succeeded; every other end passes `--outcome failed` — never `done` for a step that failed or did not finish. A missing or unknown value counts as `failed` and prints `step-usage: --outcome missing — treated as failed`.
- Pass `--issue` only with a positive integer (digits only, no `#`, URL, or spaces) — never interpolate any other text into the command.
- It appends one line with the step, issue, date and time, agent, duration, and token counts — never message content — to the issue's own log `.yaawn/metrics/runs/yaawn-<issue>.jsonl` in the issue's worktree — creating the worktree if it is missing — and deletes the marker. Without `--issue` nothing is recorded, committed, or pushed; the marker is still cleared. `npx @yaawn/workflow metrics` shows the line once the issue's branch is merged. A finish without a marker records, commits, and pushes nothing, so a second finish is harmless.
- When a conflict session settled a clash with main, it prints one `main: <file> — <how>` line per settled file last, after every other line. Relay them at the very end of the session, after the hand-off message, one line each, so the Developer checks how each file was settled.
- When it cannot tell with certainty which session ran the step, the line records the usage as `unassigned` — never another session's — and it prints one `step-usage: usage not assigned (<why>)` line; relay it in one line.
- With `--outcome done`, it then commits every change in the issue's worktree (`git add -A`, honouring `.gitignore`; hooks run) as `chore(yaawn): document step for #<n>` and pushes the issue's branch. With `--outcome failed`, it commits and pushes only the `.yaawn/metrics/` changes; every other change stays uncommitted. It never commits or pushes the main copy or the default branch.
- With `--outcome done`, relay the one `step-push:` line it prints in one line — `pushed document for #<n> to <branch> (<sha>)`, `nothing to push`, or `not pushed — <cause>; changes kept in <worktree>`. With `--outcome failed`, no `step-push:` line is printed: relay a `metrics-commit:` warning or the `--outcome missing` warning in one line if one appears, and tell the user the step failed. On `not pushed`, the changes stay in the worktree: tell the user to fix the cause and commit and push the issue's branch by hand.
- It never blocks the step: on any problem it prints one line and exits cleanly. Do not retry it or work around it; mention an error in one line and end as planned.
- The marker, that log line, and the commit and push are the recorder's writes and are allowed despite this skill's file rules. You still write only what the hard rule allows.
