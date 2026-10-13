Implement the "Implementation Plan" of GitHub issue #<target>. This is an unattended overnight run: never ask the human. Every open question is already answered in the issue.

## Token economy

The transcript is re-sent on every turn. Keep it small:

- The **progress log** at `.yaawn/plans/yaawn-<target>-progress.md` is the source of truth for what is done — not the conversation.
- Delegate each implementation step to a subagent with a self-contained prompt. Accept only a short summary back.
- If the progress log exists, a previous session was interrupted. Read it and resume from the first unfinished step.
- Do not compact the conversation. The progress log is the only checkpoint — compaction loses detail the log cannot recover.

## Working-tree rules

Apply these in this session and put them in every subagent prompt. Other sessions edit the same working tree at the same time.

- Never commit or push.
- Never run `git add`, `merge`, `rebase`, `checkout`, `reset`, `stash`, `restore`, or `clean` — staging, committing, merging, and rebasing is always the human's task.
- Never revert or reformat changes you did not make.

## 1. Load the plan

Run all commands from the repo root. Read the issue with `gh issue view <target>`. If its "### LLM Plan" section has no content of its own — nothing besides HTML comments above the "#### Definition of Done" subsection — stop and report: the plan was never saved.

The plan must follow branch by abstraction: introduce the abstraction at the seam with the current behaviour behind it, add the new implementation, and switch between the two with the feature flag. Flag off must equal today's behaviour. If any of these steps is missing from the plan, stop and report — do not invent them.

The **Answer** column of the "Open Questions" table in the issue is the only place answers live. Never ask, and never write answers anywhere else.

Save the "Implementation Plan" section — answers included — to `.yaawn/plans/yaawn-<target>-llm-plan.md` (`mkdir -p .yaawn/plans` first). Work from that file, not from chat.

## 2. Implement

The progress log is mandatory. If `.yaawn/plans/yaawn-<target>-progress.md` does not exist, create it from this template. If it exists, resume from the first unfinished step (see Token economy).

```markdown
# Progress: #<target> — <title>

## Steps
- [ ] Step 1 — <one-line note when done>
- [ ] Step 2 — <one-line note when done>
```

For each step, delegate to a subagent that can read and write files, with a self-contained prompt containing:

- The step description, owning bounded context, and file paths from the plan
- Relevant design decisions and answered questions from the plan
- Instruction to follow repo conventions (`AGENTS.md`, `/yaawn-clean-code`) and the working-tree rules above
- Instruction to write code that runs in every browser targeted by `apps/web-app/.browserslistrc` — read the file for the current targets; no browser-only APIs or CSS/JS features outside them
- Instruction to return only: files changed, what was done, any blockers

If steps touch disjoint files, delegate them in parallel. Otherwise run sequentially.

After each subagent returns, mark the step done in the progress log with a one-line note. If it reports a blocker, leave the step unchecked as `- [ ] Step <n> — BLOCKED: <blocker>` and continue with the next step that does not depend on it.

## 3. Summarize

Before summarizing, resume from any unchecked step in the progress log that is not `BLOCKED`.

Read the progress log and write the ELI5 summary following `.agents/output-styles/yaawn-eli5.instructions.md` to `.yaawn/plans/yaawn-<target>-summary.md`. Name every `BLOCKED` step and its blocker.

## 4. Stop

Never run tests, builds, or lint — not even a single targeted spec. Verification is `/yaawn-verify-executed-plan`'s job: the developer runs it in the morning. Keep the working files under `.yaawn/plans/`.
