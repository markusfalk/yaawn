---
name: yaawn-design
description: "Turn a GitHub issue into a grilled implementation plan. Give it an issue number. Discusses the design first, explores the codebase only when the discussion needs it, turns the feature flag decision /yaawn-refine recorded into a rollout strategy (feature flag, branch by abstraction, or ship directly), and records every decision. Writes the plan to a file for /yaawn-document. Use when: plan issue #N, create an implementation plan, grill a design before coding."
argument-hint: "<issue-number>"
disable-model-invocation: true
metadata:
  github-repo: https://github.com/markusfalk/yaawn
  author: markusfalk
---

# Design

Produce an implementation plan for a GitHub issue and write it to `.yaawn/plans/yaawn-<issue>-plan.md` in the issue's own worktree — never in the main copy. Do not implement anything and do not save the plan to the issue — the user runs `/yaawn-document` in a new session once satisfied.

**First action — bring the main copy up to date.** Before anything else, run:

```sh
npx tsx .yaawn/skills/yaawn-implement/scripts/main-copy-sync.ts
```

It prints nothing and exits 0 when the main copy is up to date or was brought up to date — only then go on, and never mention it. If it prints `FAIL <reason>`, exits nonzero, or cannot start, stop the step: show the reason — or the command's error output when no `FAIL` line was printed — start no usage meter, record no usage, change no issue, and open no worktree.

**Second action — start the usage meter.** Right after the main copy sync and before Step 0 and any other work, run:

```sh
npx tsx .yaawn/skills/yaawn-implement/scripts/step-usage.ts start design
```

It notes the step's start time in a git-ignored marker under `.yaawn/metrics/step-markers/` in the main copy, so the step's token usage can be recorded in the issue's worktree when it ends — see [Record the usage](#record-the-usage). It prints one `step-usage: started` line with a start id: once that line is in this session's own log, it tells the recorder which session ran the step, so never hide or discard the command's output. It never blocks the step: on any problem it prints one line and exits cleanly; continue either way.

**Step 0 — use the Developer persona. Read `.yaawn/personas/yaawn-developer.md` first, right after starting the usage meter and before any other work, and work in that persona for the whole session. This skill plans; it does not code.**

**Hard rule: plan only, no code.** Write only in the issue's worktree: under `<worktree>/.yaawn/plans/` — the decision log, the plan file, exploration briefs — and the two things the grill keeps current there, the project glossary `<worktree>/.yaawn/yaawn-project-glossary.md` and confirmed ADRs under `<worktree>/.yaawn/adr/<domain>/` (see [2. Grill](#2-grill)). The only other writes are the main copy sync's fast-forward of the main copy (first action), the issue's worktree that `issue-worktree.ts` creates, the update's writes in that worktree — its commit of uncommitted work, its merge of main, and the conflict session's edits to the clashing files (see [1. Load the issue](#1-load-the-issue)) — and the usage recorder's writes — its marker, its log line, and, with `--outcome done`, its commit and push of the issue's worktree (see [Record the usage](#record-the-usage)). Never touch any other source file, config, or doc, and never write a file in the main copy yourself — a change there is on no issue's branch and never reaches the pull request. Never run builds, tests, or lint. Code is `/yaawn-implement`'s job.

**The plan file is the deliverable.** It is the only handover to `/yaawn-document`, which reads nothing but that file. Once the grill (step 2) is done, never end the session — no final turn, no confirmation question, no waiting for the user — until `<worktree>/.yaawn/plans/yaawn-<issue>-plan.md` exists on disk and has been reviewed (step 4). A session that ends with only the decision log is a failed handover.

