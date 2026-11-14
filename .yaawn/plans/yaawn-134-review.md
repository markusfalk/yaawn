# Review: #134

## Verdict

blocking: 4
findings: 4

Reviewed in 4 chunk(s), split by diff size.

- Chunk 1 of 4: The chunk implements most planned Codex support additions, but one blocking plan/design-decision deviation remains in the Codex launch flags.
- Chunk 2 of 4: The chunk mostly aligns with the Codex-support plan, but it contains one blocking deviation from the approved trust/sandbox command shape in the implementation plan and design decisions.
- Chunk 3 of 4: Most changes in this chunk align with the plan and the clean-code/security guidance, but one blocking plan/design-decision deviation was introduced in the Codex launch flags.
- Chunk 4 of 4: The chunk is mostly aligned with the Codex rollout plan and design decisions, but one user-facing help-text statement now contradicts the implemented Codex link behavior. The review covered all files listed for this chunk.

## Findings

### 1. Codex approval flag deviates from the approved trust/sandbox design

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement-plan/scripts/agent.ts:391`
- **What is wrong:** The implementation uses `-c approval_policy="never"` instead of the plan’s specified `--ask-for-approval on-failure` for Codex lanes (LLM Plan step 5 and Design Decision 5). This violates the implementation-plan axis because the agreed command contract was explicit and repeated in the Questions/Design Decisions.
- **Suggested change:** In `.yaawn/skills/yaawn-implement-plan/scripts/agent.ts`, replace the Codex approval argument with the planned flag/value pair (`--ask-for-approval`, `on-failure`) so the runtime behavior matches the approved design; keep the existing `--sandbox workspace-write` and `--cd <worktree>` flags unchanged.
- **Action:** unresolved — not applied — current `codex exec` has no `--ask-for-approval` flag and accepts only `on-request|never` approvals (on-failure removed), so the planned flag would fail every codex lane; the documented Step 5 deviation `-c approval_policy="never"` is the working, stricter headless default and was kept — human to update the plan's design decision 5

### 2. Codex approval mode deviates from the approved plan command

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.test.ts:194`
- **What is wrong:** The test now locks the Codex command to `-c approval_policy="never"`, but the plan’s Question 5 answer, Design Decision 5, and LLM Plan step 5 require `--ask-for-approval on-failure`. This is a **plan-axis** deviation from an explicit design decision and command contract.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.test.ts`, update the expected Codex command arguments to match the planned flag (`--ask-for-approval on-failure`), and keep the implementation/docs consistent with that same approved command shape.
- **Action:** unresolved — not applied — current `codex exec` has no `--ask-for-approval` flag and accepts only `on-request|never` approvals (on-failure removed), so the planned flag would fail every codex lane; the documented Step 5 deviation `-c approval_policy="never"` is the working, stricter headless default and was kept — human to update the plan's design decision 5

### 3. Codex approval policy flag deviates from the agreed launch contract

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.ts:391`
- **What is wrong:** The Codex command sets `-c 'approval_policy="never"'` instead of using the planned `--ask-for-approval on-failure`. This violates the implementation plan (LLM Plan step 5) and Design Decision #5, which explicitly require `--ask-for-approval on-failure` together with sandbox and worktree flags.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.ts`, replace the `-c 'approval_policy="never"'` argument pair in `codexArgs(...)` with the explicit CLI flag pair `--ask-for-approval` and `on-failure` so the command matches the agreed contract.
- **Action:** unresolved — not applied — current `codex exec` has no `--ask-for-approval` flag and accepts only `on-request|never` approvals (on-failure removed), so the planned flag would fail every codex lane; the documented Step 5 deviation `-c approval_policy="never"` is the working, stricter headless default and was kept — human to update the plan's design decision 5

### 4. Help text contradicts Codex AGENTS.md link behavior

- **Severity:** blocking
- **Location:** `packages/workflow/config/wizard.json:134`
- **What is wrong:** The updated installer now links Codex via `.agents/skills` and a root `AGENTS.md` (plan LLM step 3; design decision 4), but the help text still says “yaawn never edits AGENTS.md, CLAUDE.md, .agents/ or any other file of your own.” This is a plan-axis contradiction and misdocuments real installer side effects.
- **Suggested change:** In `packages/workflow/config/wizard.json`, update the help message paragraph to reflect Codex behavior explicitly (that Codex setup may create/manage `.agents/skills` links and a root `AGENTS.md` symlink when Codex is selected), while still clarifying that user-owned non-yaawn files are otherwise left untouched.
- **Action:** fixed — help text now lists Codex's .agents/skills/ links and root AGENTS.md link and states that an existing AGENTS.md/CLAUDE.md and own .agents/skills/ stay untouched, `packages/workflow/config/wizard.json`
