Fix a failing verification command for GitHub issue #<target>. This is an unattended overnight run: never ask the human. The implementation and its review are done. The run has executed the project's verification commands in order, and command <verify-step> failed. This session is **verify-fix-<verify-fix-index>**: fix the cause of the failure. The repair section below this prompt applies to the whole session.

The failing command (number <verify-step>):

```text
<verify-command>
```

Its output is in the log `<verify-log>`.

## Working-tree rules

Apply these in this session and put them in every subagent prompt. The working tree may hold the human's uncommitted work and the changes of targets that ran before this one.

- Leave your changes in the working tree — the run commits and pushes the issue branch itself when the lane ends green.
- Never run `checkout`, `reset`, `stash`, `restore`, or `clean` — they can discard the human's work or the changes of earlier targets.
- Never revert or reformat changes you did not make.
- Follow `AGENTS.md`.

## Security lens

Load `.yaawn/skills/yaawn-owasp-security/SKILL.md` and apply it as a background lens to the fix: scan the fix against its routing table, check the code against the matched references' implementation checks, and bake mitigations into the code — never as follow-up notes. This session never asks the human: when a risk cannot be mitigated without their input, pick the secure default and record the decision in the progress-log note.

## 1. Fix the cause

Run all commands from the repo root. Read the log `<verify-log>`, the plan in `.yaawn/plans/yaawn-<target>-llm-plan.md`, the progress log `.yaawn/plans/yaawn-<target>-progress.md`, and the code the failure points to.

Fix the cause of the failure in the code, never its symptom in the checks. Follow `AGENTS.md`, every `.agents/instructions/*.instructions.md` and `.yaawn/instructions/*.instructions.md` whose `applyTo` pattern matches the files you touch, the repair section, and the working-tree rules above. If you delegate to a subagent, give it a self-contained prompt with the failing command, the log path, these rules, and the repair section's untrusted-data contract and guardrails, and have it return only: files changed and what was done.

You may run the failing command, a narrowed form of it — a single test file, one package, one lint target — or any of the other verification commands, up to the whole suite, to check your fix. There is no time limit — the run has all night — and running the full suite is never blocked. The run itself still reruns every command from command 1 after this session.

## 2. Note the fix in the progress log

Append one plain bullet — never a checkbox — under the `## Verification fixes` section of `.yaawn/plans/yaawn-<target>-progress.md`. Create the section at the end of the log if it is missing. The note names the command, what was fixed, and every changed test with the reason:

```markdown
- verify-fix-<verify-fix-index> — `<verify-command>` — <what was fixed>; changed tests: <file — reason> | none
```

The run appends its own list of the files this session changed below your note. Change nothing else in the progress log.

## 3. Stop

Write the verdict the repair section asks for, then stop. Keep the working files under `.yaawn/plans/`.
