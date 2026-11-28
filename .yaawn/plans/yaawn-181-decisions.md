# Decisions: #181 — Support Google Antigravity as a fifth coding agent

## Decisions

- Persona: Developer — Serves the Developer role's goal of developing software with an AI agent without quality compromise (from issue)
- Story text: As a Developer, I want to choose Google Antigravity as the coding agent for yaawn's setup, overnight runs, and reviews, so that I can use yaawn in every repo without giving up the agent I prefer — Demand-driven; without native support, Developers who prefer Antigravity run it by hand outside yaawn or skip yaawn entirely (from issue)
- Scope: Full agent in one story (setup choice, skills/instructions discovery, overnight headless lanes) — Same shape as Codex #134; no split (from issue)
- Rollout status: Experimental, visible in docs only — Ship and collect user reports per the research verdict; never advertised as fully supported, consistent with #180's principle (from issue)
- Edge cases: All unhappy paths in scope — Fail-fast on missing auth, clear failure on expired auth, quota warning, parallel-lane safety, leftover-process detection, resume after interruption (from issue)
- Cut list: Nothing cut — /yaawn-design does not reopen scope (from issue)
- Value type: Market — Appeals to Developers who prefer Antigravity and distinguishes yaawn from competing workflow tools (from issue)
- Relation to #180: No dependency — Copilot removal is independent; the agent-list criterion holds regardless of which agents are listed (from issue)
- Rollout flag: flag: no — Additive change, no old path, so no flag and no cleanup follow-up (from issue)

## Questions

- Which agy flag-level claims hold on the installed binary (version flag, output-format usage parsing, symlink discovery, ps detection, resume, parallel-lane concurrency) — owner: /yaawn-design (from issue)
- Which documentation surfaces name Antigravity as experimental without advertising full support — owner: /yaawn-design (from issue)
- Minimum agy version to require in setup given the documented version churn — owner: /yaawn-design (from issue)
## Facts: Domain
- Registry: packages/workflow/agents/lib/yaawn-agents.json = ["claude","vibe","codex"]; yaawn-agents.ts exports agentNames (validated allow-list, AgentName=string) — adding "antigravity" is the single source both CLI and payload read.
- agents/lib/yaawn-processes.ts: findLeftoverAgentSessions matches `ps` comm against agentNames (codex release-binary name pattern special-cased); agy comm would match automatically once registered. Test: yaawn-processes.test.ts.
- agents/lib/yaawn-tokens.ts: per-agent token parsers (claude/vibe/codex); new agent needs a parser or "no data". Test: yaawn-tokens.test.ts.
- scripts/agent.ts: transcriptExtensions Record<AgentName,string>, signInFailures Record<AgentName,...> (claude/vibe/codex auth probes), per-agent args builders + agentCli command table, claude-only min-version probe; readStageAgents/stagesByAgent drive preflight per distinct agent.
- scripts/preflight.ts: stageAgentFailures -> agentToolFailure (install+sign-in, fail-fast) + codexQuotaWarnings; leftover-sessions.ts lists leftover agent processes via yaawn-processes.
- scripts/sessions.ts: spawns agentCli(spec.agent,...) per stage; classifySession in failure-causes.ts (agent-login/outage/not-ready ids + per-agent remediation strings).
- scripts/step-session.ts + step-usage.ts: AgentSession union (ClaudeSession|VibeSession|CodexSession) + SessionHomes + sessionIdVariables — NOT contract-tested; a 5th agent needs a new union member or its steps record no usage.
- scripts/usage.ts/session-usage.ts/peak.ts/metrics.ts/lane-metric.ts/session-files.ts: per-agent usage readers (usage.ts codexSession switch throws "no usage reader"), peak readers, transcript extension per agent for .yaawn/plans session files; metrics.ts sessionAgentOf drops unknown agent names.
- scripts/codex-quota.ts: codex-specific (rate_limits in rollout token_count events); Antigravity quota warning would need an agy equivalent, not a generalisation.
- scripts/parallel.ts/lanes.ts/lane-conflicts.ts: parallel-lane safety is agent-agnostic (per-lane worktrees, cross-lane conflict checks); per-lane agent from main-copy settings.
- Installer: config/wizard.json "agents" agents-multiselect options list (claude/vibe/codex labels); cli/src/config/agents.ts decodeAgentNames mirrors registry (contract test config.test.ts), AGENT_CLAUDE/AGENT_VIBE/AGENT_CODEX constants; cli/src/cli/args.ts --agent validated via isAgent; stage agents persisted as `agents` in .yaawn/yaawn-settings.json (config/settings.json settingsFileName).
- Link layout: cli/src/link/linker.ts LAYOUT per agent — claude: .claude/rules/yaawn + .claude/skills + .claude/output-styles; vibe: .vibe/skills folder link (pinned); codex: .agents/skills entries + root AGENTS.md -> instructions/yaawn-codex.instructions.md. link.test.ts:830 contract: layoutAgents() must equal registry exactly — a 5th agent MUST add a LAYOUT entry (Antigravity reuses .agents/skills + AGENTS.md per research/yaawn-antigravity-integration.md).
- Payload sync: packages/workflow/agents/ synced to .yaawn/ by scripts/sync-self.mjs (npm run sync:self, check:sync); .gitattributes marks .yaawn/{instructions,lib,output-styles,personas,skills} linguist-generated (sync-self.test.ts enforces every top-level entry); Antigravity needs an instructions/yaawn-antigravity.instructions.md bridge (copy of yaawn-codex) and shares .agents/skills with codex; applyTo frontmatter is read by the bridge skill, not the installer.
- Docs/website: index.html lines 148/349/352 ("Multi-agent: Vibe, Claude, and Codex", Codex marked experimental), prereq/setup sections ~2151-2340, Codex card ~2777, skill cells ~1881-1899; packages/workflow/README.md (agents list lines 3/16/53-71/87); research/yaawn-antigravity-integration.md is the design research (agy headless -p, --output-format json/stream-json usage+conversation_id, --continue/--conversation resume, cached-OAuth fail-fast auth).
- Metrics report: cli/src/metrics/ names.ts has no per-agent label table — agent names render raw from log-reader session.agent (issue-details.ts agents, report.ts agentShares); metrics.ts only accepts registry names, so a registered agent flows through automatically.
- Contract tests enumerating agents: agents/lib/yaawn-agents.test.ts, yaawn-processes.test.ts, cli/src/config/config.test.ts (registry equality), cli/src/link/link.test.ts:830 (layout==registry), scripts agent.test.ts / usage.test.ts / session-usage.test.ts / failure-causes.test.ts, plus shipped-surfaces.test.ts (copilot-removal guard pattern to mirror for "experimental" wording checks).
<!-- end Domain -->

