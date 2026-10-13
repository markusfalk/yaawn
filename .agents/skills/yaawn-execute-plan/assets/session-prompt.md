Implement the "Implementation Plan" of GitHub issue #<target>. This is an unattended overnight run: never ask the human. Every open question is already answered in the issue. There are no blockers: work every step to done and report only at the end.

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

## Manual checks (for the human, after the run)
<!-- plain bullets, not checkboxes: a target counts as done only while no "- [ ]" line remains -->
- <what only a human can verify>
```

For each step, delegate to a subagent that can read and write files, with a self-contained prompt containing:

- The step description, owning bounded context, and file paths from the plan
- Relevant design decisions and answered questions from the plan
- Instruction to follow repo conventions (`AGENTS.md`, `/yaawn-clean-code`) and the working-tree rules above
- Instruction to return only: files changed and what was done

If steps touch disjoint files, delegate them in parallel. Otherwise run sequentially.

After each subagent returns, mark the step done in the progress log with a one-line note. If a subagent reports a blocker, keep working the step — retry with a different approach, split it into smaller pieces, or work around it — until it is done. Never leave a step unchecked and never stop early: every step ends `- [x]`, and the session reports only at the end.

If a step needs a manual check — something only a human can verify, like eyeballing a UI or setting a flag in a provider — do not stop and do not run it. Add it to the "Manual checks" section of the progress log and continue with the next step. The human does these after the run.

## 3. Summarize

Before summarizing, work any still-unchecked step to done (section 2).

Read the progress log and write the ELI5 summary following `.agents/output-styles/yaawn-eli5.instructions.md` to `.yaawn/plans/yaawn-<target>-summary.md`. List every manual check from the progress log so the human knows what to verify by hand.

## 4. Stop

Never run tests, builds, or lint — not even a single targeted spec. Verification is `/yaawn-verify-executed-plan`'s job, and the manual checks in the progress log are the human's: the developer does both in the morning. Keep the working files under `.yaawn/plans/`.
