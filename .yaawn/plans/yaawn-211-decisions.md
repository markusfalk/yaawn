# Decisions: #211 — Overnight pre-flight reports Vibe as not signed in on a machine where Vibe works

## Decisions

- Summary: One problem — the API-key-only assumption — with two symptoms — The product owner chose to include the website in this issue (from issue)
- Steps to reproduce: Start from a known state and name the Vibe update explicitly — The failure appeared only after a Vibe update changed where the subscription login stores its credential (from issue)
- Current behavior: Trimmed to the observable symptom — A bug report describes the problem, never internals, causes, or fixes (from issue)
- Expected behavior: Pre-flight accepts any sign-in state in which the Vibe CLI works — The stated prerequisite is a working, signed-in CLI, not an API-key-shaped sign-in (from issue)
- Reproducibility: The failure appears on every launch attempt — Deterministic on the reporter's machine (from issue)
- Rollout flag: flag: no — The change only widens what the check accepts; rollback is a plain revert (from issue)
- Rollout strategy: ship directly — recorded rollout flag is `flag: no`: the change only widens what the check accepts; rollback is a plain revert
- Seam exploration: n/a — ship directly uses no flag
- Website sync: index.html goes into the plan's Files to Change because this issue changes a user-facing concept (the Vibe sign-in instructions) — settled by yaawn-0002-create-plan-keeps-the-website-in-sync.adr.md (from ADR)

## Questions

- Does the failure also occur on machines signed in with an API key? — owner: developer (from issue)
- Which Vibe version was installed before the update that introduced the failure? — owner: developer (from issue)
- What exactly did the Vibe update change in where the subscription login stores its credential? — owner: /yaawn-grill-design (from issue)
- Does the fix need to cover the sign-in check that runs at each stage start, not only the launch pre-flight? — owner: /yaawn-grill-design (from issue)
- Must the check recognize the subscription credential on operating systems other than macOS? — owner: /yaawn-grill-design (from issue)
- What should the website's Vibe sign-in instructions say about the subscription login? — owner: /yaawn-grill-design (from issue)

## Facts: Domain