## Decisions

- Rollout strategy: Ship directly (no flag) — Additive change, no old path, so no flag and no cleanup follow-up (from issue Rollout flag row: flag: no)
- Seam exploration: n/a — rollout strategy uses no flag
- Installer config validation: config/wizard.json, config/settings.json and config/install-tasks.json are read at every start and validated strictly, failing closed with exit 1 on any unknown key — new Antigravity options/messages must pass that validation — settled by yaawn-0002-installer-config-is-json-read-at-runtime.adr.md (from ADR)
- Terminal input: every installer command requires a TTY and fails before printing in a non-interactive run — the Antigravity readiness check in setup is interactive-only, and lane preflight is where headless fail-fast lives — settled by yaawn-0001-terminal-input-only-from-interactive-installer.adr.md (from ADR)
- No backwards compatibility: pre-1.0 the installer only understands the current layout; no migration shims for older layouts — settled by yaawn-0003-no-backwards-compatibility-or-migration-until-1-0-0.adr.md (from ADR)
- Agent payload two copies: packages/workflow/agents/ is the source of truth and .yaawn/ is the generated copy (npm run sync:self, check:sync in publish); a new payload file (e.g. an Antigravity instructions bridge) needs its .gitattributes linguist-generated line — settled by yaawn-0001-agent-payload-is-maintained-in-two-copies.adr.md (from ADR)
- Single contact point: users meet yaawn only through the pipeline; Antigravity support surfaces via setup and overnight lanes, no new user-facing entry skill — settled by yaawn-0001-the-plan-skill-is-the-only-contact-point.adr.md (from ADR)

## Decisions

- Domain boundaries: workflow owns registry + lane machinery (agents/lib, yaawn-implement/scripts), installer owns wizard/link/config (config/wizard.json, cli/src/config, cli/src/link), package owns payload two-copy sync, website owns index.html + packages/workflow/README.md; installer reads the registry from the package payload so one registry entry propagates — confirmed by user
- Agent name: "antigravity" in yaawn-agents.json; lane spawns binary `agy` (ps comm `agy`, no release-binary special case needed) — confirmed by user
- Install layout: share the codex layout — per-entry .agents/skills/yaawn-* symlinks plus root AGENTS.md file link to a new yaawn-antigravity.instructions.md bridge; .agents/skills.json manifest documented only as fallback — confirmed by user

## Decisions

- Lane output format: --output-format stream-json — the NDJSON event stream is the saved transcript and per-step usage sums to the run's tokens, one parse path — confirmed by user
- Unattended approval: --dangerously-skip-permissions (reliable for all account types) plus yaawn's sessionTimeoutMinutes watchdog and agy's --print-timeout as a second watchdog — confirmed by user
- Resume: capture conversation_id from each run's stream output into the lane session file, resume with --conversation <id>, fallback --continue — confirmed by user
- Metrics: new AntigravitySession member in the AgentSession union (step-session.ts, step-usage.ts) with session-home/env mapping, a usage.ts reader and a yaawn-tokens.ts parser for agy usage fields (input/output/thinking/cache_read tokens); the metrics report accepts registry names automatically — confirmed by user

## Decisions

