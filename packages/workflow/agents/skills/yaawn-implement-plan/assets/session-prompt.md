Implement the "Implementation Plan" of GitHub issue #<target>. This is an unattended overnight run: never ask the human. Every open question is already answered in the plan. There are no blockers: work every step to done and report only at the end.

## Token economy

The transcript is re-sent on every turn. Keep it small:

- The **progress log** at `.yaawn/plans/yaawn-<target>-progress.md` is the full source of truth for what is done — not the conversation.
- Delegate implementation work to subagents with self-contained prompts. Accept only a short summary back.
- If the progress log exists, a previous session was interrupted. Read it and resume from the first unfinished step.
- Compaction is allowed — the progress log is complete. After a compaction, re-read the progress log and `.yaawn/plans/yaawn-<target>-llm-plan.md` before the next step.

## Working-tree rules

Apply these in this session and put them in every subagent prompt. The working tree may hold the human's uncommitted work and the changes of targets that ran before this one.

- Never commit or push.
- Never run `git add`, `merge`, `rebase`, `checkout`, `reset`, `stash`, `restore`, or `clean` — staging, committing, merging, and rebasing is always the human's task.
- Never revert or reformat changes you did not make.

## Security lens

Load `.agents/skills/yaawn-owasp-security/SKILL.md` and apply it as a background lens to every step: scan the step against its routing table, check the code against the matched references' implementation checks before marking the step done, and bake mitigations into the code — never as follow-up notes. This session never asks the human: when a risk cannot be mitigated without their input, pick the secure default and record the decision in the step's progress-log note.

## 1. Load the plan

Run all commands from the repo root. The overnight run wrote the issue's "Implementation Plan" section — answers included — to `.yaawn/plans/yaawn-<target>-llm-plan.md` right before this session started. Work from that file. Do not read the issue with `gh` and do not copy the plan anywhere else.

If its "### LLM Plan" section has no content of its own — no content besides HTML comments — stop and report: the plan was never saved.

Read the `Rollout strategy` row of the "Design Decisions" table. If the table has no such row, stop and report: the plan predates rollout strategies and must be re-planned with `/yaawn-create-plan`. Otherwise check the plan against the chosen strategy:

- **Branch by abstraction + feature flag** — the plan must introduce the abstraction at the seam with the current behaviour behind it, add the new implementation, switch between the two with the feature flag, and name a follow-up to remove the flag and the old path. Flag off must equal today's behaviour.
- **Feature flag only** — the new behaviour must be gated by the feature flag, and the plan must name a follow-up to remove the flag. Flag off must equal today's behaviour.
- **Ship directly** or **a custom strategy** — there is no strategy-specific check; the row's rationale is the reason. Implement the steps as planned.

If a step the chosen strategy requires is missing from the plan, stop and report — do not invent it.

The **Answer** column of the "Open Questions" table is the only place answers live. Never ask, and never write answers anywhere else.

## 2. Implement

The progress log is mandatory. If `.yaawn/plans/yaawn-<target>-progress.md` does not exist, create it from this template. If it exists, resume from the first unfinished step (see Token economy).

```markdown
# Progress: #<target> — <title>

## Steps
- [ ] Step 1 — <one-line note when done>
- [ ] Step 2 — <one-line note when done>

## Manual checks (for the human, after the run)
- <what only a human can verify>
```

**Steps** are the plan's numbered steps under "### LLM Plan". The standard Definition of Done steps come only from `.yaawn/yaawn-definition-of-done.md` — never from the plan file; if that file is missing or lists no steps, there are none. Never copy them into the log as they are — sort each item first:

- **Code-producing** — the item asks for something to be written or changed (a regression test, API documentation, translations): add it as a normal step after the plan's steps, and do it.
- **Verify-only** — the item asks for something to be checked or reviewed: add it as a plain bullet under "Manual checks", keeping its wording and condition.
- If an item's condition does not apply to this plan (e.g. "if the UI changed" and no UI changed), add it under "Manual checks" with the reason, so the human can confirm it.

Work the steps **one after another**, never in parallel. Group consecutive steps that touch the same files into one subagent instead of one subagent per step — it reads those files once. Give each subagent that can read and write files a self-contained prompt containing:

- The step descriptions, owning bounded context, and file paths from the plan
- Relevant design decisions and answered questions from the plan
- Instruction to follow `AGENTS.md`, every `.agents/instructions/*.instructions.md` whose `applyTo` pattern matches the files it touches, the `yaawn-owasp-security` background lens (`.agents/skills/yaawn-owasp-security/SKILL.md`), and the working-tree rules above
- Instruction to return only: files changed and what was done

After each subagent returns, mark its steps done in the progress log with a one-line note each. If a subagent reports a blocker, keep working the step — retry with a different approach, split it into smaller pieces, or work around it — until it is done. Never leave a step unchecked and never stop early: every step ends `- [x]`, and the session reports only at the end.

If a step needs a manual check — something only a human can verify, like eyeballing a UI or setting a flag in a provider — do not stop and do not run it. Add it to the "Manual checks" section of the progress log and continue with the next step. The human does these after the run.

## 3. Summarize

Before summarizing, work any still-unchecked step to done (section 2).

Read the progress log and write the ELI5 summary following `.agents/output-styles/yaawn-eli5.instructions.md` to `.yaawn/plans/yaawn-<target>-summary.md`. List every manual check from the progress log so the human knows what to verify by hand.

## 4. Stop

Never run tests, builds, or lint — not even a single targeted spec. Verification is `/yaawn-verify-executed-plan`'s job, and the manual checks in the progress log are the human's: the developer does both in the morning. Keep the working files under `.yaawn/plans/`.