Out of scope: writing code, editing the issue — its body, title, and every label except the state label move in [step 5](#5-hand-off) — creating the feature flag in the flag provider.

This is the second step of the yaawn pipeline: `/yaawn-refine` → `/yaawn-design` → `/yaawn-document` → `/yaawn-implement` → `/yaawn-verify`. Every skill starts in a new session and works only from files and the issue — never from an earlier conversation. Do only what the later skills do not:

- `/yaawn-document` writes the plan file and a "Human Readable" summary into the issue and moves its state label to `Yaawn: To Be Implemented`.
- `/yaawn-implement` resolves open questions, applies code-level guidance (clean code), and hands over to verification.
- `/yaawn-verify` runs the final verification; the developer runs it after `/yaawn-implement` finishes. For a prototype, `/yaawn-extract-learnings` replaces it (see [Prototypes](#prototypes)).

Use skills that serve planning — `/yaawn-grill-design`. Always load the `yaawn-owasp-security` background lens and apply it silently while grilling and writing the plan. Do not load code-level skills; they belong to `/yaawn-implement`. Subagents must not run builds, lint, or tests.

## Token economy

The transcript is re-sent on every turn, and a long grill grows it fast. Keep it small:

- The **decision log** at `<worktree>/.yaawn/plans/yaawn-<issue>-decisions.md` is the full source of truth for every fact and every resolved question — not the conversation.
- Append each decision to the log the moment it is resolved, before asking the next round. The one-line log entry is what persists; the Q&A exchange does not need to stay in context.
- Explore just in time, not upfront: the grill starts from the issue, and an exploration subagent goes out only when the discussion first needs its facts (see [references/exploration.md](./references/exploration.md)). An exploration the discussion never needs never runs.
- Delegate exploration to subagents. They write their facts to the log themselves and return one line.
- Build the plan from the decision log, not from the conversation.
- Compaction is allowed at any time — the log is complete. After a compaction, re-read the decision log before the next round.

## 1. Load the issue

If no issue is given, ask for one. Read it with `gh issue view <number> --json title,body,labels` — title, story, acceptance criteria, labels, and any existing "Implementation Plan" section. If the labels include `Yaawn: Prototype`, the issue is a prototype: follow "Prototypes" below for the whole session.

Once the issue number is known, before writing any file, open the issue's worktree:

```sh
npx tsx .yaawn/skills/yaawn-implement/scripts/issue-worktree.ts <issue> --update --step design
```

It creates the issue's worktree from the main copy — sibling folder `yaawn-<n>-<slug>` on branch `yaawn/<n>-<slug>` — one shared name from the issue number and title slug — or branch `prototype/yaawn-<n>-<slug>` for a prototype — or reuses an existing one, and prints `worktree: <path>`. It finds an existing branch by issue number, locally or on the remote, so a renamed issue's branch is found and keeps its old name; a branch without a worktree gets one under that name (see [Finding an issue's branch](../../../.yaawn/yaawn-worktrees.md#finding-an-issues-branch)). Use that path as `<worktree>` for the whole session. Every plan file goes to `<worktree>/.yaawn/plans/` — the decision log, the plan file, and the subagents' appends; never the main copy's `.yaawn/plans/`. The session itself may keep running in the main copy; only the file paths change.

`--update` then brings the worktree up to date with the remote default branch, so the glossary and ADRs the grill reads are the team's current ones. Up to date: nothing changes and nothing more is printed. Behind: it commits the worktree's uncommitted changes first, then fast-forwards a branch without own commits or merges main into it. A clash gets one headless conflict session that edits only the clashing files; once it is settled, the merge is committed silently, and the recorder prints how each file was settled at the step's end. Never resolve a clash yourself and never run a git command on the worktree for it.

If it prints a `FAIL` line — `FAIL main not merged — …; worktree left as it was` for a clash the session could not settle or an unreachable remote, `FAIL #<issue> has more than one branch — …; keep one, then rerun` when the issue has two or more branches, `FAIL could not list the issue branches on <remote> — remote unreachable: …` when the remote cannot be asked for the issue's branches, a `FAIL` naming a missing worktree folder or a folder in the way, or a `FAIL` naming a git operation in progress or an active overnight run on the issue — or it cannot start, stop before any other work: show the line, or the command's error output when no `FAIL` line was printed, and [record the usage](#record-the-usage) with `--outcome failed`. The worktree is as it was, uncommitted changes included — unless the line ends `worktree NOT restored — check <path> (…)`: then the update could not be undone, so name that worktree and say a merge or partial edits may remain in it.

Ensure `<worktree>/.yaawn/plans/` exists (`mkdir -p <worktree>/.yaawn/plans`), then check for a previous session: read [references/resume.md](./references/resume.md) and follow the case that matches the files left behind. If no decision log exists, read [references/decision-log.md](./references/decision-log.md), create `<worktree>/.yaawn/plans/yaawn-<issue>-decisions.md` with a `# Decisions: #<issue> — <title>` heading and an empty `## Decisions` section, then seed it from the issue (its "Settled in the issue") — including the `Rollout flag` row, which step 2's [Rollout flag](#rollout-flag) turns into the rollout strategy. Never recreate or overwrite an existing log.

If the issue already has an "Implementation Plan" section beyond the two tables `/yaawn-refine` fills, tell the user a plan exists and summarize it in one or two lines. The grill in step 2 will reconsider it — challenge each existing step against the current codebase and domain model, and refine it rather than starting from scratch. Do not silently discard the existing plan. If the user wants to start fresh instead, they must say so explicitly.

Gotchas:

- If `gh` is not authenticated, stop and report — do not try to work around it.

## 2. Grill

Run a `/yaawn-grill-design` session on the issue's implementation design. Start from the issue itself — no exploration runs before the first round. It appends every decision to this skill's decision log (`<worktree>/.yaawn/plans/yaawn-<issue>-decisions.md`, in the format of [references/decision-log.md](./references/decision-log.md)). Follow that skill fully — question rounds, a recommended answer for each, code exploration over questions. Skip its scope check; the story is settled input and `/yaawn-refine` owns the split. The topic "Domain boundaries" in [references/design-topics.md](./references/design-topics.md) is a must-ask topic, and "Rollout strategy" there is asked only as [Rollout flag](#rollout-flag) below allows: read it before asking about domain ownership or how the change ships, and never put either in a bulk round. They replace the design checklist's matching branches — "Domain boundaries" covers _Domain_, "Rollout strategy" settles the switch-off and rollback question in _Rollout_ (its migration question stays).

Tell `/yaawn-grill-design` that every `(from issue)` decision in the log is settled — must-ask topics and the `Rollout flag` row included; a `flag: yes` decision still triggers the seam exploration.

Tell it too that `<worktree>` is the issue's worktree: it reads and writes the project glossary and the ADRs there — `<worktree>/.yaawn/yaawn-project-glossary.md` and `<worktree>/.yaawn/adr/<domain>/` — never in the main copy, so they ship with the issue's pull request.

The grill reads the accepted ADRs of the issue's domain — that domain only, as `.yaawn/yaawn-adr.md` describes. Tell it to log each of them that constrains this issue's plan the moment it is read, in the format of [references/decision-log.md](./references/decision-log.md): `- <topic>: <what the ADR requires for this issue> — settled by <ADR file name> (from ADR)`. The plan is built from the log, so only a logged ADR reaches the plan. A `(from ADR)` decision is settled like a `(from issue)` one: never re-ask it, and when an answer contradicts it, ask whether the ADR should be reversed.

Keep each round tight: log every decision from a round before asking the next round. Do not re-litigate resolved questions — the log has them. Decisions marked `(from issue)` were settled in `/yaawn-refine`: never re-ask them; build on them, and raise one only when the codebase contradicts it. When a question needs code exploration beyond a quick read, delegate it to an exploration subagent and log the findings. The domain and seam explorations go out just in time — read [references/exploration.md](./references/exploration.md) the first time the grill needs domain facts or the rollout strategy is settled with a feature flag (`flag: yes`).

Do not draft the plan during the grill. The grill is done when every branch of the design tree is resolved. Override the grill skill's ending, which waits for the user to confirm before writing anything: here the plan file **is** the confirmation. In the same turn as the last grill answer — after logging it — write the plan file (step 3). Do not end your turn, do not ask the user to confirm, do not wait for a follow-up message. If the user says "done", "looks good", or similar, that is the signal to write the plan file now, not to stop. The same applies when a resumed session finds the frontier already empty: go straight to step 3.

### Rollout flag

`/yaawn-refine` owns the feature flag decision and records it as a `Rollout flag` row in the issue's `### Design Decisions` table, its choice `flag: yes` or `flag: no` plus the product owner's reason. Never ask whether the change needs a feature flag — only a malformed row is asked again. Turn the row into the rollout strategy:

- **`flag: yes`** — the change ships behind a feature flag. Ask only one question: branch by abstraction + feature flag, or feature flag only. Both use a flag, so never offer ship directly. The seam exploration still runs.
- **`flag: no`** — ship directly. Do not ask; log the rollout strategy as ship directly with the recorded reason.
- **No row** — ship directly. Do not ask; log the rollout strategy as ship directly with the reason "no feature flag decision recorded in /yaawn-refine".
- **Malformed row** — its choice is neither `flag: yes` nor `flag: no`. Never guess: ask "Does this change need a feature flag?" once in this session and log the answer. A resumed session finds the answer in the log and does not ask again.
- **Contradicted by the codebase** — the recorded decision does not fit what the code shows, for example `flag: yes` where no runtime can switch the change off. Never silently re-decide: plan by the recorded decision and record an open question in the plan's `### Questions` table, owned by the product owner, naming the contradiction.

### Prototypes

A prototype (label `Yaawn: Prototype`) is a throwaway build of a feature idea, tested with customers on a `prototype/` branch that is never merged. Its goal and success criteria are in the issue's `## Goal`; what customers try is in `## What Will Be Built`. The plan aims at the fastest build that runs the experiment — not at production quality:

- **Grill:** skip the design checklist's _Verification_ branch and every clean-code or code-quality question. Log them as `- Verification: n/a — prototype` and `- Clean code: n/a — prototype`, so a resumed session does not raise them.
- **Plan:** use the same template (step 3), but the `### LLM Plan` steps never include test steps or code-quality requirements, and the `### Design Decisions` table gets a `No tests` row reading `prototype` and a `Learnings` row (see step 3).
- **Glossary and ADRs:** tell `/yaawn-grill-design` to write none. The `prototype/` branch is never merged, so they would never reach the default branch. Log a new term or an ADR-worthy decision in the decision log instead, the latter marked ` [ADR]`.

## 3. Write the plan

Read the decision log and build the plan from it — not from the conversation. Read [references/plan-template.md](./references/plan-template.md) now and write the plan to `<worktree>/.yaawn/plans/yaawn-<issue>-plan.md` in its structure, following every rule there — `/yaawn-document` copies each subsection into the issue by its heading.

Verify the write before continuing: `test -f <worktree>/.yaawn/plans/yaawn-<issue>-plan.md` must succeed. The plan is not written until the file exists — a plan that exists only in chat is a failed session, because `/yaawn-document` reads only the file. If the test fails, write the file again.

In chat, link the plan file and list the plan's steps one line each, plus the rollout strategy and — where used — the flag key. The user reviews the full plan in the file.

## 4. Review the plan

Review the plan in two parts, both in the main session — no exploration subagent. The plan is built from the decision log, whose entries were verified against the codebase when written; a subagent re-read would re-confirm old facts at the cost of a full round-trip and a longer transcript.

Read [references/plan-review.md](./references/plan-review.md) and run both parts: the **self-check** against the decision log, and — only for branch by abstraction — the **seam caller check**.

Append accepted corrections to the decision log first, then apply them to the plan file — a plan file newer than the log marks the session as complete for a later resume. In chat, report them as a short list — do not re-present the whole plan. If a failure contradicts a grill decision, raise it with the user instead of overriding the decision. If everything passes, say so in one line.

**Do not run `/yaawn-document` and do not edit the issue — the only issue change this skill makes is the state label move in step 5.**

## 5. Hand off

`<worktree>/.yaawn/plans/yaawn-<issue>-plan.md` is now the reviewed plan. Once the handover check below passes, move the state label, then [record the usage](#record-the-usage) with `--issue <issue> --outcome done` before the hand-off message. If the user asks for changes, grill them, log them, and update the plan file — then review again (step 4).

Before ending, check the handover artifact: `test -f <worktree>/.yaawn/plans/yaawn-<issue>-plan.md` must succeed. If it is missing, go back to step 3 and write it — never tell the user to run `/yaawn-document` without the file on disk; `/yaawn-document` stops with an error when the file is missing.

**Move the state label.** Only after the handover check passed — and before the usage recorder — run once:

```sh
npx tsx .yaawn/skills/yaawn-implement/scripts/state-label.ts <issue> design
```

- `<issue>` is the validated issue number — digits only; never interpolate any other text into the command.
- It moves the issue to `Yaawn: To Be Documented` and prints `state label: #<issue> → Yaawn: To Be Documented`. It creates the label if missing, adds it first, then removes every other state label, and leaves type, value, and implementation-group labels alone. Running it twice changes nothing.
- This is the only issue edit allowed in this skill: never change the issue's body, title, or any other label.
- A session that stops before the handover check passes moves nothing. Changes after the hand-off and a second review run it again harmlessly — the label already reads `Yaawn: To Be Documented`.
- If it prints `WARN state label not moved — <cause>; rerun: <command>`, the plan still counts as handed over — relay the warning with its rerun command in one line and go on. Do not retry or work around it.

End by telling the user: start a new session and run `/yaawn-document <issue>` once satisfied — it saves the plan into the issue and moves the label to `Yaawn: To Be Implemented`. For a prototype, add that after `/yaawn-implement` the next step is `/yaawn-extract-learnings <issue>`, not `/yaawn-verify`.

## Record the usage

At every end of the session — the job is done or the skill stops — run the recorder once, as the last command:

```sh
npx tsx .yaawn/skills/yaawn-implement/scripts/step-usage.ts finish design --issue <n> --outcome <done|failed>
```

- Record after step 4's review, once the handover check passes, before the hand-off, with `--issue <issue> --outcome done`. Later changes and a second review record nothing more — the marker is gone.
- The skill stops before that (`gh` is not authenticated, `issue-worktree.ts --update` prints `FAIL`, the session ends without a reviewed plan file, …): `--outcome failed`, with `--issue <issue>` when the issue number is known, else without `--issue`.
- Pass `--outcome done` only once the handover check passed; every other end passes `--outcome failed` — never `done` for a step that failed or did not finish. A missing or unknown value counts as `failed` and prints `step-usage: --outcome missing — treated as failed`.
- Pass `--issue` only with a positive integer (digits only, no `#`, URL, or spaces) — never interpolate any other text into the command.
- It appends one line with the step, issue, date and time, agent, duration, and token counts — never message content — to the issue's own log `.yaawn/metrics/runs/yaawn-<issue>.jsonl` in the issue's worktree — creating the worktree if it is missing — and deletes the marker. Without `--issue` nothing is recorded, committed, or pushed; the marker is still cleared. `npx @yaawn/workflow metrics` shows the line once the issue's branch is merged. A finish without a marker records, commits, and pushes nothing, so a second finish is harmless.
- When a conflict session settled a clash with main in step 1, it prints one `main: <file> — <how>` line per settled file last, after every other line. Relay them at the very end of the session, after the hand-off message, one line each, so the Developer checks how each file was settled.
- When it cannot tell with certainty which session ran the step, the line records the usage as `unassigned` — never another session's — and it prints one `step-usage: usage not assigned (<why>)` line; relay it in one line.
- With `--outcome done`, it then commits every change in the issue's worktree (`git add -A`, honouring `.gitignore`; hooks run) as `chore(yaawn): design step for #<n>` and pushes the issue's branch. With `--outcome failed`, it commits and pushes only the `.yaawn/metrics/` changes; every other change stays uncommitted. It never commits or pushes the main copy or the default branch.
- With `--outcome done`, relay the one `step-push:` line it prints in one line — `pushed design for #<n> to <branch> (<sha>)`, `nothing to push`, or `not pushed — <cause>; changes kept in <worktree>`. With `--outcome failed`, no `step-push:` line is printed: relay a `metrics-commit:` warning or the `--outcome missing` warning in one line if one appears, and tell the user the step failed. On `not pushed`, the changes stay in the worktree: tell the user to fix the cause and commit and push the issue's branch by hand.
- It never blocks the step: on any problem it prints one line and exits cleanly. Do not retry it or work around it; mention an error in one line and end as planned.
- The marker, that log line, and the commit and push are the recorder's writes and are allowed despite this skill's file rules. You still write only what the hard rule allows.
