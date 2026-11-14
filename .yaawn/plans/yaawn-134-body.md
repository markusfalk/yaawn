<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want to choose OpenAI Codex as the coding agent for yaawn's setup, overnight runs, and reviews, so that I can run yaawn's unattended work with the model that codes best for my repo.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** I have the Codex command-line tool installed and signed in
  - [ ] **When** I pick Codex as my coding agent during yaawn's setup
    - [ ] **then** the setup finishes and confirms Codex is ready to use
    - [ ] **then** Codex appears alongside the existing agents in the list of agents yaawn offers
- [ ] **Given** I pick Codex during setup without the tool installed or without being signed in
  - [ ] **When** setup checks whether Codex is ready
    - [ ] **then** the setup does not finish and tells me exactly what is missing
- [ ] **Given** I have picked Codex as my coding agent
  - [ ] **When** I start an overnight run on an issue
    - [ ] **then** the work happens in that issue's own workspace and the result summary is posted back to the issue, like with the other agents
    - [ ] **then** the review stage is reviewed by a different model than the one that implemented the work
    - [ ] **then** quota information showing a mid-run cap warns me before the run starts
  - [ ] **When** a run finishes
    - [ ] **then** the token usage and cost of the Codex sessions appear in yaawn's metrics report
  - [ ] **When** several issues run in parallel
    - [ ] **then** the parallel Codex sessions do not block or corrupt each other
  - [ ] **When** a Codex session is still running after an interruption
    - [ ] **then** yaawn's pre-flight check detects and lists it, like for the other agents
  - [ ] **When** a run hits a recoverable failure such as a rate limit
    - [ ] **then** the run retries automatically, waiting until a stated reset time when the error gives one, and after bounded retries posts the failure to the issue and the metrics report
  - [ ] **When** Codex authentication expires mid-run
    - [ ] **then** that lane fails with a clear message on the issue that re-authentication is needed
- [ ] **Given** I run yaawn's skills from inside Codex itself
  - [ ] **When** I install yaawn
    - [ ] **then** yaawn's instructions and skills are available to Codex without manual copying
- [ ] **Given** a developer who never picks Codex
  - [ ] **When** they set up yaawn or run overnight work
    - [ ] **then** everything behaves exactly as before

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

#### What changes

Today yaawn can run its unattended overnight work with three coding agents: copilot, claude, and vibe. This change adds a fourth, OpenAI Codex. A developer picks the agent once during setup; after this change "codex" is one of the choices, and every overnight stage (implement, summarize, review, fix, verify) can run on it. Anyone who never picks Codex sees no change at all — the existing agents keep working exactly as today.

#### How the pieces fit together

The change is additive: every place that knows the list of agents gets a codex entry next to the existing ones, instead of new machinery. The agent list lives in two copies — the CLI's config and the agent package yaawn ships — and a parity test plus a sync step keep the two identical. Separately, the installer links yaawn's skills into `.agents/skills` and adds a root `AGENTS.md`, so Codex itself can use yaawn's skills when a developer runs it by hand. The scripts that drive an overnight run each get a small codex branch beside the existing agent branches: same flow, different command.

```mermaid
flowchart LR
  subgraph cli["CLI package"]
    agentList["Agent allow-list and setup wizard"]
    linker["Linker: .agents/skills links plus root AGENTS.md"]
    logReader["Metrics report reader"]
  end
  subgraph payload["Agent package yaawn ships"]
    agents["Agent allow-list twin"]
    defaults["Per-stage model and effort defaults"]
    scripts["Run, retry, usage, and pre-flight scripts"]
    instructions["Codex-specific instructions file"]
  end
  sync["npm run sync:self keeps the two copies identical"]
  agentList --> scripts
  defaults --> scripts
  linker --> instructions
  scripts --> logReader
  payload -.-> sync
```

#### What a run looks like

Setup first checks that the Codex command-line tool is installed and signed in; if anything is missing, setup stops and names exactly what. Each issue then runs in its own workspace with one Codex process per issue, started with strict sandbox flags, and the prompt is piped in rather than passed as a command argument, so issue text can never turn into shell input. A recoverable failure such as a rate limit is retried a bounded number of times with growing waits — and when the error states when the limit frees up, yaawn waits until then. If the sign-in expired, that lane fails with a clear "re-authentication needed" message on the issue. When a run finishes, the result summary is posted to the issue, and the token usage — read back from Codex's own session file — lands in the metrics report. Parallel issues do not block each other because each has its own workspace and its own process.

