# Yaawn

Yaawn is a workflow of agent skills (`/yaawn-*`) that takes a GitHub issue from refinement to verified implementation. This glossary pins the language of unattended overnight runs.

## Language

**Run**:
An unattended overnight execution of saved implementation plans, launched by `/yaawn-execute-plan` and driven by its orchestrator script.
_Avoid_: batch, job, pipeline

**Target**:
One unit of work inside a run — the issue itself in single mode, or each parallel-labeled sub-issue in sub-issue mode.
_Avoid_: task, work item

**Target state**:
Where a target is in its run: pending, running, done, failed, skipped. Done requires a clean session exit and a fully checked progress log.
_Avoid_: status, phase

**Session**:
The `copilot` CLI process the orchestrator starts for one target, running the session prompt unattended.
_Avoid_: run, target

**Progress log**:
`.yaawn/plans/yaawn-<target>-progress.md` — the source of truth for what a target has finished; one checkbox per plan step.
_Avoid_: run log, transcript

**Stream**:
The run's full output — orchestrator lines and rendered session output — shown live in the launch terminal and mirrored line-by-line to the run log.
_Avoid_: transcript, log

**Run log**:
`.yaawn/plans/yaawn-<issue>-overnight-output.log` — the mirrored stream; the copy the agent reads while the human reads the terminal.
_Avoid_: progress log, session transcript

**Summary**:
`.yaawn/plans/yaawn-<target>-summary.md` — the plain-language ELI5 summary a session writes when it finishes.
_Avoid_: run log, report

## Relationships

- A **Run** has one or more **Targets**; each **Target** runs in exactly one **Session**
- Each **Session** keeps a **Progress log** and writes a **Summary**
- The **Stream** carries every **Target state** change, each target's step count, and the live output of the session's work; it is mirrored to the **Run log**
- A **Target** is done when its **Session** exits cleanly and its **Progress log** is fully checked

## Example dialogue

> **Dev:** "The stream shows `#4 running` for an hour — is the run stuck?"
> **Domain expert:** "Read the tail of the run log: if the session's tool output is still flowing, the target is working. The timestamped state line only moves when a target changes state."

## Flagged ambiguities

- "stream" was used for both the terminal output and what the agent reads — resolved: one stream, two readers (the terminal for the human, the run log for the agent).
- "task" in the issue's acceptance criteria maps to the session's tool executions (rendered from the session's JSONL events), not to plan steps — steps are counted in the progress log.
