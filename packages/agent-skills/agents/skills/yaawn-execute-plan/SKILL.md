---
name: yaawn-execute-plan
description: Execute the "Implementation Plan" from a GitHub issue — or of each parallel-labeled yaawn-split-story sub-issue in dependency order — resolve open questions with the human, implement, and summarize in ELI5. Does not write plans (use yaawn-save-plan), does not run verification itself (use yaawn-verify-executed-plan), and never commits or pushes.
disable-model-invocation: true
---

## Token economy

The transcript is re-sent on every turn. Keep it small:

- The **progress log** at `tmp/plans/<target>-progress.md` is the source of truth for what is done — not the conversation.
- Delegate implementation to subagents with self-contained prompts. Accept only a short summary back.
- If the progress log exists, a previous session was interrupted. Read it, report what is done, and resume from the first unfinished step.
- Do not compact the conversation. The progress log is the only checkpoint — compaction loses detail the log cannot recover.

## Working-tree rules

Apply these in this session and put them in every subagent prompt. Other subagents or sessions may edit the same working tree at the same time.

- Never commit or push.
- Never run `git checkout`, `reset`, `stash`, `restore`, or `clean`.
- Never revert or reformat changes you did not make.

## 1. Pre-flight

Run all commands from the repo root. `mkdir -p tmp/plans` first.

Gotcha: if `gh` is not authenticated, stop and report — do not try to work around it.

Run `git status --short`. If it lists changes, show them and ask whether to continue — the implementation edits the same working tree.

Find the **targets**:

```sh
gh api --paginate "repos/{owner}/{repo}/issues/<issue>/sub_issues" --jq '.[] | select(.state == "open" and any(.labels[]; .name == "parallel")) | {number, title, dependsOn: [(.body // "") | capture("\\*\\*Depends on:\\*\\*(?<refs>[^\\n]*)").refs | scan("#(\\d+)")[0] | tonumber]}'
```

Splitting is optional. An unsplit issue runs in single mode.

- **Single mode** — no output: the issue was never split, or its split is only marked in the acceptance criteria. The only target is `<issue>`.
- **Sub-issue mode** — one line per open sub-issue labeled `parallel` (created by `yaawn-split-story`). Each line is a target. Order them into **layers** by `dependsOn`, counting only dependencies that are themselves targets: layer 0 has none, each later layer depends only on earlier ones.

Stop and report if:

- a dependency that is not a target is still open (`gh issue view <n> --json state --jq .state`). A closed one counts as done. In single mode, check the issue's own `**Depends on:** #n` line.
- the dependencies between targets form a cycle.

## 2. Load the plans

For each target, read the issue with `gh issue view <target>`. If its "### LLM Plan" section has no content of its own — nothing besides HTML comments above the "#### Definition of Done" subsection — stop and report: the plan was never saved (use `yaawn-save-plan` first).

## 3. Resolve open questions

The **Answer** column of the "Open Questions" table in the issue is the only place answers live. A question is resolved when its Answer cell is filled.

Ask the human every unresolved question, all targets in one ask, each question prefixed with `#<target>`. Do not proceed on an unanswered question. Write each answer into its Answer cell (escape `|` as `\|`):

```sh
gh issue view <target> --json body --jq .body > tmp/plans/<target>-body.md
# fill the Answer cells in tmp/plans/<target>-body.md
gh issue edit <target> --body-file tmp/plans/<target>-body.md && rm tmp/plans/<target>-body.md
```

Then save each target's "Implementation Plan" section — answers included — to `tmp/plans/<target>-llm-plan.md`. Work from that file, not from chat.

## 4. Implement

### Single mode

The progress log is mandatory. If `tmp/plans/<target>-progress.md` does not exist, create it from this template. If it exists, resume from the first unfinished step (see Token economy).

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

### Sub-issue mode

Read the file paths in every target's `tmp/plans/<target>-llm-plan.md`. Targets that could run at the same time (no dependency path between them) and touch the same files run one after the other: treat the later one as depending on the earlier, and tell the human which targets you serialized and why.

Start each target as soon as all its dependencies are **done**, one subagent per target. Independent targets run in parallel. Prompt each with: `Follow steps 4 "Single mode" and 5 of .agents/skills/yaawn-execute-plan/SKILL.md for #<target>. The plan is in tmp/plans/<target>-llm-plan.md. Implement the steps yourself instead of delegating. Never ask the human. Return only: done or failed, and blockers.`

- **done** = every step in `tmp/plans/<target>-progress.md` is `- [x]`. Anything else is **failed**, and every target depending on it is **skipped**. Independent targets keep running.
- Targets already **done** at the start are not rerun.

## 5. Summarize

Before summarizing, check the progress log of every target. Resume from any unchecked step that is not `BLOCKED`.

Per target, read the progress log and write the ELI5 summary following `.agents/output-styles/yaawn-eli5.instructions.md` to `tmp/plans/<target>-summary.md`. Name every `BLOCKED` step and its blocker. Show the summaries — in sub-issue mode with each target's **done**/**failed**/**skipped** state.

## 6. Hand off verification

Never start a verification run yourself — `.agents/instructions/yaawn-verification-gates.instructions.md` applies. Verification is the final step of the plan pipeline and runs as its own skill: `/yaawn-verify-executed-plan <target>`.

That skill assigns every Definition of Done step to a check (`docs/definition-of-done.md`), runs the affected lint, typecheck, unit, and e2e suites, and lists the manual checks — the browser matrix from `apps/web-app/.browserslistrc`, StyleGuide compliance, and translations.

Keep the working files under `tmp/plans/` — `/yaawn-verify-executed-plan` removes them once verification has passed. If verification fails, they are needed to resume.

End by telling the developer to review the diff and run `/yaawn-verify-executed-plan <target>` for each **done** target.
