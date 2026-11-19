# Review: #142 — chunk 1 of 4

## Verdict

blocking: 4
findings: 5

Reviewed all 24 listed files against the three requested axes. Per-stage selection is wired through the payload and documentation, but authentication readiness, resumed-target reporting, and two test-quality issues need correction.

## Findings

### 1. Stage readiness does not check authentication for three agents

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/agent.ts:195`
- **What is wrong:** Design Decision 9 and the Questions table require an unauthenticated stage agent to stop the run before that stage starts. The new stage guard calls this helper, but Copilot and Vibe pass after only `which`, and Claude passes after only installation/version checks. An installed but signed-out CLI therefore passes preflight and the stage guard, starts the session, and follows ordinary session-failure handling instead of the run-stopping `StageNotStarted` path. Calling the helper named in plan step 2 does not establish the authentication condition that the decision requires.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/agent.ts`, add credential-safe, non-interactive authentication-readiness checks for the non-Codex agents and return a failure when authentication is unavailable, so the existing stage guard stops before spawning the session.

### 2. Stopping a lane can report unverified resumed targets as done

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/target-run.ts:175`
- **What is wrong:** The new stopped branch skips only targets whose state is `pending`. However, initialization marks implemented-and-reviewed targets `done` even when `verificationPending(target)` is true; the normal loop subsequently runs their verification. On a multi-target relaunch, if an earlier target cannot start a stage, these later targets bypass verification and remain `done` in the final report despite a failed, missing, or stale verification record. This violates clean-code correctness and the new stop-and-skip behavior.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/target-run.ts`, make the stopped branch also mark a later `done` target as `skipped` when `verificationPending(target)` is true, while preserving genuinely completed targets. Add the multi-target resume case in `.yaawn/skills/yaawn-implement/scripts/target-run.test.ts`.

### 3. New preflight fixture accesses an unnarrowed union

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/preflight.test.ts:244`
- **What is wrong:** `stagesOn` explicitly returns `StageAgentsRead`, which includes the failure variant without an `agents` property. Accessing `stagesOn({}).agents` without narrowing is invalid TypeScript (TS2339 when type-checked), even though this fixture always constructs the success variant. This breaks the clean-code axis's strong-typing requirement; transpilation alone does not detect it.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/preflight.test.ts`, narrow the `stagesOn` return annotation to `{ ok: true; agents: StageAgents }`, or explicitly discriminate its result before accessing `agents`.

### 4. New agent tests mock a project module

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/agent.test.ts:29`
- **What is wrong:** The added `vi.mock("../../../lib/yaawn-worktrees.js", ...)` replaces the project's `mainCopy` implementation. The applicable clean-code instructions explicitly require mocking only system boundaries, never project modules. It also bypasses the newly important integration between lane worktree discovery and reading the main copy's settings, so a wrong discovery path cannot fail these tests.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/agent.test.ts`, remove the new project-module mock and let the real `mainCopy` run against a temporary Git/worktree fixture, or fake Git responses at the `node:child_process` boundary.

### 5. Session metadata is duplicated across usage outcomes

- **Severity:** non-blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/session-usage.ts:74`
- **What is wrong:** The success and missing-usage branches construct the same session metadata separately, now including the new `agent` field in both places. This leaves DRY/refactoring debt in the changed code: future metadata additions must remain synchronized across two object literals.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/session-usage.ts`, resolve the usage value inside the try/catch, retain the existing failure diagnostic, and append one session object containing the shared metadata afterward.