```mermaid
sequenceDiagram
  participant Y as yaawn
  participant C as Codex CLI
  participant G as GitHub issue
  participant M as Metrics report
  Y->>C: "pre-flight: tool installed, signed in, no leftover sessions"
  Y->>C: "run in the issue's own workspace, sandboxed, prompt piped in"
  C-->>Y: "transcript saved and token usage written to the session file"
  alt recoverable failure
    C-->>Y: "error such as a rate limit"
    Y->>Y: "retry with growing waits or wait until a stated reset time"
  end
  alt sign-in expired
    C-->>Y: "re-authentication needed"
    Y->>G: "lane fails with a clear message"
  end
  Y->>G: "result summary posted"
  Y->>M: "codex tokens included"
```

#### How we check it works

The full test suite stays green, including the test proving the two agent lists stay identical. Then a smoke run does one full overnight pass on a test issue with Codex picked: the result summary appears on the issue and Codex token usage appears in the metrics report.

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | Does a Codex rate-limit error state when the limit frees again? | /yaawn-grill-design | No — codex retries HTTP 429 internally (~5 attempts) then gives up without a reset time; yaawn sleeps until a stated reset only when the error text gives one, otherwise exponential backoff |
| 2   | How are Codex usage tokens parsed and shown in the metrics report? | /yaawn-grill-design | `codexTokens` in `packages/workflow/agents/lib/yaawn-tokens.ts` sums `token_count` events' `last_token_usage` from the session rollout JSONL under `~/.codex/sessions`, dispatched from `usage.ts`; the run-metrics log's agent field carries it into the report |
| 3   | How are parallel Codex lanes isolated so they do not block each other? | /yaawn-grill-design | Per-issue worktree plus `--cd <worktree>`; one rollout per session under `$CODEX_HOME/sessions`; separate processes, no shared locks; existing `--limit` parallelism and leftover detection apply unchanged |
| 4   | Which installer link layout makes yaawn's skills available inside Codex? | /yaawn-grill-design | Project `.agents/skills/yaawn-*` symlinks into `.yaawn/skills/yaawn-*` plus a root `AGENTS.md` pointing at the `.yaawn/` instructions — Codex scans `.agents/skills` from cwd up to the repo root |
| 5   | How is per-worktree trust and sandboxing configured for Codex runs? | /yaawn-grill-design | Explicit flags on every lane: `--sandbox workspace-write --ask-for-approval on-failure --cd <worktree>`; no per-worktree or global config writes; a cloned repo's own `.codex/config.toml` can never weaken the sandbox |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Rollout strategy | Ship directly (no flag) | Agent choice is per-user config; the default stays copilot, so no runtime kill switch is needed (Rollout flag: flag: no, from issue) |
| 2   | Domain access | Config owns the agent id; each module adds its own codex branch through its public API | The two allow-lists (`packages/workflow/cli/src/config/agents.ts`, `packages/workflow/agents/lib/yaawn-agents.ts`) both grow "codex"; a test asserts parity; no cross-module reaches |
| 3   | Approach | Extend the existing per-agent branches | codexArgs, usage dispatch, and LAYOUT entry sit alongside the copilot/claude/vibe branches; no new abstraction, smallest diff |
| 4   | Codex link layout | `.agents/skills/yaawn-*` → `.yaawn/skills/yaawn-*` plus root `AGENTS.md` → `.yaawn/` instructions | Agent-neutral skills standard, same SKILL.md format yaawn already ships |
| 5   | Trust and sandbox | Explicit `--sandbox workspace-write --ask-for-approval on-failure --cd <worktree>` per lane | Runs never depend on project trust state; CLI flags override any project config (A06/A05) |
| 6   | Prompt and transcript | Prompt via stdin; stdout captured as `.md` transcript | Issue text can never become argv or shell syntax (A05); tokens parsed separately from the rollout JSONL |
| 7   | Model and effort per stage | `-m <model>` and `-c model_reasoning_effort=<effort>` from settings-overridable defaults | Issue decisions 17/18; review model differs from implement per decision 6 |
| 8   | Failure handling | Bounded retries (3) + exponential backoff around runSession; wait until a stated reset when the error gives one; then fail the lane and post to the issue and metrics report | From issue decision 5; unattended runs must not die silently mid-night |
| 9   | Auth expiry | Error-pattern match on codex output; the lane fails with a clear re-authentication-needed message on the issue, no retry | From issue decision 14; headless runs cannot re-authenticate; never logged with credential material (A09/A02) |
| 10  | Quota warning | Parse quota info at lane start only where the pinned CLI exposes it; warn when a mid-run cap may be hit | Issue decision 15; where the CLI exposes none, the run-time failure path covers the criterion |
| 11  | Metrics parsing | `codexTokens` sums `token_count` `last_token_usage` from the session rollout JSONL | Dispatched from `usage.ts` like the vibe export branch; unparsable rollout fails closed with an error note, never a silent crash (A10) |
| 12  | Parallel isolation | Per-issue worktree + `--cd`; one rollout per session; no shared locks | Existing `--limit` and leftover detection (via `agentNames`) apply unchanged |
| 13  | Setup readiness | `which codex` plus a readable `$CODEX_HOME/auth.json`; setup blocks and names exactly what is missing; no version gate | Issue decisions 8 and 12 |
| 14  | Other agents | Unchanged — additive branches only, existing tests stay green | Issue decision 11; everything for copilot/claude/vibe users stays exactly as today |
| 15  | Codex stage models | implement gpt-6.1-terra, summarize gpt-6-luna, review gpt-6.1-sol, fix gpt-6.1-terra, verify gpt-6-luna | Issue decision 18; pinned together with the Codex CLI version, overridable per stage at setup |
| 16  | Codex thinking effort defaults | implement high, summarize medium, review medium, fix high, verify medium | Issue decision 17; mirrors copilot's per-stage shape to keep overnight cost predictable |
| 17  | Payload copies | Edit `packages/workflow/agents/` only, then `npm run sync:self` | ADR package-0001 (agent payload in two copies); `cli/src/**` and `config/*.json` are single-copy |

