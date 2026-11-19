# Review: #142 — chunk 2 of 4

## Verdict

blocking: 3
findings: 5

Reviewed all 22 scoped files against the implementation plan, applicable clean-code instructions, and matching OWASP references. The per-stage plumbing largely follows the plan, but a type error, incomplete authentication gate, and newly mocked project boundary block approval.

## Findings

### 1. The preflight fixture accesses an unnarrowed result union

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.test.ts:244`
- **What is wrong:** `stagesOn()` explicitly returns `StageAgentsRead`, whose failure variant has no `agents` property. Accessing `stagesOn({}).agents` without narrowing is a TypeScript error (TS2339). The root `tsconfig.json` includes this test, so the change breaks the configured typecheck. This violates the clean-code requirement to preserve strong typing.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.test.ts`, narrow the `stagesOn` helper's declared return type to `Extract<StageAgentsRead, { ok: true }>`, since it always constructs the success variant.

### 2. Installed agents pass the stage gate without authentication

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:195`
- **What is wrong:** The new per-stage gate delegates to this helper, but Copilot and Vibe pass solely because `which` finds their binaries, and Claude passes after a version probe. None of those paths checks authentication. An installed but signed-out stage agent therefore starts instead of being rejected beforehand with the stage-and-agent diagnostic. For summarize, the resulting session failure can even remain informational and allow the lane to succeed. Calling the existing helper implements the planned plumbing but does not honour Design Decision 9's authentication guarantee.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`, extend `agentToolFailure` with bounded, non-interactive authentication/readiness checks for the supported agents that currently receive only installation/version checks. Return an explicit failure for a signed-out agent so the existing stage gate stops before launching it.

### 3. New main-copy mocks bypass a project-owned integration boundary

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts:29`
- **What is wrong:** The added `vi.mock("../../../lib/yaawn-worktrees.js", ...)` replaces the project's own `mainCopy` implementation. The new preflight setup likewise stubs `mainCopy`. This directly violates the matching TypeScript instructions and clean-code test reference: mock only system boundaries, never project modules. It also bypasses the production worktree-to-settings resolution introduced by this change.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts` and `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.test.ts`, remove the new `mainCopy` substitutions. Exercise the real resolver using temporary registered Git worktrees, or fake its Git subprocess boundary while leaving the project resolver intact.

### 4. The parallel tests introduce a second lane fixture factory

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts:28`
- **What is wrong:** The new `laneRunOf` repeats the existing `laneRun` factory's complete `LaneRun` object, differing only in debug/state/stage values. This adds clean-code refactoring debt: changes to the lane shape must now be mirrored in two almost identical fixtures.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`, consolidate the factories into one typed builder with focused overrides for debug, state, and stage, and use it in both describe blocks.

### 5. Session metadata is duplicated across usage outcomes

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-usage.ts:70`
- **What is wrong:** Adding `agent` to both session-record literals extends existing duplication of the label, peak, duration, and now agent. Only the usage value differs between success and failure. This is DRY/refactoring debt: future session metadata changes can easily reach just one outcome.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/session-usage.ts`, isolate the fallible usage read in a helper that preserves the current error message and returns null on failure, then append the session record once with the shared metadata.
