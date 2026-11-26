# Review: #164 — chunk 13 of 17

## Verdict

blocking: 4
findings: 4

The classifier has several cases that can stop a repairable lane or wait for the wrong reset time. Both files were reviewed against the requested axes.

## Findings

### 1. Script references are mistaken for declared dependencies

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.ts:433`
- **What is wrong:** The plan's step 9 treats a missing tool as outside when no manifest or lockfile declares it. Searching the entire manifest for a token also matches a mere invocation: `{"scripts":{"test":"foo"}}` makes a missing `foo` look declared even when there is no dependency or lockfile entry. The lane then spends repair sessions on an undeclared tool instead of ending with the install instruction.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.ts`, inspect declaration fields or lockfile entries rather than arbitrary manifest text, so a command mentioned only in a script does not count as a declared dependency.

### 2. Declared tools beyond the search limits are treated as undeclared

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.ts:443`
- **What is wrong:** Step 9 requires searching the project's manifests and lockfiles, but this search stops at two directory levels, 200 manifests and 8 MiB per file. For example, a dependency in `apps/team/service/package.json` is never examined. An exit 127 for that declared tool is classified as an outside cause, ending the lane and skipping remaining targets instead of allowing repair to install it. Read errors are likewise treated as proof that the tool is absent.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.ts`, search the applicable project manifests and lockfiles without interpreting an incomplete or unreadable search as proof that a tool is undeclared.

### 3. Vibe's answer can be mistaken for a session failure

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.ts:249`
- **What is wrong:** The last ten nonempty stdout lines are treated as error evidence even when they are the agent's ordinary answer. If a failed session ends with an explanation quoting `login expired`, `usage limit`, or `service unavailable`, the classifier reports an outside login failure or waits instead of repairing the actual project failure. This violates the plan's distinction between known outside signals and project failures.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.ts`, identify Vibe's actual error output or structured failure boundary before applying the signal patterns, and do not classify quoted answer text as a CLI error.

### 4. Reset times discard their stated time zone

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.ts:302`
- **What is wrong:** The parser removes every parenthesized time zone and interprets the clock in the machine's local zone. A message such as `resets 3pm (Europe/Berlin)` on a machine configured for UTC is therefore converted to a different instant, violating the plan's requirement to wait until the stated reset plus 30 seconds. A zone ahead of the machine can also cause an early retry and repeated waits.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.ts`, interpret an explicitly stated time zone when converting a reset to an instant, or treat an unsupported zone as an unreadable reset and use the probe schedule.