- Readiness checks: preflight probes agy presence on PATH plus a cheap auth smoke and maps missing-binary / auth-error exits onto agentToolFailure + signInFailures (fail fast, clear message, no hang in headless); setup names exactly what is missing (not installed vs not signed in), offers install + sign-in guidance, and documents GEMINI_API_KEY / AGY_ADC_AUTH for headless servers — confirmed by user
- Quota warning: preflight attempts agy's own quota/usage signal when cheaply available AND the overnight start prints a warning that Google AI plan rolling caps (5h/weekly on Pro/Ultra) apply and parallel lanes can exhaust them; mid-run quota errors classified clearly in failure-causes.ts — confirmed by user
- Minimum agy version: pin the latest documented agy version in preflight — chosen by user (issue question #3), overriding the research recommendation of no hard gate; enforcement mechanism still open (see Questions)

## Decisions

- Version probe: preflight reads the installed agy version via `agy --version` at runtime, falling back to `agy --help` parsing or the global npm package version; it WARNS when below the pinned latest but does not fail the run — chosen by user (softens the pin into a warning because no documented --version flag exists)
- agy flag claims (issue Q1 answer): research claims in research/yaawn-antigravity-integration.md are unverified against an installed binary (agy is not installed in the design environment); ship experimental with runtime preflight probes and the research watch-list (symlink discovery, headless customization loading, usage parsing, ps comm, resume, parallel brain dirs, auth modes); implementation must probe at runtime rather than trust unverified flags — confirmed by user
- Docs surfaces (issue Q2 answer): index.html (headline ~148/349, prereqs/setup ~2151-2340, agent card ~2777, skill cells ~1881-1899) and packages/workflow/README.md (~lines 3/16/53-71/87) — every agent mention says Antigravity is experimental, never fully supported — confirmed by user
- Verification: vertical slice = registry entry + linker layout proven by the agent-enumerating contract tests (config.test.ts, link.test.ts:830, yaawn-agents.test.ts, processes/tokens/agent/usage/failure-causes tests); plus unit tests for antigravityArgs, stream-json usage parser, preflight probe, layout; installer verified manually via the file:-dependency scratch project (installer ADR-0004); shipped-surfaces test guards experimental wording — confirmed by user

## Decisions

- Model/effort defaults: add an antigravity entry to agents/lib/yaawn-model-defaults.json (agy's documented default model slug — unverified here because agy is not installed, probed via `agy models` at runtime) and to yaawn-effort-defaults.json with EFFORT_AGENTS extended (agy's --effort set low|medium|high|xhigh|max is a superset of yaawn's values) — confirmed by user
- Security (A06/A10): lanes spawn agy with --dangerously-skip-permissions, so the existing lane-prompt guardrails apply unchanged; yaawn ships no .agents/hooks.json (agy executes workspace hooks in headless per research #1400); preflight fails closed on missing binary/auth; the usage parser reads only token counts and conversation ids — never credentials — and metrics logs carry no secrets

## Decisions

- AGENTS.md bridge when codex and antigravity are both selected: AGENTS.md symlink → new instructions/yaawn-antigravity.instructions.md worded "Codex or Antigravity only" (one symlink target serves both AGENTS.md-reading agents; collision is new because Claude reads .claude/rules, not AGENTS.md); codex-only installs keep yaawn-codex.instructions.md — confirmed by user
- Parallel lanes: like every other agent — each overnight lane is one issue in its own worktree, steps run serialized each in its own agy session, parallel lanes each spawn their own agy process with their own conversation_id (per-uuid brain dirs under ~/.gemini/antigravity-cli/), resume via --conversation <id> only within the same lane; unit test proves distinct args/session files across lanes — confirmed by user
- Leftover-process detection: ps comm `agy` matches automatically once "antigravity" is in the registry (yaawn-processes.ts matches agentNames; only codex needed a release-binary pattern) — from domain brief
- Failure classification: expired-auth and auth-required exits mid-run map onto the existing signInFailures / failure-causes.ts per-agent remediation strings with a clear re-authentication message — part of the preflight/auth decision

## Questions

- Which agy flag-level claims hold on the installed binary (version flag, output-format usage parsing, symlink discovery, ps detection, resume, parallel-lane concurrency) — owner: /yaawn-design (from issue) — answer: unverified against an installed binary (agy not installed in the design environment); ship experimental, probe at runtime in preflight, research watch-list applies
- Which documentation surfaces name Antigravity as experimental without advertising full support — owner: /yaawn-design (from issue) — answer: index.html (headline, prereqs/setup, agent card, skill cells) and packages/workflow/README.md, all wording "experimental"
- Minimum agy version to require in setup given the documented version churn — owner: /yaawn-design (from issue) — answer: pin the latest documented agy version, but preflight only warns (does not fail) when the runtime version probe (agy --version, fallback --help/npm metadata) reads below it

## Decisions

- Plan symbols (verbatim names the plan uses): `antigravityArgs()` and the `agentCommands` entry plus `transcriptExtensions` and `signInFailures` rows in `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`; `AGENT_ANTIGRAVITY` constant in `packages/workflow/cli/src/config/agents.ts` and a `LAYOUT` entry in `packages/workflow/cli/src/link/linker.ts`; `AntigravitySession` in `step-session.ts`/`step-usage.ts`; entries in `packages/workflow/agents/lib/yaawn-model-defaults.json` and `yaawn-effort-defaults.json`; options in `packages/workflow/config/wizard.json` — from the domain brief and the decisions above