### Files to Change

- `packages/workflow/cli/src/config/agents.ts`
- `packages/workflow/cli/src/config/index.ts`
- `packages/workflow/cli/src/config/effort-defaults.ts`
- `packages/workflow/cli/src/config/config.test.ts`
- `packages/workflow/config/wizard.json`
- `packages/workflow/cli/src/wizard/wizard.test.ts`
- `packages/workflow/cli/src/link/linker.ts`
- `packages/workflow/cli/src/link/link.test.ts`
- `packages/workflow/cli/src/metrics/log-reader.ts`
- `packages/workflow/agents/lib/yaawn-agents.ts`
- `packages/workflow/agents/lib/yaawn-model-defaults.json`
- `packages/workflow/agents/lib/yaawn-effort-defaults.json`
- `packages/workflow/agents/lib/yaawn-tokens.ts`
- `packages/workflow/agents/lib/yaawn-tokens.test.ts`
- `packages/workflow/agents/lib/yaawn-processes.ts`
- `packages/workflow/agents/instructions/yaawn-codex.instructions.md`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.test.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/preflight.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/preflight.test.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/sessions.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/sessions.test.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/session-specs.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/usage.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/usage.test.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.test.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/peak.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/peak.test.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/metrics.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/metrics.test.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/leftover-sessions.ts`

### LLM Plan

1. **[config]** Vertical slice — "codex" selectable end to end: add `AGENT_CODEX`/`"codex"` to `AGENTS` in `packages/workflow/cli/src/config/agents.ts` (exported via `packages/workflow/cli/src/config/index.ts`), to `agentNames` in `packages/workflow/agents/lib/yaawn-agents.ts`, to both agent sections of `packages/workflow/config/wizard.json`, and a codex entry in `LAYOUT` in `packages/workflow/cli/src/link/linker.ts`; add a parity test asserting the cli and payload allow-lists stay identical. Proven by tests in `packages/workflow/cli/src/config/config.test.ts`, `packages/workflow/cli/src/link/link.test.ts` and `packages/workflow/cli/src/wizard/wizard.test.ts` — green before any further step — then `npm run sync:self` for the payload twin.
2. **[config]** Codex stage defaults: codex entries in `packages/workflow/agents/lib/yaawn-model-defaults.json` (stage models per decision 15) and `packages/workflow/agents/lib/yaawn-effort-defaults.json` (efforts per decision 16), plus `AGENT_CODEX` in `EFFORT_AGENTS` in `packages/workflow/cli/src/config/effort-defaults.ts`; decoding tests; `npm run sync:self`.
3. **[link]** Codex link layout: `LAYOUT` in `packages/workflow/cli/src/link/linker.ts` links project `.agents/skills` entries into `.yaawn/skills` and a root `AGENTS.md` to a new dedicated payload file `packages/workflow/agents/instructions/yaawn-codex.instructions.md` (add a link mode only if `LAYOUT`'s modes cannot express the root single-file link); link and unlink covered in `packages/workflow/cli/src/link/link.test.ts`; `npm run sync:self`.
4. **[wizard/preflight]** Setup readiness: extend the `agentToolFailure`-style probe in `packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.ts` and `packages/workflow/agents/skills/yaawn-implement-plan/scripts/preflight.ts` with `which codex` plus a readable `$CODEX_HOME/auth.json` (default `~/.codex/auth.json`), never reading or logging token values; setup blocks and names exactly what is missing; no version gate; tests in `packages/workflow/agents/skills/yaawn-implement-plan/scripts/preflight.test.ts` and `packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.test.ts`.
5. **[orchestration]** `codexArgs` in `packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.ts`: `codex exec --cd <worktree> --sandbox workspace-write --ask-for-approval on-failure -m <stage model> -c model_reasoning_effort=<effort>`, prompt via stdin, stdout captured as the `.md` transcript; `transcriptExtensions`/`usageExtensions` entries; `packages/workflow/agents/skills/yaawn-implement-plan/scripts/session-specs.ts` resolves codex stage models/effort from settings-overridable defaults; tests in `packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.test.ts` and `packages/workflow/agents/skills/yaawn-implement-plan/scripts/sessions.test.ts`.
6. **[orchestration]** Failure handling: wrap `runSession` in `packages/workflow/agents/skills/yaawn-implement-plan/scripts/sessions.ts` with bounded retries (3) and exponential backoff, sleeping until a stated reset time when the error text gives one; auth-expiry patterns fail the lane with a re-authentication-needed message posted to the issue (no retry); after bounded retries the failure is posted to the issue and the metrics log; tests in `packages/workflow/agents/skills/yaawn-implement-plan/scripts/sessions.test.ts`.
7. **[metrics]** `codexTokens` in `packages/workflow/agents/lib/yaawn-tokens.ts` (new `packages/workflow/agents/lib/yaawn-tokens.test.ts` with rollout fixtures) summing `token_count` `last_token_usage`; dispatch in `packages/workflow/agents/skills/yaawn-implement-plan/scripts/usage.ts` `readSessionUsage`; `newestCodexSession` in `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.ts`; codex window peak in `packages/workflow/agents/skills/yaawn-implement-plan/scripts/peak.ts`; the agent field flows into the run-metrics log via `packages/workflow/agents/skills/yaawn-implement-plan/scripts/metrics.ts`; tests in `packages/workflow/agents/skills/yaawn-implement-plan/scripts/usage.test.ts`, `step-usage.test.ts`, `peak.test.ts`, `metrics.test.ts`; `npm run sync:self`.
8. **[cli metrics]** Confirm `packages/workflow/cli/src/metrics/log-reader.ts` and the report render codex sessions (the agent is already parsed as a string); extend only where a gap shows.
9. **[preflight]** Leftover detection and quota: verify `packages/workflow/agents/lib/yaawn-processes.ts` + `packages/workflow/agents/skills/yaawn-implement-plan/scripts/leftover-sessions.ts` pick up running `codex` processes via `agentNames` (extend the filter if the binary name needs it); pre-run quota warning in `packages/workflow/agents/skills/yaawn-implement-plan/scripts/preflight.ts` only where the pinned CLI exposes quota info; tests in `packages/workflow/agents/skills/yaawn-implement-plan/scripts/preflight.test.ts`.
10. **[verification]** Full suite green (`npm test`, including `sync-self.test.ts` payload parity) with all existing copilot/claude/vibe tests unchanged; smoke: setup with codex picked, one overnight run on a test issue in its own worktree, result summary on the issue, codex tokens in the metrics report.