1) Pre-flight launch check (the "FAIL ... vibe not signed in" line)
- Entry: packages/workflow/agents/skills/yaawn-implement/scripts/overnight.ts — main() -> launch(); "preflight" cmd -> preflightMany() (overnight.ts:88-89), "run" cmd -> runMany() (parallel.ts).
- preflight.ts: preflightMany (338) -> checkedLanes (277) -> checkedLaneLaunch (297) -> launchFailures (247) -> toolFailures -> stageAgentFailures (~80).
- stageAgentFailures: one check per distinct agent, agentToolFailure(agent, { authSmoke: true }), text "<stages> stage(s): agent <agent> — <failure>".
- "FAIL " prefix: printFailures in lane-output.ts:12-13, called from printPreflight (preflight.ts:263-271) and launchableLanes (219-224).
- A run executes the installed mirror .yaawn/skills/yaawn-implement/scripts/*.ts; the edited source is packages/workflow/agents/ (copied by npm run sync:self).
2) Sign-in detection — all in packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts
- agentToolFailure(agent, { authSmoke }) (364) = installFailure ("which <binary>", plus a claude version probe) + signInFailures[agent] (table at 322).
- Registry packages/workflow/agents/lib/yaawn-agents.json: ["claude","vibe","codex","antigravity"] — no copilot.
- vibeSignInFailure (271-284): signed in if ANY of — env MISTRAL_API_KEY (hasEnvValue 176); ~/.vibe/config.toml api_key_env_var = "NAME" with env NAME set (hasConfiguredVibeKeyEnv 262); readable ~/.vibe/.env file or FIFO (isReadableFileOrPipe 171); keychain service ai.mistral.vibe; keychain service vibe.
- keyringHas (215-221): macOS /usr/bin/security find-generic-password -s <service>, Linux secret-tool lookup service <service>, else false. VIBE_HOME overrides ~/.vibe.
- Presence signals only; probe output discarded unread (probeExit 192, 10 s timeout, SIGKILL). Failure text is verbatim the issue message.
3) Separate sign-in check at each stage start — yes
- target-run.ts stageAgentFailure(stage) (~133-152), called by startStage (~155) before every stage; same agentToolFailure(agent) WITHOUT authSmoke (local signals only, comment 131-132).
- Failure line "<stage> stage not started: agent <agent> not ready — <failure>"; throws StageNotStarted, blocker kind agent-not-ready.
- Shared code: same agent.ts. Stage agents from readStageAgents() (agent.ts:586) reading .yaawn/yaawn-settings.json (settingsPath, agents/lib/yaawn-paths.ts:5) in the main copy; stagesByAgent (agent.ts:608).
4) Other agents (agent.ts)
- claudeSignInFailure (242): env ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN / CLAUDE_CODE_OAUTH_TOKEN / CLAUDE_CODE_USE_BEDROCK / _VERTEX / _FOUNDRY, else any of readable ~/.claude/.credentials.json (CLAUDE_CONFIG_DIR), keychain "Claude Code-credentials", or claude auth status exit 0.
- codexSignInFailure (225): readable $CODEX_HOME/auth.json only. antigravitySignInFailure (313): AGY_ADC_AUTH=true or agy home dir; with authSmoke also "agy models" exit 0 (307).
5) Website index.html (repo root)
- <h2 id="prereq-title">Prerequisites</h2> (2105) -> <h3 class="prereq-title">Sign in to your agent</h3> (2215).
- Vibe block <strong>Mistral Vibe</strong> (2258) offers only "curl -LsSf https://mistral.ai/vibe/install.sh | bash" (2262/2287) and "vibe --setup" (2292/2317); Claude Code gets "Run claude once to sign in."
- No "subscription", "keychain" or Vibe Desktop app mention anywhere in index.html; workflow section (h2 id="workflow-title", 381) covers only Vibe models/effort (996-1000).
6) Bounded contexts and owning modules
- workflow (overnight payload): packages/workflow/agents/skills/yaawn-implement/scripts/ (agent.ts, preflight.ts, target-run.ts, overnight.ts, parallel.ts, lane-output.ts) + packages/workflow/agents/lib/ — owns the sign-in check.
- package/installer: packages/workflow/cli/src/** (wizard; cli/src/config/agents.ts validates agent names only, no sign-in check) + packages/workflow/config/wizard.json — owns the per-stage agent settings the check reads.
- website: index.html and styles.css at repo root.
- Cross-domain: (a) dual-copy payload — edit only in packages/workflow/agents/, then npm run sync:self (scripts/sync-self.mjs) into .yaawn/, gated by npm run check:sync (ADR .yaawn/adr/package/yaawn-0001-agent-payload-is-maintained-in-two-copies.adr.md); tests exist only in the package copy. (b) index.html must sit in the issue Files to Change next to the payload scripts (ADR .yaawn/adr/website/yaawn-0002-create-plan-keeps-the-website-in-sync.adr.md).
7) Existing tests (package copy only)
- scripts/agent.test.ts: describe("agentToolFailure") 766; describe("agentToolFailure: claude and vibe sign-in") 1063 (vibe signed-out message 1116, config.toml api_key_env_var 1122); codex 856; antigravity 919 (auth smoke 1003-1055); registry contract it.each(agentNames) 838.
- scripts/preflight.test.ts: 321 per-distinct-agent check; 674-679 codex "FAIL implement, summarize, review, fix, verify stages: agent codex — codex not signed in: ..."; 776 antigravity auth-smoke FAIL; 285-286 stub MISTRAL_API_KEY.
- scripts/target-run.test.ts: 1138-1154 and 2903-2945 stage-not-started / not-run; 542-543 stub MISTRAL_API_KEY. No test covers keychain ai.mistral.vibe / vibe or any subscription credential.
8) Vibe subscription credential storage, per this repo
- No doc states it; the only knowledge is the agent.ts code in (2). research/yaawn-vibe-step-usage.md documents only ~/.vibe/logs/session/unified/<uuid>/ (logs/usage, not credentials).
- packages/workflow/README.md:87 mentions the Vibe desktop app only for skill links; line 103: yaawn never edits .vibe/config.toml. SKILL.md "## 3. Pre-flight" (line 130) lists FAIL causes but never agent sign-in checks.
<!-- end Domain -->

## Decisions

- Payload edits: edit only in packages/workflow/agents/, then npm run sync:self once the change is complete; tests live only in the package copy; .yaawn/ copy is never reviewed, tested, or linted — settled by yaawn-0001-agent-payload-is-maintained-in-two-copies.adr.md (from ADR)
- Credential location (verified on the reporter's machine 2026-12-23): the Vibe subscription login stores its token in the macOS keychain under service `ai.mistral.vibe.oidc` (account `cli-oidc:v1:tokens`) — a service the current check does not look up; `~/.vibe/auth_mechanism.json` reads `{"version":1,"mechanism":"oidc","source":"explicit","ignore_shell_api_key":true}`; the machine has no `~/.vibe/.env`, no `api_key_env_var` in config.toml, and no keychain entries under `ai.mistral.vibe` or `vibe` — exactly why the current check reports not signed in
- Security (A04/A07): the check must stay presence-only — never read, print, or log credential values; keyringHas already queries without `-w`; plan keeps that — credential values must never appear in logs, plans, or tests
- Detection strategy: add local presence signals for the subscription login (keychain service `ai.mistral.vibe.oidc` and/or `~/.vibe/auth_mechanism.json` mechanism "oidc") next to the existing API-key signals in vibeSignInFailure — fixes pre-flight and stage-start checks alike since both share agent.ts, no process spawn — chosen over a CLI auth probe (stage-start runs without authSmoke and would still fail) and over both
- API-key machines: don't know whether the failure also occurs there — open question, owner: developer
- Previous Vibe version: don't remember which version preceded the update — open question, owner: developer
- Domain boundaries: workflow domain owns the sign-in check (packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts + package-copy tests, synced via npm run sync:self per ADR yaawn-0001); website domain owns index.html per ADR yaawn-0002; no cross-domain calls — confirmed by the developer
- Subscription signals: both — accept the keychain service `ai.mistral.vibe.oidc` (via existing cross-platform keyringHas) and/or `~/.vibe/auth_mechanism.json` with mechanism "oidc" (plain file, all OSes) as signed-in signals — defense in depth: the keychain entry is the real credential, the file covers OSes without keychain support
- Stage-start coverage (issue Q4): covered automatically — the fix in the shared vibeSignInFailure reaches the stage-start check in target-run.ts too; plan states this and adds a stage-start test — confirmed by the developer
- Other OSes (issue Q5): cover macOS + Linux via the existing keyringHas helper plus the auth_mechanism.json file signal on all OSes (Windows gets the file signal); no new OS-specific code — confirmed by the developer
- Website wording (issue Q6): method-agnostic — the website does not distinguish the two sign-in methods; it only needs to tell users they must be logged in to Vibe, since yaawn supports all sign-in options — developer answer, refines the issue's "cover both sign-in flows" expectation
- Error message: update the not-signed-in failure text — accepted in principle; wording reopened in round 3 because the method-agnostic website decision may extend to the message
- Data flow and interfaces: no signature or interface change — vibeSignInFailure keeps its string|null contract and its slot in the signInFailures table; only the accepted signals and the failure text change; no caller breaks (from domain brief facts)
- Rollout migration: n/a — no data migration; the change only widens what the check accepts
- Verification: tests live in the package copy at the module's existing boundaries — agent.test.ts (vibe sign-in block: both subscription signals accepted, updated signed-out message), preflight.test.ts (FAIL line text), target-run.test.ts (stage-start accepts a subscription signal) — chosen per the design checklist, not asked
- Scope check: every plan part traces to the issue — the check fix to the expected behavior, the website edit to the issue's explicit website inclusion, the error text to the reported symptom; nothing extra
- Error message remedy: method-agnostic — the failure text keeps listing every checked signal (including the two new subscription ones) but the remedy reads "sign in to Vibe — any sign-in method works — and rerun" instead of pointing only at vibe --setup — consistent with the website decision
- Edge case: malformed or unreadable auth_mechanism.json counts as no signal, no crash, other signals still decide (fail closed) — accepted (bulk)
- Edge case: the auth_mechanism.json path honors the VIBE_HOME override like the other ~/.vibe paths in agent.ts — accepted (bulk)
- Edge case: the new keychain lookup stays presence-only (no -w, never prints or logs the secret) like the existing lookups — accepted (bulk)
- Edge case: the failure text enumerates every checked signal including the two new subscription ones — accepted (bulk)
- Issue Q3 (credential storage change): current storage verified — keychain service `ai.mistral.vibe.oidc` (account cli-oidc:v1:tokens) plus `~/.vibe/auth_mechanism.json` mechanism oidc; what the Vibe update changed the storage FROM is unknown — residual open question, owner: developer (ties to the previous-version question)
- ADR candidate: none — the detection-strategy trade-off is cheap to reverse, so it passes no ADR gate
- Code shapes verified by targeted read 2026-12-23 (verbatim names for the plan): `vibeSignInFailure` in `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts` builds its signed-in check with `anySignal([...])` over `hasConfiguredVibeKeyEnv(vibeHome)`, `isReadableFileOrPipe(envFilePath)`, `keyringHas('ai.mistral.vibe')`, `keyringHas('vibe')`, with `const vibeHome = process.env.VIBE_HOME || path.join(homedir(), '.vibe')`; the failure text is asserted verbatim in `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts:1118`; `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.test.ts:679` asserts the codex FAIL text (unchanged by this fix) and stubs MISTRAL_API_KEY at 285-286; `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts` asserts no "not signed in" text (stubs MISTRAL_API_KEY at 542-543); `agentToolFailure` is the module boundary both `preflight.ts` and `target-run.ts` call
